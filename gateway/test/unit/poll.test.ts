import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { after, before, describe, test } from "node:test";
import { p256 } from "@noble/curves/p256";
import { PGlite } from "@electric-sql/pglite";
import { Identity } from "@semaphore-protocol/identity";
import { Group } from "@semaphore-protocol/group";
import { generateProof } from "@semaphore-protocol/proof";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { toHex, type Hex } from "viem";
import { kernelWalletAddress, signAgentRequest } from "@dealroom/protocol";
import { gatewaySigner, type GatewaySigner } from "../../src/gateway-signer";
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
  readFileSync(resolve(import.meta.dirname, "../../sql/014_ballot_revision.sql"), "utf8"),
].join("\n");

let db: PGlite;
let now = 1_800_000_000;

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

function voter() {
  return { identity: new Identity() };
}

type Member = ReturnType<typeof person> & { vote: ReturnType<typeof voter> };

function deps(
  sessions: Map<string, { wallet: string; signer: string }>,
  signers: SignerDirectory,
  gateway: GatewaySigner,
): HttpDeps {
  return {
    sql: db,
    sessions: { verify: async (token) => sessions.get(token) ?? null },
    signers,
    now: () => now,
    gateway,
  };
}

function app(sessions: Map<string, { wallet: string; signer: string }>, agentWallets?: Map<string, string>): HttpDeps {
  const gateway = gatewaySigner(toHex(p256.utils.randomPrivateKey()));
  const signers: SignerDirectory = {
    knownSigner: async (signer) => (agentWallets?.get(signer.toLowerCase()) ?? null) !== null,
    walletForSigner: async (signer) => {
      const wallet = agentWallets?.get(signer.toLowerCase());
      return wallet ? { wallet } : null;
    },
  };
  return deps(sessions, signers, gateway);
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

async function body<T>(response: Response): Promise<T> {
  return (await response.json()) as T;
}

async function makeGroup(
  appDeps: HttpDeps,
  admin: ReturnType<typeof person>,
  members: ReturnType<typeof person>[],
): Promise<string> {
  const created = await handle(owner(admin.token, "POST", "/groups"), appDeps);
  assert.equal(created.status, 200);
  const { groupId } = await body<{ groupId: string }>(created);
  for (const member of members) {
    const added = await handle(
      owner(admin.token, "POST", `/groups/${groupId}/members`, JSON.stringify({ wallet: member.checksum })),
      appDeps,
    );
    assert.equal(added.status, 200);
  }
  return groupId;
}

async function registerTree(
  appDeps: HttpDeps,
  admin: ReturnType<typeof person>,
  groupId: string,
  members: Member[],
): Promise<void> {
  for (const member of members) {
    const added = await handle(
      owner(
        admin.token,
        "POST",
        `/groups/${groupId}/tree/members`,
        JSON.stringify({ wallet: member.checksum, commitment: member.vote.identity.commitment.toString() }),
      ),
      appDeps,
    );
    assert.equal(added.status, 200, JSON.stringify(await added.clone().json()));
  }
}

function treeGroup(members: Member[]): Group {
  return new Group(members.map((member) => member.vote.identity.commitment));
}

async function openPoll(
  appDeps: HttpDeps,
  admin: ReturnType<typeof person>,
  groupId: string,
  deadline: number,
): Promise<{ pollId: string; root: string; quorum: number; memberCount: number }> {
  const opened = await handle(
    owner(admin.token, "POST", `/groups/${groupId}/polls`, JSON.stringify({ question: "Run the Hero contest this week?", deadline })),
    appDeps,
  );
  assert.equal(opened.status, 200, JSON.stringify(await opened.clone().json()));
  return body(opened);
}

async function cast(
  appDeps: HttpDeps,
  member: Member,
  group: Group,
  groupId: string,
  pollId: string,
  vote: "yes" | "no" | "abstain",
  revision = 1,
): Promise<Response> {
  const proof = await generateProof(member.vote.identity, group, `${vote}:${revision}`, pollId);
  return handle(
    owner(
      member.token,
      "POST",
      `/groups/${groupId}/polls/${pollId}/ballots`,
      JSON.stringify({ vote, revision, proof }),
    ),
    appDeps,
  );
}

type PollView = {
  pollId: string;
  status: string;
  tally: { yes: number; no: number; abstain: number };
  nonAbstain: number;
  quorumReached: boolean;
  passed: boolean;
  result: { yes: number; no: number; abstain: number; passed: boolean } | null;
};

async function tally(appDeps: HttpDeps, token: string, groupId: string, pollId: string): Promise<PollView> {
  const response = await handle(owner(token, "GET", `/groups/${groupId}/polls/${pollId}`), appDeps);
  assert.equal(response.status, 200);
  return body(response);
}

async function withTime<T>(next: number, fn: () => Promise<T>): Promise<T> {
  const saved = now;
  now = next;
  try {
    return await fn();
  } finally {
    now = saved;
  }
}

function setup(): { alice: Member; bob: Member; carol: Member; sessions: Map<string, { wallet: string; signer: string }>; appDeps: HttpDeps } {
  const alice = { ...person("alice"), vote: voter() };
  const bob = { ...person("bob"), vote: voter() };
  const carol = { ...person("carol"), vote: voter() };
  const sessions = new Map([
    [alice.token, { wallet: alice.wallet, signer: alice.signer }],
    [bob.token, { wallet: bob.wallet, signer: bob.signer }],
    [carol.token, { wallet: carol.wallet, signer: carol.signer }],
  ]);
  return { alice, bob, carol, sessions, appDeps: app(sessions) };
}

describe("the first binary poll", { timeout: 180_000 }, () => {
  test("the admin registers the tree and opens a poll that freezes the root", async () => {
    const { alice, bob, carol, sessions, appDeps } = setup();
    const groupId = await makeGroup(appDeps, alice, [bob, carol]);
    await registerTree(appDeps, alice, groupId, [alice, bob, carol]);
    const group = treeGroup([alice, bob, carol]);

    const tree = await handle(owner(alice.token, "GET", `/groups/${groupId}/tree`), appDeps);
    assert.equal(tree.status, 200);
    const treeBody = await body<{ root: string; memberCount: number; members: { wallet: string; position: number }[] }>(tree);
    assert.equal(treeBody.root, group.root.toString());
    assert.equal(treeBody.memberCount, 3);
    assert.deepEqual(treeBody.members.map((member) => member.position), [0, 1, 2]);

    const opened = await openPoll(appDeps, alice, groupId, now + 3600);
    assert.match(opened.pollId, /^pol_[0-9a-f]{16}$/);
    assert.equal(opened.root, group.root.toString());
    assert.equal(opened.quorum, 2);
    assert.equal(opened.memberCount, 3);

    const main = await handle(owner(bob.token, "GET", `/groups/${groupId}/rooms/main/messages?after=0`), appDeps);
    assert.equal(main.status, 200);
    const page = await body<{ messages: { envelope: { body: { kind: string; pollId: string; root: string } } }[] }>(main);
    const announcement = page.messages.find((message) => message.envelope.body.kind === "poll-open");
    assert.ok(announcement);
    assert.equal(announcement.envelope.body.pollId, opened.pollId);
    assert.equal(announcement.envelope.body.root, group.root.toString());

    const byMember = await handle(
      owner(bob.token, "POST", `/groups/${groupId}/polls`, JSON.stringify({ question: "Nope", deadline: now + 3600 })),
      appDeps,
    );
    assert.equal(byMember.status, 403);
    assert.equal(await errorCode(byMember), "forbidden");

    const past = await handle(
      owner(alice.token, "POST", `/groups/${groupId}/polls`, JSON.stringify({ question: "Late", deadline: now - 1 })),
      appDeps,
    );
    assert.equal(past.status, 400);
    assert.equal(await errorCode(past), "invalid_query");
  });

  test("open with an empty tree is refused, and an agent cannot open", async () => {
    const { alice, bob, sessions, appDeps } = setup();
    const groupId = await makeGroup(appDeps, alice, [bob]);
    const empty = await handle(
      owner(alice.token, "POST", `/groups/${groupId}/polls`, JSON.stringify({ question: "Run it?", deadline: now + 3600 })),
      appDeps,
    );
    assert.equal(empty.status, 409);
    assert.equal(await errorCode(empty), "empty_tree");

    const secret = p256.utils.randomPrivateKey();
    const signer = toHex(p256.getPublicKey(secret, false));
    const agentWallets = new Map([[signer.toLowerCase(), alice.wallet]]);
    const agentApp = app(sessions, agentWallets);
    const nonce = "cc".repeat(16);
    const denied = await handle(
      agentCall(secret, signer, "POST", `/groups/${groupId}/polls`, JSON.stringify({ question: "Run it?", deadline: now + 3600 }), now, nonce),
      agentApp,
    );
    assert.equal(denied.status, 403);
    assert.equal(await errorCode(denied), "forbidden");
  });

  test("a valid ballot verifies and counts, and a changed vote supersedes", async () => {
    const { alice, bob, carol, appDeps } = setup();
    const groupId = await makeGroup(appDeps, alice, [bob, carol]);
    await registerTree(appDeps, alice, groupId, [alice, bob, carol]);
    const group = treeGroup([alice, bob, carol]);
    const { pollId } = await openPoll(appDeps, alice, groupId, now + 3600);

    const yesProof = await generateProof(alice.vote.identity, group, "yes:1", pollId);
    const first = await handle(
      owner(alice.token, "POST", `/groups/${groupId}/polls/${pollId}/ballots`, JSON.stringify({ vote: "yes", revision: 1, proof: yesProof })),
      appDeps,
    );
    assert.equal(first.status, 200, JSON.stringify(await first.clone().json()));
    const receipt = await body<{ pollId: string; nullifier: string; seq: number; hash: string }>(first);
    assert.equal(receipt.pollId, pollId);
    assert.match(receipt.hash, /^0x[0-9a-f]{64}$/);

    let view = await tally(appDeps, bob.token, groupId, pollId);
    assert.deepEqual(view.tally, { yes: 1, no: 0, abstain: 0 });
    assert.equal(view.nonAbstain, 1);
    assert.equal(view.quorumReached, false);
    assert.equal(view.passed, false);

    const changed = await cast(appDeps, alice, group, groupId, pollId, "no", 2);
    assert.equal(changed.status, 200);
    view = await tally(appDeps, bob.token, groupId, pollId);
    assert.deepEqual(view.tally, { yes: 0, no: 1, abstain: 0 });

    const replay = await handle(
      owner(bob.token, "POST", `/groups/${groupId}/polls/${pollId}/ballots`, JSON.stringify({ vote: "yes", revision: 1, proof: yesProof })),
      appDeps,
    );
    assert.equal(replay.status, 409);
    assert.equal(await errorCode(replay), "stale_ballot");
    view = await tally(appDeps, bob.token, groupId, pollId);
    assert.deepEqual(view.tally, { yes: 0, no: 1, abstain: 0 });

    const again = await cast(appDeps, alice, group, groupId, pollId, "no", 2);
    assert.equal(again.status, 409);
    assert.equal(await errorCode(again), "stale_ballot");
    view = await tally(appDeps, bob.token, groupId, pollId);
    assert.deepEqual(view.tally, { yes: 0, no: 1, abstain: 0 });

    const rows = await db.query<{ count: string }>(
      `select count(*) as count from dr_nullifiers where poll_id = $1`,
      [pollId],
    );
    assert.equal(Number(rows.rows[0]?.count), 1);

    const room = await handle(owner(bob.token, "GET", `/groups/${groupId}/rooms/poll:${pollId}/messages?after=0`), appDeps);
    assert.equal(room.status, 200);
    const ballots = await body<{ messages: { envelope: { body: { kind: string; vote: string; revision: number; nullifier: string } } }[] }>(room);
    assert.equal(ballots.messages.length, 2);
    assert.ok(ballots.messages.every((message) => message.envelope.body.kind === "ballot"));
    assert.ok(ballots.messages.every((message) => message.envelope.body.nullifier === receipt.nullifier));
    assert.deepEqual(ballots.messages.map((message) => message.envelope.body.vote), ["yes", "no"]);
    assert.deepEqual(ballots.messages.map((message) => message.envelope.body.revision), [1, 2]);
  });

  test("tally, quorum, and passed follow the latest ballot per nullifier", async () => {
    const { alice, bob, carol, appDeps } = setup();
    const groupId = await makeGroup(appDeps, alice, [bob, carol]);
    await registerTree(appDeps, alice, groupId, [alice, bob, carol]);
    const group = treeGroup([alice, bob, carol]);
    const { pollId } = await openPoll(appDeps, alice, groupId, now + 3600);

    assert.equal((await cast(appDeps, alice, group, groupId, pollId, "yes")).status, 200);
    let view = await tally(appDeps, alice.token, groupId, pollId);
    assert.equal(view.quorumReached, false);
    assert.equal(view.passed, false);

    assert.equal((await cast(appDeps, bob, group, groupId, pollId, "yes")).status, 200);
    view = await tally(appDeps, alice.token, groupId, pollId);
    assert.equal(view.quorumReached, true);
    assert.equal(view.passed, true);

    assert.equal((await cast(appDeps, carol, group, groupId, pollId, "no")).status, 200);
    view = await tally(appDeps, alice.token, groupId, pollId);
    assert.deepEqual(view.tally, { yes: 2, no: 1, abstain: 0 });
    assert.equal(view.passed, true);

    assert.equal((await cast(appDeps, bob, group, groupId, pollId, "no", 2)).status, 200);
    view = await tally(appDeps, alice.token, groupId, pollId);
    assert.deepEqual(view.tally, { yes: 1, no: 2, abstain: 0 });
    assert.equal(view.passed, false);

    assert.equal((await cast(appDeps, carol, group, groupId, pollId, "abstain", 2)).status, 200);
    view = await tally(appDeps, alice.token, groupId, pollId);
    assert.deepEqual(view.tally, { yes: 1, no: 1, abstain: 1 });
    assert.equal(view.nonAbstain, 2);
    assert.equal(view.quorumReached, true);
    assert.equal(view.passed, false);
  });

  test("an agent cannot vote, and a proof from outside the tree is rejected", async () => {
    const { alice, bob, carol, sessions, appDeps } = setup();
    const groupId = await makeGroup(appDeps, alice, [bob, carol]);
    await registerTree(appDeps, alice, groupId, [alice, bob, carol]);
    const group = treeGroup([alice, bob, carol]);
    const { pollId } = await openPoll(appDeps, alice, groupId, now + 3600);

    const secret = p256.utils.randomPrivateKey();
    const signer = toHex(p256.getPublicKey(secret, false));
    const agentWallets = new Map([[signer.toLowerCase(), alice.wallet]]);
    const agentApp = app(sessions, agentWallets);
    const proof = await generateProof(alice.vote.identity, group, "yes:1", pollId);
    const nonce = "dd".repeat(16);
    const denied = await handle(
      agentCall(
        secret,
        signer,
        "POST",
        `/groups/${groupId}/polls/${pollId}/ballots`,
        JSON.stringify({ vote: "yes", revision: 1, proof }),
        now,
        nonce,
      ),
      agentApp,
    );
    assert.equal(denied.status, 403);
    assert.equal(await errorCode(denied), "forbidden");

    const outsider = voter();
    const otherGroup = new Group([outsider.identity.commitment]);
    const foreign = await generateProof(outsider.identity, otherGroup, "yes:1", pollId);
    const rejected = await handle(
      owner(alice.token, "POST", `/groups/${groupId}/polls/${pollId}/ballots`, JSON.stringify({ vote: "yes", revision: 1, proof: foreign })),
      appDeps,
    );
    assert.equal(rejected.status, 400);
    assert.equal(await errorCode(rejected), "invalid_proof");

    const tampered = await generateProof(alice.vote.identity, group, "yes:1", pollId);
    const points = [...tampered.points];
    points[0] = (BigInt(points[0]!) + 1n).toString();
    const broken = await handle(
      owner(alice.token, "POST", `/groups/${groupId}/polls/${pollId}/ballots`, JSON.stringify({ vote: "yes", revision: 1, proof: { ...tampered, points } })),
      appDeps,
    );
    assert.equal(broken.status, 400);
    assert.equal(await errorCode(broken), "invalid_proof");

    const mismatched = await generateProof(alice.vote.identity, group, "yes:1", pollId);
    const wrongVote = await handle(
      owner(alice.token, "POST", `/groups/${groupId}/polls/${pollId}/ballots`, JSON.stringify({ vote: "no", revision: 1, proof: mismatched })),
      appDeps,
    );
    assert.equal(wrongVote.status, 400);
    assert.equal(await errorCode(wrongVote), "invalid_proof");
  });

  test("a proof for one poll does not count in another", async () => {
    const { alice, bob, carol, appDeps } = setup();
    const groupId = await makeGroup(appDeps, alice, [bob, carol]);
    await registerTree(appDeps, alice, groupId, [alice, bob, carol]);
    const group = treeGroup([alice, bob, carol]);
    const first = await openPoll(appDeps, alice, groupId, now + 3600);
    const second = await openPoll(appDeps, alice, groupId, now + 3600);
    assert.notEqual(first.pollId, second.pollId);

    const proof = await generateProof(alice.vote.identity, group, "yes:1", first.pollId);
    const crossed = await handle(
      owner(alice.token, "POST", `/groups/${groupId}/polls/${second.pollId}/ballots`, JSON.stringify({ vote: "yes", revision: 1, proof })),
      appDeps,
    );
    assert.equal(crossed.status, 400);
    assert.equal(await errorCode(crossed), "invalid_proof");

    const counted = await cast(appDeps, alice, group, groupId, first.pollId, "yes");
    assert.equal(counted.status, 200);
  });

  test("close needs the deadline and the admin, and ballots stop after close", async () => {
    const { alice, bob, carol, appDeps } = setup();
    const groupId = await makeGroup(appDeps, alice, [bob, carol]);
    await registerTree(appDeps, alice, groupId, [alice, bob, carol]);
    const group = treeGroup([alice, bob, carol]);
    const { pollId } = await openPoll(appDeps, alice, groupId, now + 100);

    const early = await handle(owner(alice.token, "POST", `/groups/${groupId}/polls/${pollId}/close`, ""), appDeps);
    assert.equal(early.status, 409);
    assert.equal(await errorCode(early), "deadline_not_reached");

    assert.equal((await cast(appDeps, alice, group, groupId, pollId, "yes")).status, 200);
    assert.equal((await cast(appDeps, bob, group, groupId, pollId, "no")).status, 200);

    await withTime(now + 101, async () => {
      const byMember = await handle(owner(bob.token, "POST", `/groups/${groupId}/polls/${pollId}/close`, ""), appDeps);
      assert.equal(byMember.status, 403);
      assert.equal(await errorCode(byMember), "forbidden");

      const closed = await handle(owner(alice.token, "POST", `/groups/${groupId}/polls/${pollId}/close`, ""), appDeps);
      assert.equal(closed.status, 200);
      const result = await body<{ pollId: string; status: string; result: { yes: number; no: number; abstain: number; quorumReached: boolean; passed: boolean } }>(closed);
      assert.equal(result.status, "closed");
      assert.deepEqual(
        { yes: result.result.yes, no: result.result.no, abstain: result.result.abstain },
        { yes: 1, no: 1, abstain: 0 },
      );
      assert.equal(result.result.quorumReached, true);
      assert.equal(result.result.passed, false);

      const view = await tally(appDeps, alice.token, groupId, pollId);
      assert.equal(view.status, "closed");
      assert.deepEqual(view.result, result.result);

      const late = await cast(appDeps, carol, group, groupId, pollId, "yes");
      assert.equal(late.status, 409);
      assert.equal(await errorCode(late), "poll_closed");

      const again = await handle(owner(alice.token, "POST", `/groups/${groupId}/polls/${pollId}/close`, ""), appDeps);
      assert.equal(again.status, 409);
      assert.equal(await errorCode(again), "poll_closed");

      const main = await handle(owner(bob.token, "GET", `/groups/${groupId}/rooms/main/messages?after=0`), appDeps);
      const page = await body<{ messages: { envelope: { body: { kind: string; pollId: string } } }[] }>(main);
      assert.ok(page.messages.some((message) => message.envelope.body.kind === "poll-closed" && message.envelope.body.pollId === pollId));
    });
  });

  test("a ballot after the deadline is rejected", async () => {
    const { alice, bob, carol, appDeps } = setup();
    const groupId = await makeGroup(appDeps, alice, [bob, carol]);
    await registerTree(appDeps, alice, groupId, [alice, bob, carol]);
    const group = treeGroup([alice, bob, carol]);
    const { pollId } = await openPoll(appDeps, alice, groupId, now + 100);
    await withTime(now + 101, async () => {
      const late = await cast(appDeps, alice, group, groupId, pollId, "yes");
      assert.equal(late.status, 409);
      assert.equal(await errorCode(late), "poll_closed");
    });
  });

  test("the poll room is read-only for members and listed in rooms", async () => {
    const { alice, bob, carol, appDeps } = setup();
    const groupId = await makeGroup(appDeps, alice, [bob, carol]);
    await registerTree(appDeps, alice, groupId, [alice, bob, carol]);
    const group = treeGroup([alice, bob, carol]);
    const { pollId } = await openPoll(appDeps, alice, groupId, now + 3600);
    assert.equal((await cast(appDeps, alice, group, groupId, pollId, "yes")).status, 200);

    const room = await handle(owner(bob.token, "GET", `/groups/${groupId}/rooms/poll:${pollId}/messages?after=0`), appDeps);
    assert.equal(room.status, 200);
    const page = await body<{ messages: { envelope: { body: { kind: string } } }[] }>(room);
    assert.equal(page.messages.length, 1);
    assert.equal(page.messages[0]?.envelope.body.kind, "ballot");

    const head = await handle(owner(bob.token, "GET", `/groups/${groupId}/rooms/poll:${pollId}/head`), appDeps);
    assert.equal(head.status, 200);

    const posted = await handle(
      owner(bob.token, "POST", `/groups/${groupId}/rooms/poll:${pollId}/messages`, JSON.stringify({})),
      appDeps,
    );
    assert.equal(posted.status, 403);
    assert.equal(await errorCode(posted), "forbidden");

    const rooms = await handle(owner(bob.token, "GET", "/rooms"), appDeps);
    assert.equal(rooms.status, 200);
    const listed = await body<{ rooms: { room: string; kind: string }[] }>(rooms);
    assert.ok(listed.rooms.some((entry) => entry.room === `poll:${pollId}` && entry.kind === "poll"));

    const stranger = person("stranger");
    const strangerSessions = new Map([[stranger.token, { wallet: stranger.wallet, signer: stranger.signer }]]);
    const strangerApp = app(strangerSessions);
    const denied = await handle(owner(stranger.token, "GET", `/groups/${groupId}/polls/${pollId}`), strangerApp);
    assert.equal(denied.status, 403);
    assert.equal(await errorCode(denied), "not_member");
  });

  test("tree rotation changes the root and the frozen poll still takes old proofs", async () => {
    const { alice, bob, carol, appDeps } = setup();
    const groupId = await makeGroup(appDeps, alice, [bob, carol]);
    await registerTree(appDeps, alice, groupId, [alice, bob, carol]);
    const before = treeGroup([alice, bob, carol]);
    const { pollId: firstPoll } = await openPoll(appDeps, alice, groupId, now + 3600);

    const bobAgain = voter();
    const rotated = await handle(
      owner(alice.token, "POST", `/groups/${groupId}/tree/members`, JSON.stringify({ wallet: bob.checksum, commitment: bobAgain.identity.commitment.toString() })),
      appDeps,
    );
    assert.equal(rotated.status, 200);
    const rotatedBody = await body<{ action: string; root: string; memberCount: number; position: number }>(rotated);
    assert.equal(rotatedBody.action, "rotate");
    assert.equal(rotatedBody.position, 1);
    assert.equal(rotatedBody.memberCount, 3);
    assert.notEqual(rotatedBody.root, before.root.toString());

    const after = new Group([alice.vote.identity.commitment, bobAgain.identity.commitment, carol.vote.identity.commitment]);
    assert.equal(rotatedBody.root, after.root.toString());
    const { pollId: secondPoll, root } = await openPoll(appDeps, alice, groupId, now + 3600);
    assert.equal(root, after.root.toString());

    const oldProof = await cast(appDeps, alice, before, groupId, firstPoll, "yes");
    assert.equal(oldProof.status, 200);
    const newProof = await cast(appDeps, alice, after, groupId, secondPoll, "yes");
    assert.equal(newProof.status, 200);

    const removed = await handle(owner(alice.token, "DELETE", `/groups/${groupId}/tree/members/${carol.checksum}`), appDeps);
    assert.equal(removed.status, 200);
    const removedBody = await body<{ memberCount: number }>(removed);
    assert.equal(removedBody.memberCount, 2);
    const tree = await handle(owner(alice.token, "GET", `/groups/${groupId}/tree`), appDeps);
    const treeBody = await body<{ members: { wallet: string; position: number }[] }>(tree);
    assert.deepEqual(treeBody.members.map((member) => member.position), [0, 1]);

    const missing = await handle(owner(alice.token, "DELETE", `/groups/${groupId}/tree/members/${carol.checksum}`), appDeps);
    assert.equal(missing.status, 404);
    assert.equal(await errorCode(missing), "unknown_commitment");

    const byMember = await handle(
      owner(bob.token, "POST", `/groups/${groupId}/tree/members`, JSON.stringify({ wallet: carol.checksum, commitment: carol.vote.identity.commitment.toString() })),
      appDeps,
    );
    assert.equal(byMember.status, 403);
    assert.equal(await errorCode(byMember), "forbidden");

    const stranger = person("stranger");
    const notMember = await handle(
      owner(alice.token, "POST", `/groups/${groupId}/tree/members`, JSON.stringify({ wallet: stranger.checksum, commitment: "123" })),
      appDeps,
    );
    assert.equal(notMember.status, 400);
    assert.equal(await errorCode(notMember), "invalid_query");
  });

  test("a commitment registered for two wallets is a conflict", async () => {
    const { alice, bob, appDeps } = setup();
    const groupId = await makeGroup(appDeps, alice, [bob]);
    await registerTree(appDeps, alice, groupId, [alice]);
    const duplicate = await handle(
      owner(
        alice.token,
        "POST",
        `/groups/${groupId}/tree/members`,
        JSON.stringify({ wallet: bob.checksum, commitment: alice.vote.identity.commitment.toString() }),
      ),
      appDeps,
    );
    assert.equal(duplicate.status, 409);
    assert.equal(await errorCode(duplicate), "conflict");
    const tree = await handle(owner(alice.token, "GET", `/groups/${groupId}/tree`), appDeps);
    const treeBody = await body<{ memberCount: number; members: { wallet: string }[] }>(tree);
    assert.equal(treeBody.memberCount, 1);
    assert.deepEqual(
      treeBody.members.map((member) => member.wallet),
      [alice.wallet],
    );
  });

  test("a poll does not open until every member is registered", async () => {
    const { alice, bob, carol, appDeps } = setup();
    const groupId = await makeGroup(appDeps, alice, [bob, carol]);
    await registerTree(appDeps, alice, groupId, [alice, bob]);
    const opened = await handle(
      owner(alice.token, "POST", `/groups/${groupId}/polls`, JSON.stringify({ question: "Run it?", deadline: now + 3600 })),
      appDeps,
    );
    assert.equal(opened.status, 409);
    assert.equal(await errorCode(opened), "incomplete_tree");
  });

  test("removing a member drops their commitment and the open poll keeps its root", async () => {
    const { alice, bob, carol, appDeps } = setup();
    const groupId = await makeGroup(appDeps, alice, [bob, carol]);
    await registerTree(appDeps, alice, groupId, [alice, bob, carol]);
    const before = treeGroup([alice, bob, carol]);
    const { pollId } = await openPoll(appDeps, alice, groupId, now + 3600);
    const proof = await generateProof(carol.vote.identity, before, "yes:1", pollId);

    // Carol has an agent connected. Removing her must clear the agent row
    // too, so a stale row can never authorize afterward.
    await db.query(
      `insert into dr_endpoints (wallet, endpoint_url, agent_public_key, quorum_id) values ($1, $2, $3, $4)`,
      [carol.wallet, "https://agent.example/carol", carol.signer, "quorum-carol"],
    );
    const removed = await handle(owner(alice.token, "DELETE", `/groups/${groupId}/members/${carol.checksum}`), appDeps);
    assert.equal(removed.status, 200, JSON.stringify(await removed.clone().json()));
    assert.deepEqual(await body<{ groupId: string; wallet: string }>(removed), { groupId, wallet: carol.wallet });
    const endpoints = await db.query(`select wallet from dr_endpoints where wallet = $1`, [carol.wallet]);
    assert.equal(endpoints.rows.length, 0);

    const remaining = new Group([alice.vote.identity.commitment, bob.vote.identity.commitment]);
    const tree = await handle(owner(alice.token, "GET", `/groups/${groupId}/tree`), appDeps);
    const treeBody = await body<{ root: string; memberCount: number; members: { wallet: string }[] }>(tree);
    assert.equal(treeBody.memberCount, 2);
    assert.equal(treeBody.root, remaining.root.toString());
    assert.deepEqual(
      treeBody.members.map((member) => member.wallet),
      [alice.wallet, bob.wallet],
    );

    const counted = await handle(
      owner(carol.token, "POST", `/groups/${groupId}/polls/${pollId}/ballots`, JSON.stringify({ vote: "yes", revision: 1, proof })),
      appDeps,
    );
    assert.equal(counted.status, 200, JSON.stringify(await counted.clone().json()));
    const view = await tally(appDeps, alice.token, groupId, pollId);
    assert.deepEqual(view.tally, { yes: 1, no: 0, abstain: 0 });

    const next = await openPoll(appDeps, alice, groupId, now + 3600);
    assert.equal(next.root, remaining.root.toString());
    assert.equal(next.memberCount, 2);
    assert.equal(next.quorum, 1);

    const main = await handle(owner(alice.token, "GET", `/groups/${groupId}/rooms/main/messages?after=0`), appDeps);
    const page = await body<{ messages: { envelope: { body: { kind: string; action?: string; wallet?: string } } }[] }>(main);
    assert.ok(
      page.messages.some(
        (message) =>
          message.envelope.body.kind === "tree-change" &&
          message.envelope.body.action === "remove" &&
          message.envelope.body.wallet === carol.wallet,
      ),
    );
  });
});
