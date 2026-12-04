/**
 * Kernel 0.3.1 signature checks. The wrap is 0x01, then the ECDSA validator
 * address, then the 65-byte owner signature. Envelope signatures and
 * user-operation signatures are different conventions: isValidSignature checks
 * a validator-prefixed EIP-712 signature of the hash, and
 * ECDSAValidator.validateUserOp checks a raw or eth_sign signature of the
 * user-operation hash.
 */
import {
  concat,
  concatHex,
  encodeFunctionData,
  getAddress,
  getCreate2Address,
  hashMessage,
  hashTypedData,
  isHex,
  keccak256,
  recoverAddress,
  toHex,
  zeroAddress,
  type Address,
  type Hex,
} from "viem";
import { getUserOperationHash, type UserOperation } from "viem/account-abstraction";

export const BASE_CHAIN_ID = 8453;
export const ENTRYPOINT_V07 = "0x0000000071727De22E5E9d8BAf0edAc6f37da032" as Address;
export const KERNEL_DOMAIN_NAME = "Kernel";
export const KERNEL_DOMAIN_VERSION = "0.3.1";
/** ECDSA validator for Kernel >= 0.3.1. */
export const KERNEL_ECDSA_VALIDATOR = "0x845ADb2C711129d4f3966735eD98a9F09fC4cE57" as Address;
/** Kernel ValidationType.VALIDATOR. isValidSignature reads this byte, then the validator address. */
export const KERNEL_VALIDATOR_TYPE = "0x01" as Hex;
export const KERNEL_FACTORY = "0xaac5D4240AF87249B3f71BC8E4A2cae074A3E419" as Address;
/** ERC-1967 proxy init-code hash for the 0.3.1 implementation, from the ZeroDev SDK. */
export const KERNEL_INIT_CODE_HASH =
  "0x85d96aa1c9a65886d094915d76ccae85f14027a02c1647dde659f869460f03e6" as Hex;

const KERNEL_TYPES = {
  Kernel: [{ name: "hash", type: "bytes32" }],
} as const;

const INITIALIZE_ABI = [
  {
    type: "function",
    name: "initialize",
    stateMutability: "nonpayable",
    inputs: [
      { name: "_rootValidator", type: "bytes21" },
      { name: "hook", type: "address" },
      { name: "validatorData", type: "bytes" },
      { name: "hookData", type: "bytes" },
      { name: "initConfig", type: "bytes[]" },
    ],
    outputs: [],
  },
] as const;

export type KernelDomain = {
  name: typeof KERNEL_DOMAIN_NAME;
  version: typeof KERNEL_DOMAIN_VERSION;
  chainId: number;
  verifyingContract: Address;
};

export type UserOpParts = {
  sender: Address;
  nonce: bigint;
  callData: Hex;
  callGasLimit: bigint;
  verificationGasLimit: bigint;
  preVerificationGas: bigint;
  maxFeePerGas: bigint;
  maxPriorityFeePerGas: bigint;
  factory?: Address;
  factoryData?: Hex;
  paymaster?: Address;
  paymasterData?: Hex;
  paymasterVerificationGasLimit?: bigint;
  paymasterPostOpGasLimit?: bigint;
};

export function kernelDomain(chainId: number, wallet: Address): KernelDomain {
  return {
    name: KERNEL_DOMAIN_NAME,
    version: KERNEL_DOMAIN_VERSION,
    chainId,
    verifyingContract: getAddress(wallet),
  };
}

/** Calldata KernelFactory.createAccount uses for an ECDSA owner at the given index. Index defaults to 0. */
export function kernelInitializationData(owner: Address): Hex {
  return encodeFunctionData({
    abi: INITIALIZE_ABI,
    functionName: "initialize",
    args: [
      concatHex([KERNEL_VALIDATOR_TYPE, KERNEL_ECDSA_VALIDATOR]),
      zeroAddress,
      getAddress(owner),
      "0x",
      [],
    ],
  });
}

/** Counterfactual Kernel 0.3.1 address. Salt is keccak256(initData ‖ index), then the ERC-1967 clone. */
export function kernelWalletAddress(owner: Address, index = 0n): Address {
  const data = kernelInitializationData(owner);
  const salt = keccak256(concat([data, toHex(index, { size: 32 })]));
  return getCreate2Address({
    from: KERNEL_FACTORY,
    salt,
    bytecodeHash: KERNEL_INIT_CODE_HASH,
  });
}

