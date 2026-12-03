/**
 * The one user operation this slice prepares: the requester's USDC stake,
 * from their Kernel wallet to the other party. Gas and paymaster fields
 * are filled in by the sponsor before the hash is frozen.
 */
import {
  KERNEL_FACTORY,
  kernelInitializationData,
  type UserOpParts,
} from "@dealroom/protocol";
import {
  concat,
  encodeFunctionData,
  getAddress,
  keccak256,
  toHex,
  type Address,
  type Hex,
} from "viem";

export const USDC_BASE = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913" as Address;
const EXEC_MODE = `0x${"00".repeat(32)}` as Hex;

const EXECUTE_ABI = [
  {
    type: "function",
    name: "execute",
    stateMutability: "payable",
    inputs: [
      { name: "execMode", type: "bytes32" },
      { name: "executionCalldata", type: "bytes" },
    ],
    outputs: [],
  },
] as const;

const TRANSFER_ABI = [
  {
    type: "function",
    name: "transfer",
    stateMutability: "nonpayable",
    inputs: [
      { name: "to", type: "address" },
      { name: "amount", type: "uint256" },
    ],
    outputs: [{ name: "", type: "bool" }],
  },
] as const;

const CREATE_ACCOUNT_ABI = [
  {
    type: "function",
    name: "createAccount",
    stateMutability: "payable",
    inputs: [
      { name: "data", type: "bytes" },
      { name: "salt", type: "bytes32" },
    ],
    outputs: [{ name: "", type: "address" }],
  },
] as const;

export type ChainReader = {
  code(address: Address): Promise<Hex>;
  nonce(sender: Address): Promise<bigint>;
};

/** Unsigned operation stored on the intent. Bigints are decimal strings. */
export type StoredUserOp = {
  sender: string;
  nonce: string;
  callData: Hex;
  callGasLimit: string;
  verificationGasLimit: string;
  preVerificationGas: string;
  maxFeePerGas: string;
  maxPriorityFeePerGas: string;
  factory?: string;
  factoryData?: Hex;
  paymaster?: string;
  paymasterData?: Hex;
  paymasterVerificationGasLimit?: string;
  paymasterPostOpGasLimit?: string;
};

export async function buildUsdcUserOp(
  chain: ChainReader,
  input: {
    from: Address;
    to: Address;
    amount: bigint;
    owner: Address;
    maxFeePerGas: bigint;
    maxPriorityFeePerGas: bigint;
  },
): Promise<UserOpParts> {
  const from = getAddress(input.from);
  const code = await chain.code(from);
  const deployed = code !== "0x" && code !== "0x0";
  const callData = encodeFunctionData({
    abi: EXECUTE_ABI,
    functionName: "execute",
    args: [
      EXEC_MODE,
      concat([
        getAddress(USDC_BASE),
        toHex(0n, { size: 32 }),
        encodeFunctionData({
          abi: TRANSFER_ABI,
          functionName: "transfer",
          args: [getAddress(input.to), input.amount],
        }),
      ]),
    ],
  });
  const op: UserOpParts = {
    sender: from,
    nonce: await chain.nonce(from),
    callData,
    callGasLimit: 0n,
    verificationGasLimit: 0n,
    preVerificationGas: 0n,
    maxFeePerGas: input.maxFeePerGas,
    maxPriorityFeePerGas: input.maxPriorityFeePerGas,
  };
  if (!deployed) {
    const data = kernelInitializationData(getAddress(input.owner));
    const salt = keccak256(concat([data, toHex(0n, { size: 32 })]));
    op.factory = KERNEL_FACTORY;
    op.factoryData = encodeFunctionData({
      abi: CREATE_ACCOUNT_ABI,
      functionName: "createAccount",
      args: [data, salt],
    });
  }
  return op;
}

export function storeUserOp(op: UserOpParts): StoredUserOp {
  return {
    sender: getAddress(op.sender),
    nonce: op.nonce.toString(),
    callData: op.callData,
    callGasLimit: op.callGasLimit.toString(),
    verificationGasLimit: op.verificationGasLimit.toString(),
    preVerificationGas: op.preVerificationGas.toString(),
    maxFeePerGas: op.maxFeePerGas.toString(),
    maxPriorityFeePerGas: op.maxPriorityFeePerGas.toString(),
    ...(op.factory === undefined ? {} : { factory: getAddress(op.factory) }),
    ...(op.factoryData === undefined ? {} : { factoryData: op.factoryData }),
    ...(op.paymaster === undefined ? {} : { paymaster: getAddress(op.paymaster) }),
    ...(op.paymasterData === undefined ? {} : { paymasterData: op.paymasterData }),
    ...(op.paymasterVerificationGasLimit === undefined
      ? {}
      : { paymasterVerificationGasLimit: op.paymasterVerificationGasLimit.toString() }),
    ...(op.paymasterPostOpGasLimit === undefined
      ? {}
      : { paymasterPostOpGasLimit: op.paymasterPostOpGasLimit.toString() }),
  };
}

export function loadUserOp(stored: StoredUserOp): UserOpParts {
  return {
    sender: getAddress(stored.sender),
    nonce: BigInt(stored.nonce),
    callData: stored.callData,
    callGasLimit: BigInt(stored.callGasLimit),
    verificationGasLimit: BigInt(stored.verificationGasLimit),
    preVerificationGas: BigInt(stored.preVerificationGas),
    maxFeePerGas: BigInt(stored.maxFeePerGas),
    maxPriorityFeePerGas: BigInt(stored.maxPriorityFeePerGas),
    ...(stored.factory === undefined ? {} : { factory: getAddress(stored.factory) }),
    ...(stored.factoryData === undefined ? {} : { factoryData: stored.factoryData }),
    ...(stored.paymaster === undefined ? {} : { paymaster: getAddress(stored.paymaster) }),
    ...(stored.paymasterData === undefined ? {} : { paymasterData: stored.paymasterData }),
    ...(stored.paymasterVerificationGasLimit === undefined
      ? {}
      : { paymasterVerificationGasLimit: BigInt(stored.paymasterVerificationGasLimit) }),
    ...(stored.paymasterPostOpGasLimit === undefined
      ? {}
      : { paymasterPostOpGasLimit: BigInt(stored.paymasterPostOpGasLimit) }),
  };
}
