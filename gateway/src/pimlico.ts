/**
 * Pimlico bundler and verifying paymaster on Base. Sponsorship happens while
 * the user operation is quoted, because the paymaster fields are inside the
 * user-op hash the caller checks before signing. Submit does not wait for inclusion.
 */
import { ENTRYPOINT_V07, userOpHash } from "@dealroom/protocol";
import { getAddress, toHex, type Hex } from "viem";
import { SubmissionRejected, type PaymentReceipt, type TransferPreparer, type UserOpSubmitter } from "./strict-send";
import { buildUsdcUserOp, loadUserOp, storeUserOp, type ChainReader } from "./user-op";

const DUMMY_SIGNATURE = `0x${"01".repeat(65)}` as Hex;

type Rpc = (method: string, params: unknown[]) => Promise<unknown>;

export function pimlicoGateway(options: {
  apiKey: string;
  chain: ChainReader;
  ownerFor: (wallet: string) => Promise<string>;
  fetch?: typeof fetch;
}): { preparer: TransferPreparer; submitter: UserOpSubmitter } {
  const rpc = pimlicoRpc(options.apiKey, options.fetch ?? fetch);
  const preparer: TransferPreparer = {
    async prepare(input) {
      const price = (await rpc("pimlico_getUserOperationGasPrice", [])) as {
        fast: { maxFeePerGas: string; maxPriorityFeePerGas: string };
      };
      const from = getAddress(input.from);
      const op = await buildUsdcUserOp(options.chain, {
        from,
        to: getAddress(input.to),
        amount: BigInt(input.amount),
        owner: getAddress(await options.ownerFor(from)),
        maxFeePerGas: quantity(price.fast.maxFeePerGas),
        maxPriorityFeePerGas: quantity(price.fast.maxPriorityFeePerGas),
      });
      const sponsored = (await rpc("pm_sponsorUserOperation", [rpcUserOp(op, DUMMY_SIGNATURE), ENTRYPOINT_V07])) as {
        paymaster: string;
        paymasterData: Hex;
        paymasterVerificationGasLimit: string;
        paymasterPostOpGasLimit: string;
        callGasLimit?: string;
        verificationGasLimit?: string;
        preVerificationGas?: string;
      };
      op.paymaster = getAddress(sponsored.paymaster);
      op.paymasterData = sponsored.paymasterData;
      op.paymasterVerificationGasLimit = quantity(sponsored.paymasterVerificationGasLimit);
      op.paymasterPostOpGasLimit = quantity(sponsored.paymasterPostOpGasLimit);
      if (sponsored.callGasLimit !== undefined) op.callGasLimit = quantity(sponsored.callGasLimit);
      if (sponsored.verificationGasLimit !== undefined) op.verificationGasLimit = quantity(sponsored.verificationGasLimit);
      if (sponsored.preVerificationGas !== undefined) op.preVerificationGas = quantity(sponsored.preVerificationGas);
      return { userOpHash: userOpHash(op), userOp: storeUserOp(op) };
    },
  };
  const submitter: UserOpSubmitter = {
    async submit(input) {
      if (!input.userOp || !input.signature) throw new SubmissionRejected("user op signature is required");
      const userOpHashResult = (await rpc("eth_sendUserOperation", [
        rpcUserOp(loadUserOp(input.userOp), input.signature),
        ENTRYPOINT_V07,
      ])) as string;
      return { userOpHash: userOpHashResult };
    },
    async lookup(userOpHash) {
      try {
        const receipt = await rpc("eth_getUserOperationReceipt", [userOpHash]);
        if (receipt !== null && receipt !== undefined) return "accepted";
        const known = await rpc("eth_getUserOperationByHash", [userOpHash]);
        if (known !== null && known !== undefined) return "accepted";
        return "unknown";
      } catch (error) {
        if (error instanceof SubmissionRejected) return "rejected";
        return "unknown";
      }
    },
    async payment(userOpHash) {
      try {
        return readPayment(await rpc("eth_getUserOperationReceipt", [userOpHash]));
      } catch {
        return { outcome: "pending" };
      }
    },
  };
  return { preparer, submitter };
}

function pimlicoRpc(apiKey: string, fetchImpl: typeof fetch): Rpc {
  const url = `https://api.pimlico.io/v2/8453/rpc?apikey=${encodeURIComponent(apiKey)}`;
  return async (method, params) => {
    const response = await fetchImpl(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    });
    const body = (await response.json()) as { result?: unknown; error?: { message?: string } };
    if (body.error) throw new SubmissionRejected(body.error.message ?? "pimlico request failed");
    return body.result;
  };
}

function rpcUserOp(op: ReturnType<typeof loadUserOp>, signature: Hex): Record<string, string> {
  return {
    sender: getAddress(op.sender),
    nonce: toHex(op.nonce),
    callData: op.callData,
    callGasLimit: toHex(op.callGasLimit),
    verificationGasLimit: toHex(op.verificationGasLimit),
    preVerificationGas: toHex(op.preVerificationGas),
    maxFeePerGas: toHex(op.maxFeePerGas),
    maxPriorityFeePerGas: toHex(op.maxPriorityFeePerGas),
    ...(op.factory === undefined || op.factoryData === undefined
      ? {}
      : { factory: getAddress(op.factory), factoryData: op.factoryData }),
    ...(op.paymaster === undefined
      ? {}
      : {
          paymaster: getAddress(op.paymaster),
          paymasterData: op.paymasterData ?? "0x",
          paymasterVerificationGasLimit: toHex(op.paymasterVerificationGasLimit ?? 0n),
          paymasterPostOpGasLimit: toHex(op.paymasterPostOpGasLimit ?? 0n),
        }),
    signature,
  };
}

function readPayment(receipt: unknown): PaymentReceipt {
  if (receipt === null || receipt === undefined || typeof receipt !== "object") return { outcome: "pending" };
  const record = receipt as { success?: unknown; transactionHash?: unknown; receipt?: { transactionHash?: unknown } };
  if (record.success !== true) {
    return record.success === false ? { outcome: "reverted" } : { outcome: "pending" };
  }
  const nested = record.receipt?.transactionHash;
  const hash = typeof nested === "string" ? nested : record.transactionHash;
  if (typeof hash !== "string" || !/^0x[0-9a-fA-F]{64}$/i.test(hash)) return { outcome: "pending" };
  return { outcome: "succeeded", txHash: hash.toLowerCase() };
}

function quantity(value: string): bigint {
  return BigInt(value);
}
