/**
 * Envelope hash, speaker id, and sig. No I/O.
 * The hash is keccak256 of the RFC 8785 canonical envelope with sig removed.
 * sig is a raw P-256 signature of that 32-byte hash by signer.
 */
import { p256 } from "@noble/curves/p256";
import canonicalize from "canonicalize";
import { hexToBytes, isHex, keccak256, toBytes, toHex, type Hex } from "viem";

const GROUP_ID = /^grp_[0-9a-f]{16}$/;
const POLL_ID = /^pol_[0-9a-f]{16}$/;
const ADDRESS = /^0x[0-9a-f]{40}$/;
const HASH = /^0x[0-9a-f]{64}$/;
const ISO_TIME = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,9}))?Z$/;

const VERIFY = { prehash: false, lowS: false } as const;

export type EnvelopeBody = Record<string, unknown>;

export type Envelope = {
  v: 1;
  groupId: string;
  room: string;
  wallet?: string;
  signer: string;
  signerSeq: number;
  prevSelf: string | null;
  seen: string[];
  ts: string;
  body: EnvelopeBody;
  sig?: string;
};

export type ChainHead = { signerSeq: number; hash: string } | null;

export type ChainCode = "seq_gap" | "prev_mismatch";

export type SignEnvelopeInput = {
  groupId: string;
  room: string;
  wallet: string;
  head: ChainHead;
  seen?: string[];
  ts?: string;
  body: EnvelopeBody;
};

const SIGN = { prehash: false } as const;

export function envelopeHash(envelope: object): Hex {
  const copy: Record<string, unknown> = { ...(envelope as Record<string, unknown>) };
  delete copy.sig;
  const canonical = canonicalize(copy);
  if (canonical === undefined) throw new Error("envelope did not canonicalize");
  return keccak256(toBytes(canonical));
}

export function generateSpeakerSecret(): Uint8Array {
  return p256.utils.randomPrivateKey();
}

/** Uncompressed `0x04` plus 128 lowercase hex characters. */
export function speakerIdFromSecret(secret: Uint8Array): Hex {
  return toHex(p256.getPublicKey(secret, false));
}

/** 64-byte compact `r || s` over the raw envelope hash. */
export function signEnvelopeHash(hash: Hex, secret: Uint8Array): Hex {
  return toHex(p256.sign(hexToBytes(hash), secret, SIGN).toBytes("compact"));
}

/**
 * First append is signerSeq 1 and prevSelf null. The next is one past head
 * and prevSelf that hash. ts defaults to now. wallet is lowercased. signer
 * is this secret's speaker id.
 */
export function signEnvelope(
  input: SignEnvelopeInput,
  secret: Uint8Array,
): { envelope: Envelope; hash: Hex } {
  const envelope: Envelope = {
    v: 1,
    groupId: input.groupId,
    room: input.room,
    wallet: input.wallet.toLowerCase(),
    signer: speakerIdFromSecret(secret),
    signerSeq: input.head ? input.head.signerSeq + 1 : 1,
    prevSelf: input.head ? input.head.hash.toLowerCase() : null,
    seen: input.seen ?? [],
    ts: input.ts ?? new Date().toISOString(),
    body: input.body,
  };
  const hash = envelopeHash(envelope);
  envelope.sig = signEnvelopeHash(hash, secret);
  return { envelope, hash };
}

/** 64-byte r || s over the raw envelope hash. signer is uncompressed 0x04‖x‖y. */
export function envelopeSigValid(hash: Hex, signature: string, signer: string): boolean {
  if (!isHex(signature) || (signature.length - 2) / 2 !== 64) return false;
  if (!isHex(signer) || (signer.length - 2) / 2 !== 65) return false;
  if (!signer.toLowerCase().startsWith("0x04")) return false;
  try {
    return p256.verify(hexToBytes(signature), hexToBytes(hash), hexToBytes(signer as Hex), VERIFY);
  } catch {
    return false;
  }
}

/** `main`, or the two lowercase addresses of a sorted direct room. */
export function roomParties(room: string): "main" | readonly [string, string] | null {
  if (room === "main") return "main";
  const parts = room.split(":");
  if (parts.length !== 3 || parts[0] !== "dm") return null;
  const left = parts[1] ?? "";
  const right = parts[2] ?? "";
  if (!ADDRESS.test(left) || !ADDRESS.test(right) || left >= right) return null;
  return [left, right];
}

/**
 * A poll room is `poll:` plus a poll id. It has no member pair: only the
 * gateway appends there, and members read it. Returns the poll id, or null.
 */
