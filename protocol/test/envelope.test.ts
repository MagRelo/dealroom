import assert from "node:assert/strict";
import { test } from "node:test";
import { p256 } from "@noble/curves/p256";
import { bytesToHex, hexToBytes, toHex, type Hex } from "viem";
import { checkChain, checkEnvelopeShape, envelopeHash, envelopeSigValid, isPollRoom, roomParties } from "../src/index";

function base(overrides: Record<string, unknown> = {}) {
  return {
    v: 1,
    groupId: "grp_0123456789abcdef",
    room: "main",
    wallet: `0x${"ab".repeat(20)}`,
    signer: `0x04${"11".repeat(64)}`,
    signerSeq: 1,
    prevSelf: null,
    seen: [],
    ts: "2026-12-03T14:00:00.000Z",
    body: { kind: "chat", text: "hi" },
    ...overrides,
  };
}

function speaker() {
  const secret = p256.utils.randomPrivateKey();
  const signer = toHex(p256.getPublicKey(secret, false));
  return { secret, signer };
}

function sign(secret: Uint8Array, hash: Hex): Hex {
  return toHex(p256.sign(hexToBytes(hash), secret, { prehash: false }).toBytes("compact"));
}

test("the envelope hash covers the signer and ignores sig", () => {
  const first = base();
  const hash = envelopeHash(first);
  assert.equal(envelopeHash({ ...first, sig: "0x01" }), hash);
  assert.notEqual(envelopeHash(base({ signer: `0x04${"22".repeat(64)}` })), hash);
  assert.equal(checkEnvelopeShape(first).ok, true);
  assert.equal(checkEnvelopeShape(base({ speakerSig: "0x02" })).ok, false);
});

test("a P-256 signature verifies, and a tampered hash does not", () => {
  const { secret, signer } = speaker();
  const envelope = base({ signer });
  const hash = envelopeHash(envelope);
  const signature = sign(secret, hash);
  assert.equal(envelopeSigValid(hash, signature, signer), true);
  const bytes = hexToBytes(hash);
  bytes[31] = (bytes[31] ?? 0) ^ 0xff;
  assert.equal(envelopeSigValid(bytesToHex(bytes), signature, signer), false);
});

test("the chain accepts the next envelope and rejects a gap or a bad prev", () => {
  const head = { signerSeq: 1, hash: `0x${"ab".repeat(32)}` };
  assert.deepEqual(checkChain({ signerSeq: 1, prevSelf: null }, null), { ok: true });
  assert.equal(checkChain({ signerSeq: 2, prevSelf: null }, null).ok, false);
  assert.equal(checkChain({ signerSeq: 2, prevSelf: head.hash }, head).ok, true);
  const gap = checkChain({ signerSeq: 3, prevSelf: head.hash }, head);
  assert.equal(gap.ok, false);
  if (!gap.ok) assert.equal(gap.code, "seq_gap");
  const prev = checkChain({ signerSeq: 2, prevSelf: `0x${"cd".repeat(32)}` }, head);
  assert.equal(prev.ok, false);
  if (!prev.ok) assert.equal(prev.code, "prev_mismatch");
});

test("shape rejects an unsorted direct room and a non-utc timestamp", () => {
  const left = `0x${"bb".repeat(20)}`;
  const right = `0x${"aa".repeat(20)}`;
  assert.equal(checkEnvelopeShape(base({ room: `dm:${left}:${right}` })).ok, false);
  assert.equal(checkEnvelopeShape(base({ room: `dm:${right}:${left}` })).ok, true);
  assert.equal(checkEnvelopeShape(base({ ts: "2026-13-03T14:00:00.000Z" })).ok, false);
  assert.equal(checkEnvelopeShape(base({ signer: "owner" })).ok, false);
});

test("a gateway envelope may omit wallet", () => {
  const { wallet: _wallet, ...without } = base();
  const shaped = checkEnvelopeShape(without);
  assert.equal(shaped.ok, true);
  if (shaped.ok) assert.equal(shaped.envelope.wallet, undefined);
  assert.equal(checkEnvelopeShape(base({ wallet: "abc" })).ok, false);
});

test("shape accepts a poll room and rejects a malformed one", () => {
  assert.equal(checkEnvelopeShape(base({ room: "poll:pol_0123456789abcdef" })).ok, true);
  assert.equal(checkEnvelopeShape(base({ room: "poll:xyz" })).ok, false);
  assert.equal(checkEnvelopeShape(base({ room: "poll:pol_0123456789ABCDEF" })).ok, false);
  assert.equal(checkEnvelopeShape(base({ room: "poll:" })).ok, false);
  assert.equal(isPollRoom("poll:pol_0123456789abcdef"), "pol_0123456789abcdef");
  assert.equal(isPollRoom("main"), null);
  assert.equal(isPollRoom("poll:xyz"), null);
  // A poll room has no member pair: only the gateway writes there.
  assert.equal(roomParties("poll:pol_0123456789abcdef"), null);
});
