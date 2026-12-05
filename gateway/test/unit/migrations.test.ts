import assert from "node:assert/strict";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { applySchema, loadSchema, RECREATE_DATABASE, SCHEMA_FILENAME } from "../../src/schema";

test("schema.sql is the only file the runner loads", () => {
  const schema = loadSchema();
  assert.equal(schema.filename, SCHEMA_FILENAME);
  assert.match(schema.checksum, /^[0-9a-f]{64}$/);
  assert.match(schema.sql, /create table dr_messages/);
  assert.doesNotMatch(schema.sql, /echo_envelope/);
});

test("apply records the checksum, and a second run does nothing", async () => {
  const db = new PGlite();
  try {
    await applySchema(db);
    await applySchema(db);
    const recorded = await db.query<{ filename: string; checksum: string }>(
      `select filename, checksum from dr_schema_migrations`,
    );
    assert.deepEqual(recorded.rows, [{ filename: SCHEMA_FILENAME, checksum: loadSchema().checksum }]);
  } finally {
    await db.close();
  }
});

test("a different checksum refuses to alter the database", async () => {
  const db = new PGlite();
  try {
    await applySchema(db);
    await db.query(`update dr_schema_migrations set checksum = 'stale' where filename = $1`, [SCHEMA_FILENAME]);
    await assert.rejects(applySchema(db), new Error(RECREATE_DATABASE));
    const messages = await db.query<{ present: string | null }>(`select to_regclass('public.dr_messages') as present`);
    assert.ok(messages.rows[0]?.present);
  } finally {
    await db.close();
  }
});

test("tables left by the old numbered files refuse to migrate", async () => {
  const db = new PGlite();
  try {
    await db.exec(`create table dr_messages (seq bigint primary key)`);
    await db.exec(
      `create table dr_schema_migrations (
         filename text primary key,
         applied_at timestamptz default now()
       )`,
    );
    await db.query(`insert into dr_schema_migrations (filename) values ('001_log.sql')`);
    await assert.rejects(applySchema(db), new Error(RECREATE_DATABASE));
  } finally {
    await db.close();
  }
});
