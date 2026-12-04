/**
 * Postgres for the gateway process. Queries use the pool. LISTEN uses one
 * dedicated client and fans out, so the hub and the deliverer share it.
 * The listener reconnects and re-issues LISTEN. It never takes a pool client,
 * and it never gets an idle or statement timeout: either one drops a socket
 * that is supposed to sit in LISTEN.
 */
import pg from "pg";
import { type Queryable, type Sql } from "./log";
import { type Listener } from "./subscribe";

type Database = Sql & Queryable;

const POOL_IDLE_MS = 10_000;
const POOL_STATEMENT_TIMEOUT_MS = 10_000;
const LISTEN_BACKOFF_START_MS = 500;
const LISTEN_BACKOFF_CAP_MS = 10_000;

export type ListenClient = {
  connect(): Promise<unknown>;
  query(sql: string): Promise<unknown>;
  end(): Promise<void>;
  on(event: "error", listener: (error: Error) => void): unknown;
  on(event: "end", listener: () => void): unknown;
  on(event: "notification", listener: (message: { channel: string; payload?: string }) => void): unknown;
};

export type PostgresOptions = {
  client?: () => ListenClient;
  sleep?: (ms: number) => Promise<void>;
  log?: (message: string) => void;
};

export function poolOptions(connectionString: string): pg.PoolConfig {
  return {
    connectionString,
    idleTimeoutMillis: POOL_IDLE_MS,
    statement_timeout: POOL_STATEMENT_TIMEOUT_MS,
  };
}

export function listenerOptions(connectionString: string): pg.ClientConfig {
  return { connectionString, keepAlive: true };
}

export function postgres(connectionString: string, options: PostgresOptions = {}): Database & Listener & {
  sql: Database;
  close(): Promise<void>;
  settled(): Promise<void>;
} {
  const log = options.log ?? ((message) => console.error(message));
  const pool = new pg.Pool(poolOptions(connectionString));
  pool.on("error", (error: Error) => {
    log(`postgres pool client error: ${error.message}`);
  });
  const createClient = options.client ?? (() => new pg.Client(listenerOptions(connectionString)));
  const callbacks = new Map<string, Set<(payload: string) => void>>();
  const channels = new Set<string>();
  const reconnects: Array<() => void> = [];
  let current: ListenClient | null = null;
  let opening: Promise<void> | null = null;
  let recovering: Promise<void> | null = null;
  let closing = false;
  let cancelSleep: (() => void) | null = null;
  let tail: Promise<void> = Promise.resolve();

  function track(work: Promise<void>): void {
    tail = tail.then(() => work).then(
      () => undefined,
      () => undefined,
    );
  }

  function sleep(ms: number): Promise<void> {
    if (options.sleep) return options.sleep(ms);
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        cancelSleep = null;
        resolve();
      }, ms);
      cancelSleep = () => {
        clearTimeout(timer);
        cancelSleep = null;
        resolve();
      };
    });
  }

  function dispatch(message: { channel: string; payload?: string }): void {
    if (message.payload === undefined) return;
    const set = callbacks.get(message.channel);
    if (!set) return;
    for (const callback of [...set]) {
      try {
        callback(message.payload);
      } catch (error) {
        const detail = error instanceof Error ? error.message : "callback failed";
        log(`postgres listen callback failed: ${detail}`);
      }
    }
  }

  function lose(dead: ListenClient): void {
    if (closing || dead !== current) return;
    current = null;
    log("postgres listen connection lost");
    if (recovering) return;
    const run = recover();
    recovering = run.finally(() => {
      if (recovering === run) recovering = null;
    });
    track(recovering);
  }

  async function open(reconnect: boolean): Promise<void> {
    const next = createClient();
    next.on("error", () => lose(next));
    try {
      await next.connect();
      next.on("end", () => lose(next));
      next.on("notification", dispatch);
      if (reconnect) {
        for (const channel of [...channels]) await next.query(`listen ${channel}`);
      }
    } catch (error) {
      await next.end().catch(() => undefined);
      throw error;
    }
    if (closing) {
      await next.end().catch(() => undefined);
      return;
    }
    current = next;
    if (!reconnect) return;
    for (const callback of [...reconnects]) {
      try {
        callback();
      } catch (error) {
        const detail = error instanceof Error ? error.message : "reconnect failed";
        log(`postgres listen reconnect callback failed: ${detail}`);
      }
    }
  }

  async function recover(): Promise<void> {
    let attempt = 0;
    while (!closing) {
      attempt += 1;
      await sleep(Math.min(LISTEN_BACKOFF_START_MS * 2 ** (attempt - 1), LISTEN_BACKOFF_CAP_MS));
      if (closing) return;
      try {
        await open(true);
        return;
      } catch (error) {
        const detail = error instanceof Error ? error.message : "reconnect failed";
        log(`postgres listen reconnect failed: ${detail}`);
      }
    }
  }

  async function connect(): Promise<void> {
    if (closing) throw new Error("postgres listener is closed");
    if (current) return;
    if (recovering) {
      await recovering;
      if (!current) throw new Error("postgres listener is closed");
      return;
    }
    if (!opening) {
      const run = open(false).finally(() => {
        if (opening === run) opening = null;
      });
      opening = run;
    }
    await opening;
  }

  const sql: Database = {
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
  };

  return {
    query: sql.query,
    transaction: sql.transaction,
    sql,
    async listen(channel, onPayload) {
      if (!/^[a-z][a-z0-9_]*$/.test(channel)) throw new Error("listen channel is not an identifier");
      let set = callbacks.get(channel);
      const fresh = !channels.has(channel);
      if (!set) {
        set = new Set();
        callbacks.set(channel, set);
      }
      set.add(onPayload);
      if (fresh) channels.add(channel);
      await connect();
      if (fresh && current) await current.query(`listen ${channel}`);
    },
    onReconnect(callback) {
      reconnects.push(callback);
    },
    async close() {
      closing = true;
      cancelSleep?.();
      const client = current;
      current = null;
      await client?.end().catch(() => undefined);
      await pool.end();
    },
    settled: () => tail,
  };
}
