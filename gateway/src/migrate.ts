/**
 * Applies gateway/sql/001 through 007. The server does not run this.
 */
import { readFile } from "node:fs/promises";
import pg from "pg";

const FILES = [
  "001_log.sql",
  "002_nonces.sql",
  "003_endpoints.sql",
  "004_send_intents.sql",
  "005_scores.sql",
  "006_user_op.sql",
  "007_authorization.sql",
];

const connectionString = process.env.DATABASE_URL;
if (!connectionString) throw new Error("DATABASE_URL is required");

const client = new pg.Client({ connectionString });
await client.connect();
try {
  for (const name of FILES) {
    const sql = await readFile(new URL(`../sql/${name}`, import.meta.url), "utf8");
    await client.query(sql);
  }
} finally {
  await client.end();
}
