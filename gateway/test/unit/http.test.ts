import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { after, before, describe, test } from "node:test";
import { p256 } from "@noble/curves/p256";
import { PGlite } from "@electric-sql/pglite";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { getAddress, hexToBytes, toHex, type Hex } from "viem";
import {
  BASE_CHAIN_ID,
  KERNEL_DOMAIN_NAME,
  KERNEL_DOMAIN_VERSION,
  envelopeHash,
  kernelWalletAddress,
  signAgentRequest,
  wrapKernelSignature,
} from "@dealroom/protocol";
import { handle, type HttpDeps } from "../../src/http";
import { type SignerDirectory } from "../../src/auth";
import { NotifyHub } from "../../src/subscribe";

const schema = [
  readFileSync(resolve(import.meta.dirname, "../../sql/001_log.sql"), "utf8"),
  readFileSync(resolve(import.meta.dirname, "../../sql/002_nonces.sql"), "utf8"),
].join("\n");

let db: PGlite;
let hub: NotifyHub;

before(async () => {
  db = new PGlite();
  await db.exec(schema);
  hub = new NotifyHub(db);
  await hub.start();
});

after(async () => {
  await db.close();
});

function person(token: string) {
  const secret = p256.utils.randomPrivateKey();
  const signer = toHex(p256.getPublicKey(secret, false));
  const account = privateKeyToAccount(generatePrivateKey());
  const wallet = kernelWalletAddress(account.address);
  return { token, secret, signer, account, wallet: wallet.toLowerCase() as Hex, checksum: wallet };
}

async function envelope(who: ReturnType<typeof person>, groupId: string, signerSeq: number, prevSelf: string | null) {
  const body: Record<string, unknown> = {
    v: 1,
    groupId,
    room: "main",
    wallet: who.wallet,
    signer: who.signer,
    signerSeq,
    prevSelf,
    seen: prevSelf === null ? [] : [prevSelf],
    ts: "2026-12-03T14:00:00.000Z",
    body: { kind: "chat", text: `${who.token}-${signerSeq}` },
  };
  const hash = envelopeHash(body);
  body.speakerSig = toHex(p256.sign(hexToBytes(hash), who.secret, { prehash: false }).toBytes("compact"));
  body.sig = wrapKernelSignature(
    await who.account.signTypedData({
      domain: {
        name: KERNEL_DOMAIN_NAME,
        version: KERNEL_DOMAIN_VERSION,
        chainId: BASE_CHAIN_ID,
        verifyingContract: getAddress(who.checksum),
      },
      types: { Kernel: [{ name: "hash", type: "bytes32" }] },
      primaryType: "Kernel",
      message: { hash },
    }),
  );
  return body;
}

