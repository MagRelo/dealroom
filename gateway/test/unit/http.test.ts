import assert from "node:assert/strict";
import { createHash } from "node:crypto";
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
  envelopeSigValid,
  kernelWalletAddress,
  signAgentRequest,
  wrapKernelSignature,
} from "@dealroom/protocol";
import { gatewaySigner, type GatewaySigner } from "../../src/gateway-signer";
import { handle, type HttpDeps } from "../../src/http";
import { settleReceipts } from "../../src/receipt";
import { type SignerDirectory } from "../../src/auth";
import { Deliverer, type Poster } from "../../src/deliver";
import { type QuorumSource } from "../../src/quorum";
import { SubmissionRejected, type AuthorizationSource, type PaymentReceipt, type TransferPreparer, type UserOpSigner, type UserOpSubmitter } from "../../src/strict-send";
import { type StoredUserOp } from "../../src/user-op";
import { ticketDigest, ticketHash, type TicketFields } from "../../src/spitshake-fold";
import { loadSchema } from "../../src/schema";
import { NotifyHub } from "../../src/subscribe";

const schema = loadSchema().sql;

let db: PGlite;
let hub: NotifyHub;
let deliverer: Deliverer;
const delivered: { url: string; body: string }[] = [];
let poster: Poster = async (url, body) => {
  delivered.push({ url, body });
};
let deliveryLookup: SignerDirectory["walletForSigner"] = async () => null;

before(async () => {
  db = new PGlite();
  await db.exec(schema);
  hub = new NotifyHub(db);
  await hub.start();
  deliverer = new Deliverer(
    db,
    db,
    { walletForSigner: (signer) => deliveryLookup(signer) },
    (url, body, signal) => poster(url, body, signal),
    { timeoutMs: 80, now: () => new Date("2026-12-03T14:00:00.000Z") },
  );
  await deliverer.start();
});

after(async () => {
  await deliverer.stop();
  await hub.stop();
  await db.close();
});

function person(token: string) {
  const secret = p256.utils.randomPrivateKey();
  const signer = toHex(p256.getPublicKey(secret, false));
  const account = privateKeyToAccount(generatePrivateKey());
  const wallet = kernelWalletAddress(account.address);
  return { token, secret, signer, account, wallet: wallet.toLowerCase() as Hex, checksum: wallet };
}

async function envelope(
  who: ReturnType<typeof person>,
  groupId: string,
  signerSeq: number,
  prevSelf: string | null,
  message: Record<string, unknown> = { kind: "chat", text: `${who.token}-${signerSeq}` },
  room = "main",
) {
  const body: Record<string, unknown> = {
    v: 1,
    groupId,
    room,
    wallet: who.wallet,
    signer: who.signer,
    signerSeq,
    prevSelf,
    seen: prevSelf === null ? [] : [prevSelf],
    ts: "2026-12-03T14:00:00.000Z",
    body: message,
  };
  const hash = envelopeHash(body);
  body.sig = toHex(p256.sign(hexToBytes(hash), who.secret, { prehash: false }).toBytes("compact"));
  return body;
}

