/**
 * Reference state machine for protocol spitshake/0.12 (docs/spitshake.md).
 *
 * `reduce` and `tick` are pure: no clock, no I/O. Time, the envelope sender,
 * the log order, the group snapshot, and signature checks arrive in `ctx`.
 * Signature checks are deterministic, so a caller can verify asynchronously
 * first (see reference/ticket.ts and Cut's localVerifier) and pass the results
 * in as synchronous lookups.
 *
 * `replay` folds a whole log: it groups fences into threads, orders them by
 * the operator's `seq`, and returns each thread's phase plus the rejected
 * messages. Same log + same group snapshot => same result on every device.
 */

import type { TicketFields } from "./ticket.js";

export const PROTOCOL = "spitshake/0.12";
const HOUR = 3_600_000;
export const EVIDENCE_MS = 24 * HOUR; // dispute -> Voting
export const VOTE_MS = 48 * HOUR; // poll closes this long after evidence closes
export const RULING_MS = 72 * HOUR; // ruling deadline after evidence closes
export const VOID_MS = 24 * HOUR; // a void outcome stands this long without a dispute
export const MIN_AMOUNT = 1_000_000n;

export type Hash = string;
export type Ref = string;
export type Wallet = `0x${string}`;
export type Hex = `0x${string}`;
export type Role = "A" | "B";
export type Owing = Role | "none";
export type Sig<P extends string> = { party: P; address: Wallet; signature: Hex };
type Acceptance = [Sig<"A">, Sig<"B">];

interface Base {
  protocol: typeof PROTOCOL;
  ref: Ref;
  hash: Hash;
  fields: TicketFields;
}

export type SpitshakeMsg =
  | (Base & { action: "offer"; expiresAt: string; supersedes?: Ref; signatures: [Sig<Role>] })
  | (Base & { action: "accept"; signatures: Acceptance })
  | (Base & { action: "decline" })
  | (Base & { action: "withdraw" })
  | (Base & { action: "outcome"; owing: Owing; source: string; acceptance: Acceptance })
  | (Base & { action: "paid"; txHash: Hex; amount: string; to: Wallet; acceptance: Acceptance })
  | (Base & { action: "dispute"; question: string; acceptance: Acceptance })
  | (Base & {
      action: "resolve";
      question: string;
      pollId: string;
      tally: string;
      decision: "yes" | "no";
      owing: Owing;
      amount: string;
      signatures: [Sig<"admin">];
    })
  | (Base & { action: "settle"; signatures: [Sig<"owed">] });

export type PollCount = { for: number; against: number; abstain: number; eligible: number };

export interface Verifiers {
  /** Ticket signature by `wallet` over these fields (EIP-712 `Ticket`, Kernel-wrapped). */
  ticket(wallet: Wallet, fields: TicketFields, signature: Hex): boolean;
  /** `Settlement { hash }` signature by `wallet`. */
  settlement(wallet: Wallet, hash: Hash, signature: Hex): boolean;
  /** `Resolution` signature by `wallet` over the resolve fence's fields. */
  resolution(wallet: Wallet, msg: Extract<SpitshakeMsg, { action: "resolve" }>): boolean;
  /** Recount of a dispute poll room (proofs re-verified), or null if unavailable. */
  pollRecount(pollId: string): PollCount | null;
}

/** Facts from the verified log envelope and the group snapshot, never from the fence. */
export interface Ctx {
  seq: bigint; // operator seq, global across rooms
  at: Date; // operator created_at
  room: string;
  groupRoom: string;
  sender: Wallet; // authenticated envelope sender
  groupId: string;
  members: Wallet[];
  admin: Wallet;
  verify: Verifiers;
}

export type VersionStatus = "Live" | "Superseded" | "Declined" | "Withdrawn" | "Lapsed" | "Accepted";
export type Version = {
  ref: Ref;
  hash: Hash;
  fields: TicketFields;
  parent?: Ref;
  signer: Role;
  sender: Wallet;
  expiresAt: Date;
  status: VersionStatus;
  children: number;
};
export type Thread = { root: Ref; room: string; versions: Record<Ref, Version> };
export type Deal = { hash: Hash; fields: TicketFields; partyA: Wallet; partyB: Wallet; acceptedAt: Date };
export type OutcomeInfo = { owing: Owing; by: Role; at: Date };
export type Due = { owing: Role; amount: bigint };
export type DisputeInfo = {
  by: Role;
  question: string;
  raisedAt: Date;
  evidenceClosesAt: Date;
  rulingDeadline: Date;
  outcome?: OutcomeInfo; // outcome reported before the dispute, if any
};
export type ResolutionInfo = {
  decision: "yes" | "no";
  by: "admin" | "deadline";
  due: Due | null; // null: owing "none", or "no" by deadline with no outcome yet
  awaitingOutcomeFrom?: Role; // set when `due` must come from this party's outcome
  voidSettles?: boolean;
};

