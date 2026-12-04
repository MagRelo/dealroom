import assert from "node:assert/strict";
import { test } from "node:test";
import { Deliverer } from "../../src/deliver";
import { NotifyHub, type Listener } from "../../src/subscribe";

class Scripted implements Listener {
  private readonly channels = new Map<string, Set<(payload: string) => void>>();
  private readonly reconnects: Array<() => void> = [];

  async listen(channel: string, onPayload: (payload: string) => void): Promise<void> {
    let set = this.channels.get(channel);
    if (!set) {
      set = new Set();
      this.channels.set(channel, set);
    }
    set.add(onPayload);
  }

  onReconnect(callback: () => void): void {
    this.reconnects.push(callback);
  }

  emit(channel: string, payload: string): void {
    for (const callback of this.channels.get(channel) ?? []) callback(payload);
  }

  reconnect(): void {
    for (const callback of this.reconnects) callback();
  }
}

test("a notification wakes one room, and a reconnect wakes every subscriber", async () => {
  const bus = new Scripted();
  const hub = new NotifyHub(bus);
  await hub.start();
  const events: string[] = [];
  hub.subscribe({
    groupId: "g",
    room: "main",
    signer: "signer-a",
    wake: () => events.push("main"),
    revoke: () => events.push("revoke-a"),
  });
  hub.subscribe({
    groupId: "g",
    room: "dm:a:b",
    signer: "signer-b",
    wake: () => events.push("dm"),
    revoke: () => events.push("revoke-b"),
  });
  bus.emit("dr", JSON.stringify({ g: "g", r: "main" }));
  bus.emit("dr_revoke", JSON.stringify({ signer: "signer-b" }));
  bus.reconnect();
  assert.deepEqual(events, ["main", "revoke-b", "main", "dm"]);
});

test("a reconnect re-enqueues known rooms without resetting the cursor", async () => {
  const bus = new Scripted();
  const afters: number[] = [];
  const posts: string[] = [];
  const sql = {
    async query<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<{ rows: T[] }> {
      if (text.includes("dr_messages")) {
        const after = Number(params?.[2]);
        afters.push(after);
        const row = { seq: 4, hash: "aa", envelope: { v: 1 } };
        return { rows: (row.seq > after ? [row] : []) as T[] };
      }
      return {
        rows: [{ wallet: "0xabc", endpoint_url: "https://agent.example/hook", agent_public_key: "signer" }] as T[],
      };
    },
  };
  const deliverer = new Deliverer(
    bus,
    sql,
    { walletForSigner: async () => ({ wallet: "0xabc" }) },
    async (_url, body) => {
      posts.push(body);
    },
  );
  await deliverer.start();
  bus.emit("dr", JSON.stringify({ g: "grp_abc", r: "main", s: 4 }));
  await flush();
  bus.reconnect();
  await flush();
  assert.deepEqual(afters, [3, 4]);
  assert.equal(posts.length, 1);
});

async function flush(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await new Promise((resolve) => setImmediate(resolve));
}