function deps(
  sessions: Map<string, { wallet: string; signer: string }>,
  signers: SignerDirectory,
  now?: number,
  options?: {
    pingMs?: number;
    quorums?: QuorumSource;
    preparer?: TransferPreparer;
    authorization?: AuthorizationSource;
    userOpSigner?: UserOpSigner;
    submitter?: UserOpSubmitter;
    gateway?: GatewaySigner;
  },
): HttpDeps {
  return {
    sql: db,
    sessions: { verify: async (token) => sessions.get(token) ?? null },
    signers: {
      knownSigner: signers.knownSigner
        ? (signer) => signers.knownSigner!(signer)
        : async (signer) => (await signers.walletForSigner(signer)) !== null,
      walletForSigner: (signer) => signers.walletForSigner(signer),
      ...(signers.forgetSigner === undefined ? {} : { forgetSigner: (signer) => signers.forgetSigner!(signer) }),
    },
    addressLookup: async () => ["203.0.113.10"],
    hub,
    ...(now === undefined ? {} : { now: () => now }),
    ...(options?.pingMs === undefined ? {} : { pingMs: options.pingMs }),
    ...(options?.quorums === undefined ? {} : { quorums: options.quorums }),
    ...(options?.preparer === undefined ? {} : { preparer: options.preparer }),
    ...(options?.authorization === undefined ? {} : { authorization: options.authorization }),
    ...(options?.userOpSigner === undefined ? {} : { userOpSigner: options.userOpSigner }),
    ...(options?.submitter === undefined ? {} : { submitter: options.submitter }),
    ...(options?.gateway === undefined ? {} : { gateway: options.gateway }),
  };
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function until(ready: () => boolean, ms = 2_000): Promise<void> {
  const deadline = Date.now() + ms;
  while (!ready()) {
    if (Date.now() > deadline) throw new Error(`timed out after ${delivered.length} deliveries`);
    await wait(15);
  }
}

function webhook(url: string): {
  event: string;
  groupId: string;
  room: string;
  seq: number;
  hash: string;
  envelope: { body: { text: string } };
  deliveredAt: string;
}[] {
  return delivered
    .filter((item) => item.url === url)
    .map(
      (item) =>
        JSON.parse(item.body) as {
          event: string;
          groupId: string;
          room: string;
          seq: number;
          hash: string;
          envelope: { body: { text: string } };
          deliveredAt: string;
        },
    );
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
      const { rooms } = (await listed.json()) as {
        rooms: { room: string; head: null; adminWallet: string }[];
      };
      assert.ok(rooms.some((room) => room.room === "main" && room.head === null));
      assert.equal(rooms.some((room) => room.room.startsWith("dm:")), false);
      assert.ok(rooms.length > 0 && rooms.every((room) => room.adminWallet === alice.wallet));
      if (token === bob.token) {
        assert.ok(rooms.every((room) => room.adminWallet !== bob.wallet));
      }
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

  test("a direct room is listed only after a message", async () => {
    const alice = person("alice-dm");
    const bob = person("bob-dm");
    const sessions = new Map([
      [alice.token, { wallet: alice.wallet, signer: alice.signer }],
      [bob.token, { wallet: bob.wallet, signer: bob.signer }],
    ]);
    const app = deps(sessions, { walletForSigner: async () => null });
    const created = await handle(owner(alice.token, "POST", "/groups"), app);
    const { groupId } = (await created.json()) as { groupId: string };
    await handle(
      owner(alice.token, "POST", `/groups/${groupId}/members`, JSON.stringify({ wallet: bob.checksum })),
      app,
    );
    const [left, right] = [alice.wallet, bob.wallet].sort();
    const room = `dm:${left}:${right}`;

    const before = await handle(owner(alice.token, "GET", "/rooms"), app);
    const empty = (await before.json()) as { rooms: { room: string }[] };
    assert.equal(empty.rooms.some((entry) => entry.room === room), false);

    const posted = await handle(
      owner(alice.token, "POST", `/groups/${groupId}/rooms/${room}/messages`, JSON.stringify(await envelope(alice, groupId, 1, null, { kind: "chat", text: "hi" }, room))),
      app,
    );
    assert.equal(posted.status, 200);

    const after = await handle(owner(bob.token, "GET", "/rooms"), app);
    const listed = (await after.json()) as { rooms: { room: string; kind: string; head: { seq: number } | null }[] };
    const direct = listed.rooms.find((entry) => entry.room === room);
    assert.equal(direct?.kind, "direct");
    assert.ok(direct?.head);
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
      assert.deepEqual(await revoked.json(), { revoked: true, signer: gone.signer });
      const closed = await collect(goneReader, (text) => text.includes("event: revoked"));
      const payload = eventData(closed) as { signer: string };
      assert.equal(payload.signer, gone.signer);

      const untouched = await handle(
        owner(alice.token, "POST", "/signers/revoke", JSON.stringify({ signer: kept.signer })),
        app,
      );
      assert.equal(untouched.status, 409);
      assert.deepEqual(await untouched.json(), {
        revoked: false,
        signer: kept.signer,
        error: { code: "still_listed", message: "signer is still listed in Privy" },
      });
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
      const body = eventData(live) as { body: { text: string } };
      assert.equal(body.body.text, "revoker-1");
    } finally {
      await goneReader.cancel();
      await keptReader.cancel();
    }
  });

  test("a failed signer lookup is unavailable, and a rejected session stays unauthorized", async () => {
    const agent = person("lookup-down");
    const now = 1_700_000_900;
    const down = deps(
      new Map(),
      {
        knownSigner: async () => true,
        walletForSigner: async () => {
          throw Object.assign(new Error("privy down"), { status: 500 });
        },
      },
      now,
    );
    const failed = await handle(agentCall(agent.secret, agent.signer, "GET", "/rooms", "", now, "a1".repeat(16)), down);
    assert.equal(failed.status, 503);
    assert.equal(await errorCode(failed), "unavailable");

    const network = deps(
      new Map(),
      {
        knownSigner: async () => true,
        walletForSigner: async () => {
          throw new Error("network");
        },
      },
      now,
    );
    const dropped = await handle(agentCall(agent.secret, agent.signer, "GET", "/rooms", "", now, "a2".repeat(16)), network);
    assert.equal(dropped.status, 503);
    assert.equal(await errorCode(dropped), "unavailable");

    const ownerApp = deps(new Map(), { walletForSigner: async () => null });
    ownerApp.sessions = { verify: async () => Promise.reject(new Error("network")) };
    const session = await handle(owner("owner-outage", "GET", "/rooms"), ownerApp);
    assert.equal(session.status, 503);
    assert.equal(await errorCode(session), "unavailable");

    const rejected = await handle(owner("missing", "GET", "/rooms"), deps(new Map(), { walletForSigner: async () => null }));
    assert.equal(rejected.status, 401);
    assert.equal(await errorCode(rejected), "unauthorized");
  });

  test("revoke does not close streams when the signer lookup fails", async () => {
    const alice = person("revoke-outage-owner");
    const agent = person("revoke-outage-agent");
    const now = 1_700_000_960;
    let down = false;
    const sessions = new Map([[alice.token, { wallet: alice.wallet, signer: alice.signer }]]);
    const signers: SignerDirectory = {
      knownSigner: async (signer) => signer === agent.signer,
      walletForSigner: async (signer) => {
        if (down) throw Object.assign(new Error("privy down"), { status: 500 });
        if (signer === agent.signer) return { wallet: agent.wallet };
        return null;
      },
    };
    const app = deps(sessions, signers, now, { pingMs: 30_000 });
    const created = await handle(owner(alice.token, "POST", "/groups"), app);
    const { groupId } = (await created.json()) as { groupId: string };
    const added = await handle(
      owner(alice.token, "POST", `/groups/${groupId}/members`, JSON.stringify({ wallet: agent.checksum })),
      app,
    );
    assert.equal(added.status, 200);
    const path = `/groups/${groupId}/rooms/main/subscribe`;
    const stream = await handle(agentCall(agent.secret, agent.signer, "GET", path, "", now, "b1".repeat(16)), app);
    assert.equal(stream.status, 200);
    const reader = stream.body!.getReader();
    try {
      await wait(50);
      down = true;
      const revoked = await handle(
        owner(alice.token, "POST", "/signers/revoke", JSON.stringify({ signer: agent.signer })),
        app,
      );
      assert.equal(revoked.status, 503);
      assert.equal(await errorCode(revoked), "unavailable");
      await assert.rejects(
        () => collect(reader, () => false, 200),
        (error: Error) => {
          assert.match(error.message, /timed out/);
          assert.equal(error.message.includes("event: revoked"), false);
          return true;
        },
      );
    } finally {
      down = false;
      await reader.cancel();
    }
  });

  test("an agent stream stays open when the signer lookup fails", async () => {
    const alice = person("stream-outage-owner");
    const agent = person("stream-outage-agent");
    const now = 1_700_000_980;
    let lookups = 0;
    const sessions = new Map([[alice.token, { wallet: alice.wallet, signer: alice.signer }]]);
    const signers: SignerDirectory = {
      knownSigner: async (signer) => signer === agent.signer,
      walletForSigner: async (signer) => {
        if (signer !== agent.signer) return null;
        lookups += 1;
        if (lookups > 1 && lookups < 4) throw Object.assign(new Error("privy down"), { status: 500 });
        return { wallet: agent.wallet };
      },
    };
    const app = deps(sessions, signers, now, { pingMs: 40 });
    const created = await handle(owner(alice.token, "POST", "/groups"), app);
    const { groupId } = (await created.json()) as { groupId: string };
    await handle(
      owner(alice.token, "POST", `/groups/${groupId}/members`, JSON.stringify({ wallet: agent.checksum })),
      app,
    );
    const path = `/groups/${groupId}/rooms/main/subscribe`;
    const stream = await handle(agentCall(agent.secret, agent.signer, "GET", path, "", now, "b2".repeat(16)), app);
    assert.equal(stream.status, 200);
    const reader = stream.body!.getReader();
    try {
      const ping = await collect(reader, (text) => text.includes(": ping"));
      assert.equal(ping.includes("event: revoked"), false);
      const message = await envelope(alice, groupId, 1, null, { kind: "chat", text: "still-open" });
      const posted = await handle(
        owner(alice.token, "POST", `/groups/${groupId}/rooms/main/messages`, JSON.stringify(message)),
        app,
      );
      assert.equal(posted.status, 200);
      const { seq } = (await posted.json()) as { seq: number };
      const live = await collect(reader, (text) => text.includes(`id: ${seq}\n`));
      assert.equal(live.includes("event: revoked"), false);
      const body = eventData(live) as { body: { text: string } };
      assert.equal(body.body.text, "still-open");
    } finally {
      await reader.cancel();
    }
  });

  test("an owner connects one endpoint, and a taken key does not create a quorum", async () => {
    const alice = person("connect-alice");
    const bob = person("connect-bob");
    const agent = person("connect-agent");
    const now = 1_700_001_000;
    const calls: string[] = [];
    const quorums: QuorumSource = {
      async createKeyQuorum(publicKey) {
        calls.push(publicKey);
        return { quorumId: `kq-${calls.length}` };
      },
    };
    const sessions = new Map([
      [alice.token, { wallet: alice.wallet, signer: alice.signer }],
      [bob.token, { wallet: bob.wallet, signer: bob.signer }],
    ]);
    const signers: SignerDirectory = {
      walletForSigner: async (signer) => (signer === agent.signer ? { wallet: agent.wallet } : null),
    };
    const app = deps(sessions, signers, now, { quorums });
    const url = "https://agent.example/alice-hook";
    const body = JSON.stringify({ agentPublicKey: agent.signer, endpointUrl: url });

    const empty = await handle(owner(alice.token, "GET", "/members/me/agent"), app);
    assert.equal(empty.status, 200);
    assert.equal(await empty.json(), null);

    const denied = await handle(
      agentCall(agent.secret, agent.signer, "POST", "/members/me/agent", body, now, "11".repeat(16)),
      app,
    );
    assert.equal(denied.status, 403);
    assert.equal(await errorCode(denied), "forbidden");
    assert.equal(calls.length, 0);

    const connected = await handle(owner(alice.token, "POST", "/members/me/agent", body), app);
    assert.equal(connected.status, 200);
    assert.deepEqual(await connected.json(), {
      quorumId: "kq-1",
      agentPublicKey: agent.signer,
      endpointUrl: url,
    });

    const again = await handle(
      owner(
        alice.token,
        "POST",
        "/members/me/agent",
        JSON.stringify({ agentPublicKey: alice.signer, endpointUrl: "https://agent.example/other" }),
      ),
      app,
    );
    assert.equal(again.status, 409);
    assert.equal(await errorCode(again), "conflict");

    const clash = await handle(owner(bob.token, "POST", "/members/me/agent", body), app);
    assert.equal(clash.status, 409);
    assert.equal(await errorCode(clash), "conflict");
    assert.equal(calls.length, 1);

    const read = await handle(owner(alice.token, "GET", "/members/me/agent"), app);
    assert.deepEqual(await read.json(), {
      quorumId: "kq-1",
      agentPublicKey: agent.signer,
      endpointUrl: url,
    });
  });

  test("a posted envelope is delivered, then the next one, in seq order", async () => {
    const alice = person("deliver-alice");
    const agent = person("deliver-agent");
    const url = "https://agent.example/deliver";
    const sessions = new Map([[alice.token, { wallet: alice.wallet, signer: alice.signer }]]);
    const app = deps(sessions, { walletForSigner: async () => null }, undefined, {
      quorums: { createKeyQuorum: async () => ({ quorumId: "kq-deliver" }) },
      pingMs: 30_000,
    });
    deliveryLookup = async (signer) => (signer === agent.signer ? { wallet: alice.wallet } : null);
    try {
      const created = await handle(owner(alice.token, "POST", "/groups"), app);
      const { groupId } = (await created.json()) as { groupId: string };
      const connected = await handle(
        owner(alice.token, "POST", "/members/me/agent", JSON.stringify({ agentPublicKey: agent.signer, endpointUrl: url })),
        app,
      );
      assert.equal(connected.status, 200);

      const first = await envelope(alice, groupId, 1, null);
      const posted = await handle(
        owner(alice.token, "POST", `/groups/${groupId}/rooms/main/messages`, JSON.stringify(first)),
        app,
      );
      const { seq, hash } = (await posted.json()) as { seq: number; hash: string };
      await until(() => webhook(url).length === 1);
      const [one] = webhook(url);
      assert.equal(one?.event, "envelope");
      assert.equal(one?.groupId, groupId);
      assert.equal(one?.room, "main");
      assert.equal(one?.seq, seq);
      assert.equal(one?.hash, hash);
      assert.equal(one?.envelope.body.text, "deliver-alice-1");
      assert.equal(one?.deliveredAt, "2026-12-03T14:00:00.000Z");

      const second = await envelope(alice, groupId, 2, hash);
      const again = await handle(
        owner(alice.token, "POST", `/groups/${groupId}/rooms/main/messages`, JSON.stringify(second)),
        app,
      );
      const { seq: next } = (await again.json()) as { seq: number };
      await until(() => webhook(url).length === 2);
      const both = webhook(url);
      assert.deepEqual(
        both.map((item) => item.seq),
        [seq, next],
      );
      assert.equal(both[1]?.envelope.body.text, "deliver-alice-2");
    } finally {
      deliveryLookup = async () => null;
    }
  });

  test("a hanging endpoint does not block the append, and the next message is still delivered", async () => {
    const alice = person("hang-alice");
    const agent = person("hang-agent");
    const url = "https://agent.example/hang";
    const sessions = new Map([[alice.token, { wallet: alice.wallet, signer: alice.signer }]]);
    const app = deps(sessions, { walletForSigner: async () => null }, undefined, {
      quorums: { createKeyQuorum: async () => ({ quorumId: "kq-hang" }) },
      pingMs: 30_000,
    });
    deliveryLookup = async (signer) => (signer === agent.signer ? { wallet: alice.wallet } : null);
    let phase = "idle";
    const record: Poster = async (target, body) => {
      delivered.push({ url: target, body });
    };
    poster = (_target, _body, signal) =>
      new Promise((_resolve, reject) => {
        phase = "hung";
        signal.addEventListener("abort", () => {
          phase = "aborted";
          reject(signal.reason ?? new Error("aborted"));
        });
      });
    try {
      const created = await handle(owner(alice.token, "POST", "/groups"), app);
      const { groupId } = (await created.json()) as { groupId: string };
      await handle(
        owner(alice.token, "POST", "/members/me/agent", JSON.stringify({ agentPublicKey: agent.signer, endpointUrl: url })),
        app,
      );
      const first = await envelope(alice, groupId, 1, null);
      const posted = await handle(
        owner(alice.token, "POST", `/groups/${groupId}/rooms/main/messages`, JSON.stringify(first)),
        app,
      );
      assert.equal(posted.status, 200);
      assert.equal(phase, "idle");
      const { hash } = (await posted.json()) as { hash: string };
      await until(() => phase === "aborted");

      poster = record;
      const second = await envelope(alice, groupId, 2, hash);
      const again = await handle(
        owner(alice.token, "POST", `/groups/${groupId}/rooms/main/messages`, JSON.stringify(second)),
        app,
      );
      assert.equal(again.status, 200);
      await until(() => webhook(url).some((item) => item.envelope.body.text === "hang-alice-2"));
      assert.equal(webhook(url).some((item) => item.envelope.body.text === "hang-alice-1"), false);
    } finally {
      poster = record;
      deliveryLookup = async () => null;
    }
  });

  test("revoke stops a dropped signer, and delete stops delivery", async () => {
    const alice = person("drop-alice");
    const bob = person("drop-bob");
    const aliceAgent = person("drop-alice-agent");
    const bobAgent = person("drop-bob-agent");
    const now = 1_700_001_200;
    const aliceUrl = "https://agent.example/drop-alice";
    const bobUrl = "https://agent.example/drop-bob";
    const listed = new Set([aliceAgent.signer, bobAgent.signer]);
    deliveryLookup = async (signer) => {
      if (signer === aliceAgent.signer && listed.has(aliceAgent.signer)) return { wallet: alice.wallet };
      if (signer === bobAgent.signer && listed.has(bobAgent.signer)) return { wallet: bob.wallet };
      return null;
    };
    const sessions = new Map([
      [alice.token, { wallet: alice.wallet, signer: alice.signer }],
      [bob.token, { wallet: bob.wallet, signer: bob.signer }],
    ]);
    const app = deps(sessions, { walletForSigner: (signer) => deliveryLookup(signer) }, now, {
      quorums: { createKeyQuorum: async () => ({ quorumId: "kq-drop" }) },
      pingMs: 30_000,
    });
    try {
      const created = await handle(owner(alice.token, "POST", "/groups"), app);
      const { groupId } = (await created.json()) as { groupId: string };
      const added = await handle(
        owner(alice.token, "POST", `/groups/${groupId}/members`, JSON.stringify({ wallet: bob.checksum })),
        app,
      );
      assert.equal(added.status, 200);
      assert.equal(
        (
          await handle(
            owner(
              alice.token,
              "POST",
              "/members/me/agent",
              JSON.stringify({ agentPublicKey: aliceAgent.signer, endpointUrl: aliceUrl }),
            ),
            app,
          )
        ).status,
        200,
      );
      assert.equal(
        (
          await handle(
            owner(
              bob.token,
              "POST",
              "/members/me/agent",
              JSON.stringify({ agentPublicKey: bobAgent.signer, endpointUrl: bobUrl }),
            ),
            app,
          )
        ).status,
        200,
      );

      const first = await envelope(alice, groupId, 1, null);
      const posted = await handle(
        owner(alice.token, "POST", `/groups/${groupId}/rooms/main/messages`, JSON.stringify(first)),
        app,
      );
      const { hash } = (await posted.json()) as { hash: string };
      await until(() => webhook(aliceUrl).length === 1 && webhook(bobUrl).length === 1);

      listed.delete(bobAgent.signer);
      const revoked = await handle(
        owner(alice.token, "POST", "/signers/revoke", JSON.stringify({ signer: bobAgent.signer })),
        app,
      );
      assert.equal(revoked.status, 200);
      assert.deepEqual(await revoked.json(), { revoked: true, signer: bobAgent.signer });

      const second = await envelope(alice, groupId, 2, hash);
      const again = await handle(
        owner(alice.token, "POST", `/groups/${groupId}/rooms/main/messages`, JSON.stringify(second)),
        app,
      );
      const { hash: nextHash } = (await again.json()) as { hash: string };
      await until(() => webhook(aliceUrl).length === 2);
      await wait(200);
      assert.equal(webhook(bobUrl).length, 1);

      // The client removes Alice's signer from the Privy quorum first;
      // only then can the gateway honestly report the disconnect.
      listed.delete(aliceAgent.signer);
      const removed = await handle(owner(alice.token, "DELETE", "/members/me/agent"), app);
      assert.equal(removed.status, 200);
      assert.deepEqual(await removed.json(), { revoked: true });
      const gone = await handle(owner(alice.token, "GET", "/members/me/agent"), app);
      assert.equal(await gone.json(), null);

      const third = await envelope(alice, groupId, 3, nextHash);
      const last = await handle(
        owner(alice.token, "POST", `/groups/${groupId}/rooms/main/messages`, JSON.stringify(third)),
        app,
      );
      assert.equal(last.status, 200);
      await wait(300);
      assert.equal(webhook(aliceUrl).length, 2);
      assert.equal(webhook(bobUrl).length, 1);
    } finally {
      deliveryLookup = async () => null;
    }
  });

  test("disconnect then call is unauthorized, and disconnect while listed is an honest 409", async () => {
    const alice = person("disconnect-alice");
    const agent = person("disconnect-agent");
    const now = 1_700_001_300;
    const url = "https://agent.example/disconnect";
    const listed = new Set<string>([agent.signer]);
    const sessions = new Map([[alice.token, { wallet: alice.wallet, signer: alice.signer }]]);
    const signers: SignerDirectory = {
      walletForSigner: async (signer) => (listed.has(signer) ? { wallet: agent.wallet } : null),
    };
    const app = deps(sessions, signers, now, {
      quorums: { createKeyQuorum: async () => ({ quorumId: "kq-disconnect" }) },
      pingMs: 30_000,
    });
    const connected = await handle(
      owner(alice.token, "POST", "/members/me/agent", JSON.stringify({ agentPublicKey: agent.signer, endpointUrl: url })),
      app,
    );
    assert.equal(connected.status, 200);

    const before = await handle(agentCall(agent.secret, agent.signer, "GET", "/rooms", "", now, "d1".repeat(16)), app);
    assert.equal(before.status, 200);

    // Privy still lists the key: the gateway must not claim a disconnect.
    const refused = await handle(owner(alice.token, "DELETE", "/members/me/agent"), app);
    assert.equal(refused.status, 409);
    assert.deepEqual(await refused.json(), {
      revoked: false,
      error: { code: "still_listed", message: "agent is still listed in Privy" },
    });
    const kept = await handle(owner(alice.token, "GET", "/members/me/agent"), app);
    assert.deepEqual(await kept.json(), {
      quorumId: "kq-disconnect",
      agentPublicKey: agent.signer,
      endpointUrl: url,
    });

    // The client removes the signer from the Privy quorum first.
    listed.delete(agent.signer);
    const removed = await handle(owner(alice.token, "DELETE", "/members/me/agent"), app);
    assert.equal(removed.status, 200);
    assert.deepEqual(await removed.json(), { revoked: true });
    const rows = await db.query(`select wallet from dr_endpoints where wallet = $1`, [alice.wallet]);
    assert.equal(rows.rows.length, 0);

    const after = await handle(agentCall(agent.secret, agent.signer, "GET", "/rooms", "", now, "d2".repeat(16)), app);
    assert.equal(after.status, 401);
    assert.equal(await errorCode(after), "unauthorized");

    // Disconnecting again, with nothing connected, is still a clean 200.
    const again = await handle(owner(alice.token, "DELETE", "/members/me/agent"), app);
    assert.equal(again.status, 200);
    assert.deepEqual(await again.json(), { revoked: true });
  });

  test("an accepted ticket returns the authorization payload, and a second call does not prepare another", async () => {
    const alice = person("send-alice");
    const bob = person("send-bob");
    const agent = person("send-agent");
    const now = 1_700_000_000;
    const calls: { from: string; to: string; amount: string }[] = [];
    const userOp = sampleUserOp(alice.wallet);
    const preparer: TransferPreparer = {
      async prepare(input) {
        calls.push(input);
        return { userOpHash: `0x${"cd".repeat(32)}`, userOp };
      },
    };
    const sessions = new Map([
      [alice.token, { wallet: alice.wallet, signer: alice.signer }],
      [bob.token, { wallet: bob.wallet, signer: bob.signer }],
    ]);
    const signers: SignerDirectory = {
      walletForSigner: async (signer) => (signer === agent.signer ? { wallet: alice.wallet } : null),
    };
    const app = deps(sessions, signers, now, { preparer, authorization: quotedAuthorization(), pingMs: 30_000 });
    const { groupId, hash: ticket } = await acceptedTicket(app, alice, bob, "2027-01-01T00:00:00.000Z");

    const requested = await handle(
      agentCall(agent.secret, agent.signer, "POST", `/groups/${groupId}/rooms/main/strict-send`, JSON.stringify({ ticketHash: `0x${ticket}` }), now, "12".repeat(16)),
      app,
    );
    assert.equal(requested.status, 200);
    const body = (await requested.json()) as {
      intentId: string;
      userOpHash: string;
      userOp: StoredUserOp;
      authorizationPayload: string;
    };
    assert.match(body.intentId, /^snd_[0-9a-f]{16}$/);
    assert.equal(body.userOpHash, `0x${"cd".repeat(32)}`);
    assert.equal(body.userOp.sender, alice.wallet);
    assert.equal(
      Buffer.from(body.authorizationPayload, "base64").toString("utf8"),
      `${body.userOpHash}:${(now + 300) * 1000}`,
    );
    assert.deepEqual(calls, [{ from: alice.wallet, to: bob.wallet, amount: "1000000" }]);

    const again = await handle(
      agentCall(agent.secret, agent.signer, "POST", `/groups/${groupId}/rooms/main/strict-send`, JSON.stringify({ ticketHash: ticket }), now, "13".repeat(16)),
      app,
    );
    assert.equal(again.status, 409);
    assert.equal(await errorCode(again), "intent_pending");
    assert.equal(calls.length, 1);
  });

  test("a strict send is refused without an intent when the ticket cannot be paid", async () => {
    const alice = person("refuse-alice");
    const bob = person("refuse-bob");
    const carol = person("refuse-carol");
    const outsider = person("refuse-out");
    const now = 1_700_000_000;
    let prepared = 0;
    const preparer: TransferPreparer = {
      async prepare() {
        prepared += 1;
        return { userOpHash: `0x${"cd".repeat(32)}` };
      },
    };
    const sessions = new Map(
      [alice, bob, carol, outsider].map((who) => [who.token, { wallet: who.wallet, signer: who.signer }]),
    );
    const app = deps(sessions, { walletForSigner: async () => null }, now, { preparer, pingMs: 30_000 });
    const created = await handle(owner(alice.token, "POST", "/groups"), app);
    const { groupId } = (await created.json()) as { groupId: string };
    for (const member of [bob, carol]) {
      const added = await handle(
        owner(alice.token, "POST", `/groups/${groupId}/members`, JSON.stringify({ wallet: member.checksum })),
        app,
      );
      assert.equal(added.status, 200);
    }
    const path = `/groups/${groupId}/rooms/main/strict-send`;

    const missing = await handle(owner(alice.token, "POST", path, JSON.stringify({ ticketHash: `0x${"ab".repeat(32)}` })), app);
    assert.equal(missing.status, 404);
    assert.equal(await errorCode(missing), "ticket_not_found");

    const open = await postTicket(app, alice, groupId, 1, null, "2027-01-01T00:00:00.000Z");
    const unsigned = await handle(owner(alice.token, "POST", path, JSON.stringify({ ticketHash: `0x${open.hash}` })), app);
    assert.equal(unsigned.status, 400);
    assert.equal(await errorCode(unsigned), "ticket_not_signed");

    const lapsed = await postTicket(app, alice, groupId, 2, open.prev, "2020-01-01T00:00:00.000Z");
    const expired = await handle(owner(alice.token, "POST", path, JSON.stringify({ ticketHash: `0x${lapsed.hash}` })), app);
    assert.equal(expired.status, 409);
    const expiredBody = (await expired.json()) as { error: { code: string; state: string } };
    assert.equal(expiredBody.error.code, "ticket_not_accepted");
    assert.equal(expiredBody.error.state, "Expired");

    const paid = await acceptedTicket(app, alice, bob, "2027-06-01T00:00:00.000Z", groupId, 3, lapsed.prev);
    const paidPost = await handle(
      owner(
        alice.token,
        "POST",
        `/groups/${groupId}/rooms/main/messages`,
        JSON.stringify(
          await envelope(alice, groupId, 4, paid.prev, {
            kind: "spitshake",
            ticketHash: `0x${paid.hash}`,
            action: "paid",
            txHash: `0x${"ab".repeat(32)}`,
            amount: "1000000",
            to: bob.wallet,
          }),
        ),
      ),
      app,
    );
    assert.equal(paidPost.status, 200, await paidPost.clone().text());
    const stillOpen = await handle(owner(alice.token, "POST", path, JSON.stringify({ ticketHash: `0x${paid.hash}` })), app);
    assert.equal(stillOpen.status, 503, await stillOpen.clone().text());
    assert.equal(await errorCode(stillOpen), "not_configured");

    const live = await acceptedTicket(app, alice, bob, "2027-12-01T00:00:00.000Z");
    const joined = await handle(
      owner(alice.token, "POST", `/groups/${live.groupId}/members`, JSON.stringify({ wallet: carol.checksum })),
      app,
    );
    assert.equal(joined.status, 200);
    const livePath = `/groups/${live.groupId}/rooms/main/strict-send`;
    const stranger = await handle(owner(carol.token, "POST", livePath, JSON.stringify({ ticketHash: `0x${live.hash}` })), app);
    assert.equal(stranger.status, 403);
    assert.equal(await errorCode(stranger), "not_a_party");

    const denied = await handle(owner(outsider.token, "POST", livePath, JSON.stringify({ ticketHash: `0x${live.hash}` })), app);
    assert.equal(denied.status, 403);
    assert.equal(await errorCode(denied), "not_member");
    assert.equal(prepared, 0);
    const rows = await db.query<{ n: number | string }>(
      `select count(*)::int as n from dr_send_intents where group_id = $1`,
      [groupId],
    );
    assert.equal(Number(rows.rows[0]?.n), 0);
  });

  test("confirm submits the user op and a repeat does not submit again", async () => {
    const alice = person("confirm-alice");
    const bob = person("confirm-bob");
    const agent = person("confirm-agent");
    const now = 1_700_002_000;
    const submitted: string[] = [];
    const prepares = { n: 0 };
    const submitter: UserOpSubmitter = {
      async submit(input) {
        submitted.push(input.userOpHash);
        return { userOpHash: input.userOpHash, txHash: `0x${"ab".repeat(32)}` };
      },
    };
    const opened = await openIntent(alice, bob, agent, now, "30", { submitter, prepares });
    const authorizationSignature = authorize(agent.secret, opened.authorizationPayload);
    const path = `/groups/${opened.groupId}/rooms/main/strict-send/${opened.intentId}/confirm`;
    const confirmed = await handle(
      agentCall(agent.secret, agent.signer, "POST", path, JSON.stringify({ authorizationSignature }), now, "31".repeat(16)),
      opened.app,
    );
    assert.equal(confirmed.status, 200);
    const body = (await confirmed.json()) as { userOpHash: string; txHash?: string };
    assert.equal(body.userOpHash, `0x${"ce".repeat(32)}`);
    assert.equal(body.txHash, `0x${"ab".repeat(32)}`);
    assert.deepEqual(submitted, [`0x${"ce".repeat(32)}`]);
    assert.equal(await intentStatus(opened.intentId), "submitted");
    const echoes = await db.query(
      `select 1 from dr_messages where group_id = $1 and envelope->'body'->>'kind' = 'strict-send'`,
      [opened.groupId],
    );
    assert.equal(echoes.rows.length, 0);

    const again = await handle(
      agentCall(agent.secret, agent.signer, "POST", path, JSON.stringify({ authorizationSignature }), now, "32".repeat(16)),
      opened.app,
    );
    assert.equal(again.status, 200);
    assert.equal(((await again.json()) as { userOpHash: string }).userOpHash, body.userOpHash);
    assert.equal(submitted.length, 1);

    const second = await handle(
      agentCall(
        agent.secret,
        agent.signer,
        "POST",
        `/groups/${opened.groupId}/rooms/main/strict-send`,
        JSON.stringify({ ticketHash: `0x${opened.ticket}` }),
        now,
        "3b".repeat(16),
      ),
      opened.app,
    );
    assert.equal(second.status, 409);
    const refusal = (await second.json()) as { error: { code: string; state?: string } };
    assert.equal(refusal.error.code, "ticket_not_accepted");
    assert.equal(refusal.error.state, "Paid");
    assert.equal(prepares.n, 1);
    const receipts = await db.query(
      `select 1 from dr_messages where group_id = $1 and envelope->'body'->>'kind' = 'send-receipt'`,
      [opened.groupId],
    );
    assert.equal(receipts.rows.length, 0);
  });

  test("a receipt is posted only after the transfer succeeds", async () => {
    const alice = person("receipt-alice");
    const bob = person("receipt-bob");
    const agent = person("receipt-agent");
    const now = 1_700_002_050;
    const gateway = gatewaySigner(toHex(p256.utils.randomPrivateKey()));
    let payment: PaymentReceipt = { outcome: "pending" };
    const opened = await openIntent(alice, bob, agent, now, "3c", {
      submitter: {
        async submit(input) {
          return { userOpHash: input.userOpHash };
        },
        async payment() {
          return payment;
        },
      },
    });
    const confirmed = await handle(
      agentCall(
        agent.secret,
        agent.signer,
        "POST",
        `/groups/${opened.groupId}/rooms/main/strict-send/${opened.intentId}/confirm`,
        JSON.stringify({ authorizationSignature: authorize(agent.secret, opened.authorizationPayload) }),
        now,
        "3d".padEnd(32, "a"),
      ),
      opened.app,
    );
    assert.equal(confirmed.status, 200, await confirmed.clone().text());
    assert.equal(((await confirmed.json()) as { userOpHash: string }).userOpHash, `0x${"ce".repeat(32)}`);
    assert.equal(await receiptCount(opened.groupId), 0);
    await settleReceipts(db, {
      payment: async () => {
        throw new Error("bundler down");
      },
      gateway,
      now: new Date(now * 1000),
    });
    assert.equal(await intentStatus(opened.intentId), "submitted");
    assert.equal(await receiptCount(opened.groupId), 0);

    payment = { outcome: "reverted" };
    await settleReceipts(db, { payment: () => opened.submitter.payment!("0x"), gateway, now: new Date(now * 1000) });
    assert.equal(await receiptCount(opened.groupId), 0);
    assert.equal(await intentStatus(opened.intentId), "submitted");

    const txHash = `0x${"ab".repeat(32)}`;
    payment = { outcome: "succeeded", txHash };
    const check = { payment: () => opened.submitter.payment!("0x"), gateway, now: new Date(now * 1000) };
    await settleReceipts(db, check);
    await settleReceipts(db, check);
    assert.equal(await receiptCount(opened.groupId), 1);
    const row = await db.query<{ wallet: string | null; signer: string; signer_seq: number | string; envelope: unknown }>(
      `select wallet, signer, signer_seq, envelope
       from dr_messages where group_id = $1 and envelope->'body'->>'kind' = 'send-receipt'`,
      [opened.groupId],
    );
    const stored = row.rows[0];
    assert.equal(stored?.wallet, null);
    assert.equal(stored?.signer, gateway.signer);
    assert.equal(Number(stored?.signer_seq), 1);
    const envelope = typeof stored?.envelope === "string" ? JSON.parse(stored.envelope) : stored?.envelope;
    assert.equal("wallet" in envelope, false);
    assert.equal(envelope.prevSelf, null);
    assert.equal(envelopeSigValid(envelopeHash(envelope), envelope.sig, gateway.signer), true);
    assert.deepEqual(envelope.body, {
      kind: "send-receipt",
      ticketHash: `0x${opened.ticket}`,
      amount: "1000000",
      counterparty: bob.wallet,
      userOpHash: `0x${"ce".repeat(32)}`,
      intentId: opened.intentId,
      txHash,
    });
    assert.equal(await intentStatus(opened.intentId), "submitted");
  });

  test("a client cannot post or score as the gateway", async () => {
    const alice = person("gw-alice");
    const gateway = gatewaySigner(toHex(p256.utils.randomPrivateKey()));
    const now = 1_700_002_080;
    const sessions = new Map([[alice.token, { wallet: alice.wallet, signer: alice.signer }]]);
    const app = deps(sessions, { walletForSigner: async () => null }, now, { gateway, pingMs: 30_000 });
    const missing = await handle(new Request("http://gateway/gateway"), deps(sessions, { walletForSigner: async () => null }));
    assert.equal(missing.status, 503);
    assert.equal(await errorCode(missing), "not_configured");
    const published = await handle(new Request("http://gateway/gateway"), app);
    assert.equal(published.status, 200);
    assert.equal(((await published.json()) as { signer: string }).signer, gateway.signer);

    const created = await handle(owner(alice.token, "POST", "/groups"), app);
    const { groupId } = (await created.json()) as { groupId: string };
    const forged = await envelope(alice, groupId, 1, null);
    forged.signer = gateway.signer;
    forged.sig = gateway.sign(envelopeHash(forged));
    const posted = await handle(
      owner(alice.token, "POST", `/groups/${groupId}/rooms/main/messages`, JSON.stringify(forged)),
      app,
    );
    assert.equal(posted.status, 403);
    assert.equal(await errorCode(posted), "reserved_signer");

    const scored = await handle(
      owner(alice.token, "POST", "/scores", JSON.stringify({ score: 1, signer: gateway.signer, room: "main", signerSeq: 1 })),
      app,
    );
    assert.equal(scored.status, 400);
    assert.equal(await errorCode(scored), "invalid_query");
  });

  test("a bad authorization signature stays pending and does not submit", async () => {
    const alice = person("badsig-alice");
    const bob = person("badsig-bob");
    const agent = person("badsig-agent");
    const now = 1_700_002_100;
    let calls = 0;
    const opened = await openIntent(alice, bob, agent, now, "37", {
      submitter: { async submit() { calls += 1; return { userOpHash: "0x" }; } },
    });
    const denied = await handle(
      agentCall(
        agent.secret,
        agent.signer,
        "POST",
        `/groups/${opened.groupId}/rooms/main/strict-send/${opened.intentId}/confirm`,
        JSON.stringify({ authorizationSignature: "not-a-signature" }),
        now,
        "33".repeat(16),
      ),
      opened.app,
    );
    assert.equal(denied.status, 400);
    assert.equal(await errorCode(denied), "invalid_authorization");
    assert.equal(calls, 0);
    assert.equal(await intentStatus(opened.intentId), "pending");
  });

  test("an unknown submission stays submitting, and a later confirm resubmits the same op", async () => {
    const alice = person("fail-alice");
    const bob = person("fail-bob");
    const agent = person("fail-agent");
    const now = 1_700_002_200;
    const signature = `0x${"11".repeat(65)}` as Hex;
    let calls = 0;
    let intentId = "";
    const opened = await openIntent(alice, bob, agent, now, "38", {
      userOp: sampleUserOp(alice.wallet),
      userOpSigner: { async signUserOp() { return signature; } },
      submitter: {
        async submit(input) {
          calls += 1;
          const stored = await db.query<{ status: string; user_op_signature: string | null }>(
            `select status, user_op_signature from dr_send_intents where id = $1`,
            [intentId],
          );
          assert.equal(stored.rows[0]?.status, "submitting");
          assert.equal(stored.rows[0]?.user_op_signature, signature);
          assert.equal(input.signature, signature);
          if (calls === 1) throw new Error("bundler down");
          return { userOpHash: input.userOpHash };
        },
      },
    });
    intentId = opened.intentId;
    const path = `/groups/${opened.groupId}/rooms/main/strict-send/${opened.intentId}/confirm`;
    const denied = await handle(
      agentCall(
        agent.secret,
        agent.signer,
        "POST",
        path,
        JSON.stringify({ authorizationSignature: authorize(agent.secret, opened.authorizationPayload) }),
        now,
        "34".repeat(16),
      ),
      opened.app,
    );
    assert.equal(denied.status, 502);
    assert.equal(await errorCode(denied), "send_unknown");
    assert.equal(await intentStatus(opened.intentId), "submitting");
    assert.equal(calls, 1);

    const again = await handle(
      agentCall(
        agent.secret,
        agent.signer,
        "POST",
        `/groups/${opened.groupId}/rooms/main/strict-send`,
        JSON.stringify({ ticketHash: `0x${opened.ticket}` }),
        now,
        "35".repeat(16),
      ),
      opened.app,
    );
    assert.equal(again.status, 409);
    assert.equal(await errorCode(again), "intent_pending");
    assert.equal(calls, 1);

    const retry = await handle(
      agentCall(
        agent.secret,
        agent.signer,
        "POST",
        path,
        JSON.stringify({ authorizationSignature: authorize(agent.secret, opened.authorizationPayload) }),
        now,
        "34b".padEnd(32, "c"),
      ),
      opened.app,
    );
    assert.equal(retry.status, 200, await retry.clone().text());
    assert.equal(calls, 2);
    assert.equal(await intentStatus(opened.intentId), "submitted");
  });

  test("a rejected submission marks the intent failed and a new step 1 is allowed", async () => {
    const alice = person("reject-alice");
    const bob = person("reject-bob");
    const agent = person("reject-agent");
    const now = 1_700_002_250;
    const opened = await openIntent(alice, bob, agent, now, "38b", {
      submitter: { async submit() { throw new SubmissionRejected("rejected"); } },
    });
    const denied = await handle(
      agentCall(
        agent.secret,
        agent.signer,
        "POST",
        `/groups/${opened.groupId}/rooms/main/strict-send/${opened.intentId}/confirm`,
        JSON.stringify({ authorizationSignature: authorize(agent.secret, opened.authorizationPayload) }),
        now,
        "38".repeat(16),
      ),
      opened.app,
    );
    assert.equal(denied.status, 502);
    assert.equal(await errorCode(denied), "send_failed");
    assert.equal(await intentStatus(opened.intentId), "failed");
    const again = await handle(
      agentCall(
        agent.secret,
        agent.signer,
        "POST",
        `/groups/${opened.groupId}/rooms/main/strict-send`,
        JSON.stringify({ ticketHash: `0x${opened.ticket}` }),
        now,
        "39".repeat(16),
      ),
      opened.app,
    );
    assert.equal(again.status, 200);
  });

  test("a dispute inside the intent window stops confirm", async () => {
    const alice = person("dispute-alice");
    const bob = person("dispute-bob");
    const agent = person("dispute-agent");
    const now = 1_700_002_260;
    let calls = 0;
    const opened = await openIntent(alice, bob, agent, now, "38c", {
      submitter: {
        async submit() {
          calls += 1;
          return { userOpHash: "0x" };
        },
      },
    });
    const head = await db.query<{ hash: string }>(
      `select encode(hash, 'hex') as hash from dr_messages
       where group_id = $1 and signer = $2 order by signer_seq desc limit 1`,
      [opened.groupId, bob.signer],
    );
    const disputed = await handle(
      owner(
        bob.token,
        "POST",
        `/groups/${opened.groupId}/rooms/main/messages`,
        JSON.stringify(
          await envelope(bob, opened.groupId, 2, `0x${head.rows[0]?.hash ?? ""}`, {
            kind: "spitshake",
            ticketHash: `0x${opened.ticket}`,
            action: "dispute",
            question: "Did he finish top 10?",
          }),
        ),
      ),
      opened.app,
    );
    assert.equal(disputed.status, 200, await disputed.clone().text());
    const denied = await handle(
      agentCall(
        agent.secret,
        agent.signer,
        "POST",
        `/groups/${opened.groupId}/rooms/main/strict-send/${opened.intentId}/confirm`,
        JSON.stringify({ authorizationSignature: authorize(agent.secret, opened.authorizationPayload) }),
        now,
        "38d".padEnd(32, "d"),
      ),
      opened.app,
    );
    assert.equal(denied.status, 409);
    const refusal = (await denied.json()) as { error: { code: string; state?: string } };
    assert.equal(refusal.error.code, "ticket_not_accepted");
    assert.equal(refusal.error.state, "Disputed");
    assert.equal(calls, 0);
    assert.equal(await intentStatus(opened.intentId), "pending");
  });

  test("an intent older than five minutes is expired", async () => {
    const alice = person("old-alice");
    const bob = person("old-bob");
    const agent = person("old-agent");
    const now = 1_700_002_300;
    let calls = 0;
    const opened = await openIntent(alice, bob, agent, now, "39", {
      submitter: { async submit() { calls += 1; return { userOpHash: "0x" }; } },
    });
    const later = deps(
      new Map([[alice.token, { wallet: alice.wallet, signer: alice.signer }]]),
      { walletForSigner: async (signer) => (signer === agent.signer ? { wallet: alice.wallet } : null) },
      now + 301,
      { preparer: opened.preparer, authorization: opened.authorization, submitter: opened.submitter, pingMs: 30_000 },
    );
    const expired = await handle(
      agentCall(
        agent.secret,
        agent.signer,
        "POST",
        `/groups/${opened.groupId}/rooms/main/strict-send/${opened.intentId}/confirm`,
        JSON.stringify({ authorizationSignature: authorize(agent.secret, opened.authorizationPayload) }),
        now + 301,
        "36".repeat(16),
      ),
      later,
    );
    assert.equal(expired.status, 409);
    assert.equal(await errorCode(expired), "intent_expired");
    assert.equal(calls, 0);
    assert.equal(await intentStatus(opened.intentId), "expired");
  });

  test("a fresh step 1 works after an unconfirmed intent expires", async () => {
    const alice = person("retry-alice");
    const bob = person("retry-bob");
    const agent = person("retry-agent");
    const now = 1_700_002_400;
    const opened = await openIntent(alice, bob, agent, now, "40", {
      submitter: { async submit() { return { userOpHash: "0x" }; } },
    });
    const later = deps(
      new Map([
        [alice.token, { wallet: alice.wallet, signer: alice.signer }],
        [bob.token, { wallet: bob.wallet, signer: bob.signer }],
      ]),
      { walletForSigner: async (signer) => (signer === agent.signer ? { wallet: alice.wallet } : null) },
      now + 301,
      { preparer: opened.preparer, authorization: opened.authorization, submitter: opened.submitter, pingMs: 30_000 },
    );
    const again = await handle(
      agentCall(
        agent.secret,
        agent.signer,
        "POST",
        `/groups/${opened.groupId}/rooms/main/strict-send`,
        JSON.stringify({ ticketHash: `0x${opened.ticket}` }),
        now + 301,
        "41".repeat(16),
      ),
      later,
    );
    assert.equal(again.status, 200, await again.clone().text());
    const body = (await again.json()) as { intentId: string };
    assert.notEqual(body.intentId, opened.intentId);
    assert.equal(await intentStatus(opened.intentId), "expired");
    assert.equal(await intentStatus(body.intentId), "pending");
  });

  test("the same ticket cannot have a second open intent in another room", async () => {
    const alice = person("rooms-alice");
    const bob = person("rooms-bob");
    const agent = person("rooms-agent");
    const now = 1_700_002_500;
    const opened = await openIntent(alice, bob, agent, now, "42", {
      submitter: { async submit() { return { userOpHash: "0x" }; } },
    });
    let code = "";
    try {
      await db.query(
        `insert into dr_send_intents (
           id, ticket_hash, group_id, room, requester_wallet, requester_signer, status, expires_at
         ) values ($1, $2, $3, 'side', $4, $5, 'pending', to_timestamp($6))`,
        [
          "snd_bbbbbbbbbbbbbbbb",
          `0x${opened.ticket}`,
          opened.groupId,
          alice.wallet,
          agent.signer,
          now + 300,
        ],
      );
    } catch (error) {
      code = error !== null && typeof error === "object" && "code" in error ? String(error.code) : "";
    }
    assert.equal(code, "23505");
  });

  test("an owner records a summary score or one action, and an agent cannot score", async () => {
    const alice = person("score-alice");
    const agent = person("score-agent");
    const now = 1_700_003_000;
    const app = deps(
      new Map([[alice.token, { wallet: alice.wallet, signer: alice.signer }]]),
      { walletForSigner: async (signer) => (signer === agent.signer ? { wallet: alice.wallet } : null) },
      now,
      { pingMs: 30_000 },
    );
    const summary = await handle(owner(alice.token, "POST", "/scores", JSON.stringify({ score: 1 })), app);
    assert.equal(summary.status, 200);
    const summaryBody = (await summary.json()) as { ok: boolean; id: number };
    assert.equal(summaryBody.ok, true);
    const summaryRow = await db.query<{ score: number; signer: string | null; room: string | null; signer_seq: number | string | null }>(
      `select score, signer, room, signer_seq from dr_scores where id = $1`,
      [summaryBody.id],
    );
    assert.equal(Number(summaryRow.rows[0]?.score), 1);
    assert.equal(summaryRow.rows[0]?.signer, null);
    assert.equal(summaryRow.rows[0]?.room, null);
    assert.equal(summaryRow.rows[0]?.signer_seq, null);

    const action = await handle(
      owner(
        alice.token,
        "POST",
        "/scores",
        JSON.stringify({ score: -1, signer: agent.signer, room: "main", signerSeq: 2 }),
      ),
      app,
    );
    assert.equal(action.status, 200);
    const actionId = ((await action.json()) as { id: number }).id;
    const actionRow = await db.query<{ score: number; signer: string; room: string; signer_seq: number | string }>(
      `select score, signer, room, signer_seq from dr_scores where id = $1`,
      [actionId],
    );
    assert.equal(Number(actionRow.rows[0]?.score), -1);
    assert.equal(actionRow.rows[0]?.signer, agent.signer);
    assert.equal(actionRow.rows[0]?.room, "main");
    assert.equal(Number(actionRow.rows[0]?.signer_seq), 2);

    const partial = await handle(
      owner(alice.token, "POST", "/scores", JSON.stringify({ score: 0, signer: agent.signer })),
      app,
    );
    assert.equal(partial.status, 400);
    assert.equal(await errorCode(partial), "invalid_query");

    const denied = await handle(
      agentCall(agent.secret, agent.signer, "POST", "/scores", JSON.stringify({ score: 1 }), now, "50".repeat(16)),
      app,
    );
    assert.equal(denied.status, 403);
    assert.equal(await errorCode(denied), "forbidden");
  });

  test("confirm forwards the caller's authorization signature with the stored user op", async () => {
    const alice = person("op-alice");
    const bob = person("op-bob");
    const agent = person("op-agent");
    const now = 1_700_003_100;
    const userOp = sampleUserOp(alice.wallet);
    const seen: { wallet: string; digest: string; authorizationSignature: string; requestExpiryMs: number }[] = [];
    const sent: { userOp?: StoredUserOp; signature?: string }[] = [];
    const opened = await openIntent(alice, bob, agent, now, "51", {
      userOpSigner: {
        async signUserOp(input) {
          seen.push(input);
          return `0x${"11".repeat(65)}`;
        },
      },
      submitter: {
        async submit(input) {
          sent.push({ ...(input.userOp === undefined ? {} : { userOp: input.userOp }), ...(input.signature === undefined ? {} : { signature: input.signature }) });
          return { userOpHash: input.userOpHash };
        },
      },
      userOp,
    });
    const authorizationSignature = authorize(agent.secret, opened.authorizationPayload);
    const confirmed = await handle(
      agentCall(
        agent.secret,
        agent.signer,
        "POST",
        `/groups/${opened.groupId}/rooms/main/strict-send/${opened.intentId}/confirm`,
        JSON.stringify({ authorizationSignature }),
        now,
        "52".repeat(16),
      ),
      opened.app,
    );
    assert.equal(confirmed.status, 200, await confirmed.clone().text());
    assert.deepEqual(seen, [{
      wallet: alice.wallet,
      digest: `0x${"ce".repeat(32)}`,
      authorizationSignature,
      requestExpiryMs: (now + 300) * 1000,
    }]);
    assert.equal(sent.length, 1);
    assert.equal(sent[0]?.signature, `0x${"11".repeat(65)}`);
    assert.equal(sent[0]?.userOp?.sender, alice.wallet);
    const echoes = await db.query(
      `select 1 from dr_messages where group_id = $1 and envelope->'body'->>'kind' = 'strict-send'`,
      [opened.groupId],
    );
    assert.equal(echoes.rows.length, 0);
  });

  test("a missing user-op signer stays pending, and a thrown signer does not submit", async () => {
    const alice = person("opsign-alice");
    const bob = person("opsign-bob");
    const agent = person("opsign-agent");
    const now = 1_700_003_200;
    let submits = 0;
    const missing = await openIntent(alice, bob, agent, now, "53", {
      submitter: { async submit() { submits += 1; return { userOpHash: "0x" }; } },
      userOp: sampleUserOp(alice.wallet),
    });
    const unconfigured = await handle(
      agentCall(
        agent.secret,
        agent.signer,
        "POST",
        `/groups/${missing.groupId}/rooms/main/strict-send/${missing.intentId}/confirm`,
        JSON.stringify({ authorizationSignature: authorize(agent.secret, missing.authorizationPayload) }),
        now,
        "54".repeat(16),
      ),
      missing.app,
    );
    assert.equal(unconfigured.status, 503);
    assert.equal(await errorCode(unconfigured), "not_configured");
    assert.equal(await intentStatus(missing.intentId), "pending");
    assert.equal(submits, 0);

    const carol = person("opsign-carol");
    const dave = person("opsign-dave");
    const other = person("opsign-other");
    const failed = await openIntent(carol, dave, other, now, "55", {
      userOpSigner: { async signUserOp() { throw new Error("privy down"); } },
      submitter: { async submit() { submits += 1; return { userOpHash: "0x" }; } },
      userOp: sampleUserOp(carol.wallet),
    });
    const denied = await handle(
      agentCall(
        other.secret,
        other.signer,
        "POST",
        `/groups/${failed.groupId}/rooms/main/strict-send/${failed.intentId}/confirm`,
        JSON.stringify({ authorizationSignature: authorize(other.secret, failed.authorizationPayload) }),
        now,
        "56".repeat(16),
      ),
      failed.app,
    );
    assert.equal(denied.status, 502);
    assert.equal(await errorCode(denied), "sign_failed");
    assert.equal(await intentStatus(failed.intentId), "failed");
    assert.equal(submits, 0);
  });
});

