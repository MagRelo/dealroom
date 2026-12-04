import assert from "node:assert/strict";
import { test } from "node:test";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { keccak256, toHex, type Address, type Hex } from "viem";
import { kernelWalletAddress, userOpHash, userOpSignatureValid, wrapKernelSignature } from "@dealroom/protocol";
import { privyWalletRpc } from "../../src/privy-wallet";
import { requireListedSigner, signUserOp, WalletAccessError, type WalletRecord, type WalletRpc } from "../../src/wallet";

function owner() {
  const account = privateKeyToAccount(generatePrivateKey());
  const wallet = kernelWalletAddress(account.address);
  return { account, wallet };
}

function localRpc(account: ReturnType<typeof privateKeyToAccount>, record: WalletRecord) {
  const calls: string[] = [];
  let signedHash: Hex | undefined;
  const rpc: WalletRpc = {
    async signSecp256k1(input) {
      calls.push("signSecp256k1");
      signedHash = input.hash;
      return account.sign({ hash: input.hash });
    },
    async getWallet() {
      calls.push("getWallet");
      return record;
    },
  };
  return {
    rpc,
    calls,
    signedHash: () => signedHash,
  };
}

const openSigners: WalletRecord = {
  delegated: true,
  additionalSigners: [
    { signerId: "quorum-a", policyIds: [] },
    { signerId: "quorum-b", policyIds: [] },
  ],
};

test("a strict-send user op is a raw secp256k1 signature of its hash", async () => {
  const { account, wallet } = owner();
  const hash = userOpHash({
    sender: wallet,
    nonce: 0n,
    callData: "0x",
    callGasLimit: 1n,
    verificationGasLimit: 1n,
    preVerificationGas: 1n,
    maxFeePerGas: 1n,
    maxPriorityFeePerGas: 1n,
  });
  const local = localRpc(account, openSigners);
  const signature = await signUserOp(local.rpc, {
    walletId: "wallet-1",
    authorizationSignature: "caller-signature",
    requestExpiryMs: 1_700_000_000_000,
    hash,
  });
  assert.equal(local.signedHash(), hash);
  assert.equal(await userOpSignatureValid(account.address, hash, signature), true);
  assert.equal(await userOpSignatureValid(account.address, hash, wrapKernelSignature(signature)), false);
  assert.deepEqual(local.calls, ["signSecp256k1"]);
});

test("a listed signer is accepted and a missing, policied, or undelegated signer is refused", async () => {
  const { account } = owner();
  const listed = localRpc(account, openSigners);
  assert.equal((await requireListedSigner(listed.rpc, { walletId: "wallet-1", signerId: "quorum-a" })).signerId, "quorum-a");

  const missing = localRpc(account, openSigners);
  await assert.rejects(
    () => requireListedSigner(missing.rpc, { walletId: "wallet-1", signerId: "quorum-c" }),
    (error: unknown) => error instanceof WalletAccessError && error.reason === "signer_missing",
  );

  const policy = localRpc(account, {
    delegated: true,
    additionalSigners: [{ signerId: "quorum-a", policyIds: ["policy-1"] }],
  });
  await assert.rejects(
    () => requireListedSigner(policy.rpc, { walletId: "wallet-1", signerId: "quorum-a" }),
    (error: unknown) => error instanceof WalletAccessError && error.reason === "signer_has_policy",
  );

  const closed = localRpc(account, { delegated: false, additionalSigners: openSigners.additionalSigners });
  await assert.rejects(
    () => requireListedSigner(closed.rpc, { walletId: "wallet-1", signerId: "quorum-a" }),
    (error: unknown) => error instanceof WalletAccessError && error.reason === "not_delegated",
  );
});

test("the privy adapter forwards the caller's signature and does not update or export", async () => {
  const { account } = owner();
  const walletId = "wallet-1";
  const calls: string[] = [];
  const signatures: string[] = [];
  const expiries: number[] = [];
  const client = {
    wallets() {
      return {
        async get(id: string) {
          calls.push("get");
          assert.equal(id, walletId);
          return {
            address: account.address,
            additional_signers: [
              { signer_id: "quorum-a", override_policy_ids: [] as string[] },
              { signer_id: "quorum-b" },
            ],
          };
        },
        ethereum() {
          return {
            async signSecp256k1(
              _id: string,
              input: {
                authorization_context?: { authorization_private_keys?: string[]; signatures?: string[] };
                request_expiry?: number;
                params: { hash: Hex };
              },
            ) {
              calls.push("signSecp256k1");
              signatures.push(input.authorization_context?.signatures?.[0] ?? "");
              if (input.request_expiry !== undefined) expiries.push(input.request_expiry);
              assert.equal(input.authorization_context?.authorization_private_keys, undefined);
              return { signature: await account.sign({ hash: input.params.hash }) };
            },
          };
        },
        async update() {
          calls.push("update");
        },
        async exportPrivateKey() {
          calls.push("exportPrivateKey");
        },
      };
    },
    users() {
      return {
        async getByWalletAddress(body: { address: Address }) {
          calls.push("getByWalletAddress");
          assert.equal(body.address, account.address);
          return {
            linked_accounts: [
              {
                type: "wallet",
                chain_type: "ethereum",
                connector_type: "embedded",
                id: walletId,
                delegated: true,
              },
            ],
          };
        },
      };
    },
  };

  const rpc = privyWalletRpc(client);
  const hash = keccak256(toHex("user-op"));
  const userOpSignature = await signUserOp(rpc, {
    walletId,
    authorizationSignature: "user-op-signature",
    requestExpiryMs: 1_700_000_300_000,
    hash,
  });
  assert.deepEqual(signatures, ["user-op-signature"]);
  assert.deepEqual(expiries, [1_700_000_300_000]);
  assert.equal(await userOpSignatureValid(account.address, hash, userOpSignature), true);

  const list = await rpc.getWallet(walletId);
  assert.equal(list.delegated, true);
  assert.deepEqual(
    list.additionalSigners.map((signer) => ({ id: signer.signerId, policies: signer.policyIds.length })),
    [
      { id: "quorum-a", policies: 0 },
      { id: "quorum-b", policies: 0 },
    ],
  );
  assert.deepEqual(calls, ["signSecp256k1", "get", "getByWalletAddress"]);
});
