/**
 * Applies gateway/sql in order. A second run skips files already recorded
 * or already present from an earlier run. The server does not run this.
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
  "008_send_guard.sql",
  "009_access.sql",
  "010_grants.sql",
  "011_submission.sql",
  "012_polls.sql",
  "013_scores.sql",
  "014_ballot_revision.sql",
];

const connectionString = process.env.DATABASE_URL;
if (!connectionString) throw new Error("DATABASE_URL is required");

const client = new pg.Client({ connectionString });
await client.connect();
try {
  await client.query(
    `create table if not exists dr_schema_migrations (
       filename text primary key,
       applied_at timestamptz default now()
     )`,
  );
  for (const name of FILES) {
    const recorded = await client.query(`select 1 from dr_schema_migrations where filename = $1`, [name]);
    if (recorded.rows.length > 0) continue;
    if (await present(client, name)) {
      await client.query(`insert into dr_schema_migrations (filename) values ($1)`, [name]);
      continue;
    }
    const sql = await readFile(new URL(`../sql/${name}`, import.meta.url), "utf8");
    await client.query("begin");
    try {
      await client.query(sql);
      await client.query(`insert into dr_schema_migrations (filename) values ($1)`, [name]);
      await client.query("commit");
    } catch (error) {
      await client.query("rollback");
      throw error;
    }
  }
} finally {
  await client.end();
}

async function present(client: pg.Client, name: string): Promise<boolean> {
  if (name === "001_log.sql") return regclass(client, "dr_messages");
  if (name === "002_nonces.sql") return regclass(client, "dr_nonces");
  if (name === "003_endpoints.sql") return regclass(client, "dr_endpoints");
  if (name === "004_send_intents.sql") return regclass(client, "dr_send_intents");
  if (name === "005_scores.sql") return regclass(client, "dr_scores");
  if (name === "006_user_op.sql") return column(client, "dr_send_intents", "user_op");
  if (name === "007_authorization.sql") return column(client, "dr_send_intents", "authorization_payload");
  if (name === "008_send_guard.sql") return regclass(client, "dr_send_intents_open");
  if (name === "009_access.sql") return endpointUrlNullable(client);
  if (name === "010_grants.sql") return privilege(client);
  if (name === "011_submission.sql") return submission(client);
  if (name === "012_polls.sql") return regclass(client, "dr_polls");
  if (name === "013_scores.sql") return column(client, "dr_scores", "target_id");
  if (name === "014_ballot_revision.sql") return column(client, "dr_nullifiers", "revision");
  return false;
}

async function regclass(client: pg.Client, name: string): Promise<boolean> {
  const result = await client.query<{ present: string | null }>(`select to_regclass($1) as present`, [`public.${name}`]);
  return result.rows[0]?.present !== null && result.rows[0]?.present !== undefined;
}

async function column(client: pg.Client, table: string, columnName: string): Promise<boolean> {
  const result = await client.query(
    `select 1 from information_schema.columns where table_schema = 'public' and table_name = $1 and column_name = $2`,
    [table, columnName],
  );
  return result.rows.length > 0;
}

async function endpointUrlNullable(client: pg.Client): Promise<boolean> {
  const result = await client.query<{ nullable: string | null }>(
    `select is_nullable as nullable from information_schema.columns
     where table_schema = 'public' and table_name = 'dr_endpoints' and column_name = 'endpoint_url'`,
  );
  return result.rows[0]?.nullable === "YES";
}

async function submission(client: pg.Client): Promise<boolean> {
  if (!(await column(client, "dr_send_intents", "user_op_signature"))) return false;
  const result = await client.query<{ indexdef: string }>(
    `select indexdef from pg_indexes where schemaname = 'public' and indexname = 'dr_send_intents_open'`,
  );
  const definition = result.rows[0]?.indexdef ?? "";
  return definition.includes("ticket_hash") && !definition.includes("group_id");
}

async function privilege(client: pg.Client): Promise<boolean> {
  const result = await client.query<{ ok: boolean }>(
    `select has_table_privilege('app_role', 'public.dr_messages', 'insert') as ok`,
  );
  return result.rows[0]?.ok === true;
}
