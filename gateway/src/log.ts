/**
 * Append one envelope. The caller has already authenticated the actor.
 * Checks run in the order in spec/architecture.md, after the per-signer lock.
 */
import { checkChain, checkEnvelopeShape, envelopeHash, envelopeSigValid, isPollRoom, roomParties } from "@dealroom/protocol";
import { type Hex } from "viem";

export type Queryable = {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<{ rows: T[] }>;
};

export type Sql = {
  transaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T>;
};

export type AppendCode =
  | "invalid_envelope"
  | "missing_sig"
  | "invalid_sig"
  | "wrong_signer"
  | "not_member"
  | "unknown_room"
  | "seq_gap"
  | "prev_mismatch"
  | "body_too_large"
  | "duplicate_seq"
  | "duplicate_hash"
  | "reserved_signer";

export type AppendResult =
  | { seq: number; hash: Hex }
  | { error: { code: AppendCode; message: string } };

const TEXT_CAP = 2000;

export function constraintCode(error: unknown): "duplicate_seq" | "duplicate_hash" | null {
  if (error === null || typeof error !== "object" || !("code" in error) || error.code !== "23505") {
    return null;
  }
  const constraint = "constraint" in error && error.constraint != null ? String(error.constraint) : "";
  const message = error instanceof Error ? error.message : "";
  const name = `${constraint} ${message}`;
  if (name.includes("dr_messages_signer_chain")) return "duplicate_seq";
  if (name.includes("dr_messages_hash_unique")) return "duplicate_hash";
  return null;
}

function normalizeTicketHash(value: unknown): void {
  if (value === null || typeof value !== "object") return;
  const body = (value as { body?: unknown }).body;
  if (body === null || typeof body !== "object") return;
  const ticket = (body as { ticketHash?: unknown }).ticketHash;
  if (typeof ticket !== "string") return;
  const match = /^(?:0x)?([0-9a-fA-F]{64})$/.exec(ticket);
  const hex = match?.[1];
  if (!hex) return;
  (body as { ticketHash: string }).ticketHash = `0x${hex.toLowerCase()}`;
}

function reject(code: AppendCode, message: string): AppendResult {
  return { error: { code, message } };
}

export async function appendMessage(
  sql: Sql,
  input: {
    groupId: string;
    room: string;
    envelope: unknown;
    actor: { wallet: string; signer: string };
    reservedSigner?: string;
  },
): Promise<AppendResult> {
  const raw = input.envelope;
  const signerForLock =
    raw !== null && typeof raw === "object" && !Array.isArray(raw) && typeof (raw as { signer?: unknown }).signer === "string"
      ? (raw as { signer: string }).signer
      : "";

  return sql.transaction(async (tx) => {
    await tx.query(`select pg_advisory_xact_lock(hashtext($1 || '/' || $2 || '/' || $3))`, [
      input.groupId,
      input.room,
      signerForLock,
    ]);

    const shape = checkEnvelopeShape(raw);
    if (!shape.ok) return reject("invalid_envelope", shape.message);
    const envelope = shape.envelope;
    if (envelope.groupId !== input.groupId || envelope.room !== input.room) {
      return reject("invalid_envelope", "envelope group or room does not match the path");
    }
    if (isPollRoom(input.room) !== null) {
      return reject("unknown_room", "poll rooms are written by the gateway");
    }
    if (input.reservedSigner && envelope.signer.toLowerCase() === input.reservedSigner.toLowerCase()) {
      return reject("reserved_signer", "that signer is reserved");
    }
    const wallet = envelope.wallet;
    if (!wallet) return reject("invalid_envelope", "wallet is required");

    normalizeTicketHash(raw);
    const hash = envelopeHash(raw as object);
    if (typeof envelope.sig !== "string" || envelope.sig.length === 0) {
      return reject("missing_sig", "sig is required");
    }
    if (!envelopeSigValid(hash, envelope.sig, envelope.signer)) {
      return reject("invalid_sig", "sig is not a signature by signer");
    }
    if (input.actor.wallet.toLowerCase() !== wallet || input.actor.signer !== envelope.signer) {
      return reject("wrong_signer", "signer does not match the authenticated caller");
    }

    const member = await tx.query(
      `select 1 from dr_members where group_id = $1 and wallet = $2`,
      [input.groupId, wallet],
    );
    if (member.rows.length === 0) return reject("not_member", "wallet is not a member of the group");
    const parties = roomParties(envelope.room);
    if (parties !== null && parties !== "main" && !parties.includes(wallet)) {
      return reject("unknown_room", "room is not writable by this wallet");
    }

    const headRows = await tx.query<{ signer_seq: number | string; hash: string }>(
      `select signer_seq, encode(hash, 'hex') as hash
       from dr_messages
       where group_id = $1 and room = $2 and signer = $3
       order by signer_seq desc
       limit 1`,
      [input.groupId, input.room, envelope.signer],
    );
    const head = headRows.rows[0];
    const chain = checkChain(envelope, head ? { signerSeq: Number(head.signer_seq), hash: `0x${head.hash}` } : null);
    if (!chain.ok) return reject(chain.code, chain.message);

    const text = envelope.body.text;
    const kind = envelope.body.kind;
    if ((kind === "chat" || kind === "status") && typeof text === "string" && text.length > TEXT_CAP) {
      return reject("body_too_large", "body.text is longer than 2000 characters");
    }

    await tx.query("savepoint append_insert");
    try {
      const inserted = await tx.query<{ seq: number | string }>(
        `insert into dr_messages
           (group_id, room, wallet, signer, signer_seq, prev_hash, hash, envelope)
         values ($1, $2, $3, $4, $5, decode($6, 'hex'), decode($7, 'hex'), $8::jsonb)
         returning seq`,
        [
          envelope.groupId,
          envelope.room,
          wallet,
          envelope.signer,
          envelope.signerSeq,
          envelope.prevSelf === null ? null : envelope.prevSelf.slice(2),
          hash.slice(2),
          JSON.stringify(raw),
        ],
      );
      const seq = inserted.rows[0]?.seq;
      if (seq === undefined) throw new Error("insert did not return seq");
      return { seq: Number(seq), hash };
    } catch (error) {
      await tx.query("rollback to savepoint append_insert");
      const code = constraintCode(error);
      if (code === "duplicate_seq") return reject(code, "signer sequence already exists");
      if (code === "duplicate_hash") return reject(code, "envelope hash already exists");
      throw error;
    }
  });
}

