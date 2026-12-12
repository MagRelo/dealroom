/**
 * The first binary poll. The admin opens a poll from a Privy owner session,
 * freezing the current member tree. A member votes from a Privy owner session
 * by submitting a Semaphore proof; an agent signer is rejected. The tally
 * counts the latest ballot per nullifier. See docs/voting.md.
 *
 * Message and scope are strings. The message is `<vote>:<revision>`
 * (`yes:1`, `no:2`, `abstain:3`). Semaphore packs a short string as
 * left-aligned ASCII into a uint256, so the proof's message and scope
 * are the decimal strings of those packed values. The gateway checks
 * them against the same packing before verifying. A ballot counts only
 * when its revision is strictly higher than the one stored for that
 * nullifier, so a replay of an older public proof does not replace it.
 */
import { Group } from "@semaphore-protocol/group";
import { verifyProof, type SemaphoreProof } from "@semaphore-protocol/proof";
import { getAddress } from "viem";
import { type GatewaySigner } from "./gateway-signer";
import { appendGatewayReceiptInTx, type Queryable, type Sql } from "./log";

export const POLL_OPTIONS = ["yes", "no"] as const;
export type Vote = "yes" | "no" | "abstain";
const VOTES: readonly string[] = ["yes", "no", "abstain"];

const DECIMAL = /^\d+$/;
const COMMITMENT = /^\d+$/;
const QUESTION_MAX = 2000;

export type PollResult = {
  status: number;
  body: Record<string, unknown> | { error: { code: string; message: string } };
};

type PollRow = {
  poll_id: string;
  group_id: string;
  question: string;
  deadline: number | string;
  root: string;
  quorum: number | string;
  member_count: number | string;
  status: string;
  closed_at: number | string | null;
  result: Record<string, unknown> | string | null;
};

type TreeRow = {
  wallet: string;
  commitment: string;
  position: number | string;
};

/** Left-aligned ASCII in a bytes32, as a decimal string. Matches Semaphore's string packing. */
export function textToBigInt(value: string): bigint {
  const bytes = Buffer.from(value, "utf8");
  if (bytes.length === 0 || bytes.length > 32) throw new Error("value must be 1 to 32 bytes");
  return BigInt(`0x${bytes.toString("hex").padEnd(64, "0")}`);
}

export function voteMessage(vote: Vote, revision: number): string {
  return `${vote}:${revision}`;
}

export function messageForVote(vote: Vote, revision: number): string {
  return textToBigInt(voteMessage(vote, revision)).toString();
}

export function scopeForPoll(pollId: string): string {
  return textToBigInt(pollId).toString();
}

export function quorumFor(memberCount: number): number {
  return Math.ceil(memberCount / 2);
}

export function buildGroup(commitments: string[]): Group {
  return new Group(commitments.map((commitment) => BigInt(commitment)));
}

function refuse(status: number, code: string, message: string): PollResult {
  return { status, body: { error: { code, message } } };
}

function newPollId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return `pol_${[...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("")}`;
}

function iso(now: number): string {
  return new Date(now * 1000).toISOString();
}

async function adminOf(sql: Queryable, groupId: string): Promise<string | null> {
  const result = await sql.query<{ admin_wallet: string }>(
    `select admin_wallet from dr_groups where group_id = $1`,
    [groupId],
  );
  return result.rows[0]?.admin_wallet ?? null;
}

async function isMember(sql: Queryable, groupId: string, wallet: string): Promise<boolean> {
  const result = await sql.query(
    `select 1 from dr_members where group_id = $1 and wallet = $2`,
    [groupId, wallet],
  );
  return result.rows.length > 0;
}

async function groupWallets(sql: Queryable, groupId: string): Promise<string[]> {
  const result = await sql.query<{ wallet: string }>(
    `select wallet from dr_members where group_id = $1 order by wallet`,
    [groupId],
  );
  return result.rows.map((row) => row.wallet);
}

function sameMembers(group: string[], tree: TreeRow[]): boolean {
  if (group.length !== tree.length) return false;
  const registered = new Set(tree.map((member) => member.wallet));
  return group.every((wallet) => registered.has(wallet));
}

