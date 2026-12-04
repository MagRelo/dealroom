/**
 * Strict send. Step 1 quotes the user operation and the Privy request the
 * caller must authorize. Confirm checks that signature, asks Privy to sign
 * with the embedded wallet, and submits. The gateway holds no key and does
 * not write an echo.
 */
import { authorizationSignatureValid } from "./privy-authorization";
import { foldTicket, type FoldMessage } from "./spitshake-fold";
import { type StoredUserOp } from "./user-op";
import { type Hex } from "viem";
import { type Queryable, type Sql } from "./log";

const TICKET = /^(?:0x)?([0-9a-fA-F]{64})$/;
const INTENT_TTL_SECONDS = 300;

export type TransferPreparer = {
  prepare(input: { from: string; to: string; amount: string }): Promise<{ userOpHash: string; userOp?: StoredUserOp }>;
};

/** Canonical Privy request bytes for secp256k1_sign of the quoted user-op hash. */
export type AuthorizationSource = {
  bytesFor(input: { wallet: string; hash: Hex; expiresAtMs: number }): Promise<Uint8Array | null>;
};

export type UserOpSigner = {
  signUserOp(input: {
    wallet: string;
    digest: Hex;
    authorizationSignature: string;
    requestExpiryMs: number;
  }): Promise<Hex>;
};

/** The bundler answered and refused the operation. A timeout is not this error. */
export class SubmissionRejected extends Error {
  constructor(message = "bundler rejected the user operation") {
    super(message);
    this.name = "SubmissionRejected";
  }
}

export type OpLookup = "accepted" | "rejected" | "unknown";

/** Inclusion of the user operation. Pending is not a payment. */
export type PaymentReceipt =
  | { outcome: "succeeded"; txHash: string }
  | { outcome: "reverted" }
  | { outcome: "pending" };

export type UserOpSubmitter = {
  submit(input: {
    userOpHash: string;
    userOp?: StoredUserOp;
    signature?: Hex;
  }): Promise<{ userOpHash: string; txHash?: string }>;
  lookup?(userOpHash: string): Promise<OpLookup>;
  payment?(userOpHash: string): Promise<PaymentReceipt>;
};

export type StrictSendResult = {
  status: number;
  body: Record<string, unknown> | { error: { code: string; message: string; state?: string } };
};

export async function openStrictSend(
  sql: Sql & Queryable,
  input: {
    groupId: string;
    room: string;
    wallet: string;
    signer: string;
    body: string;
    now: number;
    preparer?: TransferPreparer;
    authorization?: AuthorizationSource;
  },
): Promise<StrictSendResult> {
  let ticketHash: unknown;
  try {
    ticketHash = (JSON.parse(input.body) as { ticketHash?: unknown }).ticketHash;
  } catch {
    return refuse(400, "invalid_query", "body must be json");
  }
  const ticket = typeof ticketHash === "string" ? TICKET.exec(ticketHash)?.[1]?.toLowerCase() : undefined;
  if (!ticket) return refuse(400, "invalid_query", "ticketHash must be 32 bytes");

  const loaded = await sql.query<{ seq: number | string; wallet: string | null; envelope: unknown }>(
    `select seq, wallet, envelope
     from dr_messages
     where group_id = $1 and room = $2
       and envelope->'body'->>'ticketHash' = $3
     order by seq asc`,
    [input.groupId, input.room, `0x${ticket}`],
  );
  const folded = await foldTicket(
    loaded.rows.map((row) => toMessage(row)),
    ticket,
    new Date(input.now * 1000),
  );
  if (!folded) return refuse(404, "ticket_not_found", "ticket is not on the log");
  if (folded.status === "Expired") return refuse(409, "ticket_not_accepted", `fold state is ${folded.status}`, folded.status);
  if (!folded.signedA || !folded.signedB || folded.partyB === null) {
    return refuse(400, "ticket_not_signed", "both parties have not signed the ticket");
  }
  if (folded.status !== "Accepted") {
    return refuse(409, "ticket_not_accepted", `fold state is ${folded.status}`, folded.status);
  }
  const wallet = input.wallet.toLowerCase();
  const role = wallet === folded.partyA ? "A" : wallet === folded.partyB ? "B" : null;
  if (role === null) return refuse(403, "not_a_party", "caller is not a party to the ticket");

  const open = await blockingIntent(sql, `0x${ticket}`, input.now);
  if (open === "submitted") return refuse(409, "ticket_not_accepted", "fold state is Paid", "Paid");
  if (open === "pending") return refuse(409, "intent_pending", "a strict send for this ticket is already pending");
  if (!input.preparer || !input.authorization) return refuse(503, "not_configured", "strict send is not configured");

  const amount = role === "A" ? folded.partyAAmount : folded.partyBAmount;
  const counterparty = role === "A" ? folded.partyB : folded.partyA;
  const prepared = await input.preparer.prepare({ from: wallet, to: counterparty, amount });
  const expiresAtMs = (input.now + INTENT_TTL_SECONDS) * 1000;
  const payload = await input.authorization.bytesFor({
    wallet,
    hash: prepared.userOpHash as Hex,
    expiresAtMs,
  });
  if (!payload) return refuse(502, "sign_failed", "embedded wallet was not found");

  const intentId = newIntentId();
  try {
    await sql.transaction(async (tx) => {
      await tx.query(
        `update dr_send_intents
         set status = 'expired'
         where ticket_hash = $1 and status = 'pending' and expires_at <= to_timestamp($2)`,
        [`0x${ticket}`, input.now],
      );
      await tx.query(
        `insert into dr_send_intents (
           id, ticket_hash, group_id, room, requester_wallet, requester_signer,
           status, user_op_hash, user_op, expires_at, authorization_payload, authorization_expiry_ms
         ) values (
           $1, $2, $3, $4, $5, $6, 'pending', $7, $8::jsonb, to_timestamp($9), decode($10, 'hex'), $11
         )`,
        [
          intentId,
          `0x${ticket}`,
          input.groupId,
          input.room,
          wallet,
          input.signer,
          prepared.userOpHash,
          prepared.userOp === undefined ? null : JSON.stringify(prepared.userOp),
          input.now + INTENT_TTL_SECONDS,
          Buffer.from(payload).toString("hex"),
          expiresAtMs,
        ],
      );
    });
  } catch (error) {
    if (isUniqueViolation(error)) {
      const blocked = await blockingIntent(sql, `0x${ticket}`, input.now);
      if (blocked === "submitted") return refuse(409, "ticket_not_accepted", "fold state is Paid", "Paid");
      return refuse(409, "intent_pending", "a strict send for this ticket is already pending");
    }
    throw error;
  }
  return {
    status: 200,
    body: {
      intentId,
      userOpHash: prepared.userOpHash,
      ...(prepared.userOp === undefined ? {} : { userOp: prepared.userOp }),
      authorizationPayload: Buffer.from(payload).toString("base64"),
    },
  };
}

