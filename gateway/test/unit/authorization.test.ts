import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { p256 } from "@noble/curves/p256";
import { toHex, type Hex } from "viem";
import { authorizationSignatureValid, userOpAuthorizationBytes } from "../../src/privy-authorization";

test("the authorization payload is one secp256k1_sign request and verifies under the agent key", () => {
  const secret = p256.utils.randomPrivateKey();
  const signer = toHex(p256.getPublicKey(secret, false));
  const hash = `0x${"cd".repeat(32)}` as Hex;
  const bytes = userOpAuthorizationBytes({
    appId: "app-1",
    walletId: "wallet-1",
    hash,
    requestExpiryMs: 1_700_000_300_000,
  });
  const payload = JSON.parse(Buffer.from(bytes).toString("utf8")) as {
    url: string;
    body: { method: string; params: { hash: string } };
    headers: Record<string, string>;
  };
  assert.equal(payload.url, "https://api.privy.io/v1/wallets/wallet-1/rpc");
  assert.equal(payload.body.method, "secp256k1_sign");
  assert.equal(payload.body.params.hash, hash);
  assert.equal(payload.headers["privy-app-id"], "app-1");
  assert.equal(payload.headers["privy-request-expiry"], "1700000300000");
  assert.equal(JSON.stringify(payload).includes("private"), false);

  const signature = Buffer.from(p256.sign(createHash("sha256").update(bytes).digest(), secret).toBytes("der")).toString("base64");
  assert.equal(authorizationSignatureValid(bytes, signature, signer), true);
  assert.equal(authorizationSignatureValid(bytes, signature, toHex(p256.getPublicKey(p256.utils.randomPrivateKey(), false))), false);
  assert.equal(authorizationSignatureValid(bytes, "not-a-signature", signer), false);
});
