/**
 * gateway/sql/schema.sql is the whole schema. When a database has to keep
 * its rows, add a new SQL file and apply it after schema.sql. Until then,
 * edit schema.sql and recreate the local volume.
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

export const SCHEMA_FILENAME = "schema.sql";

export const RECREATE_DATABASE =
  "database was not built from gateway/sql/schema.sql; recreate it with `docker compose -f db/docker-compose.yml down -v`, then migrate again";

const SCHEMA_PATH = resolve(import.meta.dirname, "../sql/schema.sql");

export type SchemaDb = {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<{ rows: T[] }>;
  exec(sql: string): Promise<unknown>;
};

export function loadSchema(): { filename: string; sql: string; checksum: string } {
  const sql = readFileSync(SCHEMA_PATH, "utf8");
  const checksum = createHash("sha256").update(sql).digest("hex");
  return { filename: SCHEMA_FILENAME, sql, checksum };
}

/**
 * Applies schema.sql when this database has no tables yet. A second run does
 * nothing while the file is unchanged. A different checksum, or tables left
 * by the old numbered files, is an error: drop the volume and migrate again.
 */
export async function applySchema(db: SchemaDb): Promise<void> {
  const schema = loadSchema();
  await db.exec(
    `create table if not exists dr_schema_migrations (
       filename text primary key,
       applied_at timestamptz not null default now(),
       checksum text
     )`,
  );
  await db.exec(`alter table dr_schema_migrations add column if not exists checksum text`);

  const recorded = await db.query<{ checksum: string | null }>(
    `select checksum from dr_schema_migrations where filename = $1`,
    [schema.filename],
  );
  const row = recorded.rows[0];
  if (row?.checksum === schema.checksum) return;

  const messages = await db.query<{ present: string | null }>(`select to_regclass('public.dr_messages') as present`);
  if (row || messages.rows[0]?.present != null) throw new Error(RECREATE_DATABASE);

  await db.exec("begin");
  try {
    await db.exec(schema.sql);
    await db.query(`insert into dr_schema_migrations (filename, checksum) values ($1, $2)`, [
      schema.filename,
      schema.checksum,
    ]);
    await db.exec("commit");
  } catch (error) {
    await db.exec("rollback");
    throw error;
  }
}
