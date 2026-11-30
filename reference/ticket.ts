/**
 * Reference implementation of Spitshake ticket hashing, EIP-712 digests, and
 * Kernel signature wrapping for protocol spitshake/0.12 (docs/spitshake.md).
 *
 * Based on Play the Cut's spitshake/0.11 code, MagRelo/cut
 * packages/agent/src/ticket.ts and packages/agent/src/spitshake.ts at
 * 355caec1e14bfe3c49099e3d140fddb114f267b7. Changes from that code:
 * - TicketFields has an eleventh field, `nonce` (32 lowercase hex characters,
 *   fresh per ticket). It is in the canonical JSON line and in the EIP-712
 *   `Ticket` struct, so the ticket hash and the ticket digest both change.
 * - The EIP-712 domain version is "0.12".
 * - `Resolution` adds `pollId`, `owing`, and `amount`.
 * - `ticketHash` (SHA-256 of the canonical line) lives here.
 *
 * Dependencies (resolved by the app build, not by this folder):
 * - viem: concatHex, getAddress, hashTypedData, isAddress, isHex,
 *   recoverAddress, Address, Hex
 * - node:crypto createHash (ticketHash)
 * - ./kernelWallet.js kernelWalletAddress(owner, chainId): CREATE2 address of
 *   a Kernel v3.1 ECDSA-owned account on Base (8453) or Base Sepolia (84532).
 *   Used only by counterfactualKernelSignature.
 *
 * assertDigestAuthorization / assertTicketAuthorization refuse a Privy
 * eth_signTypedData_v4 payload that is not the Kernel wrap of the digest just
 * computed. LightForest uses the same Privy signer pattern (docs/delegation.md).
 */

import { createHash } from "node:crypto";
import {
  concatHex,
  getAddress,
  hashTypedData,
  isAddress,
  isHex,
  recoverAddress,
  type Address,
  type Hex,
} from "viem";
import { kernelWalletAddress } from "./kernelWallet.js";

/** The eleven fields. Amounts and total are whole USDC base-unit strings or integers. */
export type TicketFields = {
  nonce: string; // 32 lowercase hex characters, fresh per ticket
  partyA: string;
  partyB: string; // "" on an open offer
  proposition: string;
  partyASide: string;
  partyBSide: string;
  partyAAmount: string | number;
  partyBAmount: string | number;
  total: string | number; // partyAAmount + partyBAmount
  quote: string;
  terms: string;
};

export type ResolutionFields = {
  hash: string; // 64-hex ticket hash of the accepted ticket
  question: string;
  pollId: string;
  tally: string; // e.g. "for=3 against=1 abstain=2 eligible=6 quorum=yes"
  decision: "yes" | "no";
  owing: "A" | "B" | "none";
  amount: string; // USDC base units the owing party pays; "0" when owing is "none"
};

const NONCE = /^[0-9a-f]{32}$/;

/** SHA-256 of the eleven fields as one canonical JSON line. The ref is the first 12 characters. */
export function ticketHash(fields: TicketFields): string {
  if (!NONCE.test(fields.nonce)) throw new Error("nonce must be 32 lowercase hex characters");
  if (BigInt(fields.partyAAmount) + BigInt(fields.partyBAmount) !== BigInt(fields.total)) {
    throw new Error("total must equal the two amounts");
  }
  const line = [
    `{"nonce":${JSON.stringify(fields.nonce)}`,
    `"partyA":${JSON.stringify(fields.partyA)}`,
    `"partyAAmount":${BigInt(fields.partyAAmount).toString()}`,
    `"partyASide":${JSON.stringify(fields.partyASide)}`,
    `"partyB":${JSON.stringify(fields.partyB)}`,
    `"partyBAmount":${BigInt(fields.partyBAmount).toString()}`,
    `"partyBSide":${JSON.stringify(fields.partyBSide)}`,
    `"proposition":${JSON.stringify(fields.proposition)}`,
    `"quote":${JSON.stringify(fields.quote)}`,
    `"terms":${JSON.stringify(fields.terms)}`,
    `"total":${BigInt(fields.total).toString()}}`,
  ].join(",");
  return createHash("sha256").update(line).digest("hex");
}

