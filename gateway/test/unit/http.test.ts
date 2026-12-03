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

const schema = [
  readFileSync(resolve(import.meta.dirname, "../../sql/001_log.sql"), "utf8"),
  readFileSync(resolve(import.meta.dirname, "../../sql/002_nonces.sql"), "utf8"),
].join("\n");

let db: PGlite;

before(async () => {
  db = new PGlite();
  await db.exec(schema);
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

function deps(sessions: Map<string, { wallet: string; signer: string }>, signers: SignerDirectory, now?: number): HttpDeps {
  return {
    sql: db,
    sessions: { verify: async (token) => sessions.get(token) ?? null },
    signers,
    ...(now === undefined ? {} : { now: () => now }),
  };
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
});