function sampleUserOp(sender: string): StoredUserOp {
  return {
    sender,
    nonce: "0",
    callData: "0x",
    callGasLimit: "1",
    verificationGasLimit: "1",
    preVerificationGas: "1",
    maxFeePerGas: "1",
    maxPriorityFeePerGas: "1",
  };
}

function quotedAuthorization(): AuthorizationSource {
  return {
    async bytesFor({ hash, expiresAtMs }) {
      return new TextEncoder().encode(`${hash}:${expiresAtMs}`);
    },
  };
}

function authorize(secret: Uint8Array, payloadBase64: string): string {
  const payload = Buffer.from(payloadBase64, "base64");
  const digest = createHash("sha256").update(payload).digest();
  return Buffer.from(p256.sign(digest, secret).toBytes("der")).toString("base64");
}

async function receiptCount(groupId: string): Promise<number> {
  const result = await db.query<{ n: number | string }>(
    `select count(*)::int as n from dr_messages where group_id = $1 and envelope->'body'->>'kind' = 'send-receipt'`,
    [groupId],
  );
  return Number(result.rows[0]?.n ?? 0);
}

async function intentStatus(id: string): Promise<string> {
  const result = await db.query<{ status: string }>(`select status from dr_send_intents where id = $1`, [id]);
  return result.rows[0]?.status ?? "";
}