export const KERNEL_DOMAIN_NAME = "Kernel";
export const KERNEL_DOMAIN_VERSION = "0.3.1";
/** ECDSA validator for Kernel >= 0.3.1. */
export const KERNEL_ECDSA_VALIDATOR = "0x845ADb2C711129d4f3966735eD98a9F09fC4cE57" as Address;
/** Kernel `ValidationType.VALIDATOR`. `isValidSignature` reads this byte, then the validator address. */
export const KERNEL_VALIDATOR_TYPE = "0x01" as Hex;

const PRIVY_RPC = /^https:\/\/api\.privy\.io\/v1\/wallets\/[^/]+\/rpc$/;

export const SPITSHAKE_DOMAIN_NAME = "Spitshake";
export const SPITSHAKE_DOMAIN_VERSION = "0.12";

const TICKET_TYPES = {
  Ticket: [
    { name: "partyA", type: "string" },
    { name: "partyB", type: "string" },
    { name: "proposition", type: "string" },
    { name: "partyASide", type: "string" },
    { name: "partyBSide", type: "string" },
    { name: "partyAAmount", type: "uint256" },
    { name: "partyBAmount", type: "uint256" },
    { name: "total", type: "uint256" },
    { name: "quote", type: "string" },
    { name: "terms", type: "string" },
    { name: "nonce", type: "string" },
  ],
} as const;

const KERNEL_TYPES: { [key: string]: { name: string; type: string }[] } = {
  EIP712Domain: [
    { name: "name", type: "string" },
    { name: "version", type: "string" },
    { name: "chainId", type: "uint256" },
    { name: "verifyingContract", type: "address" },
  ],
  Kernel: [{ name: "hash", type: "bytes32" }],
};

export type KernelDomain = {
  name: string;
  version: string;
  chainId: number;
  verifyingContract: Address;
};

export type KernelSignTypedData = {
  domain: KernelDomain;
  types: { [key: string]: { name: string; type: string }[] };
  primary_type: "Kernel";
  message: { hash: Hex };
};

export function kernelDomain(chainId: number, wallet: Address): KernelDomain {
  return {
    name: KERNEL_DOMAIN_NAME,
    version: KERNEL_DOMAIN_VERSION,
    chainId,
    verifyingContract: getAddress(wallet),
  };
}

export function sameKernelDomain(left: KernelDomain, right: KernelDomain): boolean {
  return (
    left.name === right.name &&
    left.version === right.version &&
    left.chainId === right.chainId &&
    getAddress(left.verifyingContract) === getAddress(right.verifyingContract)
  );
}

function ticketMessage(fields: TicketFields) {
  return {
    partyA: fields.partyA,
    partyB: fields.partyB,
    proposition: fields.proposition,
    partyASide: fields.partyASide,
    partyBSide: fields.partyBSide,
    partyAAmount: BigInt(fields.partyAAmount),
    partyBAmount: BigInt(fields.partyBAmount),
    total: BigInt(fields.total),
    quote: fields.quote,
    terms: fields.terms,
    nonce: fields.nonce,
  };
}

function spitshakeDomain(chainId: number) {
  return { name: SPITSHAKE_DOMAIN_NAME, version: SPITSHAKE_DOMAIN_VERSION, chainId };
}

/** EIP-712 digest of the eleven fields. This is the hash `isValidSignature` checks. */
export function ticketDigest(fields: TicketFields, chainId: number): Hex {
  return hashTypedData({
    domain: spitshakeDomain(chainId),
    types: TICKET_TYPES,
    primaryType: "Ticket",
    message: ticketMessage(fields),
  });
}

const SETTLEMENT_TYPES = {
  Settlement: [{ name: "hash", type: "string" }],
} as const;

/** EIP-712 digest of `Settlement { hash }`. `hash` is the 64-hex ticket hash, not the EIP-712 ticket digest. */
export function settlementDigest(input: { hash: string }, chainId: number): Hex {
  return hashTypedData({
    domain: spitshakeDomain(chainId),
    types: SETTLEMENT_TYPES,
    primaryType: "Settlement",
    message: { hash: input.hash },
  });
}

const RESOLUTION_TYPES = {
  Resolution: [
    { name: "hash", type: "string" },
    { name: "question", type: "string" },
    { name: "pollId", type: "string" },
    { name: "tally", type: "string" },
    { name: "decision", type: "string" },
    { name: "owing", type: "string" },
    { name: "amount", type: "uint256" },
  ],
} as const;

