import assert from "node:assert/strict";
import { test } from "node:test";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { hexToBytes, keccak256, toHex, type Address, type Hex } from "viem";
import {
  BASE_CHAIN_ID,
  kernelEnvelopeSignatureValid,
  kernelWalletAddress,
  userOpHash,
  userOpSignatureValid,
  wrapKernelSignature,
} from "@dealroom/protocol";
import { privyWalletRpc } from "../../src/privy-wallet";
import {
  kernelTypedData,
  readSignerList,
  requireListedSigner,
  signEnvelope,
  signUserOp,
  WalletAccessError,
  type KernelTypedData,
  type WalletRecord,
  type WalletRpc,
} from "../../src/wallet";

function tamper(hash: Hex): Hex {
  const bytes = hexToBytes(hash);
  bytes[bytes.length - 1] = (bytes[bytes.length - 1] ?? 0) ^ 0xff;
  return toHex(bytes);
}

function owner() {
  const account = privateKeyToAccount(generatePrivateKey());
  const wallet = kernelWalletAddress(account.address);
  const digest = keccak256(toHex(crypto.getRandomValues(new Uint8Array(32))));
  return { account, wallet, digest };
}

function localRpc(account: ReturnType<typeof privateKeyToAccount>, record: WalletRecord) {
  const calls: string[] = [];
  let typedData: KernelTypedData | undefined;
  let signedHash: Hex | undefined;
  const rpc: WalletRpc = {
    async signTypedData(input) {
      calls.push("signTypedData");
      typedData = input.typedData;
      return account.signTypedData({
        domain: input.typedData.domain,
        types: { Kernel: input.typedData.types.Kernel },
        primaryType: "Kernel",
        message: input.typedData.message,
      });
    },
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
    typedData: () => typedData,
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

test("envelope signature is kernel typed data for the smart wallet", async () => {
  const { account, wallet, digest } = owner();
  const local = localRpc(account, openSigners);
  const signature = await signEnvelope(local.rpc, {
    walletId: "wallet-1",
    authorizationSignature: "caller-signature",
    requestExpiryMs: 1_700_000_000_000,
    digest,
    wallet,
  });
  const requested = local.typedData();
  assert.deepEqual(requested, kernelTypedData(wallet, digest));
  assert.equal(requested?.domain.verifyingContract, wallet);
  assert.equal(
    await kernelEnvelopeSignatureValid({ digest, chainId: BASE_CHAIN_ID, wallet, signature }),
    true,
  );
  assert.equal(
    await kernelEnvelopeSignatureValid({
      digest: tamper(digest),
      chainId: BASE_CHAIN_ID,
      wallet,
      signature,
    }),
    false,
  );

  const boundToOwner = wrapKernelSignature(
    await account.signTypedData({
      domain: { ...kernelTypedData(wallet, digest).domain, verifyingContract: account.address },
      types: { Kernel: [{ name: "hash", type: "bytes32" }] },
      primaryType: "Kernel",
      message: { hash: digest },
    }),
  );
  assert.equal(
    await kernelEnvelopeSignatureValid({
      digest,
      chainId: BASE_CHAIN_ID,
      wallet,
      signature: boundToOwner,
    }),
    false,
  );
  assert.deepEqual(local.calls, ["signTypedData"]);
});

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

test("signer list returns both quorums and fails closed", async () => {
  const { account } = owner();
  const listed = localRpc(account, openSigners);
  const record = await readSignerList(listed.rpc, "wallet-1");
  assert.equal(record.delegated, true);
  assert.deepEqual(
    record.additionalSigners.map((signer) => signer.signerId),
    ["quorum-a", "quorum-b"],
  );
  assert.deepEqual(record.additionalSigners.map((signer) => signer.policyIds), [[], []]);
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
  const { account, wallet, digest } = owner();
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
            async signTypedData(
              _id: string,
              input: {
                authorization_context?: { authorization_private_keys?: string[]; signatures?: string[] };
                request_expiry?: number;
                params: { typed_data: KernelTypedData };
              },
            ) {
              calls.push("signTypedData");
              signatures.push(input.authorization_context?.signatures?.[0] ?? "");
              if (input.request_expiry !== undefined) expiries.push(input.request_expiry);
              assert.equal(input.authorization_context?.authorization_private_keys, undefined);
              assert.equal(input.params.typed_data.domain.verifyingContract, wallet);
              return {
                signature: await account.signTypedData({
                  domain: input.params.typed_data.domain,
                  types: { Kernel: input.params.typed_data.types.Kernel },
                  primaryType: "Kernel",
                  message: input.params.typed_data.message,
                }),
              };
            },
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
  const signature = await signEnvelope(rpc, {
    walletId,
    authorizationSignature: "echo-signature",
    requestExpiryMs: 1_700_000_000_000,
    digest,
    wallet,
  });
  assert.deepEqual(signatures, ["echo-signature"]);
  assert.equal(
    await kernelEnvelopeSignatureValid({ digest, chainId: BASE_CHAIN_ID, wallet, signature }),
    true,
  );

  const hash = keccak256(toHex("user-op"));
  const userOpSignature = await signUserOp(rpc, {
    walletId,
    authorizationSignature: "user-op-signature",
    requestExpiryMs: 1_700_000_300_000,
    hash,
  });
  assert.deepEqual(signatures, ["echo-signature", "user-op-signature"]);
  assert.deepEqual(expiries, [1_700_000_000_000, 1_700_000_300_000]);
  assert.equal(await userOpSignatureValid(account.address, hash, userOpSignature), true);

  const list = await readSignerList(rpc, walletId);
  assert.equal(list.delegated, true);
  assert.deepEqual(
    list.additionalSigners.map((signer) => ({ id: signer.signerId, policies: signer.policyIds.length })),
    [
      { id: "quorum-a", policies: 0 },
      { id: "quorum-b", policies: 0 },
    ],
  );
  assert.deepEqual(calls, ["signTypedData", "signSecp256k1", "get", "getByWalletAddress"]);
});