type IntentRow = {
  id: string;
  status: string;
  ticket_hash: string;
  group_id: string;
  room: string;
  requester_wallet: string;
  requester_signer: string;
  user_op_hash: string | null;
  user_op: unknown;
  user_op_signature: string | null;
  tx_hash: string | null;
  authorization_payload: string | null;
  authorization_expiry_ms: number | string | null;
  expired: boolean;
};

export async function confirmStrictSend(
  sql: Sql & Queryable,
  input: {
    groupId: string;
    room: string;
    intentId: string;
    wallet: string;
    signer: string;
    kind: "owner" | "agent";
    body: string;
    now: number;
    userOpSigner?: UserOpSigner;
    submitter?: UserOpSubmitter;
  },
): Promise<StrictSendResult> {
  const intent = await loadIntent(sql, input.intentId, input.groupId, input.room, input.now);
  if (!intent) return refuse(404, "unknown_intent", "strict send was not found");
  return confirmLoaded(sql, input, intent);
}

async function confirmLoaded(
  sql: Sql & Queryable,
  input: {
    groupId: string;
    room: string;
    wallet: string;
    signer: string;
    kind: "owner" | "agent";
    body: string;
    now: number;
    userOpSigner?: UserOpSigner;
    submitter?: UserOpSubmitter;
  },
  intent: IntentRow,
): Promise<StrictSendResult> {
  if (intent.requester_wallet !== input.wallet.toLowerCase() || intent.requester_signer !== input.signer) {
    return refuse(403, "forbidden", "signer does not match the intent");
  }
  if (intent.status === "submitted") return submittedResult(intent);
  if (intent.status === "submitting") return resumeSubmission(sql, input, intent);
  if (intent.status === "expired" || (intent.status === "pending" && intent.expired)) {
    if (intent.status === "pending") await sql.query(`update dr_send_intents set status = 'expired' where id = $1`, [intent.id]);
    return refuse(409, "intent_expired", "strict send expired");
  }
  if (intent.status !== "pending") return refuse(409, "send_failed", "strict send failed");

  const authorization = readAuthorization(input.body);
  if (!authorization.ok) return authorization.refusal;
  const payload = payloadBytes(intent.authorization_payload);
  const requestExpiryMs = intent.authorization_expiry_ms === null ? null : Number(intent.authorization_expiry_ms);
  if (!payload || requestExpiryMs === null || !Number.isFinite(requestExpiryMs)) {
    return refuse(503, "not_configured", "strict send is not configured");
  }
  if (
    input.kind === "agent" &&
    !authorizationSignatureValid(payload, authorization.signature, intent.requester_signer)
  ) {
    return refuse(400, "invalid_authorization", "authorizationSignature is not a signature by signer");
  }
  if (!input.submitter) return refuse(503, "not_configured", "strict send is not configured");
  const userOp = storedUserOp(intent.user_op);
  if (userOp && !input.userOpSigner) return refuse(503, "not_configured", "strict send is not configured");

  const folded = await foldStillAccepted(sql, intent, input.now);
  if (folded) return folded;

  let signature: Hex | undefined;
  if (userOp && input.userOpSigner) {
    try {
      const digest = (intent.user_op_hash?.startsWith("0x") ? intent.user_op_hash : `0x${intent.user_op_hash ?? ""}`) as Hex;
      signature = await input.userOpSigner.signUserOp({
        wallet: intent.requester_wallet,
        digest,
        authorizationSignature: authorization.signature,
        requestExpiryMs,
      });
    } catch {
      const failed = await sql.query(
        `update dr_send_intents set status = 'failed' where id = $1 and status = 'pending' returning id`,
        [intent.id],
      );
      if (failed.rows.length === 0) return reloadConfirm(sql, input, intent);
      return refuse(502, "sign_failed", "user op signature failed");
    }
  }

  const claimed = await sql.query(
    `update dr_send_intents
     set status = 'submitting', user_op_signature = $2
     where id = $1 and status = 'pending'
     returning id`,
    [intent.id, signature ?? null],
  );
  if (claimed.rows.length === 0) return reloadConfirm(sql, input, intent);
  return finishSubmit(sql, input.submitter, intent, userOp, signature);
}

