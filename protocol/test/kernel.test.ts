import assert from "node:assert/strict";
import { test } from "node:test";
import {
  generatePrivateKey,
  privateKeyToAccount,
} from "viem/accounts";
import {
  getAddress,
  hashMessage,
  hexToBytes,
  keccak256,
  recoverAddress,
  toHex,
  type Hex,
} from "viem";
import {
  BASE_CHAIN_ID,
  KERNEL_DOMAIN_VERSION,
  KERNEL_ECDSA_VALIDATOR,
  kernelEnvelopeSignatureValid,
  kernelInitializationData,
  kernelTypedDataHash,
  kernelWalletAddress,
  userOpHash,
  userOpSignatureValid,
  wrapKernelSignature,
} from "../src/index";

function tamper(hash: Hex): Hex {
  const bytes = hexToBytes(hash);
  bytes[bytes.length - 1] = (bytes[bytes.length - 1] ?? 0) ^ 0xff;
  return toHex(bytes);
}

async function fixture() {
  const account = privateKeyToAccount(generatePrivateKey());
  const wallet = kernelWalletAddress(account.address);
  const digest = keccak256(toHex(crypto.getRandomValues(new Uint8Array(32))));
  const ownerSignature = await account.signTypedData({
    domain: {
      name: "Kernel",
      version: KERNEL_DOMAIN_VERSION,
      chainId: BASE_CHAIN_ID,
      verifyingContract: wallet,
    },
    types: { Kernel: [{ name: "hash", type: "bytes32" }] },
    primaryType: "Kernel",
    message: { hash: digest },
  });
  return { account, wallet, digest, ownerSignature };
}

test("kernel initialization data embeds the ecdsa validator and the owner", () => {
  const owner = getAddress("0x0000000000000000000000000000000000000001");
  const data = kernelInitializationData(owner).toLowerCase();
  assert.ok(data.includes(KERNEL_ECDSA_VALIDATOR.slice(2).toLowerCase()));
  assert.ok(data.includes(owner.slice(2).toLowerCase()));
});

test("counterfactual addresses differ per owner and stay stable", () => {
  const first = kernelWalletAddress("0x0000000000000000000000000000000000000001");
  const second = kernelWalletAddress("0x0000000000000000000000000000000000000002");
  assert.equal(first, kernelWalletAddress("0x0000000000000000000000000000000000000001"));
  assert.notEqual(first, second);
});

test("a kernel typed-data signature verifies against the smart wallet", async () => {
  const { wallet, digest, ownerSignature } = await fixture();
  const signature = wrapKernelSignature(ownerSignature);
  assert.equal(
    await kernelEnvelopeSignatureValid({
      digest,
      chainId: BASE_CHAIN_ID,
      wallet,
      signature,
    }),
    true,
  );
});

test("a tampered envelope hash fails the kernel wrap check", async () => {
  const { wallet, digest, ownerSignature } = await fixture();
  assert.equal(
    await kernelEnvelopeSignatureValid({
      digest: tamper(digest),
      chainId: BASE_CHAIN_ID,
      wallet,
      signature: wrapKernelSignature(ownerSignature),
    }),
    false,
  );
});

test("a raw signature of the envelope hash is not a kernel envelope signature", async () => {
  const { account, wallet, digest } = await fixture();
  const raw = await account.sign({ hash: digest });
  assert.equal(getAddress(await recoverAddress({ hash: digest, signature: raw })), account.address);
  assert.equal(
    await kernelEnvelopeSignatureValid({
      digest,
      chainId: BASE_CHAIN_ID,
      wallet,
      signature: wrapKernelSignature(raw),
    }),
    false,
  );
});

test("personal_sign of the envelope hash is not a kernel envelope signature", async () => {
  const { account, wallet, digest } = await fixture();
  const signature = await account.signMessage({ message: { raw: digest } });
  assert.equal(
    getAddress(await recoverAddress({ hash: hashMessage({ raw: digest }), signature })),
    account.address,
  );
  assert.equal(
    await kernelEnvelopeSignatureValid({
      digest,
      chainId: BASE_CHAIN_ID,
      wallet,
      signature: wrapKernelSignature(signature),
    }),
    false,
  );
});

test("a user-op hash accepts raw and eth_sign signatures, and rejects the kernel wrap", async () => {
  const { account, wallet, digest } = await fixture();
  const hash = userOpHash({
    sender: wallet,
    nonce: 0n,
    callData: digest,
    callGasLimit: 100_000n,
    verificationGasLimit: 200_000n,
    preVerificationGas: 50_000n,
    maxFeePerGas: 1_000_000n,
    maxPriorityFeePerGas: 1_000_000n,
  });

  const raw = await account.sign({ hash });
  assert.equal(await userOpSignatureValid(account.address, hash, raw), true);
  assert.equal(
    await kernelEnvelopeSignatureValid({
      digest: hash,
      chainId: BASE_CHAIN_ID,
      wallet,
      signature: wrapKernelSignature(raw),
    }),
    false,
  );

  const personal = await account.signMessage({ message: { raw: hash } });
  assert.equal(await userOpSignatureValid(account.address, hash, personal), true);

  const typed = await account.signTypedData({
    domain: {
      name: "Kernel",
      version: KERNEL_DOMAIN_VERSION,
      chainId: BASE_CHAIN_ID,
      verifyingContract: wallet,
    },
    types: { Kernel: [{ name: "hash", type: "bytes32" }] },
    primaryType: "Kernel",
    message: { hash },
  });
  assert.equal(await userOpSignatureValid(account.address, hash, typed), false);
  assert.equal(
    await kernelEnvelopeSignatureValid({
      digest: hash,
      chainId: BASE_CHAIN_ID,
      wallet,
      signature: wrapKernelSignature(typed),
    }),
    true,
  );
  assert.equal(kernelTypedDataHash(hash, BASE_CHAIN_ID, wallet).length, 66);
});

test("paymaster fields change the user-op hash", async () => {
  const { wallet, digest } = await fixture();
  const base = {
    sender: wallet,
    nonce: 0n,
    callData: digest,
    callGasLimit: 100_000n,
    verificationGasLimit: 200_000n,
    preVerificationGas: 50_000n,
    maxFeePerGas: 1_000_000n,
    maxPriorityFeePerGas: 1_000_000n,
  };
  const plain = userOpHash(base);
  assert.equal(userOpHash({ ...base, paymaster: undefined }), plain);
  const sponsored = userOpHash({
    ...base,
    paymaster: "0x0000000000000000000000000000000000000001",
    paymasterData: "0x1234",
    paymasterVerificationGasLimit: 50_000n,
    paymasterPostOpGasLimit: 20_000n,
  });
  assert.notEqual(sponsored, plain);
});
