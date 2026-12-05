import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { after, before, describe, test } from "node:test";
import { p256 } from "@noble/curves/p256";
import { PGlite } from "@electric-sql/pglite";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { toHex, type Hex } from "viem";
import { kernelWalletAddress, signAgentRequest } from "@dealroom/protocol";
import { handle, type HttpDeps } from "../../src/http";
import { type SignerDirectory } from "../../src/auth";

const schema = [
  readFileSync(resolve(import.meta.dirname, "../../sql/001_log.sql"), "utf8"),
  readFileSync(resolve(import.meta.dirname, "../../sql/002_nonces.sql"), "utf8"),
  readFileSync(resolve(import.meta.dirname, "../../sql/003_endpoints.sql"), "utf8"),
  readFileSync(resolve(import.meta.dirname, "../../sql/004_send_intents.sql"), "utf8"),
  readFileSync(resolve(import.meta.dirname, "../../sql/005_scores.sql"), "utf8"),
  readFileSync(resolve(import.meta.dirname, "../../sql/006_user_op.sql"), "utf8"),
  readFileSync(resolve(import.meta.dirname, "../../sql/007_authorization.sql"), "utf8"),
  readFileSync(resolve(import.meta.dirname, "../../sql/008_send_guard.sql"), "utf8"),
  readFileSync(resolve(import.meta.dirname, "../../sql/009_access.sql"), "utf8"),
  readFileSync(resolve(import.meta.dirname, "../../sql/010_grants.sql"), "utf8"),
  readFileSync(resolve(import.meta.dirname, "../../sql/011_submission.sql"), "utf8"),
  readFileSync(resolve(import.meta.dirname, "../../sql/012_polls.sql"), "utf8"),
  readFileSync(resolve(import.meta.dirname, "../../sql/013_scores.sql"), "utf8"),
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

function app(
  sessions: Map<string, { wallet: string; signer: string }>,
  agentWallets?: Map<string, string>,
): HttpDeps {
  const signers: SignerDirectory = {
    knownSigner: async (signer) => (agentWallets?.get(signer.toLowerCase()) ?? null) !== null,
    walletForSigner: async (signer) => {
      const wallet = agentWallets?.get(signer.toLowerCase());
      return wallet ? { wallet } : null;
    },
  };
  return {
    sql: db,
    sessions: { verify: async (token) => sessions.get(token) ?? null },
    signers,
    now: () => 1_800_000_000,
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

type ScoreRow = {
  reviewer_id: string;
  score: number;
  signer: string | null;
  room: string | null;
  signer_seq: number | string | null;
  target_type: string;
  target_id: string | null;
  words: string | null;
  external_ref: string | null;
};

async function scoreRow(id: number): Promise<ScoreRow | undefined> {
  const rows = await db.query<ScoreRow>(
    `select reviewer_id, score, signer, room, signer_seq, target_type, target_id, words, external_ref
       from dr_scores where id = $1`,
    [id],
  );
  return rows.rows[0];
}

type Summary = {
  ok: boolean;
  total: number;
  average: number | null;
  byValue: { "-1": number; "0": number; "1": number };
  byDay: { day: string; targetType: string; total: number; average: number | null; byValue: Summary["byValue"] }[];
  bySigner: { signer: string; total: number; average: number | null; byValue: Summary["byValue"] }[];
};

describe("scores", () => {
  test("a summary score stores the words and cites the summary id", async () => {
    const alice = person("scores-summary-alice");
    const appDeps = app(new Map([[alice.token, { wallet: alice.wallet, signer: alice.signer }]]));
    const response = await handle(
      owner(alice.token, "POST", "/scores", JSON.stringify({ score: 1, summaryId: "sum-1", words: "clear, fast" })),
      appDeps,
    );
    assert.equal(response.status, 200);
    const id = ((await response.json()) as { id: number }).id;
    const row = await scoreRow(id);
    assert.equal(row?.reviewer_id, alice.wallet);
    assert.equal(Number(row?.score), 1);
    assert.equal(row?.signer, null);
    assert.equal(row?.room, null);
    assert.equal(row?.signer_seq, null);
    assert.equal(row?.target_type, "summary");
    assert.equal(row?.target_id, "sum-1");
    assert.equal(row?.words, "clear, fast");
    assert.equal(row?.external_ref, null);
  });

  test("an action score stores the words and derives the action target", async () => {
    const alice = person("scores-action-alice");
    const agent = person("scores-action-agent");
    const appDeps = app(new Map([[alice.token, { wallet: alice.wallet, signer: alice.signer }]]));
    const response = await handle(
      owner(
        alice.token,
        "POST",
        "/scores",
        JSON.stringify({ score: -1, signer: agent.signer, room: "main", signerSeq: 2, words: "wrong call" }),
      ),
      appDeps,
    );
    assert.equal(response.status, 200);
    const id = ((await response.json()) as { id: number }).id;
    const row = await scoreRow(id);
    assert.equal(row?.reviewer_id, alice.wallet);
    assert.equal(Number(row?.score), -1);
    assert.equal(row?.signer, agent.signer);
    assert.equal(row?.room, "main");
    assert.equal(Number(row?.signer_seq), 2);
    assert.equal(row?.target_type, "action");
    assert.equal(row?.target_id, `${agent.signer}:main:2`);
    assert.equal(row?.words, "wrong call");
  });

  test("a score with neither words nor an id keeps the old shape", async () => {
    const alice = person("scores-plain-alice");
    const agent = person("scores-plain-agent");
    const appDeps = app(new Map([[alice.token, { wallet: alice.wallet, signer: alice.signer }]]));
    const summary = await handle(owner(alice.token, "POST", "/scores", JSON.stringify({ score: 0 })), appDeps);
    assert.equal(summary.status, 200);
    const summaryRow = await scoreRow(((await summary.json()) as { id: number }).id);
    assert.equal(summaryRow?.target_type, "summary");
    assert.equal(summaryRow?.target_id, null);
    assert.equal(summaryRow?.words, null);
    const action = await handle(
      owner(alice.token, "POST", "/scores", JSON.stringify({ score: 1, signer: agent.signer, room: "main", signerSeq: 1 })),
      appDeps,
    );
    assert.equal(action.status, 200);
    const actionRow = await scoreRow(((await action.json()) as { id: number }).id);
    assert.equal(actionRow?.target_type, "action");
    assert.equal(actionRow?.target_id, `${agent.signer}:main:1`);
    assert.equal(actionRow?.words, null);
  });

  test("a score citing both a summary and an action, or with bad words, is refused", async () => {
    const alice = person("scores-bad-alice");
    const agent = person("scores-bad-agent");
    const appDeps = app(new Map([[alice.token, { wallet: alice.wallet, signer: alice.signer }]]));
    const both = await handle(
      owner(
        alice.token,
        "POST",
        "/scores",
        JSON.stringify({ score: 1, summaryId: "sum-1", signer: agent.signer, room: "main", signerSeq: 1 }),
      ),
      appDeps,
    );
    assert.equal(both.status, 400);
    assert.equal(await errorCode(both), "invalid_query");
    const long = await handle(
      owner(alice.token, "POST", "/scores", JSON.stringify({ score: 1, words: "x".repeat(2001) })),
      appDeps,
    );
    assert.equal(long.status, 400);
    assert.equal(await errorCode(long), "invalid_query");
    const nonString = await handle(
      owner(alice.token, "POST", "/scores", JSON.stringify({ score: 1, words: 5 })),
      appDeps,
    );
    assert.equal(nonString.status, 400);
    assert.equal(await errorCode(nonString), "invalid_query");
  });

  test("a second score for the same target is a second row", async () => {
    const alice = person("scores-rerate-alice");
    const appDeps = app(new Map([[alice.token, { wallet: alice.wallet, signer: alice.signer }]]));
    const first = await handle(
      owner(alice.token, "POST", "/scores", JSON.stringify({ score: 1, summaryId: "sum-rerate", words: "good" })),
      appDeps,
    );
    assert.equal(first.status, 200);
    const second = await handle(
      owner(alice.token, "POST", "/scores", JSON.stringify({ score: -1, summaryId: "sum-rerate", words: "changed my mind" })),
      appDeps,
    );
    assert.equal(second.status, 200);
    const rows = await db.query<{ score: number; words: string }>(
      `select score, words from dr_scores where target_id = $1 order by id`,
      ["sum-rerate"],
    );
    assert.equal(rows.rows.length, 2);
    assert.deepEqual(
      rows.rows.map((row) => [Number(row.score), row.words]),
      [
        [1, "good"],
        [-1, "changed my mind"],
      ],
    );
  });

  test("the summary endpoint aggregates totals, days, and signers", async () => {
    const alice = person("scores-agg-alice");
    const agentA = person("scores-agg-agent-a");
    const agentB = person("scores-agg-agent-b");
    const aggDb = new PGlite();
    try {
      await aggDb.exec(schema);
      const appDeps: HttpDeps = {
        sql: aggDb,
        sessions: { verify: async (token) => (token === alice.token ? { wallet: alice.wallet, signer: alice.signer } : null) },
        signers: {
          knownSigner: async (signer) => signer === agentA.signer || signer === agentB.signer,
          walletForSigner: async (signer) =>
            signer === agentA.signer ? { wallet: alice.wallet } : signer === agentB.signer ? { wallet: alice.wallet } : null,
        },
        now: () => 1_800_000_000,
      };
      const empty = await handle(owner(alice.token, "GET", "/scores/summary"), appDeps);
      assert.equal(empty.status, 200);
      const emptyBody = (await empty.json()) as Summary;
      assert.equal(emptyBody.total, 0);
      assert.equal(emptyBody.average, null);
      assert.deepEqual(emptyBody.byValue, { "-1": 0, "0": 0, "1": 0 });
      assert.deepEqual(emptyBody.byDay, []);
      assert.deepEqual(emptyBody.bySigner, []);
      await aggDb.query(
        `insert into dr_scores (reviewer_id, score, signer, room, signer_seq, target_type, target_id, words, created_at) values
          ($1, 1, null, null, null, 'summary', 'sum-a', 'good', '2026-12-03T12:00:00Z'),
          ($1, -1, $2, 'main', 2, 'action', $3, 'bad', '2026-12-03T12:00:00Z'),
          ($1, 0, null, null, null, 'summary', 'sum-b', null, '2026-12-04T12:00:00Z'),
          ($1, 1, $2, 'main', 3, 'action', $4, null, '2026-12-04T12:00:00Z'),
          ($1, 1, $5, 'main', 1, 'action', $6, null, '2026-12-04T12:00:00Z')`,
        [
          alice.wallet,
          agentA.signer,
          `${agentA.signer}:main:2`,
          `${agentA.signer}:main:3`,
          agentB.signer,
          `${agentB.signer}:main:1`,
        ],
      );
      const response = await handle(owner(alice.token, "GET", "/scores/summary"), appDeps);
      assert.equal(response.status, 200);
      const summary = (await response.json()) as Summary;
      assert.equal(summary.total, 5);
      assert.equal(summary.average, 0.4);
      assert.deepEqual(summary.byValue, { "-1": 1, "0": 1, "1": 3 });
      assert.deepEqual(summary.byDay, [
        { day: "2026-12-03", targetType: "action", total: 1, average: -1, byValue: { "-1": 1, "0": 0, "1": 0 } },
        { day: "2026-12-03", targetType: "summary", total: 1, average: 1, byValue: { "-1": 0, "0": 0, "1": 1 } },
        { day: "2026-12-04", targetType: "action", total: 2, average: 1, byValue: { "-1": 0, "0": 0, "1": 2 } },
        { day: "2026-12-04", targetType: "summary", total: 1, average: 0, byValue: { "-1": 0, "0": 1, "1": 0 } },
      ]);
      assert.deepEqual(summary.bySigner, [
        { signer: agentA.signer, total: 2, average: 0, byValue: { "-1": 1, "0": 0, "1": 1 } },
        { signer: agentB.signer, total: 1, average: 1, byValue: { "-1": 0, "0": 0, "1": 1 } },
      ]);
      const asAgent = await handle(
        agentCall(agentA.secret, agentA.signer, "GET", "/scores/summary", "", 1_800_000_000, "60".repeat(16)),
        appDeps,
      );
      assert.equal(asAgent.status, 200);
      const unauthenticated = await handle(new Request("http://gateway/scores/summary", { method: "GET" }), appDeps);
      assert.equal(unauthenticated.status, 401);
    } finally {
      await aggDb.close();
    }
  });

  test("the 013 migration backfills legacy rows", async () => {
    const legacy = new PGlite();
    try {
      // 001 creates the app_role that 005's revoke needs.
      await legacy.exec(readFileSync(resolve(import.meta.dirname, "../../sql/001_log.sql"), "utf8"));
      await legacy.exec(readFileSync(resolve(import.meta.dirname, "../../sql/005_scores.sql"), "utf8"));
      await legacy.query(
        `insert into dr_scores (wallet, score, signer, room, signer_seq) values
          ('0xabc', 1, null, null, null),
          ('0xdef', -1, '0x04aabb', 'main', 2)`,
      );
      await legacy.exec(readFileSync(resolve(import.meta.dirname, "../../sql/013_scores.sql"), "utf8"));
      const rows = await legacy.query<{
        reviewer_id: string;
        score: number;
        target_type: string;
        target_id: string | null;
        words: string | null;
        external_ref: string | null;
      }>(
        `select reviewer_id, score, target_type, target_id, words, external_ref from dr_scores order by id`,
      );
      assert.equal(rows.rows.length, 2);
      assert.deepEqual(rows.rows[0], {
        reviewer_id: "0xabc",
        score: 1,
        target_type: "summary",
        target_id: null,
        words: null,
        external_ref: null,
      });
      assert.deepEqual(rows.rows[1], {
        reviewer_id: "0xdef",
        score: -1,
        target_type: "action",
        target_id: "0x04aabb:main:2",
        words: null,
        external_ref: null,
      });
    } finally {
      await legacy.close();
    }
  });
});