async function openIntent(
  alice: ReturnType<typeof person>,
  bob: ReturnType<typeof person>,
  agent: ReturnType<typeof person>,
  now: number,
  stepNonce: string,
  extra: {
    submitter: UserOpSubmitter;
    userOpSigner?: UserOpSigner;
    userOp?: StoredUserOp;
    prepares?: { n: number };
  },
) {
  const authorization = quotedAuthorization();
  const preparer: TransferPreparer = {
    async prepare() {
      if (extra.prepares) extra.prepares.n += 1;
      return extra.userOp === undefined
        ? { userOpHash: `0x${"ce".repeat(32)}` }
        : { userOpHash: `0x${"ce".repeat(32)}`, userOp: extra.userOp };
    },
  };
  const sessions = new Map([
    [alice.token, { wallet: alice.wallet, signer: alice.signer }],
    [bob.token, { wallet: bob.wallet, signer: bob.signer }],
  ]);
  const app = deps(
    sessions,
    { walletForSigner: async (signer) => (signer === agent.signer ? { wallet: alice.wallet } : null) },
    now,
    {
      preparer,
      authorization,
      submitter: extra.submitter,
      ...(extra.userOpSigner === undefined ? {} : { userOpSigner: extra.userOpSigner }),
      pingMs: 30_000,
    },
  );
  const { groupId, hash } = await acceptedTicket(app, alice, bob, "2027-01-01T00:00:00.000Z");
  const requested = await handle(
    agentCall(
      agent.secret,
      agent.signer,
      "POST",
      `/groups/${groupId}/rooms/main/strict-send`,
      JSON.stringify({ ticketHash: `0x${hash}` }),
      now,
      `${stepNonce.padStart(2, "0")}`.padEnd(32, "a"),
    ),
    app,
  );
  assert.equal(requested.status, 200, await requested.clone().text());
  const opened = (await requested.json()) as { intentId: string; userOpHash: string; authorizationPayload: string };
  return { app, groupId, ticket: hash, ...opened, preparer, authorization, ...extra };
}