async function treeMembers(sql: Queryable, groupId: string): Promise<TreeRow[]> {
  const result = await sql.query<TreeRow>(
    `select wallet, commitment, position from dr_tree_members
     where group_id = $1 order by position asc`,
    [groupId],
  );
  return result.rows.map((row) => ({
    wallet: row.wallet,
    commitment: row.commitment,
    position: Number(row.position),
  }));
}

async function tallyFor(sql: Queryable, pollId: string): Promise<{ yes: number; no: number; abstain: number }> {
  const result = await sql.query<{ vote: string; count: number | string }>(
    `select vote, count(*) as count from dr_nullifiers where poll_id = $1 group by vote`,
    [pollId],
  );
  const tally = { yes: 0, no: 0, abstain: 0 };
  for (const row of result.rows) {
    if (row.vote === "yes" || row.vote === "no" || row.vote === "abstain") {
      tally[row.vote] = Number(row.count);
    }
  }
  return tally;
}

function pollView(row: PollRow, tally: { yes: number; no: number; abstain: number }): Record<string, unknown> {
  const memberCount = Number(row.member_count);
  const quorum = Number(row.quorum);
  const nonAbstain = tally.yes + tally.no;
  const quorumReached = nonAbstain >= quorum;
  return {
    pollId: row.poll_id,
    groupId: row.group_id,
    question: row.question,
    options: [...POLL_OPTIONS],
    deadline: Number(row.deadline),
    root: row.root,
    quorum,
    memberCount,
    status: row.status,
    tally,
    nonAbstain,
    quorumReached,
    passed: quorumReached && tally.yes > tally.no,
    closedAt: row.closed_at === null ? null : Number(row.closed_at),
    result:
      row.result === null
        ? null
        : typeof row.result === "string"
          ? (JSON.parse(row.result) as Record<string, unknown>)
          : row.result,
  };
}

async function loadPoll(sql: Queryable, groupId: string, pollId: string): Promise<PollRow | null> {
  const result = await sql.query<PollRow>(
    `select poll_id, group_id, question,
            extract(epoch from deadline)::int as deadline,
            root, quorum, member_count, status,
            extract(epoch from closed_at)::int as closed_at, result
     from dr_polls where group_id = $1 and poll_id = $2`,
    [groupId, pollId],
  );
  return result.rows[0] ?? null;
}

function proofShape(proof: unknown): { ok: true; proof: SemaphoreProof } | { ok: false; message: string } {
  if (proof === null || typeof proof !== "object" || Array.isArray(proof)) {
    return { ok: false, message: "proof must be an object" };
  }
  const value = proof as Record<string, unknown>;
  if (
    typeof value.merkleTreeDepth !== "number" ||
    !Number.isInteger(value.merkleTreeDepth) ||
    value.merkleTreeDepth < 1 ||
    value.merkleTreeDepth > 32
  ) {
    return { ok: false, message: "proof merkleTreeDepth must be an integer from 1 to 32" };
  }
  for (const field of ["merkleTreeRoot", "message", "nullifier", "scope"] as const) {
    if (typeof value[field] !== "string" || !DECIMAL.test(value[field] as string)) {
      return { ok: false, message: `proof ${field} must be a decimal string` };
    }
  }
  if (
    !Array.isArray(value.points) ||
    value.points.length !== 8 ||
    value.points.some((point) => typeof point !== "string" || !DECIMAL.test(point))
  ) {
    return { ok: false, message: "proof points must be eight decimal strings" };
  }
  return { ok: true, proof: proof as unknown as SemaphoreProof };
}