export type Phase =
  | { phase: "Open"; thread: Thread }
  | { phase: "Accepted"; thread?: Thread; deal: Deal }
  | { phase: "OutcomeReported"; thread?: Thread; deal: Deal; outcome: OutcomeInfo }
  | { phase: "Paid"; thread?: Thread; deal: Deal; due: Due; paid: { txHash: Hex; amount: string; to: Wallet } }
  | { phase: "Disputed" | "Voting"; thread?: Thread; deal: Deal; dispute: DisputeInfo }
  | { phase: "Resolved"; thread?: Thread; deal: Deal; resolution: ResolutionInfo }
  | { phase: "Settled"; thread?: Thread; deal: Deal; how: "signed" | "void" }
  | { phase: "Declined" | "Withdrawn" | "Expired"; thread: Thread };

export type RejectCode =
  | "bad_fence"
  | "bad_sig"
  | "wrong_sender"
  | "wrong_room"
  | "not_live_leaf"
  | "expired"
  | "unknown_agreement"
  | "illegal_transition"
  | "terminal"
  | "bad_resolution";
export type Rejection = { rejected: true; code: RejectCode; detail: string };

const reject = (code: RejectCode, detail: string): Rejection => ({ rejected: true, code, detail });
export const isRejection = (x: Phase | Rejection): x is Rejection => "rejected" in x;
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
const isMember = (ctx: Ctx, w: string) => ctx.members.some((m) => same(m, w));
const other = (r: Role): Role => (r === "A" ? "B" : "A");
const TERMINAL = new Set(["Settled", "Declined", "Withdrawn", "Expired"]);

function roleOf(deal: Deal, w: string): Role | null {
  if (same(w, deal.partyA)) return "A";
  if (same(w, deal.partyB)) return "B";
  return null;
}
function walletOf(deal: Deal, r: Role): Wallet {
  return r === "A" ? deal.partyA : deal.partyB;
}
function amountOf(deal: Deal, r: Role): bigint {
  return BigInt(r === "A" ? deal.fields.partyAAmount : deal.fields.partyBAmount);
}
function dueFrom(deal: Deal, owing: Owing): Due | null {
  return owing === "none" ? null : { owing, amount: amountOf(deal, owing) };
}

/** Both acceptance signatures valid on these fields; returns the deal they prove. */
function dealFrom(fields: TicketFields, hash: Hash, sigs: Acceptance | undefined, ctx: Ctx): Deal | null {
  if (!sigs || sigs.length !== 2) return null;
  const [a, b] = sigs;
  if (a.party !== "A" || b.party !== "B") return null;
  if (!same(a.address, fields.partyA)) return null;
  if (fields.partyB ? !same(b.address, fields.partyB) : !isMember(ctx, b.address) || same(b.address, fields.partyA)) {
    return null;
  }
  if (!ctx.verify.ticket(a.address, fields, a.signature) || !ctx.verify.ticket(b.address, fields, b.signature)) {
    return null;
  }
  return { hash, fields, partyA: a.address, partyB: b.address, acceptedAt: ctx.at };
}

function closeIfNoneLive(thread: Thread, cause: "Declined" | "Withdrawn" | "Expired"): Phase {
  const live = Object.values(thread.versions).some((v) => v.status === "Live");
  return live ? { phase: "Open", thread } : { phase: cause, thread };
}

function cloneThread(t: Thread): Thread {
  const versions: Record<Ref, Version> = {};
  for (const [k, v] of Object.entries(t.versions)) versions[k] = { ...v };
  return { ...t, versions };
}