async function ticketSignature(who: ReturnType<typeof person>, fields: TicketFields): Promise<string> {
  return wrapKernelSignature(
    await who.account.signTypedData({
      domain: {
        name: KERNEL_DOMAIN_NAME,
        version: KERNEL_DOMAIN_VERSION,
        chainId: BASE_CHAIN_ID,
        verifyingContract: getAddress(who.checksum),
      },
      types: { Kernel: [{ name: "hash", type: "bytes32" }] },
      primaryType: "Kernel",
      message: { hash: ticketDigest(fields) },
    }),
  );
}

function bet(partyA: string, nonce: string): TicketFields {
  return {
    nonce,
    partyA,
    partyAAmount: 1_000_000n,
    partyASide: "YES",
    partyB: "",
    partyBAmount: 2_000_000n,
    partyBSide: "NO",
    proposition: "Mitchell finishes Top 10.",
    quote: "9",
    terms: "Ties count.",
    total: 3_000_000n,
  };
}

async function postTicket(
  app: HttpDeps,
  who: ReturnType<typeof person>,
  groupId: string,
  signerSeq: number,
  prevSelf: string | null,
  expiresAt: string,
  prior: { party: string; address: string; signature: string }[] = [],
  action: "offer" | "accept" = "offer",
): Promise<{ hash: string; prev: string; fields: TicketFields }> {
  const fields = bet(action === "accept" ? prior[0]?.address ?? who.wallet : who.wallet, `${signerSeq.toString(16).padStart(2, "0")}${"cd".repeat(15)}`);
  const signature = await ticketSignature(who, fields);
  const signatures = [...prior, { party: action === "offer" ? "A" : "B", address: who.wallet, signature }];
  const posted = await handle(
    owner(
      who.token,
      "POST",
      `/groups/${groupId}/rooms/main/messages`,
      JSON.stringify(
        await envelope(who, groupId, signerSeq, prevSelf, {
          kind: "spitshake",
          ticketHash: `0x${ticketHash(fields)}`,
          action,
          fields: {
            ...fields,
            partyAAmount: Number(fields.partyAAmount),
            partyBAmount: Number(fields.partyBAmount),
            total: Number(fields.total),
          },
          signatures,
          expiresAt,
        }),
      ),
    ),
    app,
  );
  assert.equal(posted.status, 200, await posted.clone().text());
  const { hash } = (await posted.json()) as { hash: string };
  return { hash: ticketHash(fields), prev: hash, fields };
}