export async function openPoll(
  sql: Sql & Queryable,
  input: {
    groupId: string;
    wallet: string;
    body: string;
    now: number;
    gateway?: GatewaySigner;
  },
): Promise<PollResult> {
  let question: unknown;
  let deadline: unknown;
  try {
    const parsed = JSON.parse(input.body) as { question?: unknown; deadline?: unknown };
    question = parsed.question;
    deadline = parsed.deadline;
  } catch {
    return refuse(400, "invalid_query", "body must be json");
  }
  if (typeof question !== "string" || question.length === 0 || question.length > QUESTION_MAX) {
    return refuse(400, "invalid_query", "question must be a string of 1 to 2000 characters");
  }
  if (typeof deadline !== "number" || !Number.isInteger(deadline) || deadline <= input.now) {
    return refuse(400, "invalid_query", "deadline must be a unix timestamp in the future");
  }
  const admin = await adminOf(sql, input.groupId);
  if (admin === null) return refuse(404, "unknown_group", "group not found");
  if (admin !== input.wallet) return refuse(403, "forbidden", "admin required");
  if (!input.gateway) return refuse(503, "not_configured", "gateway signer is not configured");
  const gateway = input.gateway;

  const pollId = newPollId();
  let receipt: PollResult;
  try {
    receipt = await sql.transaction(async (tx) => {
    await tx.query(`select pg_advisory_xact_lock(hashtext($1))`, [`tree/${input.groupId}`]);
    const members = await treeMembers(tx, input.groupId);
    if (members.length === 0) return refuse(409, "empty_tree", "no member has registered a voting identity");
    const wallets = await groupWallets(tx, input.groupId);
    if (!sameMembers(wallets, members)) {
      return refuse(409, "incomplete_tree", "every group member needs a voting identity");
    }
    const root = buildGroup(members.map((member) => member.commitment)).root.toString();
    const memberCount = wallets.length;
    const quorum = quorumFor(memberCount);
    await tx.query(
      `insert into dr_polls (poll_id, group_id, question, deadline, root, quorum, member_count, status)
       values ($1, $2, $3, to_timestamp($4), $5, $6, $7, 'open')`,
      [pollId, input.groupId, question, deadline, root, quorum, memberCount],
    );
    const announced = await appendGatewayReceiptInTx(tx, {
      groupId: input.groupId,
      room: "main",
      signer: gateway.signer,
      sign: gateway.sign,
      ts: iso(input.now),
      body: {
        kind: "poll-open",
        pollId,
        question,
        options: [...POLL_OPTIONS],
        deadline: new Date(deadline * 1000).toISOString(),
        root,
        quorum,
        memberCount,
        text: `Poll opened: ${question} (Yes/No, closes ${new Date(deadline * 1000).toISOString()})`,
      },
    });
    if ("error" in announced) throw new Error(announced.error.message);
    return {
      status: 200,
      body: {
        pollId,
        groupId: input.groupId,
        question,
        options: [...POLL_OPTIONS],
        deadline,
        root,
        quorum,
        memberCount,
        status: "open",
      },
    };
    });
  } catch (error) {
    return refuse(500, "internal", error instanceof Error ? error.message : "internal error");
  }
  return receipt;
}

export async function listPolls(
  sql: Sql & Queryable,
  input: { groupId: string; wallet: string },
): Promise<PollResult> {
  if (!(await isMember(sql, input.groupId, input.wallet))) {
    return refuse(403, "not_member", "wallet is not a member of the group");
  }
  const rows = await sql.query<PollRow>(
    `select poll_id, group_id, question,
            extract(epoch from deadline)::int as deadline,
            root, quorum, member_count, status,
            extract(epoch from closed_at)::int as closed_at, result
     from dr_polls where group_id = $1 order by created_at asc`,
    [input.groupId],
  );
  const polls = [];
  for (const row of rows.rows) polls.push(pollView(row, await tallyFor(sql, row.poll_id)));
  return { status: 200, body: { polls } };
}

export async function getPoll(
  sql: Sql & Queryable,
  input: { groupId: string; pollId: string; wallet: string },
): Promise<PollResult> {
  if (!(await isMember(sql, input.groupId, input.wallet))) {
    return refuse(403, "not_member", "wallet is not a member of the group");
  }
  const row = await loadPoll(sql, input.groupId, input.pollId);
  if (!row) return refuse(404, "unknown_poll", "poll not found");
  return { status: 200, body: pollView(row, await tallyFor(sql, input.pollId)) };
}

