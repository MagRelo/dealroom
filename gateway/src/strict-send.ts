/**
 * Strict send. Step 1 stores a pending echo. Confirm checks the caller's
 * signature, submits the already-quoted user operation, and appends the echo.
 */
import { checkChain, envelopeHash, speakerSigValid } from "@dealroom/protocol";
import { appendMessage, type AppendCode, type Queryable, type Sql } from "./log";
import { foldTicket, type FoldMessage } from "./spitshake-fold";
import { type StoredUserOp } from "./user-op";
import { type Hex } from "viem";

const TICKET = /^(?:0x)?([0-9a-fA-F]{64})$/;
const INTENT_TTL_SECONDS = 300;

export type TransferPreparer = {
  prepare(input: { from: string; to: string; amount: string }): Promise<{ userOpHash: string; userOp?: StoredUserOp }>;
};

export type EchoSigner = {
  signEcho(input: { wallet: string; digest: Hex }): Promise<Hex>;
};

export type UserOpSigner = {
  signUserOp(input: { wallet: string; digest: Hex }): Promise<Hex>;
};

export type UserOpSubmitter = {
  submit(input: {
    userOpHash: string;
    userOp?: StoredUserOp;
    signature?: Hex;
  }): Promise<{ userOpHash: string; txHash?: string }>;
};

const APPEND_STATUS: Record<AppendCode, number> = {
  invalid_envelope: 400,
  invalid_sig: 400,
  wrong_signer: 403,
  not_member: 403,
  unknown_room: 404,
  seq_gap: 409,
  prev_mismatch: 409,
  missing_speaker_sig: 400,
  invalid_speaker_sig: 400,
  body_too_large: 413,
  duplicate_seq: 409,
  duplicate_hash: 409,
};

export type StrictSendResult = {
  status: number;
  body: Record<string, unknown> | { error: { code: string; message: string; state?: string } };
};

