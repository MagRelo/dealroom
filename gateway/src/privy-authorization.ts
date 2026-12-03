/**
 * The bytes a caller signs so Privy will sign one strict-send user operation.
 * The gateway formats the request and forwards the signature. It has no key,
 * and that key is not a member of the quorum.
 */
import { createHash } from "node:crypto";
import { formatRequestForAuthorizationSignature } from "@privy-io/node";
import { p256 } from "@noble/curves/p256";
import { hexToBytes, type Hex } from "viem";

/** Default Privy API host. The signed URL has to be the host the client calls. */
export const PRIVY_API_URL = "https://api.privy.io";

export function userOpAuthorizationBytes(input: {
  appId: string;
  walletId: string;
  hash: Hex;
  requestExpiryMs: number;
}): Uint8Array {
  return formatRequestForAuthorizationSignature({
    version: 1,
    method: "POST",
    url: `${PRIVY_API_URL}/v1/wallets/${input.walletId}/rpc`,
    body: {
      chain_type: "ethereum",
      method: "secp256k1_sign",
      params: { hash: input.hash },
    },
    headers: {
      "privy-app-id": input.appId,
      "privy-request-expiry": String(input.requestExpiryMs),
    },
  });
}

/**
 * Privy's authorization signature is P-256 over SHA-256 of the canonical
 * request, DER-encoded, then base64. `signer` is the uncompressed agent key.
 */
export function authorizationSignatureValid(payload: Uint8Array, signature: string, signer: string): boolean {
  if (!signer.toLowerCase().startsWith("0x04") || (signer.length - 2) / 2 !== 65) return false;
  const der = Buffer.from(signature, "base64");
  if (der.length < 8 || der[0] !== 0x30) return false;
  try {
    const digest = createHash("sha256").update(payload).digest();
    return p256.verify(der, digest, hexToBytes(signer as Hex));
  } catch {
    return false;
  }
}