/** Time-only transitions. Pure. */
export function tick(state: Phase, now: Date): Phase {
  const t = now.getTime();
  switch (state.phase) {
    case "Open": {
      const thread = cloneThread(state.thread);
      let lapsed = false;
      for (const v of Object.values(thread.versions)) {
        if (v.status === "Live" && t >= v.expiresAt.getTime()) {
          v.status = "Lapsed";
          lapsed = true;
        }
      }
      return lapsed ? closeIfNoneLive(thread, "Expired") : state;
    }
    case "OutcomeReported":
      if (state.outcome.owing === "none" && t >= state.outcome.at.getTime() + VOID_MS) {
        return { phase: "Settled", thread: state.thread, deal: state.deal, how: "void" };
      }
      return state;
    case "Disputed":
      if (t < state.dispute.evidenceClosesAt.getTime()) return state;
      return tick({ ...state, phase: "Voting" }, now);
    case "Voting": {
      if (t < state.dispute.rulingDeadline.getTime()) return state;
      // Ruling deadline passed: decision "no". Settlement follows the non-disputer's reading.
      const nonDisputer = other(state.dispute.by);
      const o = state.dispute.outcome;
      const resolution: ResolutionInfo =
        o && o.by === nonDisputer
          ? { decision: "no", by: "deadline", due: dueFrom(state.deal, o.owing), voidSettles: o.owing === "none" }
          : { decision: "no", by: "deadline", due: null, awaitingOutcomeFrom: nonDisputer };
      if (resolution.voidSettles) return { phase: "Settled", thread: state.thread, deal: state.deal, how: "void" };
      return { phase: "Resolved", thread: state.thread, deal: state.deal, resolution };
    }
    default:
      return state;
  }
}

function parseTally(s: string): PollCount & { quorum: "yes" | "no" } | null {
  const m = /^for=(\d+) against=(\d+) abstain=(\d+) eligible=(\d+) quorum=(yes|no)$/.exec(s);
  if (!m) return null;
  return { for: +m[1], against: +m[2], abstain: +m[3], eligible: +m[4], quorum: m[5] as "yes" | "no" };
}

/** Counting rule: quorum is non-abstain > eligible/2; majority of non-abstain; tie or no quorum is "no". */
export function decide(c: PollCount): { quorum: boolean; decision: "yes" | "no" } {
  const cast = c.for + c.against;
  const quorum = cast * 2 > c.eligible;
  return { quorum, decision: quorum && c.for > c.against ? "yes" : "no" };
}

