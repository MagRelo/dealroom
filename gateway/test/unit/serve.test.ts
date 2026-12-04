import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { type HttpDeps } from "../../src/http";
import { BODY_LIMIT, serve } from "../../src/serve";
import { NotifyHub } from "../../src/subscribe";

const schema = readFileSync(resolve(import.meta.dirname, "../../sql/001_log.sql"), "utf8");

test("a socket serves a group and a live subscribe frame", async () => {
  const db = new PGlite();
  await db.exec(schema);
  const hub = new NotifyHub(db);
  await hub.start();
  const wallet = "0x1111111111111111111111111111111111111111";
  const deps: HttpDeps = {
    sql: db,
    sessions: { verify: async (token) => (token === "serve" ? { wallet, signer: "0x04" + "ab".repeat(64) } : null) },
    signers: { walletForSigner: async () => null },
    hub,
    pingMs: 30,
  };
  const server = await serve(deps, 0);
  try {
    const created = await fetch(`http://127.0.0.1:${server.port}/groups`, {
      method: "POST",
      headers: { authorization: "Bearer serve" },
    });
    assert.equal(created.status, 200);
    const groupId = ((await created.json()) as { groupId: string }).groupId;
    const stream = await fetch(`http://127.0.0.1:${server.port}/groups/${groupId}/rooms/main/subscribe?after=0`, {
      headers: { authorization: "Bearer serve" },
      signal: AbortSignal.timeout(2_000),
    });
    assert.equal(stream.status, 200);
    assert.equal(stream.headers.get("content-type"), "text/event-stream");
    const text = await readUntil(stream, ": ping");
    assert.match(text, /: ping/);
  } finally {
    await server.close();
    await db.close();
  }
});

test("a body over 64 KiB is refused before the handler", async () => {
  let called = false;
  const db = new PGlite();
  const server = await serve({
    sql: db,
    sessions: {
      verify: async () => {
        called = true;
        return null;
      },
    },
    signers: { walletForSigner: async () => null },
  });
  try {
    const response = await fetch(`http://127.0.0.1:${server.port}/groups`, {
      method: "POST",
      headers: { authorization: "Bearer serve", "content-type": "application/json" },
      body: "x".repeat(BODY_LIMIT + 1),
    });
    assert.equal(response.status, 413);
    const body = (await response.json()) as { error: { code: string } };
    assert.equal(body.error.code, "payload_too_large");
    assert.equal(called, false);
  } finally {
    await server.close();
    await db.close();
  }
});

async function readUntil(response: Response, marker: string): Promise<string> {
  const reader = response.body?.getReader();
  if (!reader) throw new Error("subscribe has no body");
  const decoder = new TextDecoder();
  let text = "";
  while (!text.includes(marker)) {
    const chunk = await reader.read();
    if (chunk.done) break;
    text += decoder.decode(chunk.value, { stream: true });
  }
  await reader.cancel();
  return text;
}