export async function submitBallot(
  sql: Sql & Queryable,
  input: {
    groupId: string;
    pollId: string;
    body: string;
    now: number;
    gateway?: GatewaySigner;
  },
): Promise<PollResult> {
  let vote: unknown;
  let revision: unknown;
  let rawProof: unknown;
  try {
    const parsed = JSON.parse(input.body) as { vote?: unknown; revision?: unknown; proof?: unknown };
    vote = parsed.vote;
    revision = parsed.revision;
    rawProof = parsed.proof;
  } catch {
    return refuse(400, "invalid_query", "body must be json");
  }
  if (typeof vote !== "string" || !VOTES.includes(vote)) {
    return refuse(400, "invalid_query", "vote must be yes, no, or abstain");
  }
  if (typeof revision !== "number" || !Number.isSafeInteger(revision) || revision < 1) {
    return refuse(400, "invalid_query", "revision must be an integer of 1 or more");
  }
  const shaped = proofShape(rawProof);
  if (!shaped.ok) return refuse(400, "invalid_query", shaped.message);
  const proof = shaped.proof;
  const poll = await loadPoll(sql, input.groupId, input.pollId);
  if (!poll) return refuse(404, "unknown_poll", "poll not found");
  if (poll.status !== "open" || Number(poll.deadline) <= input.now) {
    return refuse(409, "poll_closed", "the poll is closed");
  }
  if (proof.merkleTreeRoot !== poll.root) {
    return refuse(400, "invalid_proof", "proof root does not match the frozen root");
  }
  if (proof.scope !== scopeForPoll(input.pollId)) {
    return refuse(400, "invalid_proof", "proof scope is not this poll");
  }
  if (proof.message !== messageForVote(vote as Vote, revision)) {
    return refuse(400, "invalid_proof", "proof message does not match the vote");
  }
  let valid: boolean;
  try {
    valid = await verifyProof(proof);
  } catch {
    return refuse(400, "invalid_proof", "proof does not verify");
  }
  if (!valid) return refuse(400, "invalid_proof", "proof does not verify");
  if (!input.gateway) return refuse(503, "not_configured", "gateway signer is not configured");
  const gateway = input.gateway;

  let stored: PollResult;
  try {
    stored = await sql.transaction(async (tx) => {
      await tx.query(`select pg_advisory_xact_lock(hashtext($1))`, [`poll/${input.pollId}`]);
      const fresh = await loadPoll(tx, input.groupId, input.pollId);
      if (!fresh || fresh.status !== "open" || Number(fresh.deadline) <= input.now) {
        return refuse(409, "poll_closed", "the poll is closed");
      }
      const existing = await tx.query<{ revision: number | string }>(
        `select revision from dr_nullifiers where poll_id = $1 and nullifier = $2`,
        [input.pollId, proof.nullifier],
      );
      const stored = existing.rows[0];
      if (stored && Number(stored.revision) >= revision) {
        return refuse(409, "stale_ballot", "a later ballot is already stored");
      }
      const appended = await appendGatewayReceiptInTx(tx, {
        groupId: input.groupId,
        room: `poll:${input.pollId}`,
        signer: gateway.signer,
        sign: gateway.sign,
        ts: iso(input.now),
        body: {
          kind: "ballot",
          pollId: input.pollId,
          vote,
          revision,
          nullifier: proof.nullifier,
          proof,
          text: "Ballot cast",
        },
      });
      if ("error" in appended) throw new Error(appended.error.message);
      await tx.query(
        `insert into dr_nullifiers (poll_id, nullifier, vote, proof, seq, revision, updated_at)
         values ($1, $2, $3, $4::jsonb, $5, $6, now())
         on conflict (poll_id, nullifier)
         do update set vote = excluded.vote, proof = excluded.proof, seq = excluded.seq,
           revision = excluded.revision, updated_at = now()`,
        [input.pollId, proof.nullifier, vote, JSON.stringify(proof), appended.seq, revision],
      );
      return {
        status: 200,
        body: { pollId: input.pollId, nullifier: proof.nullifier, seq: appended.seq, hash: appended.hash },
      };
    });
  } catch (error) {
    return refuse(500, "internal", error instanceof Error ? error.message : "internal error");
  }
  return stored;
}

