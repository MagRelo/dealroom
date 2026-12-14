import type { LinkedAccount } from '@privy-io/expo';

/**
 * The Kernel smart wallet is the member. Same account the gateway reads:
 * linked_accounts entry with type smart_wallet.
 */
export function memberAddress(accounts: readonly LinkedAccount[]): string | null {
  for (const account of accounts) {
    if (account.type === 'smart_wallet' && account.address.length > 0) return account.address;
  }
  return null;
}

/**
 * The embedded Ethereum wallet. Grant and revoke pass this address to
 * addSigners and removeSigners.
 */
export function embeddedAddress(accounts: readonly LinkedAccount[]): string | null {
  for (const account of accounts) {
    if (
      account.type === 'wallet' &&
      account.chain_type === 'ethereum' &&
      account.connector_type === 'embedded' &&
      account.address.length > 0
    ) {
      return account.address;
    }
  }
  return null;
}
