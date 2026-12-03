import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { type Hex } from "viem";
import { gatewayDeps } from "../../src/main";
import { privyDirectory, privySessions, type PrivyMemberApi } from "../../src/privy-member";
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

function client(verified = true): PrivyMemberApi {
  return {
    utils: () => ({
      auth: () => ({
        verifyAccessToken: async (token) => {
          if (!verified || token !== "good") throw new Error("invalid");
          return { user_id: "user-1" };
        },
      }),
    }),
    users: () => ({
      _get: async () => ({ linked_accounts: accounts() }),
      getBySmartWalletAddress: async () => ({ linked_accounts: accounts() }),
    }),
  };
}

function rpc(listed: boolean): WalletRpc & { signatures: string[] } {
  const signatures: string[] = [];
  return {
    signatures,
    async signTypedData() {
      return "0x01" as Hex;
    },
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
