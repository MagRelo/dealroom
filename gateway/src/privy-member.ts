/**
 * Owner sessions and the agent directory for the running process.
 * The phone speaker is not in the access token. It arrives as X-DR-Signer.
 * An agent key is authorized only while Privy still lists its quorum.
 * A positive answer is remembered for 15 minutes. Revoke drops that memory.
 */
import { type PrivyClient } from "@privy-io/node";
import { type Queryable } from "./log";
import { type SessionSource, type SignerDirectory } from "./auth";
import { requireListedSigner, type WalletRpc } from "./wallet";

type Account = {
  type: string;
  address?: string;
  chain_type?: string;
  connector_type?: string;
  id?: string | null;
};

type UserRecord = { linked_accounts: readonly Account[] };

export type PrivyMemberApi = {
  utils(): { auth(): { verifyAccessToken(token: string): Promise<{ user_id: string }> } };
  users(): {
    _get(userId: string): Promise<UserRecord>;
    getBySmartWalletAddress(body: { address: string }): Promise<UserRecord>;
  };
};

const privyMemberApiOk: PrivyClient extends PrivyMemberApi ? true : never = true;
void privyMemberApiOk;

/** A granted signer stays cached this long. Revoke deletes the entry immediately. */
export const SIGNER_CACHE_TTL_MS = 15 * 60 * 1000;

type CachedGrant = { wallet: string; expiresAt: number };

export function privySessions(client: PrivyMemberApi): SessionSource {
  return {
    async verify(token, header) {
      const signer = header?.("x-dr-signer")?.trim();
      if (!signer) return null;
      try {
        const userId = (await client.utils().auth().verifyAccessToken(token)).user_id;
        const wallet = kernelWallet((await client.users()._get(userId)).linked_accounts);
        if (!wallet) return null;
        return { wallet, signer };
      } catch {
        return null;
      }
    },
  };
}

export function privyDirectory(
  sql: Queryable,
  rpc: WalletRpc,
  client: PrivyMemberApi,
  options?: { now?: () => number; ttlMs?: number },
): SignerDirectory {
  const now = options?.now ?? Date.now;
  const ttlMs = options?.ttlMs ?? SIGNER_CACHE_TTL_MS;
  const grants = new Map<string, CachedGrant>();
  return {
    forgetSigner(signer) {
      grants.delete(signer.toLowerCase());
    },
    async knownSigner(signer) {
      const found = await sql.query(
        `select 1 from dr_endpoints where agent_public_key = $1 and quorum_id is not null`,
        [signer.toLowerCase()],
      );
      return found.rows.length > 0;
    },
    async walletForSigner(signer) {
      const key = signer.toLowerCase();
      const cached = grants.get(key);
      if (cached && cached.expiresAt > now()) return { wallet: cached.wallet };
      grants.delete(key);
      const found = await sql.query<{ wallet: string; quorum_id: string | null }>(
        `select wallet, quorum_id from dr_endpoints where agent_public_key = $1`,
        [key],
      );
      const row = found.rows[0];
      if (!row?.quorum_id) return null;
      const walletId = await embeddedWalletId(client, row.wallet).catch(() => null);
      if (!walletId) return null;
      try {
        await requireListedSigner(rpc, { walletId, signerId: row.quorum_id });
      } catch {
        return null;
      }
      grants.set(key, { wallet: row.wallet, expiresAt: now() + ttlMs });
      return { wallet: row.wallet };
    },
  };
}

export async function embeddedOwner(client: PrivyMemberApi, kernelWalletAddress: string): Promise<string> {
  const account = embeddedAccount(await accountsForKernel(client, kernelWalletAddress));
  if (!account?.address) throw new Error("embedded owner was not found");
  return account.address;
}

export async function embeddedWalletId(client: PrivyMemberApi, kernelWalletAddress: string): Promise<string | null> {
  const account = embeddedAccount(await accountsForKernel(client, kernelWalletAddress));
  return typeof account?.id === "string" && account.id.length > 0 ? account.id : null;
}

async function accountsForKernel(client: PrivyMemberApi, kernelWalletAddress: string): Promise<readonly Account[]> {
  const user = await client.users().getBySmartWalletAddress({ address: kernelWalletAddress });
  return user.linked_accounts;
}

function kernelWallet(accounts: readonly Account[]): string | null {
  for (const account of accounts) {
    if (account.type === "smart_wallet" && typeof account.address === "string" && account.address.length > 0) {
      return account.address.toLowerCase();
    }
  }
  return null;
}

function embeddedAccount(accounts: readonly Account[]): Account | null {
  for (const account of accounts) {
    if (account.type === "wallet" && account.chain_type === "ethereum" && account.connector_type === "embedded") {
      return account;
    }
  }
  return null;
}