/** Apply one message. Deadlines up to ctx.at fire first. Pure. */
export function reduce(prev: Phase | null, msg: SpitshakeMsg, ctx: Ctx): Phase | Rejection {
  if (msg.protocol !== PROTOCOL) return reject("bad_fence", "protocol");
  if (msg.ref !== msg.hash.slice(0, 12)) return reject("bad_fence", "ref");
  const state = prev ? tick(prev, ctx.at) : null;
  if (state && TERMINAL.has(state.phase)) return reject("terminal", state.phase);

  switch (msg.action) {
    case "offer": {
      const [sig] = msg.signatures;
      const expiresAt = new Date(msg.expiresAt);
      if (!sig || !Number.isFinite(expiresAt.getTime())) return reject("bad_fence", "signature or expiresAt");
      if (expiresAt <= ctx.at) return reject("expired", "expiresAt not after envelope time");
      if (!same(sig.address, ctx.sender)) return reject("wrong_sender", "signer is not the envelope sender");
      const f = msg.fields;
      if (BigInt(f.partyAAmount) < MIN_AMOUNT || BigInt(f.partyBAmount) < MIN_AMOUNT) {
        return reject("bad_fence", "amount below minimum");
      }
      if (!ctx.verify.ticket(sig.address, f, sig.signature)) return reject("bad_sig", "offer signature");

      if (!msg.supersedes) {
        if (state) return reject("illegal_transition", "thread already exists");
        if (sig.party !== "A" || !same(sig.address, f.partyA)) return reject("wrong_sender", "first offer is Party A's");
        if (f.partyB && (!isMember(ctx, f.partyB) || same(f.partyB, f.partyA))) {
          return reject("bad_fence", "partyB is not another member");
        }
        const v: Version = {
          ref: msg.ref, hash: msg.hash, fields: f, signer: "A", sender: ctx.sender,
          expiresAt, status: "Live", children: 0,
        };
        return { phase: "Open", thread: { root: msg.ref, room: ctx.room, versions: { [msg.ref]: v } } };
      }

      if (!state || state.phase !== "Open") return reject("illegal_transition", "counter needs an Open thread");
      if (ctx.room !== state.thread.room) return reject("wrong_room", "counter outside the thread room");
      const thread = cloneThread(state.thread);
      const parent = thread.versions[msg.supersedes];
      if (!parent || parent.status !== "Live") return reject("not_live_leaf", "parent is not Live");
      const p = parent.fields;
      const namesSender = p.partyB === "" && same(f.partyB, ctx.sender) && sig.party === "B";
      if (
        f.partyA !== p.partyA ||
        (f.partyB !== p.partyB && !namesSender) ||
        f.proposition !== p.proposition ||
        f.partyASide !== p.partyASide ||
        f.partyBSide !== p.partyBSide
      ) {
        return reject("bad_fence", "identity fields changed");
      }
      const roleWallet = sig.party === "A" ? f.partyA : f.partyB;
      if (!roleWallet || !same(roleWallet, sig.address)) return reject("wrong_sender", "counter not signed in sender's role");
      parent.status = "Superseded";
      parent.children += 1;
      thread.versions[msg.ref] = {
        ref: msg.ref, hash: msg.hash, fields: f, parent: parent.ref, signer: sig.party,
        sender: ctx.sender, expiresAt, status: "Live", children: 0,
      };
      return { phase: "Open", thread };
    }

    case "accept": {
      const deal = dealFrom(msg.fields, msg.hash, msg.signatures, ctx);
      if (!deal) return reject("bad_sig", "acceptance signatures");
      if (state && state.phase !== "Open") {
        // A published copy of the accept that already decided this thread is a no-op.
        if ("deal" in state && state.deal.hash === msg.hash) return state;
        return reject("illegal_transition", "thread already accepted");
      }
      if (!state) {
        // Public view: a published accept for a thread whose room this reader can't see.
        if (ctx.room !== ctx.groupRoom) return reject("unknown_agreement", "no offer for this accept");
        return { phase: "Accepted", deal };
      }
      const thread = cloneThread(state.thread);
      const okRoom = ctx.room === thread.room || (thread.room !== ctx.groupRoom && ctx.room === ctx.groupRoom);
      if (!okRoom) return reject("wrong_room", "accept outside the thread room");
      const v = thread.versions[msg.ref];
      if (!v || v.hash !== msg.hash) return reject("unknown_agreement", "no such version");
      if (v.status !== "Live" || v.children > 0) return reject("not_live_leaf", v.status);
      if (ctx.at >= v.expiresAt) return reject("expired", "accept after expiresAt");
      const accepter: Role = other(v.signer);
      if (!same(ctx.sender, accepter === "A" ? deal.partyA : deal.partyB)) {
        return reject("wrong_sender", "accept must come from the role that had not signed");
      }
      for (const x of Object.values(thread.versions)) if (x.status === "Live") x.status = "Superseded";
      v.status = "Accepted";
      return { phase: "Accepted", thread, deal };
    }

    case "decline":
    case "withdraw": {
      if (!state || state.phase !== "Open") return reject("illegal_transition", `${msg.action} needs an Open thread`);
      if (ctx.room !== state.thread.room) return reject("wrong_room", `${msg.action} outside the thread room`);
      const thread = cloneThread(state.thread);
      const v = thread.versions[msg.ref];
      if (!v || v.status !== "Live") return reject("not_live_leaf", "target is not Live");
      if (msg.action === "withdraw") {
        if (!same(ctx.sender, v.sender)) return reject("wrong_sender", "only the version's sender withdraws");
        v.status = "Withdrawn";
        return closeIfNoneLive(thread, "Withdrawn");
      }
      const counterparty = v.signer === "A" ? v.fields.partyB : v.fields.partyA;
      if (!counterparty) return state; // a reader declining an open offer: recorded, no change
      if (!same(ctx.sender, counterparty)) return reject("wrong_sender", "only the named counterparty declines");
      v.status = "Declined";
      return closeIfNoneLive(thread, "Declined");
    }
  }

  // Everything below happens after acceptance, in the group room.
  if (ctx.room !== ctx.groupRoom) return reject("wrong_room", "post-acceptance messages go in the group room");
  let s: Phase | null = state;
  if (!s || s.phase === "Open") {
    if (s?.phase === "Open") return reject("illegal_transition", "agreement not accepted");
    const proof = "acceptance" in msg ? dealFrom(msg.fields, msg.hash, msg.acceptance, ctx) : null;
    if (!proof) return reject("unknown_agreement", "no accepted agreement for this hash");
    s = { phase: "Accepted", deal: proof };
  }
  if (!("deal" in s)) return reject("illegal_transition", s.phase);
  const deal = s.deal;
  if (msg.hash !== deal.hash) return reject("unknown_agreement", "hash is not the accepted version");
  const thread = s.thread;

  switch (msg.action) {
    case "outcome": {
      const by = roleOf(deal, ctx.sender);
      if (!by) return reject("wrong_sender", "only a party reports the outcome");
      if (!msg.source) return reject("bad_fence", "source");
      if (s.phase === "Accepted") {
        return { phase: "OutcomeReported", thread, deal, outcome: { owing: msg.owing, by, at: ctx.at } };
      }
      if (s.phase === "OutcomeReported") {
        if (msg.owing !== s.outcome.owing) return reject("illegal_transition", "conflicting outcome: dispute instead");
        if (by === s.outcome.by) return s;
        return msg.owing === "none" ? { phase: "Settled", thread, deal, how: "void" } : s;
      }
      if (s.phase === "Resolved" && s.resolution.awaitingOutcomeFrom === by) {
        if (msg.owing === "none") return { phase: "Settled", thread, deal, how: "void" };
        return { ...s, resolution: { ...s.resolution, due: dueFrom(deal, msg.owing), awaitingOutcomeFrom: undefined } };
      }
      return reject("illegal_transition", `outcome in ${s.phase}`);
    }

    case "paid": {
      const due =
        s.phase === "OutcomeReported" ? dueFrom(deal, s.outcome.owing) : s.phase === "Resolved" ? s.resolution.due : null;
      if (!due) return reject("illegal_transition", `paid in ${s.phase}`);
      if (!same(ctx.sender, walletOf(deal, due.owing))) return reject("wrong_sender", "only the owing party posts paid");
      if (!same(msg.to, walletOf(deal, other(due.owing)))) return reject("bad_fence", "to is not the owed party");
      if (toBaseUnits(msg.amount) !== due.amount) return reject("bad_fence", "amount is not the amount owed");
      return { phase: "Paid", thread, deal, due, paid: { txHash: msg.txHash, amount: msg.amount, to: msg.to } };
    }

    case "settle": {
      const due =
        s.phase === "OutcomeReported"
          ? dueFrom(deal, s.outcome.owing)
          : s.phase === "Paid"
            ? s.due
            : s.phase === "Resolved"
              ? s.resolution.due
              : null;
      if (!due) return reject("illegal_transition", `settle in ${s.phase}`);
      const owed = walletOf(deal, other(due.owing));
      const [sig] = msg.signatures;
      if (!sig || sig.party !== "owed" || !same(sig.address, owed) || !same(ctx.sender, owed)) {
        return reject("wrong_sender", "only the owed party settles");
      }
      if (!ctx.verify.settlement(sig.address, deal.hash, sig.signature)) return reject("bad_sig", "settlement");
      return { phase: "Settled", thread, deal, how: "signed" };
    }

    case "dispute": {
      if (s.phase !== "Accepted" && s.phase !== "OutcomeReported" && s.phase !== "Paid") {
        return reject("illegal_transition", `dispute in ${s.phase}`);
      }
      const by = roleOf(deal, ctx.sender);
      if (!by) return reject("wrong_sender", "only a party disputes");
      if (!msg.question) return reject("bad_fence", "question");
      const evidence = ctx.at.getTime() + EVIDENCE_MS;
      const outcome =
        s.phase === "OutcomeReported"
          ? s.outcome
          : s.phase === "Paid"
            ? { owing: s.due.owing, by: s.due.owing, at: ctx.at }
            : undefined;
      return {
        phase: "Disputed",
        thread,
        deal,
        dispute: {
          by,
          question: msg.question,
          raisedAt: ctx.at,
          evidenceClosesAt: new Date(evidence),
          rulingDeadline: new Date(evidence + RULING_MS),
          ...(outcome ? { outcome } : {}),
        },
      };
    }

    case "resolve": {
      if (s.phase !== "Voting") return reject("illegal_transition", `resolve in ${s.phase}`);
      const [sig] = msg.signatures;
      if (!sig || sig.party !== "admin" || !same(sig.address, ctx.admin) || !same(ctx.sender, ctx.admin)) {
        return reject("wrong_sender", "only the group admin resolves");
      }
      if (!ctx.verify.resolution(sig.address, msg)) return reject("bad_sig", "resolution");
      if (msg.question !== s.dispute.question) return reject("bad_resolution", "question differs from the dispute");
      if (msg.pollId !== `spitshake:${ctx.groupId}:${deal.hash}`) return reject("bad_resolution", "pollId");
      const claimed = parseTally(msg.tally);
      const count = ctx.verify.pollRecount(msg.pollId);
      if (!claimed || !count) return reject("bad_resolution", "tally unreadable or poll unavailable");
      if (claimed.for !== count.for || claimed.against !== count.against || claimed.abstain !== count.abstain ||
          claimed.eligible !== count.eligible) {
        return reject("bad_resolution", "tally does not match the recount");
      }
      const rule = decide(count);
      if ((claimed.quorum === "yes") !== rule.quorum || msg.decision !== rule.decision) {
        return reject("bad_resolution", "decision does not follow the counting rule");
      }
      const amount = BigInt(msg.amount);
      if (msg.owing === "none" ? amount !== 0n : amount <= 0n || amount > BigInt(deal.fields.total)) {
        return reject("bad_resolution", "amount");
      }
      const due: Due | null = msg.owing === "none" ? null : { owing: msg.owing, amount };
      if (!due) return { phase: "Settled", thread, deal, how: "void" };
      return { phase: "Resolved", thread, deal, resolution: { decision: msg.decision, by: "admin", due } };
    }
  }
  return reject("bad_fence", "unknown action");
}