/** Owner signature with the Kernel validator id in front: 0x01, then the ECDSA validator address. */
export function wrapKernelSignature(ownerSignature: Hex): Hex {
  return concatHex([KERNEL_VALIDATOR_TYPE, KERNEL_ECDSA_VALIDATOR, ownerSignature]);
}

export function kernelTypedDataHash(digest: Hex, chainId: number, wallet: Address): Hex {
  const domain = kernelDomain(chainId, wallet);
  return hashTypedData({
    domain,
    types: KERNEL_TYPES,
    primaryType: "Kernel",
    message: { hash: digest },
  });
}

const KERNEL_SIGNATURE_PREFIX = concatHex([
  KERNEL_VALIDATOR_TYPE,
  KERNEL_ECDSA_VALIDATOR,
]).toLowerCase();

function kernelOwnerSignature(signature: Hex): Hex | null {
  const raw = signature.toLowerCase();
  if (!raw.startsWith(KERNEL_SIGNATURE_PREFIX)) return null;
  const ownerSignature = `0x${raw.slice(KERNEL_SIGNATURE_PREFIX.length)}` as Hex;
  if (!isHex(ownerSignature) || (ownerSignature.length - 2) / 2 !== 65) return null;
  return ownerSignature;
}

/**
 * Undeployed Kernel account: accept a validator-prefixed signature when the
 * recovered owner is the ECDSA owner of this counterfactual wallet.
 * The prefix is 0x01, then the ECDSA validator address, then the 65-byte owner
 * signature. This check does not accept the eth_sign fallback that the
 * on-chain validator also allows.
 */
export async function kernelEnvelopeSignatureValid(input: {
  digest: Hex;
  chainId: number;
  wallet: Address;
  signature: Hex;
}): Promise<boolean> {
  const ownerSignature = kernelOwnerSignature(input.signature);
  if (!ownerSignature) return false;
  let recovered: Address;
  try {
    recovered = await recoverAddress({
      hash: kernelTypedDataHash(input.digest, input.chainId, input.wallet),
      signature: ownerSignature,
    });
  } catch {
    return false;
  }
  try {
    return kernelWalletAddress(recovered, 0n) === getAddress(input.wallet);
  } catch {
    return false;
  }
}

/** EntryPoint 0.7 user-operation hash. Nonce 0 is Kernel's root-validator mode. */
export function userOpHash(op: UserOpParts, chainId = BASE_CHAIN_ID): Hex {
  const userOperation: UserOperation<"0.7"> = {
    sender: getAddress(op.sender),
    nonce: op.nonce,
    callData: op.callData,
    callGasLimit: op.callGasLimit,
    verificationGasLimit: op.verificationGasLimit,
    preVerificationGas: op.preVerificationGas,
    maxFeePerGas: op.maxFeePerGas,
    maxPriorityFeePerGas: op.maxPriorityFeePerGas,
    factory: op.factory,
    factoryData: op.factoryData,
    ...(op.paymaster === undefined
      ? {}
      : {
          paymaster: getAddress(op.paymaster),
          paymasterData: op.paymasterData ?? "0x",
          paymasterVerificationGasLimit: op.paymasterVerificationGasLimit ?? 0n,
          paymasterPostOpGasLimit: op.paymasterPostOpGasLimit ?? 0n,
        }),
    signature: "0x",
  };
  return getUserOperationHash({
    chainId,
    entryPointAddress: ENTRYPOINT_V07,
    entryPointVersion: "0.7",
    userOperation,
  });
}

/**
 * ECDSAValidator.validateUserOp: a 65-byte signature over the raw user-op hash,
 * or over the eth_sign hash of it. The Kernel EIP-712 wrap does not pass.
 * The gateway does not call this. Tests use it to check that a user-op
 * signature is raw secp256k1 or eth_sign, not the Kernel wrap.
 */
export async function userOpSignatureValid(
  owner: Address,
  hash: Hex,
  signature: Hex,
): Promise<boolean> {
  if (!isHex(signature) || (signature.length - 2) / 2 !== 65) return false;
  const expected = getAddress(owner);
  try {
    if (getAddress(await recoverAddress({ hash, signature })) === expected) return true;
  } catch {
    return false;
  }
  try {
    return getAddress(await recoverAddress({ hash: hashMessage({ raw: hash }), signature })) === expected;
  } catch {
    return false;
  }
}
