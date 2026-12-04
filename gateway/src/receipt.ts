/**
 * Posts one send receipt after the user operation is included and succeeds.
 * Bundler acceptance is not a payment. A failed check leaves the intent alone.
 */
import { appendGatewayReceipt, type Queryable, type Sql } from "./log";
import { type GatewaySigner } from "./gateway-signer";
import { foldTicket, type FoldMessage } from "./spitshake-fold";
import { type PaymentReceipt } from "./strict-send";

const RECEIPT = "send-receipt";

type OpenIntent = {
  id: string;
  ticket_hash: string;
  group_id: string;
  room: string;
  requester_wallet: string;
  user_op_hash: string;
};

export async function settleReceipts(
  sql: Sql & Queryable,
  input: {
    payment: (userOpHash: string) => Promise<PaymentReceipt>;
    gateway: GatewaySigner;
    now: Date;
    skip?: Set<string>;
  },
): Promise<void> {
  const open = await sql.query<OpenIntent>(
    `select id, ticket_hash, group_id, room, requester_wallet, user_op_hash
     from dr_send_intents
     where status = 'submitted' and user_op_hash is not null and tx_hash is null`,
  );
  for (const intent of open.rows) {
    if (input.skip?.has(intent.id)) continue;
    if (await receiptPosted(sql, intent, input.gateway.signer)) {
      await rememberHash(sql, intent, input.gateway.signer);
      continue;
    }
    let payment: PaymentReceipt;
    try {
      payment = await input.payment(intent.user_op_hash);
    } catch {
      continue;
    }
    if (payment.outcome === "pending") continue;
    if (payment.outcome === "reverted") {
      input.skip?.add(intent.id);
      continue;
    }
    const parties = await stake(sql, intent, input.now);
    if (!parties) continue;
    const posted = await appendGatewayReceipt(sql, {
      groupId: intent.group_id,
      room: intent.room,
      signer: input.gateway.signer,
      sign: (hash) => input.gateway.sign(hash),
      ts: input.now.toISOString(),
      body: {
        kind: RECEIPT,
        ticketHash: intent.ticket_hash,
        amount: parties.amount,
        counterparty: parties.counterparty,
        userOpHash: intent.user_op_hash,
        intentId: intent.id,
        txHash: payment.txHash,
      },
    });
    if ("error" in posted) continue;
    await sql.query(`update dr_send_intents set tx_hash = $2 where id = $1 and tx_hash is null`, [
      intent.id,
      payment.txHash,
    ]);
  }
}

async function receiptPosted(sql: Queryable, intent: OpenIntent, signer: string): Promise<boolean> {
  const found = await sql.query(
    `select 1 from dr_messages
     where group_id = $1 and room = $2 and signer = $3
       and envelope->'body'->>'kind' = $4
       and envelope->'body'->>'intentId' = $5`,
    [intent.group_id, intent.room, signer, RECEIPT, intent.id],
  );
  return found.rows.length > 0;
}

async function rememberHash(sql: Queryable, intent: OpenIntent, signer: string): Promise<void> {
  await sql.query(
    `update dr_send_intents set tx_hash = (
       select envelope->'body'->>'txHash' from dr_messages
       where group_id = $2 and room = $3 and signer = $4
         and envelope->'body'->>'kind' = $5
         and envelope->'body'->>'intentId' = $1
       limit 1
     )
     where id = $1 and tx_hash is null`,
    [intent.id, intent.group_id, intent.room, signer, RECEIPT],
  );
}

async function stake(
  sql: Queryable,
  intent: OpenIntent,
  now: Date,
): Promise<{ amount: string; counterparty: string } | null> {
  const ticket = intent.ticket_hash.replace(/^0x/, "").toLowerCase();
  const loaded = await sql.query<{ seq: number | string; wallet: string | null; envelope: unknown }>(
    `select seq, wallet, envelope
     from dr_messages
     where group_id = $1 and room = $2
       and envelope->'body'->>'ticketHash' = $3
       and coalesce(envelope->'body'->>'kind', '') <> $4
     order by seq asc`,
    [intent.group_id, intent.room, `0x${ticket}`, RECEIPT],
  );
  const folded = await foldTicket(
    loaded.rows.map((row) => toMessage(row)),
    ticket,
    now,
  );
  if (!folded || folded.partyB === null) return null;
  const wallet = intent.requester_wallet.toLowerCase();
  if (wallet === folded.partyA) return { amount: folded.partyAAmount, counterparty: folded.partyB };
  if (wallet === folded.partyB) return { amount: folded.partyBAmount, counterparty: folded.partyA };
  return null;
}

function toMessage(row: { seq: number | string; wallet: string | null; envelope: unknown }): FoldMessage {
  const envelope = typeof row.envelope === "string" ? (JSON.parse(row.envelope) as unknown) : row.envelope;
  const body =
    envelope !== null && typeof envelope === "object" && "body" in envelope
      ? (envelope as { body?: unknown }).body
      : null;
  const record = body !== null && typeof body === "object" ? (body as Record<string, unknown>) : {};
  const named = typeof (envelope as { wallet?: unknown } | null)?.wallet === "string"
    ? (envelope as { wallet: string }).wallet
    : (row.wallet ?? "");
  return {
    seq: Number(row.seq),
    sender: named,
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