export function isPollRoom(room: string): string | null {
  const parts = room.split(":");
  if (parts.length !== 2 || parts[0] !== "poll") return null;
  const pollId = parts[1] ?? "";
  return POLL_ID.test(pollId) ? pollId : null;
}

export function checkEnvelopeShape(
  value: unknown,
): { ok: true; envelope: Envelope } | { ok: false; message: string } {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    return { ok: false, message: "envelope must be an object" };
  }
  const raw = value as Record<string, unknown>;
  if (raw.v !== 1) return { ok: false, message: "v must be 1" };
  if (typeof raw.groupId !== "string" || !GROUP_ID.test(raw.groupId)) {
    return { ok: false, message: "groupId is not a group id" };
  }
  if (typeof raw.room !== "string" || (roomParties(raw.room) === null && isPollRoom(raw.room) === null)) {
    return { ok: false, message: "room is not well-formed" };
  }
  if ("wallet" in raw && raw.wallet !== undefined && (typeof raw.wallet !== "string" || !ADDRESS.test(raw.wallet))) {
    return { ok: false, message: "wallet must be a lowercase address" };
  }
  if (typeof raw.signer !== "string" || raw.signer.length === 0 || raw.signer === "owner") {
    return { ok: false, message: "signer must be the speaker id" };
  }
  if (!Number.isInteger(raw.signerSeq) || (raw.signerSeq as number) < 1) {
    return { ok: false, message: "signerSeq must be an integer starting at 1" };
  }
  if (!("prevSelf" in raw) || (raw.prevSelf !== null && (typeof raw.prevSelf !== "string" || !HASH.test(raw.prevSelf)))) {
    return { ok: false, message: "prevSelf must be null or a hash" };
  }
  if (!Array.isArray(raw.seen) || raw.seen.length > 16 || raw.seen.some((entry) => typeof entry !== "string" || !HASH.test(entry))) {
    return { ok: false, message: "seen must be at most 16 hashes" };
  }
  if (typeof raw.ts !== "string" || !isoTime(raw.ts)) {
    return { ok: false, message: "ts must be ISO-8601 UTC" };
  }
  if (raw.body === null || typeof raw.body !== "object" || Array.isArray(raw.body)) {
    return { ok: false, message: "body must be an object" };
  }
  if ("speakerSig" in raw) {
    return { ok: false, message: "speakerSig is not a field" };
  }
  if ("sig" in raw && raw.sig !== undefined && typeof raw.sig !== "string") {
    return { ok: false, message: "sig must be a string" };
  }
  return {
    ok: true,
    envelope: {
      v: 1,
      groupId: raw.groupId,
      room: raw.room,
      ...(typeof raw.wallet === "string" ? { wallet: raw.wallet } : {}),
      signer: raw.signer,
      signerSeq: raw.signerSeq as number,
      prevSelf: raw.prevSelf as string | null,
      seen: raw.seen as string[],
      ts: raw.ts,
      body: raw.body as EnvelopeBody,
      ...(typeof raw.sig === "string" ? { sig: raw.sig } : {}),
    },
  };
}

export function checkChain(
  envelope: { signerSeq: number; prevSelf: string | null },
  head: ChainHead,
): { ok: true } | { ok: false; code: ChainCode; message: string } {
  if (head === null) {
    if (envelope.signerSeq !== 1) {
      return { ok: false, code: "seq_gap", message: `signerSeq ${envelope.signerSeq}, expected 1` };
    }
    if (envelope.prevSelf !== null) {
      return { ok: false, code: "prev_mismatch", message: "prevSelf must be null on the first envelope" };
    }
    return { ok: true };
  }
  const expected = head.signerSeq + 1;
  if (envelope.signerSeq !== expected) {
    return {
      ok: false,
      code: "seq_gap",
      message: `signerSeq ${envelope.signerSeq}, expected ${expected}`,
    };
  }
  if (envelope.prevSelf !== head.hash.toLowerCase()) {
    return { ok: false, code: "prev_mismatch", message: "prevSelf does not match the previous envelope" };
  }
  return { ok: true };
}

function isoTime(value: string): boolean {
  const match = ISO_TIME.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);
  if (month < 1 || month > 12 || hour > 23 || minute > 59 || second > 59) return false;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return false;
  return (
    parsed.getUTCFullYear() === year &&
    parsed.getUTCMonth() + 1 === month &&
    parsed.getUTCDate() === day &&
    parsed.getUTCHours() === hour &&
    parsed.getUTCMinutes() === minute &&
    parsed.getUTCSeconds() === second
  );
}