export async function closePoll(
  sql: Sql & Queryable,
  input: {
    groupId: string;
    pollId: string;
    wallet: string;
    now: number;
    gateway?: GatewaySigner;
  },
): Promise<PollResult> {
  const admin = await adminOf(sql, input.groupId);
  if (admin === null) return refuse(404, "unknown_group", "group not found");
  if (admin !== input.wallet) return refuse(403, "forbidden", "admin required");
  if (!input.gateway) return refuse(503, "not_configured", "gateway signer is not configured");
  const gateway = input.gateway;
  const poll = await loadPoll(sql, input.groupId, input.pollId);
  if (!poll) return refuse(404, "unknown_poll", "poll not found");
  if (poll.status !== "open") return refuse(409, "poll_closed", "the poll is already closed");
  if (Number(poll.deadline) > input.now) {
    return refuse(409, "deadline_not_reached", "the poll closes at its deadline");
  }

  let closed: PollResult;
  try {
    closed = await sql.transaction(async (tx) => {
      await tx.query(`select pg_advisory_xact_lock(hashtext($1))`, [`poll/${input.pollId}`]);
      const fresh = await loadPoll(tx, input.groupId, input.pollId);
      if (!fresh || fresh.status !== "open") return refuse(409, "poll_closed", "the poll is already closed");
      const tally = await tallyFor(tx, input.pollId);
      const nonAbstain = tally.yes + tally.no;
      const quorumReached = nonAbstain >= Number(fresh.quorum);
      const result = {
        yes: tally.yes,
        no: tally.no,
        abstain: tally.abstain,
        nonAbstain,
        quorum: Number(fresh.quorum),
        quorumReached,
        passed: quorumReached && tally.yes > tally.no,
      };
      await tx.query(
        `update dr_polls set status = 'closed', closed_at = to_timestamp($2), result = $3::jsonb
         where poll_id = $1`,
        [input.pollId, input.now, JSON.stringify(result)],
      );
      const announced = await appendGatewayReceiptInTx(tx, {
        groupId: input.groupId,
        room: "main",
        signer: gateway.signer,
        sign: gateway.sign,
        ts: iso(input.now),
        body: {
          kind: "poll-closed",
          pollId: input.pollId,
          question: fresh.question,
          result,
          text: `Poll closed: ${fresh.question} — Yes ${tally.yes}, No ${tally.no}, abstain ${tally.abstain}. ${result.passed ? "Passed." : "Did not pass."}`,
        },
      });
      if ("error" in announced) throw new Error(announced.error.message);
      return { status: 200, body: { pollId: input.pollId, status: "closed", result } };
    });
  } catch (error) {
    return refuse(500, "internal", error instanceof Error ? error.message : "internal error");
  }
  return closed;
}

export async function treeRead(
  sql: Sql & Queryable,
  input: { groupId: string; wallet: string },
): Promise<PollResult> {
  if (!(await isMember(sql, input.groupId, input.wallet))) {
    return refuse(403, "not_member", "wallet is not a member of the group");
  }
  const members = await treeMembers(sql, input.groupId);
  const root = members.length === 0 ? null : buildGroup(members.map((member) => member.commitment)).root.toString();
  return {
    status: 200,
    body: {
      groupId: input.groupId,
      root,
      memberCount: members.length,
      members: members.map((member) => ({
        wallet: member.wallet,
        commitment: member.commitment,
        position: member.position,
      })),
    },
  };
}

