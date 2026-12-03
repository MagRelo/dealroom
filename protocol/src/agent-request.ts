/**
 * Agent call signature. The signed message is the UTF-8 string
 * timestamp, nonce, method, path, and sha256 hex of the body, joined by
 * newlines. P-256 hashes that string with SHA-256. This is not the envelope
 * rule, which signs a raw 32-byte hash.
 */
import { p256 } from "@noble/curves/p256";
import { hexToBytes, isHex, sha256, toBytes, toHex, type Hex } from "viem";

const VERIFY = { prehash: true, lowS: false } as const;

export function sha256Hex(body: string): string {
  return sha256(toBytes(body)).slice(2);
}

export function agentRequestMessage(input: {
  timestamp: string;
  nonce: string;
  method: string;
  path: string;
  body: string;
}): string {
  return [
    input.timestamp,
    input.nonce,
    input.method.toUpperCase(),
    input.path,
    sha256Hex(input.body),
  ].join("\n");
}

/** 64-byte r || s. signer is uncompressed 0x04‖x‖y. */
export function agentRequestSigValid(input: {
  timestamp: string;
  nonce: string;
  method: string;
  path: string;
  body: string;
  signature: string;
  signer: string;
}): boolean {
  if (!isHex(input.signature) || (input.signature.length - 2) / 2 !== 64) return false;
  if (!isHex(input.signer) || (input.signer.length - 2) / 2 !== 65) return false;
  if (!input.signer.toLowerCase().startsWith("0x04")) return false;
  const message = toBytes(
    agentRequestMessage({
      timestamp: input.timestamp,
      nonce: input.nonce,
      method: input.method,
      path: input.path,
      body: input.body,
    }),
  );
  try {
    return p256.verify(
      hexToBytes(input.signature as Hex),
      message,
      hexToBytes(input.signer as Hex),
      VERIFY,
    );
  } catch {
    return false;
  }
}

export function signAgentRequest(
  secretKey: Uint8Array,
  input: { timestamp: string; nonce: string; method: string; path: string; body: string },
): Hex {
  return toHex(p256.sign(toBytes(agentRequestMessage(input)), secretKey, VERIFY).toBytes("compact"));
}