function deps(
  sessions: Map<string, { wallet: string; signer: string }>,
  signers: SignerDirectory,
  now?: number,
  options?: { pingMs?: number },
): HttpDeps {
  return {
    sql: db,
    sessions: { verify: async (token) => sessions.get(token) ?? null },
    signers,
    hub,
    ...(now === undefined ? {} : { now: () => now }),
    ...(options?.pingMs === undefined ? {} : { pingMs: options.pingMs }),
  };
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function collect(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  ready: (text: string) => boolean,
  ms = 2_000,
): Promise<string> {
  const decoder = new TextDecoder();
  let text = "";
  const deadline = Date.now() + ms;
  while (!ready(text)) {
    const remaining = deadline - Date.now();
    if (remaining <= 0) throw new Error(`timed out after ${JSON.stringify(text)}`);
    const pending = reader.read().then(
      (chunk) => ({ kind: "chunk" as const, chunk }),
      () => ({ kind: "aborted" as const }),
    );
    let timer: ReturnType<typeof setTimeout> | undefined;
    const outcome = await Promise.race([
      pending,
      new Promise<{ kind: "timeout" }>((resolve) => {
        timer = setTimeout(() => resolve({ kind: "timeout" }), remaining);
      }),
    ]);
    clearTimeout(timer);
    if (outcome.kind !== "chunk") throw new Error(`timed out after ${JSON.stringify(text)}`);
    if (outcome.chunk.done) {
      if (ready(text)) break;
      throw new Error(`closed after ${JSON.stringify(text)}`);
    }
    text += decoder.decode(outcome.chunk.value);
  }
  return text;
}

function eventData(frame: string): unknown {
  const line = frame.split("\n").find((item) => item.startsWith("data: "));
  if (!line) throw new Error(`no data in ${JSON.stringify(frame)}`);
  return JSON.parse(line.slice(6));
}

function owner(token: string, method: string, path: string, body?: string): Request {
  return new Request(`http://gateway${path}`, {
    method,
    headers: { authorization: `Bearer ${token}` },
    ...(body === undefined ? {} : { body }),
  });
}

function agentCall(
  secret: Uint8Array,
  signer: string,
  method: string,
  path: string,
  body: string,
  timestamp: number,
  nonce: string,
): Request {
  const signature = signAgentRequest(secret, {
    timestamp: String(timestamp),
    nonce,
    method,
    path,
    body,
  });
  return new Request(`http://gateway${path}`, {
    method,
    body: body === "" ? undefined : body,
    headers: {
      "x-dr-signer": signer,
      "x-dr-timestamp": String(timestamp),
      "x-dr-nonce": nonce,
      "x-dr-signature": signature,
    },
  });
}

async function errorCode(response: Response): Promise<string> {
  const payload = (await response.json()) as { error: { code: string } };
  return payload.error.code;
}

describe("groups and the log over http", { timeout: 60_000 }, () => {
  test("two owners create a group, post, and read", async () => {
    const alice = person("alice");
    const bob = person("bob");
    const sessions = new Map([
      [alice.token, { wallet: alice.wallet, signer: alice.signer }],
      [bob.token, { wallet: bob.wallet, signer: bob.signer }],
    ]);
    const app = deps(sessions, { walletForSigner: async () => null });

    const created = await handle(owner(alice.token, "POST", "/groups"), app);
    assert.equal(created.status, 200);
    const { groupId, adminWallet } = (await created.json()) as { groupId: string; adminWallet: string };
    assert.equal(adminWallet, alice.wallet);
    assert.match(groupId, /^grp_[0-9a-f]{16}$/);

    const added = await handle(
      owner(alice.token, "POST", `/groups/${groupId}/members`, JSON.stringify({ wallet: bob.checksum })),
      app,
    );
    assert.equal(added.status, 200);

    for (const token of [alice.token, bob.token]) {
      const listed = await handle(owner(token, "GET", "/rooms"), app);
      assert.equal(listed.status, 200);
      const { rooms } = (await listed.json()) as { rooms: { room: string; head: null }[] };
      assert.ok(rooms.some((room) => room.room === "main" && room.head === null));
    }

    const first = await envelope(alice, groupId, 1, null);
    const posted = await handle(
      owner(alice.token, "POST", `/groups/${groupId}/rooms/main/messages`, JSON.stringify(first)),
      app,
    );
    assert.equal(posted.status, 200);
    const { seq, hash } = (await posted.json()) as { seq: number; hash: string };
    assert.equal(seq, 1);

    const read = await handle(owner(bob.token, "GET", `/groups/${groupId}/rooms/main/messages?after=0`), app);
    assert.equal(read.status, 200);
    const page = (await read.json()) as { messages: { hash: string; envelope: { body: { text: string } } }[]; nextAfter: number };
    assert.equal(page.messages.length, 1);
    assert.equal(page.messages[0]?.hash, hash);
    assert.equal(page.messages[0]?.envelope.body.text, "alice-1");
    assert.equal(page.nextAfter, 1);

    const second = await envelope(bob, groupId, 1, null);
    const chained = await handle(
      owner(bob.token, "POST", `/groups/${groupId}/rooms/main/messages`, JSON.stringify(second)),
      app,
    );
    assert.equal(chained.status, 200);
    const bobPost = (await chained.json()) as { seq: number };
    assert.equal(bobPost.seq, 2);

    const again = await handle(owner(alice.token, "GET", `/groups/${groupId}/rooms/main/messages`), app);
    const both = (await again.json()) as { messages: { seq: number }[] };
    assert.deepEqual(both.messages.map((message) => message.seq), [1, 2]);

    const head = await handle(owner(bob.token, "GET", `/groups/${groupId}/rooms/main/head`), app);
    assert.equal(head.status, 200);
    const latest = (await head.json()) as { seq: number };
    assert.equal(latest.seq, 2);
  });

  test("an agent cannot create a group, and a bad bearer is unauthorized", async () => {
    const secret = p256.utils.randomPrivateKey();
    const signer = toHex(p256.getPublicKey(secret, false));
    const now = 1_700_000_000;
    const app = deps(new Map(), { walletForSigner: async () => ({ wallet: `0x${"ab".repeat(20)}` }) }, now);
    const response = await handle(agentCall(secret, signer, "POST", "/groups", "", now, "aa".repeat(16)), app);
    assert.equal(response.status, 403);
    assert.equal(await errorCode(response), "forbidden");

    const denied = await handle(owner("missing", "GET", "/rooms"), deps(new Map(), { walletForSigner: async () => null }));
    assert.equal(denied.status, 401);
    assert.equal(await errorCode(denied), "unauthorized");
  });

  test("a stale agent timestamp does not consume the nonce, and a replay does", async () => {
    const secret = p256.utils.randomPrivateKey();
    const signer = toHex(p256.getPublicKey(secret, false));
    const now = 1_700_000_100;
    const nonce = "bb".repeat(16);
    const app = deps(new Map(), { walletForSigner: async () => ({ wallet: `0x${"cd".repeat(20)}` }) }, now);

    const stale = await handle(agentCall(secret, signer, "GET", "/rooms", "", now - 301, nonce), app);
    assert.equal(stale.status, 401);
    assert.equal(await errorCode(stale), "stale_timestamp");

    const fresh = await handle(agentCall(secret, signer, "GET", "/rooms", "", now, nonce), app);
    assert.equal(fresh.status, 200);

    const replay = await handle(agentCall(secret, signer, "GET", "/rooms", "", now, nonce), app);
    assert.equal(replay.status, 401);
    assert.equal(await errorCode(replay), "replay");
  });

  test("a non-member read is rejected and an over-limit query is invalid", async () => {
    const alice = person("limit-alice");
    const carol = person("carol");
    const sessions = new Map([
      [alice.token, { wallet: alice.wallet, signer: alice.signer }],
      [carol.token, { wallet: carol.wallet, signer: carol.signer }],
    ]);
    const app = deps(sessions, { walletForSigner: async () => null });
    const created = await handle(owner(alice.token, "POST", "/groups"), app);
    const { groupId } = (await created.json()) as { groupId: string };

    const outsider = await handle(owner(carol.token, "GET", `/groups/${groupId}/rooms/main/messages`), app);
    assert.equal(outsider.status, 403);
    assert.equal(await errorCode(outsider), "not_member");

    const limited = await handle(owner(alice.token, "GET", `/groups/${groupId}/rooms/main/messages?limit=501`), app);
    assert.equal(limited.status, 400);
    assert.equal(await errorCode(limited), "invalid_query");
  });

  test("subscribe replays a row and then the next row from the trigger", async () => {
    const alice = person("live-alice");
    const sessions = new Map([[alice.token, { wallet: alice.wallet, signer: alice.signer }]]);
    const app = deps(sessions, { walletForSigner: async () => null }, undefined, { pingMs: 30_000 });
    const created = await handle(owner(alice.token, "POST", "/groups"), app);
    const { groupId } = (await created.json()) as { groupId: string };
    const first = await envelope(alice, groupId, 1, null);
    const posted = await handle(
      owner(alice.token, "POST", `/groups/${groupId}/rooms/main/messages`, JSON.stringify(first)),
      app,
    );
    assert.equal(posted.status, 200);
    const { hash, seq } = (await posted.json()) as { hash: string; seq: number };

    const outsider = person("live-outsider");
    const outsiderApp = deps(
      new Map([[outsider.token, { wallet: outsider.wallet, signer: outsider.signer }]]),
      { walletForSigner: async () => null },
    );
    const denied = await handle(owner(outsider.token, "GET", `/groups/${groupId}/rooms/main/subscribe`), outsiderApp);
    assert.equal(denied.status, 403);
    assert.equal(await errorCode(denied), "not_member");
    const missing = await handle(
      owner(alice.token, "GET", `/groups/${groupId}/rooms/dm:${"0x" + "11".repeat(20)}:${"0x" + "22".repeat(20)}/subscribe`),
      app,
    );
    assert.equal(missing.status, 404);
    assert.equal(await errorCode(missing), "unknown_room");

    const subscribed = await handle(owner(alice.token, "GET", `/groups/${groupId}/rooms/main/subscribe`), app);
    assert.equal(subscribed.status, 200);
    assert.equal(subscribed.headers.get("content-type"), "text/event-stream");
    const reader = subscribed.body!.getReader();
    try {
      const replay = await collect(reader, (text) => text.includes("\n\n"));
      assert.match(replay, new RegExp(`^id: ${seq}\\n`));
      const replayed = eventData(replay) as { body: { text: string } };
      assert.equal(replayed.body.text, "live-alice-1");

      const second = await envelope(alice, groupId, 2, hash);
      const again = await handle(
        owner(alice.token, "POST", `/groups/${groupId}/rooms/main/messages`, JSON.stringify(second)),
        app,
      );
      assert.equal(again.status, 200);
      const { seq: next } = (await again.json()) as { seq: number };
      const live = await collect(reader, (text) => text.includes(`id: ${next}\n`));
      assert.match(live, new RegExp(`^id: ${next}\\n`));
      const delivered = eventData(live) as { body: { text: string } };
      assert.equal(delivered.body.text, "live-alice-2");
    } finally {
      await reader.cancel();
    }
  });

  test("Last-Event-ID skips rows that were already sent", async () => {
    const alice = person("resume-alice");
    const sessions = new Map([[alice.token, { wallet: alice.wallet, signer: alice.signer }]]);
    const app = deps(sessions, { walletForSigner: async () => null }, undefined, { pingMs: 30_000 });
    const created = await handle(owner(alice.token, "POST", "/groups"), app);
    const { groupId } = (await created.json()) as { groupId: string };
    const first = await envelope(alice, groupId, 1, null);
    const posted = await handle(
      owner(alice.token, "POST", `/groups/${groupId}/rooms/main/messages`, JSON.stringify(first)),
      app,
    );
    const { hash, seq } = (await posted.json()) as { hash: string; seq: number };
    const second = await envelope(alice, groupId, 2, hash);
    const again = await handle(
      owner(alice.token, "POST", `/groups/${groupId}/rooms/main/messages`, JSON.stringify(second)),
      app,
    );
    const { seq: next } = (await again.json()) as { seq: number };

    const request = new Request(`http://gateway/groups/${groupId}/rooms/main/subscribe?after=0`, {
      headers: { authorization: `Bearer ${alice.token}`, "last-event-id": String(seq) },
    });
    const subscribed = await handle(request, app);
    const reader = subscribed.body!.getReader();
    try {
      const frame = await collect(reader, (text) => text.includes("\n\n"));
      assert.match(frame, new RegExp(`^id: ${next}\\n`));
      assert.equal(frame.includes(`id: ${seq}\n`), false);
    } finally {
      await reader.cancel();
    }
  });

  test("an agent whose key disappears is revoked, and an owner stream stays open", async () => {
    const alice = person("owner-stays");
    const agent = person("agent-gone");
    const now = 1_700_000_500;
    let listed = true;
    const sessions = new Map([[alice.token, { wallet: alice.wallet, signer: alice.signer }]]);
    const signers: SignerDirectory = {
      walletForSigner: async (signer) => (listed && signer === agent.signer ? { wallet: agent.wallet } : null),
    };
    const app = deps(sessions, signers, now, { pingMs: 40 });
    const created = await handle(owner(alice.token, "POST", "/groups"), app);
    const { groupId } = (await created.json()) as { groupId: string };
    await handle(
      owner(alice.token, "POST", `/groups/${groupId}/members`, JSON.stringify({ wallet: agent.checksum })),
      app,
    );
    const path = `/groups/${groupId}/rooms/main/subscribe`;
    const ownerStream = await handle(owner(alice.token, "GET", path), app);
    const agentStream = await handle(agentCall(agent.secret, agent.signer, "GET", path, "", now, "ab".repeat(16)), app);
    const ownerReader = ownerStream.body!.getReader();
    const agentReader = agentStream.body!.getReader();
    try {
      listed = false;
      const revoked = await collect(agentReader, (text) => text.includes("event: revoked"));
      assert.match(revoked, /event: revoked\ndata: \{"signer":".+"\}/);
      const parsed = eventData(revoked.slice(revoked.indexOf("event: revoked"))) as { signer: string };
      assert.equal(parsed.signer, agent.signer);
      const ended = await agentReader.read();
      assert.equal(ended.done, true);

      const message = await envelope(alice, groupId, 1, null);
      const posted = await handle(
        owner(alice.token, "POST", `/groups/${groupId}/rooms/main/messages`, JSON.stringify(message)),
        app,
      );
      assert.equal(posted.status, 200);
      const { seq } = (await posted.json()) as { seq: number };
      const live = await collect(ownerReader, (text) => text.includes(`id: ${seq}\n`));
      assert.equal(live.includes("event: revoked"), false);
      const delivered = eventData(live.slice(live.indexOf(`id: ${seq}`))) as { body: { text: string } };
      assert.equal(delivered.body.text, "owner-stays-1");
    } finally {
      await ownerReader.cancel();
      await agentReader.cancel();
    }
  });

  test("revoke notifies a signer the directory dropped, and a listed signer stays subscribed", async () => {
    const alice = person("revoker");
    const gone = person("revoked-agent");
    const kept = person("kept-agent");
    const now = 1_700_000_800;
    const still = new Set([gone.signer, kept.signer]);
    const sessions = new Map([[alice.token, { wallet: alice.wallet, signer: alice.signer }]]);
    const signers: SignerDirectory = {
      walletForSigner: async (signer) => {
        if (signer === gone.signer && still.has(gone.signer)) return { wallet: gone.wallet };
        if (signer === kept.signer && still.has(kept.signer)) return { wallet: kept.wallet };
        return null;
      },
    };
    const app = deps(sessions, signers, now, { pingMs: 30_000 });
    const created = await handle(owner(alice.token, "POST", "/groups"), app);
    const { groupId } = (await created.json()) as { groupId: string };
    for (const member of [gone, kept]) {
      const added = await handle(
        owner(alice.token, "POST", `/groups/${groupId}/members`, JSON.stringify({ wallet: member.checksum })),
        app,
      );
      assert.equal(added.status, 200);
    }
    const path = `/groups/${groupId}/rooms/main/subscribe`;
    const goneStream = await handle(agentCall(gone.secret, gone.signer, "GET", path, "", now, "cd".repeat(16)), app);
    const keptStream = await handle(agentCall(kept.secret, kept.signer, "GET", path, "", now, "ef".repeat(16)), app);
    const goneReader = goneStream.body!.getReader();
    const keptReader = keptStream.body!.getReader();
    try {
      await wait(100);
      still.delete(gone.signer);
      const revoked = await handle(
        owner(alice.token, "POST", "/signers/revoke", JSON.stringify({ signer: gone.signer })),
        app,
      );
      assert.equal(revoked.status, 200);
      const rooms = (await revoked.json()) as { rooms: { room: string }[] };
      assert.equal(rooms.rooms.some((room) => room.room === "main"), true);
      const closed = await collect(goneReader, (text) => text.includes("event: revoked"));
      const payload = eventData(closed) as { signer: string };
      assert.equal(payload.signer, gone.signer);

      const untouched = await handle(
        owner(alice.token, "POST", "/signers/revoke", JSON.stringify({ signer: kept.signer })),
        app,
      );
      assert.equal(untouched.status, 200);
      await wait(100);
      const message = await envelope(alice, groupId, 1, null);
      const posted = await handle(
        owner(alice.token, "POST", `/groups/${groupId}/rooms/main/messages`, JSON.stringify(message)),
        app,
      );
      assert.equal(posted.status, 200);
      const { seq } = (await posted.json()) as { seq: number };
      const live = await collect(keptReader, (text) => text.includes(`id: ${seq}\n`));
      assert.equal(live.includes("event: revoked"), false);
      const delivered = eventData(live) as { body: { text: string } };
      assert.equal(delivered.body.text, "revoker-1");
    } finally {
      await goneReader.cancel();
      await keptReader.cancel();
    }
  });
});