async function acceptedTicket(
  app: HttpDeps,
  alice: ReturnType<typeof person>,
  bob: ReturnType<typeof person>,
  expiresAt: string,
  existingGroup?: string,
  aliceSeq = 1,
  alicePrev: string | null = null,
): Promise<{ groupId: string; hash: string; prev: string }> {
  let groupId = existingGroup;
  if (!groupId) {
    const created = await handle(owner(alice.token, "POST", "/groups"), app);
    groupId = ((await created.json()) as { groupId: string }).groupId;
    const added = await handle(
      owner(alice.token, "POST", `/groups/${groupId}/members`, JSON.stringify({ wallet: bob.checksum })),
      app,
    );
    assert.equal(added.status, 200);
  }
  const offer = await postTicket(app, alice, groupId, aliceSeq, alicePrev, expiresAt);
  const signature = await ticketSignature(bob, offer.fields);
  const accept = await handle(
    owner(
      bob.token,
      "POST",
      `/groups/${groupId}/rooms/main/messages`,
      JSON.stringify(
        await envelope(bob, groupId, 1, null, {
          kind: "spitshake",
          ticketHash: `0x${offer.hash}`,
          action: "accept",
          fields: {
            ...offer.fields,
            partyAAmount: Number(offer.fields.partyAAmount),
            partyBAmount: Number(offer.fields.partyBAmount),
            total: Number(offer.fields.total),
          },
          signatures: [
            {
              party: "A",
              address: alice.wallet,
              signature: await ticketSignature(alice, offer.fields),
            },
            { party: "B", address: bob.wallet, signature },
          ],
          expiresAt,
        }),
      ),
    ),
    app,
  );
  assert.equal(accept.status, 200, await accept.clone().text());
  return { groupId, hash: offer.hash, prev: offer.prev };
}