export async function treeAdd(
  sql: Sql & Queryable,
  input: {
    groupId: string;
    wallet: string;
    body: string;
    now: number;
    gateway?: GatewaySigner;
  },
): Promise<PollResult> {
  let wallet: string;
  let commitment: string;
  try {
    const parsed = JSON.parse(input.body) as { wallet?: unknown; commitment?: unknown };
    if (typeof parsed.wallet !== "string") throw new Error("wallet must be an address");
    wallet = getAddress(parsed.wallet).toLowerCase();
    if (typeof parsed.commitment !== "string" || !COMMITMENT.test(parsed.commitment) || parsed.commitment === "0") {
      throw new Error("commitment must be a nonzero decimal string");
    }
    commitment = parsed.commitment;
  } catch {
    return refuse(400, "invalid_query", "wallet must be an address and commitment a nonzero decimal string");
  }
  const admin = await adminOf(sql, input.groupId);
  if (admin === null) return refuse(404, "unknown_group", "group not found");
  if (admin !== input.wallet) return refuse(403, "forbidden", "admin required");
  if (!(await isMember(sql, input.groupId, wallet))) {
    return refuse(400, "invalid_query", "wallet is not a member of the group");
  }
  if (!input.gateway) return refuse(503, "not_configured", "gateway signer is not configured");
  const gateway = input.gateway;

  let changed: PollResult;
  try {
    changed = await sql.transaction(async (tx) => {
      await tx.query(`select pg_advisory_xact_lock(hashtext($1))`, [`tree/${input.groupId}`]);
      if (!(await isMember(tx, input.groupId, wallet))) {
        return refuse(400, "invalid_query", "wallet is not a member of the group");
      }
      const members = await treeMembers(tx, input.groupId);
      const existing = members.find((member) => member.wallet === wallet);
      const action = existing ? "rotate" : "add";
      const position = existing ? existing.position : members.length;
      await tx.query("savepoint tree_member");
      try {
        if (existing) {
          await tx.query(
            `update dr_tree_members set commitment = $3, updated_at = now()
             where group_id = $1 and wallet = $2`,
            [input.groupId, wallet, commitment],
          );
        } else {
          await tx.query(
            `insert into dr_tree_members (group_id, wallet, commitment, position)
             values ($1, $2, $3, $4)`,
            [input.groupId, wallet, commitment, position],
          );
        }
      } catch (error) {
        await tx.query("rollback to savepoint tree_member");
        if (isUniqueViolation(error)) {
          return refuse(409, "conflict", "commitment is already registered");
        }
        throw error;
      }
      const after = await treeMembers(tx, input.groupId);
      const root = buildGroup(after.map((member) => member.commitment)).root.toString();
      const announced = await appendGatewayReceiptInTx(tx, {
        groupId: input.groupId,
        room: "main",
        signer: gateway.signer,
        sign: gateway.sign,
        ts: iso(input.now),
        body: {
          kind: "tree-change",
          action,
          wallet,
          commitment,
          root,
          memberCount: after.length,
          text: `Voting tree updated: ${wallet} ${action === "add" ? "added" : "rotated"}. ${after.length} member${after.length === 1 ? "" : "s"}.`,
        },
      });
      if ("error" in announced) throw new Error(announced.error.message);
      return {
        status: 200,
        body: { groupId: input.groupId, wallet, commitment, position, action, root, memberCount: after.length },
      };
    });
  } catch (error) {
    return refuse(500, "internal", error instanceof Error ? error.message : "internal error");
  }
  return changed;
}

export async function treeRemove(
  sql: Sql & Queryable,
  input: {
    groupId: string;
    wallet: string;
    memberWallet: string;
    now: number;
    gateway?: GatewaySigner;
  },
): Promise<PollResult> {
  const admin = await adminOf(sql, input.groupId);
  if (admin === null) return refuse(404, "unknown_group", "group not found");
  if (admin !== input.wallet) return refuse(403, "forbidden", "admin required");
  if (!input.gateway) return refuse(503, "not_configured", "gateway signer is not configured");
  const gateway = input.gateway;

  let changed: PollResult;
  try {
    changed = await sql.transaction(async (tx) => {
      await tx.query(`select pg_advisory_xact_lock(hashtext($1))`, [`tree/${input.groupId}`]);
      const members = await treeMembers(tx, input.groupId);
      const existing = members.find((member) => member.wallet === input.memberWallet);
      if (!existing) return refuse(404, "unknown_commitment", "no voting identity for this wallet");
      const dropped = await dropCommitment(tx, {
        groupId: input.groupId,
        memberWallet: input.memberWallet,
        members,
        now: input.now,
        gateway,
      });
      return {
        status: 200,
        body: {
          groupId: input.groupId,
          wallet: input.memberWallet,
          root: dropped.root,
          memberCount: dropped.memberCount,
        },
      };
    });
  } catch (error) {
    return refuse(500, "internal", error instanceof Error ? error.message : "internal error");
  }
  return changed;
}

