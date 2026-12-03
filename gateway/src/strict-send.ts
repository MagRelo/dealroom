/**
 * Step 1 of the strict send. The fold decides. A passing check stores a
 * pending intent and returns the echo envelope. Nothing is signed or submitted.
 */
import { envelopeHash } from "@dealroom/protocol";
import { type Queryable } from "./log";
import { foldTicket, type FoldMessage } from "./spitshake-fold";

const TICKET = /^(?:0x)?([0-9a-fA-F]{64})$/;
const INTENT_TTL_SECONDS = 300;

export type TransferPreparer = {
  prepare(input: { from: string; to: string; amount: string }): Promise<{ userOpHash: string }>;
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
       echo_envelope, echo_hash, status, user_op_hash, expires_at
     ) values ($1, $2, $3, $4, $5, $6, $7::jsonb, decode($8, 'hex'), 'pending', $9, to_timestamp($10))`,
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
      input.now + INTENT_TTL_SECONDS,
    ],
  );
  return { status: 200, body: { intentId, echoHash, echoEnvelope } };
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
