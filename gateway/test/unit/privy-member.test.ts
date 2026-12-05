import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { type Hex } from "viem";
import { gatewayDeps } from "../../src/main";
import { Deliverer } from "../../src/deliver";
import { privyDirectory, privySessions, SIGNER_CACHE_TTL_MS, type PrivyMemberApi } from "../../src/privy-member";
import { type WalletRpc } from "../../src/wallet";

const schema = readFileSync(resolve(import.meta.dirname, "../../sql/003_endpoints.sql"), "utf8");
const kernel = "0xabc0000000000000000000000000000000000001";
const owner = "0x1111111111111111111111111111111111111111";
const speaker = "0x04" + "ab".repeat(64);

function accounts() {
  return [
    { type: "smart_wallet", address: kernel },
    { type: "wallet", chain_type: "ethereum", connector_type: "embedded", id: "wallet-1", address: owner },
  ];
}

function client(verified = true, failures?: { verify?: unknown; user?: unknown }): PrivyMemberApi {
  return {
    utils: () => ({
      auth: () => ({
        verifyAccessToken: async (token) => {
          if (token === "good" && failures?.verify !== undefined) throw failures.verify;
          if (!verified || token !== "good") throw Object.assign(new Error("invalid"), { status: 401 });
          return { user_id: "user-1" };
        },
      }),
    }),
    users: () => ({
      _get: async () => {
        if (failures?.user !== undefined) throw failures.user;
        return { linked_accounts: accounts() };
      },
      getBySmartWalletAddress: async () => {
        if (failures?.user !== undefined) throw failures.user;
        return { linked_accounts: accounts() };
      },
    }),
  };
}

function rpc(listed: boolean): WalletRpc & { signatures: string[] } {
  const signatures: string[] = [];
  return {
    signatures,
    async signSecp256k1(input) {
      signatures.push(input.authorizationSignature);
      return "0x02" as Hex;
    },
    async getWallet() {
      return {
        delegated: listed,
        additionalSigners: listed ? [{ signerId: "quorum-1", policyIds: [] }] : [],
      };
    },
  };
}

test("a verified token uses the speaker header and the kernel wallet", async () => {
  const sessions = privySessions(client());
  const session = await sessions.verify("good", (name) => (name === "x-dr-signer" ? speaker : null));
  assert.deepEqual(session, { wallet: kernel, signer: speaker });
  assert.equal(await sessions.verify("good", () => null), null);
  assert.equal(await sessions.verify("bad", () => speaker), null);
});

test("a rejected token stays unauthorized and a privy outage does not", async () => {
  const header = (name: string) => (name === "x-dr-signer" ? speaker : null);
  const rejected = privySessions(client());
  assert.equal(await rejected.verify("bad", header), null);
  const missingUser = privySessions(client(true, { user: Object.assign(new Error("missing"), { status: 404 }) }));
  assert.equal(await missingUser.verify("good", header), null);
  const forbidden = privySessions(client(true, { user: Object.assign(new Error("forbidden"), { status: 403 }) }));
  assert.equal(await forbidden.verify("good", header), null);

  const server = privySessions(client(true, { verify: Object.assign(new Error("down"), { status: 500 }) }));
  await assert.rejects(() => server.verify("good", header));
  const network = privySessions(client(true, { verify: new Error("network") }));
  await assert.rejects(() => network.verify("good", header));
  const userDown = privySessions(client(true, { user: Object.assign(new Error("down"), { status: 500 }) }));
  await assert.rejects(() => userDown.verify("good", header));
});

test("an agent key is authorized only while its quorum is listed", async () => {
  const db = new PGlite();
  await db.exec(schema);
  await db.query(
    `insert into dr_endpoints (wallet, endpoint_url, agent_public_key, quorum_id) values ($1, $2, $3, $4)`,
    [kernel, "https://agent.example/hook", speaker, "quorum-1"],
  );
  const listed = privyDirectory(db, rpc(true), client());
  assert.deepEqual(await listed.walletForSigner(speaker), { wallet: kernel });
  await db.exec(`alter table dr_endpoints alter column endpoint_url drop not null`);
  await db.query(`update dr_endpoints set endpoint_url = null where wallet = $1`, [kernel]);
  const knows = listed.knownSigner;
  if (!knows) throw new Error("directory has no known-signer read");
  assert.equal(await knows(speaker), true);
  assert.deepEqual(await listed.walletForSigner(speaker), { wallet: kernel });
  const removed = privyDirectory(db, rpc(false), client());
  assert.equal(await removed.walletForSigner(speaker), null);
  assert.equal(await listed.walletForSigner("0x04" + "cd".repeat(64)), null);
  await db.close();
});

