import assert from "node:assert/strict";
import { test } from "node:test";
import { p256 } from "@noble/curves/p256";
import { toHex } from "viem";
import { p256SpkiBase64, privyQuorumSource } from "../../src/privy-quorum";

test("a key quorum is one P-256 key in SPKI form", async () => {
  const publicKey = toHex(p256.getPublicKey(p256.utils.randomPrivateKey(), false));
  const calls: { authorization_threshold?: number; public_keys?: string[] }[] = [];
  const source = privyQuorumSource({
    keyQuorums() {
      return {
        async create(body) {
          calls.push(body);
          return { id: "kq_1" };
        },
      };
    },
  });

  const created = await source.createKeyQuorum(publicKey);
  assert.equal(created.quorumId, "kq_1");
  assert.equal(calls.length, 1);
  assert.equal(calls[0]?.authorization_threshold, 1);
  const der = Buffer.from(calls[0]?.public_keys?.[0] ?? "", "base64");
  assert.equal(
    der.subarray(0, 26).toString("hex"),
    "3059301306072a8648ce3d020106082a8648ce3d030107034200",
  );
  assert.equal(toHex(der.subarray(26)), publicKey);
  assert.equal(calls[0]?.public_keys?.[0], p256SpkiBase64(publicKey));
});
