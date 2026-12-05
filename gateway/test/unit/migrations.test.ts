import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { MIGRATIONS } from "../../src/migrations";

const SQL_DIR = resolve(import.meta.dirname, "../../sql");

test("every file in gateway/sql is listed, in numeric order, with no gaps", () => {
  const onDisk = readdirSync(SQL_DIR)
    .filter((name) => name.endsWith(".sql"))
    .sort();
  assert.deepEqual([...MIGRATIONS], onDisk);
  MIGRATIONS.forEach((name, index) => {
    assert.equal(name.slice(0, 3), String(index + 1).padStart(3, "0"), `${name} is out of sequence`);
  });
});

test("the listed migrations apply in order to an empty database", async () => {
  const db = new PGlite();
  try {
    for (const name of MIGRATIONS) {
      await assert.doesNotReject(db.exec(readFileSync(resolve(SQL_DIR, name), "utf8")), `${name} failed to apply`);
    }
    const tables = await db.query<{ name: string }>(
      `select table_name as name from information_schema.tables
        where table_schema = 'public' and table_name like 'dr\\_%' order by table_name`,
    );
    assert.deepEqual(
      tables.rows.map((row) => row.name),
      [
        "dr_endpoints",
        "dr_groups",
        "dr_members",
        "dr_messages",
        "dr_nonces",
        "dr_nullifiers",
        "dr_polls",
        "dr_scores",
        "dr_send_intents",
        "dr_tree_members",
      ],
    );
  } finally {
    await db.close();
  }
});
