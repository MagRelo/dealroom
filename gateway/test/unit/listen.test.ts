import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { test } from "node:test";
import { listenerOptions, poolOptions, postgres, type ListenClient } from "../../src/db";
import { NotifyHub } from "../../src/subscribe";

class FakeClient extends EventEmitter {
  readonly queries: string[] = [];
  connectError: Error | null = null;

  async connect(): Promise<void> {
    if (this.connectError) throw this.connectError;
  }

  async query(sql: string): Promise<unknown> {
    this.queries.push(sql);
    return { rows: [] };
  }

  async end(): Promise<void> {
    this.emit("end");
  }

  notify(channel: string, payload: string): void {
    this.emit("notification", { channel, payload });
  }

  fail(error = new Error("socket")): void {
    this.emit("error", error);
  }
}

const quiet = { log: () => undefined };

test("the pool times out and the listener does not", () => {
  const pool = poolOptions("postgres://db/app");
  const listener = listenerOptions("postgres://db/app");
  assert.equal(pool.idleTimeoutMillis, 10_000);
  assert.equal(pool.statement_timeout, 10_000);
  assert.equal(listener.keepAlive, true);
  assert.equal("statement_timeout" in listener, false);
  assert.equal("idleTimeoutMillis" in listener, false);
});

test("two callbacks on one channel both receive one payload", async () => {
  const clients: FakeClient[] = [];
  const db = postgres("postgres://127.0.0.1:1/none", {
    ...quiet,
    client: () => {
      const client = new FakeClient();
      clients.push(client);
      return client;
    },
  });
  const first: string[] = [];
  const second: string[] = [];
  await db.listen("dr", (payload) => {
    first.push(payload);
    throw new Error("subscriber failed");
  });
  await db.listen("dr", (payload) => second.push(payload));
  clients[0]?.notify("dr", "one");
  assert.deepEqual(first, ["one"]);
  assert.deepEqual(second, ["one"]);
  assert.deepEqual(clients[0]?.queries, ["listen dr"]);
  await db.close();
});

test("an error after LISTEN reconnects the same channels and wakes the hub", async () => {
  const clients: FakeClient[] = [];
  const delays: number[] = [];
  let connects = 0;
  const db = postgres("postgres://127.0.0.1:1/none", {
    ...quiet,
    sleep: async (ms) => {
      delays.push(ms);
    },
    client: () => {
      const client = new FakeClient();
      connects += 1;
      if (connects === 2) client.connectError = new Error("down");
      clients.push(client);
      return client as ListenClient;
    },
  });
  const hub = new NotifyHub(db);
  await hub.start();
  let wakes = 0;
  hub.subscribe({ groupId: "g", room: "main", signer: "signer-a", wake: () => { wakes += 1; }, revoke: () => undefined });
  hub.subscribe({ groupId: "g", room: "dm:a:b", signer: "signer-b", wake: () => { wakes += 1; }, revoke: () => undefined });
  clients[0]?.fail();
  await db.settled();
  assert.deepEqual(delays, [500, 1_000]);
  assert.equal(clients.length, 3);
  assert.deepEqual(clients[2]?.queries, ["listen dr", "listen dr_revoke", "listen dr_member"]);
  assert.equal(wakes, 2);
  clients[2]?.notify("dr", JSON.stringify({ g: "g", r: "main" }));
  assert.equal(wakes, 3);
  await db.close();
});

test("close does not reconnect", async () => {
  const clients: FakeClient[] = [];
  let release: (() => void) | undefined;
  let sleeping = false;
  const db = postgres("postgres://127.0.0.1:1/none", {
    ...quiet,
    sleep: () =>
      new Promise((resolve) => {
        sleeping = true;
        release = resolve;
      }),
    client: () => {
      const client = new FakeClient();
      clients.push(client);
      return client;
    },
  });
  await db.listen("dr", () => undefined);
  clients[0]?.fail();
  await until(() => sleeping);
  await db.close();
  release?.();
  await db.settled();
  assert.equal(clients.length, 1);
});

async function until(ready: () => boolean): Promise<void> {
  for (let i = 0; i < 20; i += 1) {
    if (ready()) return;
    await new Promise((resolve) => setImmediate(resolve));
  }
  throw new Error("timed out");
}