async function resumeSubmission(
  sql: Sql & Queryable,
  input: { submitter?: UserOpSubmitter },
  intent: IntentRow,
): Promise<StrictSendResult> {
  if (!input.submitter) return refuse(503, "not_configured", "strict send is not configured");
  const hash = intent.user_op_hash ?? "";
  const looked = input.submitter.lookup ? await input.submitter.lookup(hash) : "unknown";
  if (looked === "accepted") return markSubmitted(sql, intent, { userOpHash: hash, ...(intent.tx_hash ? { txHash: intent.tx_hash } : {}) });
  if (looked === "rejected") return markFailed(sql, intent.id);
  const userOp = storedUserOp(intent.user_op);
  const signature = intent.user_op_signature;
  if (!userOp || !signature) return markFailed(sql, intent.id);
  return finishSubmit(sql, input.submitter, intent, userOp, signature as Hex);
}

async function finishSubmit(
  sql: Sql & Queryable,
  submitter: UserOpSubmitter,
  intent: IntentRow,
  userOp: StoredUserOp | null,
  signature: Hex | undefined,
): Promise<StrictSendResult> {
  try {
    const submitted = await submitter.submit({
      userOpHash: intent.user_op_hash ?? "",
      ...(userOp === null || signature === undefined ? {} : { userOp, signature }),
    });
    return markSubmitted(sql, intent, submitted);
  } catch (error) {
    if (error instanceof SubmissionRejected) {
      await sql.query(`update dr_send_intents set status = 'failed' where id = $1 and status = 'submitting'`, [intent.id]);
      return refuse(502, "send_failed", "submission failed");
    }
    return refuse(502, "send_unknown", "submission outcome is unknown");
  }
}

async function markSubmitted(
  sql: Queryable,
  intent: IntentRow,
  submitted: { userOpHash: string; txHash?: string },
): Promise<StrictSendResult> {
  await sql.query(
    `update dr_send_intents set status = 'submitted', user_op_hash = $2, tx_hash = $3 where id = $1`,
    [intent.id, submitted.userOpHash, submitted.txHash ?? null],
  );
  return submittedResult({ ...intent, user_op_hash: submitted.userOpHash, tx_hash: submitted.txHash ?? null });
}

async function loadIntent(
  sql: Queryable,
  intentId: string,
  groupId: string,
  room: string,
  now: number,
): Promise<IntentRow | undefined> {
  const found = await sql.query<IntentRow>(
    `select id, status, ticket_hash, group_id, room, requester_wallet, requester_signer,
            user_op_hash, user_op, user_op_signature, tx_hash,
            encode(authorization_payload, 'hex') as authorization_payload,
            authorization_expiry_ms,
            expires_at <= to_timestamp($4) as expired
     from dr_send_intents
     where id = $1 and group_id = $2 and room = $3`,
    [intentId, groupId, room, now],
  );
  return found.rows[0];
}

