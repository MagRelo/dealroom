/**
 * Privy adapter for WalletRpc. Passes the quorum key as authorization_context.
 * wallets().get has the signer list. The delegated flag is on the user's
 * embedded-wallet account, looked up by the wallet address.
 */
import { type PrivyClient } from "@privy-io/node";
import { isHex, type Hex } from "viem";
import { type KernelTypedData, type WalletRecord, type WalletRpc } from "./wallet";

type LinkedAccount = {
  type: string;
  chain_type?: string;
  connector_type?: string;
  id?: string | null;
  delegated?: boolean;
};

type PrivyWalletApi = {
  wallets(): {
    get(walletId: string): Promise<{
      address: string;
      additional_signers: ReadonlyArray<{
        signer_id: string;
        override_policy_ids?: readonly string[];
      }>;
    }>;
    ethereum(): {
      signTypedData(
        walletId: string,
        input: {
          authorization_context?: { authorization_private_keys?: string[] };
          idempotency_key?: string;
          params: { typed_data: KernelTypedData };
        },
      ): Promise<{ signature: string }>;
      signSecp256k1(
        walletId: string,
        input: {
          authorization_context?: { authorization_private_keys?: string[] };
          idempotency_key?: string;
          params: { hash: Hex };
        },
      ): Promise<{ signature: string }>;
    };
  };
  users(): {
    getByWalletAddress(body: { address: string }): Promise<{
      linked_accounts: readonly LinkedAccount[];
    }>;
  };
};

const privyWalletApiOk: PrivyClient extends PrivyWalletApi ? true : never = true;
void privyWalletApiOk;

function authorization(privateKey: string) {
  return {
    authorization_context: { authorization_private_keys: [privateKey] },
    idempotency_key: crypto.randomUUID(),
  };
}

function asSignature(signature: string, label: string): Hex {
  if (!isHex(signature)) throw new Error(`${label} is not hex`);
  return signature;
}

function delegatedFlag(accounts: readonly LinkedAccount[], walletId: string): boolean {
  for (const account of accounts) {
    if (
      account.type === "wallet" &&
      account.chain_type === "ethereum" &&
      account.connector_type === "embedded" &&
      account.id === walletId &&
      typeof account.delegated === "boolean"
    ) {
      return account.delegated;
    }
  }
  throw new Error(`no embedded ethereum wallet ${walletId}`);
}

export function privyWalletRpc(client: PrivyWalletApi): WalletRpc {
  return {
    async signTypedData(input) {
      const { signature } = await client.wallets().ethereum().signTypedData(input.walletId, {
        ...authorization(input.authorizationPrivateKey),
        params: { typed_data: input.typedData },
      });
      return asSignature(signature, "typed data signature");
    },
    async signSecp256k1(input) {
      const { signature } = await client.wallets().ethereum().signSecp256k1(input.walletId, {
        ...authorization(input.authorizationPrivateKey),
        params: { hash: input.hash },
      });
      return asSignature(signature, "secp256k1 signature");
    },
    async getWallet(walletId): Promise<WalletRecord> {
      const wallet = await client.wallets().get(walletId);
      const user = await client.users().getByWalletAddress({ address: wallet.address });
      return {
        delegated: delegatedFlag(user.linked_accounts, walletId),
        additionalSigners: wallet.additional_signers.map((signer) => ({
          signerId: signer.signer_id,
          policyIds: signer.override_policy_ids ?? [],
        })),
      };
    },
  };
}
