import assert from "node:assert/strict";
import { test } from "node:test";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { concat, decodeFunctionData, getAddress, keccak256, toHex, type Address, type Hex } from "viem";
import { KERNEL_FACTORY, kernelInitializationData, kernelWalletAddress } from "@dealroom/protocol";
import { USDC_BASE, buildUsdcUserOp, type ChainReader } from "../../src/user-op";

const EXECUTE = [
  {
    type: "function",
    name: "execute",
    inputs: [
      { name: "execMode", type: "bytes32" },
      { name: "executionCalldata", type: "bytes" },
    ],
  },
] as const;

const TRANSFER = [
  {
    type: "function",
    name: "transfer",
    inputs: [
      { name: "to", type: "address" },
      { name: "amount", type: "uint256" },
    ],
  },
] as const;

const CREATE = [
  {
    type: "function",
    name: "createAccount",
    inputs: [
      { name: "data", type: "bytes" },
      { name: "salt", type: "bytes32" },
    ],
  },
] as const;

function chain(nonce: bigint, code: Hex): ChainReader {
  return {
    async code() {
      return code;
    },
    async nonce() {
      return nonce;
    },
  };
}

function transferOf(callData: Hex): { to: Address; amount: bigint } {
  const execute = decodeFunctionData({ abi: EXECUTE, data: callData });
  const mode = execute.args?.[0];
  const execution = execute.args?.[1];
  if (typeof mode !== "string" || typeof execution !== "string") throw new Error("execute args");
  assert.equal(mode, `0x${"00".repeat(32)}`);
  const raw = execution.slice(2);
  const token = getAddress(`0x${raw.slice(0, 40)}`);
  const value = BigInt(`0x${raw.slice(40, 104)}`);
  assert.equal(token, USDC_BASE);
  assert.equal(value, 0n);
  const inner = decodeFunctionData({ abi: TRANSFER, data: `0x${raw.slice(104)}` });
  const to = inner.args?.[0];
  const amount = inner.args?.[1];
  if (typeof to !== "string" || typeof amount !== "bigint") throw new Error("transfer args");
  return { to: getAddress(to), amount };
}

test("an undeployed wallet transfers the stake and carries the kernel factory salt", async () => {
  const owner = privateKeyToAccount(generatePrivateKey());
  const counterparty = privateKeyToAccount(generatePrivateKey());
  const sender = kernelWalletAddress(owner.address);
  const op = await buildUsdcUserOp(chain(4n, "0x"), {
    from: sender,
    to: counterparty.address,
    amount: 1_000_000n,
    owner: owner.address,
    maxFeePerGas: 2n,
    maxPriorityFeePerGas: 1n,
  });
  assert.equal(op.nonce, 4n);
  assert.equal(op.maxFeePerGas, 2n);
  assert.equal(getAddress(op.sender), sender);
  const transfer = transferOf(op.callData);
  assert.equal(transfer.to, counterparty.address);
  assert.equal(transfer.amount, 1_000_000n);
  assert.equal(op.factory, KERNEL_FACTORY);
  const created = decodeFunctionData({ abi: CREATE, data: op.factoryData ?? "0x" });
  const initData = created.args?.[0];
  const createdSalt = created.args?.[1];
  if (typeof initData !== "string" || typeof createdSalt !== "string") throw new Error("factory args");
  const init = kernelInitializationData(owner.address);
  const salt = keccak256(concat([init, toHex(0n, { size: 32 })]));
  assert.equal(initData.toLowerCase(), init.toLowerCase());
  assert.equal(createdSalt.toLowerCase(), salt.toLowerCase());
});

test("a deployed wallet omits the factory", async () => {
  const owner = privateKeyToAccount(generatePrivateKey());
  const counterparty = privateKeyToAccount(generatePrivateKey());
  const op = await buildUsdcUserOp(chain(1n, "0x01"), {
    from: kernelWalletAddress(owner.address),
    to: counterparty.address,
    amount: 2n,
    owner: owner.address,
    maxFeePerGas: 1n,
    maxPriorityFeePerGas: 1n,
  });
  assert.equal(op.factory, undefined);
  assert.equal(op.factoryData, undefined);
  assert.equal(transferOf(op.callData).amount, 2n);
});