async function foldStillAccepted(sql: Queryable, intent: IntentRow, now: number): Promise<StrictSendResult | null> {
  const ticket = intent.ticket_hash.replace(/^0x/, "").toLowerCase();
  const loaded = await sql.query<{ seq: number | string; wallet: string | null; envelope: unknown }>(
    `select seq, wallet, envelope
     from dr_messages
     where group_id = $1 and room = $2
       and envelope->'body'->>'ticketHash' = $3
     order by seq asc`,
    [intent.group_id, intent.room, `0x${ticket}`],
  );
  const folded = await foldTicket(
    loaded.rows.map((row) => toMessage(row)),
    ticket,
    new Date(now * 1000),
  );
  if (!folded) return refuse(404, "ticket_not_found", "ticket is not on the log");
  if (!folded.signedA || !folded.signedB || folded.partyB === null) {
    return refuse(400, "ticket_not_signed", "both parties have not signed the ticket");
  }
  if (folded.status !== "Accepted") {
    return refuse(409, "ticket_not_accepted", `fold state is ${folded.status}`, folded.status);
  }
  return null;
}

function readAuthorization(body: string): { ok: true; signature: string } | { ok: false; refusal: StrictSendResult } {
  let authorizationSignature: unknown;
  try {
    authorizationSignature = (JSON.parse(body) as { authorizationSignature?: unknown }).authorizationSignature;
  } catch {
    return { ok: false, refusal: refuse(400, "invalid_authorization", "authorizationSignature is required") };
  }
  if (typeof authorizationSignature !== "string" || authorizationSignature.length === 0) {
    return { ok: false, refusal: refuse(400, "invalid_authorization", "authorizationSignature is required") };
  }
  return { ok: true, signature: authorizationSignature };
}

function payloadBytes(hex: string | null): Uint8Array | null {
  if (!hex || hex.length === 0 || hex.length % 2 !== 0) return null;
  return Buffer.from(hex, "hex");
}

function storedUserOp(value: unknown): StoredUserOp | null {
  if (value == null) return null;
  const parsed = typeof value === "string" ? (JSON.parse(value) as unknown) : value;
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) return null;
  if (typeof (parsed as { sender?: unknown }).sender !== "string") return null;
  return parsed as StoredUserOp;
}

function submittedResult(intent: IntentRow): StrictSendResult {
  const body: Record<string, unknown> = { userOpHash: intent.user_op_hash };
  if (intent.tx_hash) body.txHash = intent.tx_hash;
  return { status: 200, body };
}

function toMessage(row: { seq: number | string; wallet: string | null; envelope: unknown }): FoldMessage {
  const envelope = typeof row.envelope === "string" ? (JSON.parse(row.envelope) as unknown) : row.envelope;
  const body =
    envelope !== null && typeof envelope === "object" && "body" in envelope
      ? (envelope as { body?: unknown }).body
      : null;
  const record = body !== null && typeof body === "object" ? (body as Record<string, unknown>) : {};
  const wallet = typeof (envelope as { wallet?: unknown } | null)?.wallet === "string"
    ? (envelope as { wallet: string }).wallet
    : (row.wallet ?? "");
  return {
    seq: Number(row.seq),
    sender: wallet,
    action: typeof record.action === "string" ? record.action : "",
    fields: record.fields,
    signatures: record.signatures,
    expiresAt: record.expiresAt,
    txHash: record.txHash,
    amount: record.amount,
    to: record.to,
    question: record.question,
  };
}

async function blockingIntent(sql: Queryable, ticketHash: string, now: number): Promise<"submitted" | "pending" | null> {
  const open = await sql.query<{ status: string }>(
    `select status from dr_send_intents
     where ticket_hash = $1
       and (
         status in ('submitting', 'submitted')
         or (status = 'pending' and expires_at > to_timestamp($2))
       )`,
    [ticketHash, now],
  );
  if (open.rows.some((row) => row.status === "submitted")) return "submitted";
  if (open.rows.length > 0) return "pending";
  return null;
}

async function reloadConfirm(
  sql: Sql & Queryable,
  input: {
    groupId: string;
    room: string;
    wallet: string;
    signer: string;
    kind: "owner" | "agent";
    body: string;
    now: number;
    userOpSigner?: UserOpSigner;
    submitter?: UserOpSubmitter;
  },
  intent: IntentRow,
): Promise<StrictSendResult> {
  const again = await loadIntent(sql, intent.id, input.groupId, input.room, input.now);
  if (!again) return refuse(404, "unknown_intent", "strict send was not found");
  return confirmLoaded(sql, input, again);
}

async function markFailed(sql: Queryable, intentId: string): Promise<StrictSendResult> {
  await sql.query(`update dr_send_intents set status = 'failed' where id = $1 and status = 'submitting'`, [intentId]);
  return refuse(502, "send_failed", "submission failed");
}

function refuse(status: number, code: string, message: string, state?: string): StrictSendResult {
  return {
    status,
    body: { error: state === undefined ? { code, message } : { code, message, state } },
  };
}

function isUniqueViolation(error: unknown): boolean {
  return error !== null && typeof error === "object" && "code" in error && error.code === "23505";
}

function newIntentId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return `snd_${[...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("")}`;
}