/** A gateway receipt. No wallet, and the signer chain belongs to the gateway key. */
export async function appendGatewayReceipt(
  sql: Sql,
  input: {
    groupId: string;
    room: string;
    signer: string;
    sign: (hash: Hex) => Hex;
    body: Record<string, unknown>;
    ts: string;
  },
): Promise<AppendResult> {
  return sql.transaction((tx) => appendGatewayReceiptInTx(tx, input));
}

/**
 * The same receipt inside a caller transaction, so a receipt and the row it
 * records can commit together. The caller takes its own locks first.
 */
export async function appendGatewayReceiptInTx(
  tx: Queryable,
  input: {
    groupId: string;
    room: string;
    signer: string;
    sign: (hash: Hex) => Hex;
    body: Record<string, unknown>;
    ts: string;
  },
): Promise<AppendResult> {
  await tx.query(`select pg_advisory_xact_lock(hashtext($1 || '/' || $2 || '/' || $3))`, [
    input.groupId,
    input.room,
    input.signer,
  ]);
  const headRows = await tx.query<{ signer_seq: number | string; hash: string }>(
    `select signer_seq, encode(hash, 'hex') as hash
     from dr_messages
     where group_id = $1 and room = $2 and signer = $3
     order by signer_seq desc
     limit 1`,
    [input.groupId, input.room, input.signer],
  );
  const head = headRows.rows[0];
  const prevSelf = head ? (`0x${head.hash}` as Hex) : null;
  const envelope: Record<string, unknown> = {
    v: 1,
    groupId: input.groupId,
    room: input.room,
    signer: input.signer,
    signerSeq: head ? Number(head.signer_seq) + 1 : 1,
    prevSelf,
    seen: prevSelf === null ? [] : [prevSelf],
    ts: input.ts,
    body: input.body,
  };
  const shape = checkEnvelopeShape(envelope);
  if (!shape.ok) return reject("invalid_envelope", shape.message);
  const hash = envelopeHash(envelope);
  envelope.sig = input.sign(hash);
  if (!envelopeSigValid(hash, String(envelope.sig), input.signer)) {
    return reject("invalid_sig", "sig is not a signature by signer");
  }
  await tx.query("savepoint gateway_receipt");
  try {
    const inserted = await tx.query<{ seq: number | string }>(
      `insert into dr_messages
         (group_id, room, wallet, signer, signer_seq, prev_hash, hash, envelope)
       values ($1, $2, null, $3, $4, decode($5, 'hex'), decode($6, 'hex'), $7::jsonb)
       returning seq`,
      [
        input.groupId,
        input.room,
        input.signer,
        shape.envelope.signerSeq,
        prevSelf === null ? null : prevSelf.slice(2),
        hash.slice(2),
        JSON.stringify(envelope),
      ],
    );
    const seq = inserted.rows[0]?.seq;
    if (seq === undefined) throw new Error("insert did not return seq");
    return { seq: Number(seq), hash };
  } catch (error) {
    await tx.query("rollback to savepoint gateway_receipt");
    const code = constraintCode(error);
    if (code === "duplicate_seq") return reject(code, "signer sequence already exists");
    if (code === "duplicate_hash") return reject(code, "envelope hash already exists");
    throw error;
  }
}
