import assert from "node:assert/strict";
import { test } from "node:test";
import { bytesToHex, hexToBytes } from "viem";
import {
  checkChain,
  checkEnvelopeShape,
  envelopeHash,
  envelopeSigValid,
  generateSpeakerSecret,
  isPollRoom,
  roomParties,
  signEnvelope,
  signEnvelopeHash,
  speakerIdFromSecret,
} from "../src/index";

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
  const secret = generateSpeakerSecret();
  return { secret, signer: speakerIdFromSecret(secret) };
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
  const signature = signEnvelopeHash(hash, secret);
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

test("a pinned speaker signs the first envelope and the next", () => {
  const secret = hexToBytes(`0x${"11".repeat(32)}`);
  const signer =
    "0x040217e617f0b6443928278f96999e69a23a4f2c152bdf6d6cdf66e5b80282d4ed194a7debcb97712d2dda3ca85aa8765a56f45fc758599652f2897c65306e5794";
  assert.equal(speakerIdFromSecret(secret), signer);

  const fields = {
    groupId: "grp_0123456789abcdef",
    room: "main",
    wallet: `0x${"AB".repeat(20)}`,
    ts: "2026-12-03T14:00:00.000Z",
    body: { kind: "chat", text: "hi" },
  };
  const first = signEnvelope({ ...fields, head: null, seen: [] }, secret);
  assert.equal(first.envelope.signer, signer);
  assert.equal(first.envelope.wallet, `0x${"ab".repeat(20)}`);
  assert.equal(first.envelope.signerSeq, 1);
  assert.equal(first.envelope.prevSelf, null);
  assert.equal(first.hash, "0xbe5f6ab5e55ccb50b0c9beabba5e7ce8b601ca55afabff3bfc834dda590c77bf");
  assert.equal(
    first.envelope.sig,
    "0x487d6d4f5519cfc0bb4a7282e39e885da8adc9354b6e70fb720c2d49c53789fe8bd8a0d313530731fc7d5e20038bca11a5bbcceb6f554bcbfff06e7ddcabaa91",
  );
  assert.equal(checkEnvelopeShape(first.envelope).ok, true);
  assert.equal(envelopeSigValid(first.hash, first.envelope.sig ?? "", signer), true);
  assert.deepEqual(checkChain(first.envelope, null), { ok: true });

  const next = signEnvelope(
    { ...fields, head: { signerSeq: 1, hash: first.hash }, seen: [first.hash] },
    secret,
  );
  assert.equal(next.envelope.signerSeq, 2);
  assert.equal(next.envelope.prevSelf, first.hash);
  assert.equal(next.hash, "0xf6884c951fb884cc2ac5dbbf9331b6a7d01ef0d58d867ea3aac3623cec9ea52a");
  assert.equal(
    next.envelope.sig,
    "0x0441c88adc5531fd3467039ec1b1ba6c904b02cc7646d2083f38c11c07d1fa58bddbc27c810038f97c7db764e272e4f1dd8ea5a61637ebf03cc02b2fcc4100e9",
  );
  assert.equal(checkEnvelopeShape(next.envelope).ok, true);
  assert.equal(envelopeSigValid(next.hash, next.envelope.sig ?? "", signer), true);
  assert.deepEqual(checkChain(next.envelope, { signerSeq: 1, hash: first.hash }), { ok: true });
});