/** EIP-712 digest of a dispute resolution. `hash` is the 64-hex ticket hash. */
export function resolutionDigest(fields: ResolutionFields, chainId: number): Hex {
  return hashTypedData({
    domain: spitshakeDomain(chainId),
    types: RESOLUTION_TYPES,
    primaryType: "Resolution",
    message: {
      hash: fields.hash,
      question: fields.question,
      pollId: fields.pollId,
      tally: fields.tally,
      decision: fields.decision,
      owing: fields.owing,
      amount: BigInt(fields.amount),
    },
  });
}

/** Typed data the Kernel owner signs. The message hash is the ticket digest. */
export function kernelSignTypedData(digest: Hex, chainId: number, wallet: Address): KernelSignTypedData {
  return {
    domain: kernelDomain(chainId, wallet),
    types: KERNEL_TYPES,
    primary_type: "Kernel",
    message: { hash: digest },
  };
}

/** Owner signature with the Kernel validator id in front: `0x01`, then the ECDSA validator address. */
export function wrapKernelSignature(ownerSignature: Hex): Hex {
  return concatHex([KERNEL_VALIDATOR_TYPE, KERNEL_ECDSA_VALIDATOR, ownerSignature]);
}

const KERNEL_SIGNATURE_PREFIX = concatHex([KERNEL_VALIDATOR_TYPE, KERNEL_ECDSA_VALIDATOR]).toLowerCase();

function kernelOwnerSignature(signature: Hex): Hex | null {
  const raw = signature.toLowerCase();
  if (!raw.startsWith(KERNEL_SIGNATURE_PREFIX)) return null;
  const ownerSignature = `0x${raw.slice(KERNEL_SIGNATURE_PREFIX.length)}` as Hex;
  if (!isHex(ownerSignature) || (ownerSignature.length - 2) / 2 !== 65) return null;
  return ownerSignature;
}

/**
 * An undeployed Kernel account has no code, so the only owner is the one in its CREATE2 address.
 * Accept a validator-prefixed signature when that owner signed this ticket's Kernel typed data.
 */
export async function counterfactualKernelSignature(input: {
  digest: Hex;
  chainId: number;
  wallet: Address;
  signature: Hex;
}): Promise<boolean> {
  const ownerSignature = kernelOwnerSignature(input.signature);
  if (!ownerSignature) return false;
  let recovered: Address;
  try {
    const typed = kernelSignTypedData(input.digest, input.chainId, input.wallet);
    recovered = await recoverAddress({
      hash: hashTypedData({
        domain: typed.domain,
        types: { Kernel: typed.types.Kernel },
        primaryType: "Kernel",
        message: typed.message,
      }),
      signature: ownerSignature,
    });
  } catch {
    return false;
  }
  try {
    return kernelWalletAddress(recovered, input.chainId) === getAddress(input.wallet);
  } catch {
    return false;
  }
}

function typedDataOf(authorization: Record<string, unknown>): unknown {
  const body = authorization.body;
  if (!body || typeof body !== "object") return undefined;
  const params = (body as { params?: unknown }).params;
  if (!params || typeof params !== "object") return undefined;
  return (params as { typed_data?: unknown }).typed_data;
}

/** Refuse to sign a Privy payload that is not the Kernel wrap of this digest. */
export function assertDigestAuthorization(input: {
  authorization: Record<string, unknown>;
  digest: Hex;
  chainId: number;
  smartWallet: Address;
}): void {
  const authorization = input.authorization;
  const body = authorization.body;
  const method = body && typeof body === "object" ? (body as { method?: unknown }).method : undefined;
  const expected = kernelSignTypedData(input.digest, input.chainId, input.smartWallet);
  const posted = typedDataOf(authorization);
  if (
    authorization.method !== "POST" ||
    typeof authorization.url !== "string" ||
    !PRIVY_RPC.test(authorization.url) ||
    !isAddress(input.smartWallet) ||
    method !== "eth_signTypedData_v4" ||
    JSON.stringify(posted) !== JSON.stringify(expected)
  ) {
    throw new Error("Refusing to sign this authorization");
  }
}

/** Refuse to sign a Privy payload that is not this ticket's Kernel wrap. */
export function assertTicketAuthorization(input: {
  authorization: Record<string, unknown>;
  fields: TicketFields;
  chainId: number;
  smartWallet: Address;
}): void {
  assertDigestAuthorization({
    authorization: input.authorization,
    digest: ticketDigest(input.fields, input.chainId),
    chainId: input.chainId,
    smartWallet: input.smartWallet,
  });
}
