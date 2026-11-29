/**
 * Reference implementation of Spitshake ticket hashing and Kernel signature
 * wrapping, copied from Play the Cut: MagRelo/cut packages/agent/src/ticket.ts
 * (protocol spitshake/0.10). This repository is documentation only; the file
 * is not wired into a build.
 *
 * Dependencies (resolved in Cut's @playthecut/agent package, not in this repo):
 * - viem (^2.47.4): concatHex, getAddress, hashTypedData, isAddress, isHex,
 *   recoverAddress, Address, Hex
 * - ./contract.js TicketFields: the ten ticket fields (partyA, partyB,
 *   proposition, partyAPosition, partyBPosition, partyAStake, partyBStake,
 *   total, price, terms). Stakes and total are whole base-unit strings or
 *   integers; total must equal the two stakes.
 * - ./kernelWallet.js kernelWalletAddress(owner, chainId): CREATE2 address of
 *   a Kernel v3.1 ECDSA-owned account on Base (8453) or Base Sepolia (84532).
 *   Used only by counterfactualKernelSignature.
 *
 * assertTicketAuthorization is Cut-specific: it refuses a Privy
 * eth_signTypedData_v4 payload that is not this ticket's Kernel wrap. LightForest
 * transport and signing service are TBD; see docs/spitshake.md.
 */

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
import type { TicketFields } from "./contract.js";
import { kernelWalletAddress } from "./kernelWallet.js";

export const KERNEL_DOMAIN_NAME = "Kernel";
export const KERNEL_DOMAIN_VERSION = "0.3.1";
/** ECDSA validator for Kernel >= 0.3.1. */
export const KERNEL_ECDSA_VALIDATOR = "0x845ADb2C711129d4f3966735eD98a9F09fC4cE57" as Address;
/** Kernel `ValidationType.VALIDATOR`. `isValidSignature` reads this byte, then the validator address. */
export const KERNEL_VALIDATOR_TYPE = "0x01" as Hex;

const PRIVY_RPC = /^https:\/\/api\.privy\.io\/v1\/wallets\/[^/]+\/rpc$/;

const TICKET_TYPES = {
  Ticket: [
    { name: "partyA", type: "string" },
    { name: "partyB", type: "string" },
    { name: "proposition", type: "string" },
    { name: "partyAPosition", type: "string" },
    { name: "partyBPosition", type: "string" },
    { name: "partyAStake", type: "uint256" },
    { name: "partyBStake", type: "uint256" },
    { name: "total", type: "uint256" },
    { name: "price", type: "string" },
    { name: "terms", type: "string" },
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
    partyAPosition: fields.partyAPosition,
    partyBPosition: fields.partyBPosition,
    partyAStake: BigInt(fields.partyAStake),
    partyBStake: BigInt(fields.partyBStake),
    total: BigInt(fields.total),
    price: fields.price,
    terms: fields.terms,
  };
}

/** EIP-712 digest of the ten fields. This is the hash `isValidSignature` checks. */
export function ticketDigest(fields: TicketFields, chainId: number): Hex {
  return hashTypedData({
    domain: { name: "Spitshake", version: "0.10", chainId },
    types: TICKET_TYPES,
    primaryType: "Ticket",
    message: ticketMessage(fields),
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

/** Refuse to sign a Privy payload that is not this ticket's Kernel wrap. */
export function assertTicketAuthorization(input: {
  authorization: Record<string, unknown>;
  fields: TicketFields;
  chainId: number;
  smartWallet: Address;
}): void {
  const authorization = input.authorization;
  const body = authorization.body;
  const method = body && typeof body === "object" ? (body as { method?: unknown }).method : undefined;
  const digest = ticketDigest(input.fields, input.chainId);
  const expected = kernelSignTypedData(digest, input.chainId, input.smartWallet);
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