export async function removeGroupMember(
  sql: Sql & Queryable,
  input: {
    groupId: string;
    wallet: string;
    memberWallet: string;
    now: number;
    gateway?: GatewaySigner;
    forgetSigner?: (signer: string) => void;
  },
): Promise<PollResult> {
  const admin = await adminOf(sql, input.groupId);
  if (admin === null) return refuse(404, "unknown_group", "group not found");
  if (admin !== input.wallet) return refuse(403, "forbidden", "admin required");

  let removed: PollResult;
  let agentKey: string | null = null;
  try {
    removed = await sql.transaction(async (tx) => {
      await tx.query(`select pg_advisory_xact_lock(hashtext($1))`, [`tree/${input.groupId}`]);
      const members = await treeMembers(tx, input.groupId);
      const existing = members.find((member) => member.wallet === input.memberWallet);
      if (existing && !input.gateway) {
        return refuse(503, "not_configured", "gateway signer is not configured");
      }
      await tx.query(`delete from dr_members where group_id = $1 and wallet = $2`, [
        input.groupId,
        input.memberWallet,
      ]);
      if (existing && input.gateway) {
        await dropCommitment(tx, {
          groupId: input.groupId,
          memberWallet: input.memberWallet,
          members,
          now: input.now,
          gateway: input.gateway,
        });
      }
      // Removing the member disconnects their agent too. The row is a
      // pointer to the Privy quorum, not the authority, and a stale row
      // must never authorize afterward. The row is per wallet, not per
      // group, so this disconnects the member's agent everywhere; the
      // Privy quorum itself is removed client-side, by the member. The
      // cached answer is dropped after the transaction commits, below.
      const agent = await tx.query<{ agent_public_key: string }>(
        `select agent_public_key from dr_endpoints where wallet = $1`,
        [input.memberWallet],
      );
      agentKey = agent.rows[0]?.agent_public_key ?? null;
      if (agentKey !== null) {
        await tx.query(`delete from dr_endpoints where wallet = $1`, [input.memberWallet]);
      }
      await tx.query(`select pg_notify('dr_member', $1)`, [
        JSON.stringify({ wallet: input.memberWallet, groupId: input.groupId }),
      ]);
      return { status: 200, body: { groupId: input.groupId, wallet: input.memberWallet } };
    });
  } catch (error) {
    return refuse(500, "internal", error instanceof Error ? error.message : "internal error");
  }
  if (removed.status === 200 && agentKey !== null) input.forgetSigner?.(agentKey);
  return removed;
}

async function dropCommitment(
  tx: Queryable,
  input: {
    groupId: string;
    memberWallet: string;
    members: TreeRow[];
    now: number;
    gateway: GatewaySigner;
  },
): Promise<{ root: string | null; memberCount: number }> {
  await tx.query(`delete from dr_tree_members where group_id = $1 and wallet = $2`, [
    input.groupId,
    input.memberWallet,
  ]);
  const rest = input.members.filter((member) => member.wallet !== input.memberWallet);
  for (let index = 0; index < rest.length; index += 1) {
    await tx.query(`update dr_tree_members set position = $3 where group_id = $1 and wallet = $2`, [
      input.groupId,
      rest[index]!.wallet,
      index,
    ]);
  }
  const root = rest.length === 0 ? null : buildGroup(rest.map((member) => member.commitment)).root.toString();
  const announced = await appendGatewayReceiptInTx(tx, {
    groupId: input.groupId,
    room: "main",
    signer: input.gateway.signer,
    sign: input.gateway.sign,
    ts: iso(input.now),
    body: {
      kind: "tree-change",
      action: "remove",
      wallet: input.memberWallet,
      root,
      memberCount: rest.length,
      text: `Voting tree updated: ${input.memberWallet} removed. ${rest.length} member${rest.length === 1 ? "" : "s"}.`,
    },
  });
  if ("error" in announced) throw new Error(announced.error.message);
  return { root, memberCount: rest.length };
}

function isUniqueViolation(error: unknown): boolean {
  return error !== null && typeof error === "object" && "code" in error && error.code === "23505";
}
