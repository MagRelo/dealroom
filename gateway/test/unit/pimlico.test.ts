import assert from "node:assert/strict";
import { test } from "node:test";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { getAddress, type Hex } from "viem";
import { ENTRYPOINT_V07, kernelWalletAddress, userOpHash } from "@dealroom/protocol";
import { pimlicoGateway } from "../../src/pimlico";
import { SubmissionRejected } from "../../src/strict-send";
import { loadUserOp, type ChainReader, type StoredUserOp } from "../../src/user-op";

test("sponsorship is hashed into the quote, and submit sends that operation", async () => {
  const owner = privateKeyToAccount(generatePrivateKey());
  const counterparty = privateKeyToAccount(generatePrivateKey());
  const sender = kernelWalletAddress(owner.address);
  const calls: { url: string; method: string; params: unknown[] }[] = [];
  const paymaster = "0x00000000000000000000000000000000000000aa";
  const chain: ChainReader = {
    async code() {
      return "0x";
    },
    async nonce() {
      return 0n;
    },
  };
  const fetchImpl: typeof fetch = async (input, init) => {
    const body = JSON.parse(String(init?.body)) as { method: string; params: unknown[] };
    calls.push({ url: String(input), method: body.method, params: body.params });
    if (body.method === "pimlico_getUserOperationGasPrice") {
      return Response.json({
        result: { fast: { maxFeePerGas: "0x2", maxPriorityFeePerGas: "0x1" } },
      });
    }
    if (body.method === "pm_sponsorUserOperation") {
      return Response.json({
        result: {
          paymaster,
          paymasterData: "0xabcd",
          paymasterVerificationGasLimit: "0x10",
          paymasterPostOpGasLimit: "0x20",
          callGasLimit: "0x30",
          verificationGasLimit: "0x40",
          preVerificationGas: "0x50",
        },
      });
    }
    return Response.json({ result: `0x${"ab".repeat(32)}` });
  };
  const { preparer, submitter } = pimlicoGateway({
    apiKey: "test-key",
    chain,
    ownerFor: async () => owner.address,
    fetch: fetchImpl,
  });
  const prepared = await preparer.prepare({
    from: sender,
    to: counterparty.address,
    amount: "1000000",
  });
  assert.ok(prepared.userOp);
  assert.equal(prepared.userOp.paymaster, getAddress(paymaster));
  assert.equal(prepared.userOpHash, userOpHash(loadUserOp(prepared.userOp)));
  assert.equal(calls[0]?.method, "pimlico_getUserOperationGasPrice");
  assert.equal(calls[1]?.method, "pm_sponsorUserOperation");
  assert.equal(calls[1]?.params[1], ENTRYPOINT_V07);
  assert.match(calls[0]?.url ?? "", /\/v2\/8453\/rpc\?apikey=test-key$/);

  const signature = `0x${"22".repeat(65)}` as Hex;
  const submitted = await submitter.submit({
    userOpHash: prepared.userOpHash,
    userOp: prepared.userOp,
    signature,
  });
  assert.equal(submitted.userOpHash, `0x${"ab".repeat(32)}`);
  assert.equal(submitted.txHash, undefined);
  assert.equal(calls[2]?.method, "eth_sendUserOperation");
  const sent = calls[2]?.params[0] as { signature: string; paymaster: string };
  assert.equal(sent.signature, signature);
  assert.equal(getAddress(sent.paymaster), getAddress(paymaster));
  assert.equal(calls[2]?.params[1], ENTRYPOINT_V07);
  assert.equal(calls.length, 3);
});

test("a non-json bundler response stays unknown, and a json-rpc error is a rejection", async () => {
  const userOp: StoredUserOp = {
    sender: "0x1111111111111111111111111111111111111111",
    nonce: "0",
    callData: "0x",
    callGasLimit: "1",
    verificationGasLimit: "1",
    preVerificationGas: "1",
    maxFeePerGas: "1",
    maxPriorityFeePerGas: "1",
  };
  let mode: "html" | "rpc" = "html";
  const fetchImpl: typeof fetch = async (_input, init) => {
    const body = JSON.parse(String(init?.body)) as { method: string };
    if (mode === "html") return new Response("<html>down</html>", { status: 500 });
    if (body.method === "eth_sendUserOperation" || body.method === "eth_getUserOperationReceipt") {
      return Response.json({ error: { message: "already known" } });
    }
    return Response.json({ result: null });
  };
  const { submitter } = pimlicoGateway({
    apiKey: "test-key",
    chain: { async code() { return "0x"; }, async nonce() { return 0n; } },
    ownerFor: async () => userOp.sender,
    fetch: fetchImpl,
  });
  const signature = `0x${"22".repeat(65)}` as Hex;
  await assert.rejects(
    () => submitter.submit({ userOpHash: `0x${"ab".repeat(32)}`, userOp, signature }),
    (error: unknown) => {
      assert.equal(error instanceof SubmissionRejected, false);
      return true;
    },
  );
  assert.equal(await submitter.lookup?.(`0x${"ab".repeat(32)}`), "unknown");
  mode = "rpc";
  await assert.rejects(
    () => submitter.submit({ userOpHash: `0x${"ab".repeat(32)}`, userOp, signature }),
    (error: unknown) => error instanceof SubmissionRejected,
  );
  assert.equal(await submitter.lookup?.(`0x${"ab".repeat(32)}`), "rejected");
});

test("payment waits for an included success and ignores a bare bundler hash", async () => {
  const userOp: StoredUserOp = {
    sender: "0x1111111111111111111111111111111111111111",
    nonce: "0",
    callData: "0x",
    callGasLimit: "1",
    verificationGasLimit: "1",
    preVerificationGas: "1",
    maxFeePerGas: "1",
    maxPriorityFeePerGas: "1",
  };
  const txHash = `0x${"cd".repeat(32)}`;
  let receipt: unknown = null;
  const fetchImpl: typeof fetch = async () => Response.json({ result: receipt });
  const { submitter } = pimlicoGateway({
    apiKey: "test-key",
    chain: { async code() { return "0x"; }, async nonce() { return 0n; } },
    ownerFor: async () => userOp.sender,
    fetch: fetchImpl,
  });
  assert.deepEqual(await submitter.payment?.(`0x${"ab".repeat(32)}`), { outcome: "pending" });
  receipt = { success: false, receipt: { transactionHash: txHash } };
  assert.deepEqual(await submitter.payment?.(`0x${"ab".repeat(32)}`), { outcome: "reverted" });
  receipt = { success: true, receipt: { transactionHash: txHash.toUpperCase() } };
  assert.deepEqual(await submitter.payment?.(`0x${"ab".repeat(32)}`), { outcome: "succeeded", txHash });
});
