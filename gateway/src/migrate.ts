/**
 * Applies gateway/sql/schema.sql. A second run does nothing while the file
 * is unchanged. The server does not run this.
 */
import pg from "pg";
import { applySchema } from "./schema";

const connectionString = process.env.DATABASE_URL;
if (!connectionString) throw new Error("DATABASE_URL is required");

const client = new pg.Client({ connectionString });
await client.connect();
try {
  await applySchema({
    async query<T>(sql: string, params?: unknown[]) {
      const result = await client.query(sql, params);
      return { rows: result.rows as T[] };
    },
    exec: (sql) => client.query(sql),
  });
} finally {
  await client.end();
}