/** "1.5" USDC -> 1500000n base units. */
export function toBaseUnits(decimal: string): bigint {
  const m = /^(\d+)(?:\.(\d{1,6}))?$/.exec(decimal);
  if (!m) return -1n;
  return BigInt(m[1]) * 1_000_000n + BigInt((m[2] ?? "").padEnd(6, "0"));
}

export type LogEntry = { msg: SpitshakeMsg; ctx: Ctx };
export type ThreadResult = { phase: Phase; rejections: { seq: bigint; action: string; rejection: Rejection }[] };

/**
 * Fold every Spitshake fence a reader can see. Entries must already have passed
 * envelope checks and hash recomputation. Returns one result per thread, keyed by
 * the root ref (or, for a reader who only sees the published accept, the accepted ref).
 */
export function replay(entries: LogEntry[], now: Date): Map<Ref, ThreadResult> {
  const ordered = [...entries].sort((a, b) => (a.ctx.seq < b.ctx.seq ? -1 : a.ctx.seq > b.ctx.seq ? 1 : 0));
  const rootOfRef = new Map<Ref, Ref>();
  const rootOfHash = new Map<Hash, Ref>();
  const offered = new Set<Hash>();
  const out = new Map<Ref, ThreadResult>();
  const orphan: ThreadResult["rejections"] = [];

  for (const { msg, ctx } of ordered) {
    let root: Ref | undefined;
    if (msg.action === "offer") {
      if (offered.has(msg.hash)) {
        orphan.push({ seq: ctx.seq, action: msg.action, rejection: reject("bad_fence", "hash already offered") });
        continue;
      }
      root = msg.supersedes ? rootOfRef.get(msg.supersedes) : msg.ref;
    } else {
      root = rootOfRef.get(msg.ref) ?? rootOfHash.get(msg.hash) ?? msg.ref;
    }
    if (!root) {
      orphan.push({ seq: ctx.seq, action: msg.action, rejection: reject("unknown_agreement", "unknown parent") });
      continue;
    }
    const cur = out.get(root);
    const next = reduce(cur?.phase ?? null, msg, ctx);
    if (isRejection(next)) {
      (cur?.rejections ?? orphan).push({ seq: ctx.seq, action: msg.action, rejection: next });
      continue;
    }
    if (msg.action === "offer") offered.add(msg.hash);
    rootOfRef.set(msg.ref, root);
    rootOfHash.set(msg.hash, root);
    out.set(root, { phase: next, rejections: cur?.rejections ?? [] });
  }
  for (const r of out.values()) r.phase = tick(r.phase, now);
  return out;
}
