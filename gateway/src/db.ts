/**
 * Postgres for the gateway process. Queries use the pool. LISTEN uses one
 * dedicated client and fans out, so the hub and the deliverer share it.
 */
import pg from "pg";
import { type Queryable, type Sql } from "./log";
import { type Listener } from "./subscribe";

type Database = Sql & Queryable;

export function postgres(connectionString: string): {
  sql: Database;
  listen: Listener["listen"];
  close(): Promise<void>;
} {
  const pool = new pg.Pool({ connectionString });
  const listener = new pg.Client({ connectionString });
  const callbacks = new Map<string, Set<(payload: string) => void>>();
  const channels = new Set<string>();
  let connected: Promise<void> | null = null;

  async function connect(): Promise<void> {
    connected ??= listener.connect().then(() => {
      listener.on("notification", (message) => {
        if (message.payload === undefined) return;
        const set = callbacks.get(message.channel);
        if (!set) return;
        for (const callback of set) callback(message.payload);
      });
    });
    await connected;
  }

  return {
    sql: {
      async query<T = Record<string, unknown>>(text: string, params?: unknown[]) {
        const result = await pool.query(text, params as never[]);
        return { rows: result.rows as T[] };
      },
      async transaction(fn) {
        const client = await pool.connect();
        try {
          await client.query("begin");
          const value = await fn({
            async query<T = Record<string, unknown>>(text: string, params?: unknown[]) {
              const result = await client.query(text, params as never[]);
              return { rows: result.rows as T[] };
            },
          });
          await client.query("commit");
          return value;
        } catch (error) {
          await client.query("rollback").catch(() => undefined);
          throw error;
        } finally {
          client.release();
        }
      },
    },
    async listen(channel, onPayload) {
      if (!/^[a-z][a-z0-9_]*$/.test(channel)) throw new Error("listen channel is not an identifier");
      await connect();
      let set = callbacks.get(channel);
      if (!set) {
        set = new Set();
        callbacks.set(channel, set);
      }
      set.add(onPayload);
      if (!channels.has(channel)) {
        channels.add(channel);
        await listener.query(`listen ${channel}`);
      }
    },
    async close() {
      await listener.end().catch(() => undefined);
      await pool.end();
    },
  };
}
