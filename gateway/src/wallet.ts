/**
 * Wallet signatures the first slice asks Privy for.
 *
 * Envelope `sig` is eth_signTypedData_v4 on the Kernel 0.3.1 domain, then the
 * validator wrap. A strict-send user operation is secp256k1_sign of the
 * EntryPoint 0.7 hash. Callers pass the digest and an authorization signature
 * someone else produced. This module holds no key. It does not hash
 * envelopes, fold tickets, or submit user operations.
 */
import {
  BASE_CHAIN_ID,
  KERNEL_DOMAIN_NAME,
  KERNEL_DOMAIN_VERSION,
  wrapKernelSignature,
} from "@dealroom/protocol";
import { getAddress, isHex, type Address, type Hex } from "viem";

export type KernelTypedData = {
  domain: {
    name: typeof KERNEL_DOMAIN_NAME;
    version: typeof KERNEL_DOMAIN_VERSION;
    chainId: typeof BASE_CHAIN_ID;
    verifyingContract: Address;
  };
  types: {
    EIP712Domain: [
      { name: "name"; type: "string" },
      { name: "version"; type: "string" },
      { name: "chainId"; type: "uint256" },
      { name: "verifyingContract"; type: "address" },
    ];
    Kernel: [{ name: "hash"; type: "bytes32" }];
  };
  primary_type: "Kernel";
  message: { hash: Hex };
};

export type ListedSigner = {
  signerId: string;
  policyIds: readonly string[];
};

export type WalletRecord = {
  additionalSigners: readonly ListedSigner[];
  delegated: boolean;
};

/** The only Privy calls this slice makes for a wallet. */
export type WalletRpc = {
  signTypedData(input: {
    walletId: string;
    authorizationSignature: string;
    requestExpiryMs: number;
    typedData: KernelTypedData;
  }): Promise<Hex>;
  signSecp256k1(input: {
    walletId: string;
    authorizationSignature: string;
    requestExpiryMs: number;
    hash: Hex;
  }): Promise<Hex>;
  getWallet(walletId: string): Promise<WalletRecord>;
};

export type WalletAccessReason = "not_delegated" | "signer_missing" | "signer_has_policy";

export class WalletAccessError extends Error {
  readonly reason: WalletAccessReason;

  constructor(reason: WalletAccessReason) {
    super(reason);
    this.name = "WalletAccessError";
    this.reason = reason;
  }
}

export function kernelTypedData(wallet: Address, digest: Hex): KernelTypedData {
  return {
    domain: {
      name: KERNEL_DOMAIN_NAME,
      version: KERNEL_DOMAIN_VERSION,
      chainId: BASE_CHAIN_ID,
      verifyingContract: getAddress(wallet),
    },
    types: {
      EIP712Domain: [
        { name: "name", type: "string" },
        { name: "version", type: "string" },
        { name: "chainId", type: "uint256" },
        { name: "verifyingContract", type: "address" },
      ],
      Kernel: [{ name: "hash", type: "bytes32" }],
    },
    primary_type: "Kernel",
    message: { hash: digest },
  };
}

/** Kernel-wrapped signature of an envelope hash. The wrap is applied here; Privy returns the owner signature. */
export async function signEnvelope(
  rpc: WalletRpc,
  input: {
    walletId: string;
    authorizationSignature: string;
    requestExpiryMs: number;
    digest: Hex;
    wallet: Address;
  },
): Promise<Hex> {
  const ownerSignature = await rpc.signTypedData({
    walletId: input.walletId,
    authorizationSignature: input.authorizationSignature,
    requestExpiryMs: input.requestExpiryMs,
    typedData: kernelTypedData(input.wallet, input.digest),
  });
  if (!isHex(ownerSignature)) throw new Error("typed data signature is not hex");
  return wrapKernelSignature(ownerSignature);
}

/** Owner signature of a strict-send user-operation hash. Not wrapped. */
export async function signUserOp(
  rpc: WalletRpc,
  input: {
    walletId: string;
    authorizationSignature: string;
    requestExpiryMs: number;
    hash: Hex;
  },
): Promise<Hex> {
  const signature = await rpc.signSecp256k1({
    walletId: input.walletId,
    authorizationSignature: input.authorizationSignature,
    requestExpiryMs: input.requestExpiryMs,
    hash: input.hash,
  });
  if (!isHex(signature)) throw new Error("user op signature is not hex");
  return signature;
}

export async function readSignerList(rpc: WalletRpc, walletId: string): Promise<WalletRecord> {
  return rpc.getWallet(walletId);
}

/** Auth check for one quorum: listed, no policy, and the embedded wallet is delegated. */
export async function requireListedSigner(
  rpc: WalletRpc,
  input: { walletId: string; signerId: string },
): Promise<ListedSigner> {
  const record = await rpc.getWallet(input.walletId);
  if (!record.delegated) throw new WalletAccessError("not_delegated");
  const signer = record.additionalSigners.find((item) => item.signerId === input.signerId);
  if (!signer) throw new WalletAccessError("signer_missing");
  if (signer.policyIds.length > 0) throw new WalletAccessError("signer_has_policy");
  return signer;
}