export async function openStrictSend(
  sql: Queryable,
  input: {
    groupId: string;
    room: string;
    wallet: string;
    signer: string;
    body: string;
    now: number;
    preparer?: TransferPreparer;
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
       and (
         lower(envelope->'body'->>'ticketHash') = $3
         or lower(envelope->'body'->>'ticketHash') = $4
       )
     order by seq asc`,
    [input.groupId, input.room, ticket, `0x${ticket}`],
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

  const pending = await sql.query(
    `select 1 from dr_send_intents
     where ticket_hash = $1 and group_id = $2 and room = $3
       and status = 'pending' and expires_at > to_timestamp($4)`,
    [`0x${ticket}`, input.groupId, input.room, input.now],
  );
  if (pending.rows.length > 0) return refuse(409, "intent_pending", "a strict send for this ticket is already pending");
  const sent = await sql.query(
    `select 1 from dr_send_intents
     where ticket_hash = $1 and group_id = $2 and room = $3 and status = 'submitted'`,
    [`0x${ticket}`, input.groupId, input.room],
  );
  if (sent.rows.length > 0) return refuse(409, "ticket_not_accepted", "fold state is Paid", "Paid");
  if (!input.preparer) return refuse(500, "forbidden", "transfer preparer is not configured");

  const amount = role === "A" ? folded.partyAAmount : folded.partyBAmount;
  const counterparty = role === "A" ? folded.partyB : folded.partyA;
  const prepared = await input.preparer.prepare({ from: wallet, to: counterparty, amount });
  const head = await sql.query<{ signer_seq: number | string; hash: string }>(
    `select signer_seq, encode(hash, 'hex') as hash
     from dr_messages
     where group_id = $1 and room = $2 and signer = $3
     order by signer_seq desc
     limit 1`,
    [input.groupId, input.room, input.signer],
  );
  const previous = head.rows[0];
  const prevSelf = previous ? `0x${previous.hash}` : null;
  const echoEnvelope: Record<string, unknown> = {
    v: 1,
    groupId: input.groupId,
    room: input.room,
    wallet,
    signer: input.signer,
    signerSeq: previous ? Number(previous.signer_seq) + 1 : 1,
    prevSelf,
    seen: prevSelf === null ? [] : [prevSelf],
    ts: new Date(input.now * 1000).toISOString(),
    body: {
      kind: "strict-send",
      ticketHash: `0x${ticket}`,
      amount,
      counterparty,
      userOpHash: prepared.userOpHash,
    },
  };
  const echoHash = envelopeHash(echoEnvelope);
  const intentId = newIntentId();
  await sql.query(
    `insert into dr_send_intents (
       id, ticket_hash, group_id, room, requester_wallet, requester_signer,
       echo_envelope, echo_hash, status, user_op_hash, user_op, expires_at
     ) values (
       $1, $2, $3, $4, $5, $6, $7::jsonb, decode($8, 'hex'), 'pending', $9, $10::jsonb, to_timestamp($11)
     )`,
    [
      intentId,
      `0x${ticket}`,
      input.groupId,
      input.room,
      wallet,
      input.signer,
      JSON.stringify(echoEnvelope),
      echoHash.slice(2),
      prepared.userOpHash,
      prepared.userOp === undefined ? null : JSON.stringify(prepared.userOp),
      input.now + INTENT_TTL_SECONDS,
    ],
  );
  return { status: 200, body: { intentId, echoHash, echoEnvelope } };
}

type IntentRow = {
  id: string;
  status: string;
  group_id: string;
  room: string;
  requester_wallet: string;
  requester_signer: string;
  echo_envelope: unknown;
  echo_hash: string;
  user_op_hash: string | null;
  user_op: unknown;
  tx_hash: string | null;
  echo_seq: number | string | null;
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
    body: string;
    now: number;
    echoSigner?: EchoSigner;
    userOpSigner?: UserOpSigner;
    submitter?: UserOpSubmitter;
  },
): Promise<StrictSendResult> {
  const found = await sql.query<IntentRow>(
    `select id, status, group_id, room, requester_wallet, requester_signer, echo_envelope,
            encode(echo_hash, 'hex') as echo_hash, user_op_hash, user_op, tx_hash, echo_seq,
            expires_at <= to_timestamp($4) as expired
     from dr_send_intents
     where id = $1 and group_id = $2 and room = $3`,
    [input.intentId, input.groupId, input.room, input.now],
  );
  const intent = found.rows[0];
  if (!intent) return refuse(404, "unknown_intent", "strict send was not found");
  if (intent.requester_wallet !== input.wallet.toLowerCase() || intent.requester_signer !== input.signer) {
    return refuse(403, "forbidden", "signer does not match the intent");
  }
  if (intent.status === "submitted" && intent.echo_seq !== null) {
    return submittedResult(intent, Number(intent.echo_seq));
  }
  if (intent.status === "submitted") return landEcho(sql, intent, envelopeRecord(intent.echo_envelope));
  if (intent.status === "expired" || (intent.status === "pending" && intent.expired)) {
    if (intent.status === "pending") await sql.query(`update dr_send_intents set status = 'expired' where id = $1`, [intent.id]);
    return refuse(409, "intent_expired", "strict send expired");
  }
  if (intent.status !== "pending") return refuse(409, "send_failed", "strict send failed");

  let speakerSig: unknown;
  try {
    speakerSig = (JSON.parse(input.body) as { speakerSig?: unknown }).speakerSig;
  } catch {
    return refuse(400, "invalid_speaker_sig", "speakerSig is required");
  }
  const echoHash = `0x${intent.echo_hash}` as Hex;
  if (typeof speakerSig !== "string" || !speakerSigValid(echoHash, speakerSig, intent.requester_signer)) {
    return refuse(400, "invalid_speaker_sig", "speakerSig is not a signature by signer");
  }

  const echo = envelopeRecord(intent.echo_envelope);
  const head = await signerHead(sql, input.groupId, input.room, intent.requester_signer);
  const chain = checkChain(
    { signerSeq: Number(echo.signerSeq), prevSelf: typeof echo.prevSelf === "string" ? echo.prevSelf : null },
    head,
  );
  if (!chain.ok) {
    await sql.query(`update dr_send_intents set status = 'failed' where id = $1`, [intent.id]);
    return refuse(409, chain.code, chain.message);
  }
  if (!input.echoSigner || !input.submitter) return refuse(500, "forbidden", "strict send is not configured");

  let sig: Hex;
  try {
    sig = await input.echoSigner.signEcho({ wallet: intent.requester_wallet, digest: echoHash });
  } catch {
    await sql.query(`update dr_send_intents set status = 'failed' where id = $1`, [intent.id]);
    return refuse(502, "sign_failed", "echo signature failed");
  }
  const userOp = storedUserOp(intent.user_op);
  let signature: Hex | undefined;
  if (userOp) {
    if (!input.userOpSigner) return refuse(500, "forbidden", "strict send is not configured");
    try {
      const digest = (intent.user_op_hash?.startsWith("0x") ? intent.user_op_hash : `0x${intent.user_op_hash ?? ""}`) as Hex;
      signature = await input.userOpSigner.signUserOp({ wallet: intent.requester_wallet, digest });
    } catch {
      await sql.query(`update dr_send_intents set status = 'failed' where id = $1`, [intent.id]);
      return refuse(502, "sign_failed", "user op signature failed");
    }
  }
  let submitted: { userOpHash: string; txHash?: string };
  try {
    submitted = await input.submitter.submit({
      userOpHash: intent.user_op_hash ?? "",
      ...(userOp === null || signature === undefined ? {} : { userOp, signature }),
    });
  } catch {
    await sql.query(`update dr_send_intents set status = 'failed' where id = $1`, [intent.id]);
    return refuse(502, "send_failed", "submission failed");
  }
  const signed = { ...echo, sig, speakerSig };
  await sql.query(
    `update dr_send_intents
     set status = 'submitted', user_op_hash = $2, tx_hash = $3, echo_envelope = $4::jsonb
     where id = $1`,
    [intent.id, submitted.userOpHash, submitted.txHash ?? null, JSON.stringify(signed)],
  );
  return landEcho(sql, { ...intent, user_op_hash: submitted.userOpHash, tx_hash: submitted.txHash ?? null }, signed);
}

function storedUserOp(value: unknown): StoredUserOp | null {
  if (value == null) return null;
  const parsed = typeof value === "string" ? (JSON.parse(value) as unknown) : value;
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) return null;
  if (typeof (parsed as { sender?: unknown }).sender !== "string") return null;
  return parsed as StoredUserOp;
}

function submittedResult(intent: IntentRow, echoSeq: number): StrictSendResult {
  const body: Record<string, unknown> = {
    userOpHash: intent.user_op_hash,
    echoSeq,
    echoHash: `0x${intent.echo_hash}`,
  };
  if (intent.tx_hash) body.txHash = intent.tx_hash;
  return { status: 200, body };
}

async function landEcho(sql: Sql & Queryable, intent: IntentRow, envelope: Record<string, unknown>): Promise<StrictSendResult> {
  const appended = await appendMessage(sql, {
    groupId: intent.group_id,
    room: intent.room,
    envelope,
    actor: { wallet: intent.requester_wallet, signer: intent.requester_signer },
  });
  let seq: number;
  if ("error" in appended) {
    if (appended.error.code !== "duplicate_hash") {
      return refuse(APPEND_STATUS[appended.error.code], appended.error.code, appended.error.message);
    }
    const existing = await sql.query<{ seq: number | string }>(
      `select seq from dr_messages where hash = decode($1, 'hex')`,
      [intent.echo_hash],
    );
    const found = existing.rows[0];
    if (!found) return refuse(409, "duplicate_hash", appended.error.message);
    seq = Number(found.seq);
  } else {
    seq = appended.seq;
  }
  await sql.query(`update dr_send_intents set echo_seq = $2 where id = $1`, [intent.id, seq]);
  return submittedResult(intent, seq);
}

function envelopeRecord(value: unknown): Record<string, unknown> {
  const parsed = typeof value === "string" ? (JSON.parse(value) as unknown) : value;
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("echo envelope is not an object");
  return parsed as Record<string, unknown>;
}

async function signerHead(
  sql: Queryable,
  groupId: string,
  room: string,
  signer: string,
): Promise<{ signerSeq: number; hash: string } | null> {
  const result = await sql.query<{ signer_seq: number | string; hash: string }>(
    `select signer_seq, encode(hash, 'hex') as hash
     from dr_messages
     where group_id = $1 and room = $2 and signer = $3
     order by signer_seq desc
     limit 1`,
    [groupId, room, signer],
  );
  const row = result.rows[0];
  if (!row) return null;
  return { signerSeq: Number(row.signer_seq), hash: `0x${row.hash}` };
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
  const echo = strictSendPayment(record);
  return {
    seq: Number(row.seq),
    sender: wallet,
    action: echo?.action ?? (typeof record.action === "string" ? record.action : ""),
    fields: record.fields,
    signatures: record.signatures,
    expiresAt: record.expiresAt,
    txHash: echo?.txHash ?? record.txHash,
    amount: echo?.amount ?? record.amount,
    to: echo?.to ?? record.to,
    question: record.question,
  };
}

/** A landed strict-send echo is the paid transition. The log row is not rewritten. */
export function strictSendPayment(body: Record<string, unknown>): { action: "paid"; txHash: string; amount: string; to: string } | null {
  if (body.kind !== "strict-send") return null;
  const amount = text(body.amount);
  const to = text(body.counterparty);
  const txHash = text(body.txHash) ?? text(body.userOpHash);
  if (!amount || !to || !txHash) return null;
  return { action: "paid", txHash, amount, to };
}

function text(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

function refuse(status: number, code: string, message: string, state?: string): StrictSendResult {
  return {
    status,
    body: { error: state === undefined ? { code, message } : { code, message, state } },
  };
}

function newIntentId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return `snd_${[...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("")}`;
}