test("a signer Privy no longer lists has its row cleared", async () => {
  const db = new PGlite();
  await db.exec(schema);
  const rows = async () => (await db.query(`select wallet from dr_endpoints`)).rows.length;

  // Privy says the quorum is gone, the row says it is there: the lookup
  // returns null and the stale row is deleted.
  await db.query(
    `insert into dr_endpoints (wallet, endpoint_url, agent_public_key, quorum_id) values ($1, $2, $3, $4)`,
    [kernel, "https://agent.example/hook", speaker, "quorum-1"],
  );
  const dropped = privyDirectory(db, rpc(false), client());
  assert.equal(await dropped.walletForSigner(speaker), null);
  assert.equal(await rows(), 0);

  // The same disagreement through knownSigner: false, and the row is gone.
  await db.query(
    `insert into dr_endpoints (wallet, endpoint_url, agent_public_key, quorum_id) values ($1, $2, $3, $4)`,
    [kernel, "https://agent.example/hook", speaker, "quorum-1"],
  );
  const knows = dropped.knownSigner;
  if (!knows) throw new Error("directory has no known-signer read");
  assert.equal(await knows(speaker), false);
  assert.equal(await rows(), 0);

  // A listed signer keeps its row, and a failed Privy read clears nothing.
  await db.query(
    `insert into dr_endpoints (wallet, endpoint_url, agent_public_key, quorum_id) values ($1, $2, $3, $4)`,
    [kernel, "https://agent.example/hook", speaker, "quorum-1"],
  );
  const kept = privyDirectory(db, rpc(true), client());
  assert.deepEqual(await kept.walletForSigner(speaker), { wallet: kernel });
  assert.equal(await rows(), 1);
  const down = privyDirectory(db, rpc(true), client(true, { user: Object.assign(new Error("down"), { status: 500 }) }));
  await assert.rejects(() => down.walletForSigner(speaker));
  assert.equal(await rows(), 1);
  await db.close();
});

test("a failed wallet read is not a missing signer", async () => {
  const db = new PGlite();
  await db.exec(schema);
  const seed = () =>
    db.query(
      `insert into dr_endpoints (wallet, endpoint_url, agent_public_key, quorum_id) values ($1, $2, $3, $4)`,
      [kernel, "https://agent.example/hook", speaker, "quorum-1"],
    );
  await seed();
  const header = (status: number) => Object.assign(new Error("privy"), { status });
  const down = privyDirectory(db, rpc(true), client(true, { user: header(500) }));
  await assert.rejects(() => down.walletForSigner(speaker));
  // A 404 is a Privy "no", not an outage: it returns null and clears the row.
  const missing = privyDirectory(db, rpc(true), client(true, { user: header(404) }));
  assert.equal(await missing.walletForSigner(speaker), null);
  assert.equal((await db.query(`select wallet from dr_endpoints`)).rows.length, 0);
  await seed();
  const denied = privyDirectory(db, rpc(true), client(true, { user: header(401) }));
  assert.equal(await denied.walletForSigner(speaker), null);
  assert.equal((await db.query(`select wallet from dr_endpoints`)).rows.length, 0);
  await seed();
  const network = privyDirectory(
    db,
    {
      async signSecp256k1() {
        return "0x02" as Hex;
      },
      async getWallet() {
        throw new Error("network");
      },
    },
    client(),
  );
  await assert.rejects(() => network.walletForSigner(speaker));
  const refused = privyDirectory(
    db,
    {
      async signSecp256k1() {
        return "0x02" as Hex;
      },
      async getWallet() {
        throw Object.assign(new Error("down"), { status: 500 });
      },
    },
    client(),
  );
  await assert.rejects(() => refused.walletForSigner(speaker));
  await db.close();
});

test("delivery asks Privy once per signer, and revoke drops that answer", async () => {
  const db = new PGlite();
  await db.exec(readFileSync(resolve(import.meta.dirname, "../../sql/001_log.sql"), "utf8"));
  await db.exec(schema);
  const alice = "0xaaa0000000000000000000000000000000000001";
  const bob = "0xbbb0000000000000000000000000000000000002";
  const aliceKey = "0x04" + "aa".repeat(64);
  const bobKey = "0x04" + "bb".repeat(64);
  await db.query(`insert into dr_groups (group_id, admin_wallet) values ('g', $1)`, [alice]);
  await db.query(`insert into dr_members (group_id, wallet) values ('g', $1), ('g', $2)`, [alice, bob]);
  await db.query(
    `insert into dr_endpoints (wallet, endpoint_url, agent_public_key, quorum_id) values
     ($1, 'https://agent.example/a', $2, 'quorum-a'),
     ($3, 'https://agent.example/b', $4, 'quorum-b')`,
    [alice, aliceKey, bob, bobKey],
  );
  for (let seq = 1; seq <= 10; seq += 1) {
    await db.query(
      `insert into dr_messages (group_id, room, wallet, signer, signer_seq, hash, envelope)
       values ('g', 'main', $1, $2, $3, decode($4, 'hex'), '{}')`,
      [alice, aliceKey, seq, seq.toString(16).padStart(64, "0")],
    );
  }
  let lookups = 0;
  let listed = true;
  const clock = { now: 1_000 };
  const directory = privyDirectory(
    db,
    {
      async signSecp256k1() {
        return "0x02" as Hex;
      },
      async getWallet(walletId) {
        lookups += 1;
        const quorum = walletId === `id-${alice}` ? "quorum-a" : "quorum-b";
        return {
          delegated: listed,
          additionalSigners: listed ? [{ signerId: quorum, policyIds: [] }] : [],
        };
      },
    },
    {
      utils: () => ({ auth: () => ({ verifyAccessToken: async () => ({ user_id: "user-1" }) }) }),
      users: () => ({
        _get: async () => ({ linked_accounts: accounts() }),
        getBySmartWalletAddress: async ({ address }) => ({
          linked_accounts: [
            { type: "smart_wallet", address },
            { type: "wallet", chain_type: "ethereum", connector_type: "embedded", id: `id-${address}`, address: owner },
          ],
        }),
      }),
    },
    { now: () => clock.now },
  );
  const posts: string[] = [];
  const deliverer = new Deliverer(
    {
      listen: async (_channel, onPayload) => {
        onPayload(JSON.stringify({ g: "g", r: "main", s: 1 }));
        return () => undefined;
      },
    },
    db,
    directory,
    async (url) => {
      posts.push(url);
    },
  );
  await deliverer.start();
  const deadline = Date.now() + 2_000;
  while (posts.length < 20 && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 10));
  await deliverer.stop();
  assert.equal(posts.length, 20);
  assert.equal(lookups, 2);

  listed = false;
  assert.deepEqual(await directory.walletForSigner(aliceKey), { wallet: alice });
  assert.equal(lookups, 2);
  directory.forgetSigner?.(aliceKey);
  assert.equal(await directory.walletForSigner(aliceKey), null);
  // The first lookup after the drop cleared Alice's stale row, so the
  // repeat lookup is a local miss with no Privy call.
  assert.equal(await directory.walletForSigner(aliceKey), null);
  assert.equal(lookups, 3);

  listed = true;
  assert.deepEqual(await directory.walletForSigner(bobKey), { wallet: bob });
  clock.now += SIGNER_CACHE_TTL_MS;
  assert.deepEqual(await directory.walletForSigner(bobKey), { wallet: bob });
  assert.equal(lookups, 4);
  await db.close();
});

test("signing forwards the caller's signature and a missing app id stays unwired", async () => {
  const sql = {
    async query() {
      return { rows: [] };
    },
    async transaction<T>(fn: (tx: { query(): Promise<{ rows: [] }> }) => Promise<T>) {
      return fn({ query: async () => ({ rows: [] }) });
    },
  };
  const missing = gatewayDeps({ sql, client: client(), rpc: rpc(true) });
  assert.equal(missing.authorization, undefined);
  assert.ok(missing.userOpSigner);
  const signer = rpc(true);
  const wired = gatewayDeps({
    sql,
    client: client(),
    rpc: signer,
    appId: "app-1",
    pimlicoApiKey: "pimlico",
    chain: { code: async () => "0x", nonce: async () => 0n },
  });
  assert.ok(wired.preparer);
  assert.ok(wired.submitter);
  const hash = `0x${"cd".repeat(32)}` as Hex;
  const bytes = await wired.authorization?.bytesFor({ wallet: kernel, hash, expiresAtMs: 1_700_000_300_000 });
  assert.ok(bytes);
  assert.match(Buffer.from(bytes).toString("utf8"), /secp256k1_sign/);
  assert.match(Buffer.from(bytes).toString("utf8"), /app-1/);
  assert.doesNotMatch(Buffer.from(bytes).toString("utf8"), /authorization_private_keys/);
  await wired.userOpSigner?.signUserOp({
    wallet: kernel,
    digest: hash,
    authorizationSignature: "agent-signature",
    requestExpiryMs: 1_700_000_300_000,
  });
  assert.deepEqual(signer.signatures, ["agent-signature"]);
});
