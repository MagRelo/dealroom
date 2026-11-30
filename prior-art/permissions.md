> **Archived — not the current design.** Kept as prior art. See [prior-art/README.md](README.md) for why it was archived and [the main README](../README.md) for the current design.

# Permissions

In this app we **trust the agent** to act in the user's interest among a small group of friends. We want as few restrictions as possible. The real limit is how much money the agent can reach, and that limit lives **outside this application**: the user decides how much to leave within reach — by funding the wallet, and by whatever amount they confirm in the wallet's own grant prompt — not by a policy screen we invent.

The goal is a **one-time, smooth grant** of access to the wallet account. We use an existing standard for that prompt. After the first passkey tap, the agent can spend what is available. The user can [revoke](#revocation) at any time.

This is a design proposal, not an implementation. Research below was rechecked on **14 November 2026**. Anything not confirmed against a current official doc is marked **unverified**.

## Two keys, easy to confuse

- **Messaging access** lets the agent read and send messages on the user's behalf, after the user authorizes it with their passkey. The communication layer is [TBD](../docs/communication.md). That is not a spending permission. It is created when the agent is turned on, and it is revocable.
- The **session account** (sometimes called a session key or spender key) is what the agent uses to redeem the spending grant. The agent holds that key on the server. It never holds the passkey. In the usual ERC-7715 flow, this session account does not hold the user's funds; it acts on the user's wallet within the granted permission.

A user can authorize messaging access and still grant no spend, or fund nothing. Their agent can negotiate and draft cards, but it cannot spend until a grant is in place and there is a balance. That is a funding and grant choice, not a second policy screen full of caps.

## The grant

At agent setup, one passkey tap (or the same setup flow as messaging authorization) does two things:

1. Authorizes the agent to read and send messages for this user (communication layer TBD).
2. Requests a spending permission for a session account the agent holds, via **ERC-7715**.

[Onboarding](onboarding.md) still defers the actual money: do not ask for a deposit during signup. The first time a real opportunity needs a balance, offer a top-up (Onramp or a transfer into the user's wallet).

What this app does **not** add, in the grant or in preferences:

- Per-contract allowlists of our own.
- Per-action or weekly spending caps of our own.
- Quiet hours as a block on acting. Quiet hours may still [defer a push](preferences.md); they do not stop a trusted agent from taking a seat or making a pledge.
- "Ask me every time" as a default spending mode, or other gates that make the agent wait for a passkey on ordinary nights with friends.

The restrictions that remain are the **available balance** (and any single amount the user confirms in the wallet prompt) and **revocation**.

[Budget-gated eligibility](preferences.md#budget-gated-eligibility) now simply reflects that available balance. If a cycle fee costs more than the agent can still spend, it is still shown, labeled **"above your budget — top up to stay in."** Raising the budget means topping up, or widening the wallet grant, not loosening an in-app cap.

Assurance pledges still sit in escrow. If the threshold is not met by the deadline, the escrow **refunds** automatically. A refund does not require a push. See [assurance-contracts.md](assurance-contracts.md).

## Recommended approach: ERC-7715

The recommended grant is **[ERC-7715](https://eips.ethereum.org/EIPS/eip-7715)**: one wallet prompt that asks the user's passkey wallet to let a session account act on their behalf.

**Status (14 November 2026): still a Draft.** The official EIP is not final, and the badge on the EIP page warns that it is subject to breaking changes. The companion redemption standard, **[ERC-7710](https://eips.ethereum.org/EIPS/eip-7710)** (Smart Contract Delegation), is also a Draft.

**Method names.** The current official methods are `wallet_requestExecutionPermissions` and `wallet_revokeExecutionPermission`. An earlier draft of the same ERC used `wallet_grantPermissions`. Some libraries and wallets still expose that older name, including [viem's experimental `grantPermissions`](https://viem.sh/experimental/erc7715/grantPermissions) (explicitly marked experimental, not widely supported) and [Openfort's `wallet_grantPermissions`](https://www.openfort.io/docs/products/cross-app-wallet/rpc/wallet_grantPermissions). We should call the current official methods, and treat `wallet_grantPermissions` as a legacy alias of the same idea.

**How a grant is typically enforced.** ERC-7715 is the *request* API, not the on-chain enforcement. After the user approves:

1. The wallet returns a permission `context` and a `delegationManager`.
2. A **session account** the agent controls (the `to` / signer in the request) later **redeems** that permission by calling ERC-7710 `redeemDelegations`. Official MetaMask docs describe this session account as a purpose-built EOA or smart account that **does not hold the user's funds**; it executes from the user's account, inside the granted limits.
3. Wallets often enforce those limits with **ERC-7579 modules and session keys**. [Smart Sessions](https://github.com/erc7579/smartsessions) (Rhinestone / Biconomy) is an ERC-7579 module for scoped session keys and describes itself as "optimized for ERC-7715 flow." MetaMask's Smart Accounts Kit documents on-chain **caveat enforcers** that revert if a redemption exceeds the grant. ([Advanced Permissions](https://docs.metamask.io/smart-accounts-kit/concepts/advanced-permissions/); [Introducing Advanced Permissions](https://metamask.com/news/introducing-advanced-permissions), 6 April 2026.)

So the stack is: **7715 prompt → session account / session key → 7710 redemption, often backed by a 7579 module.** The user signs once. The agent signs later, within what the wallet already approved.

**Wallet support, as of this research date:**

- **MetaMask** is the clearly documented implementation. Advanced Permissions (ERC-7715) in the Smart Accounts Kit require MetaMask v13.23.0 or later, and the user must be on a MetaMask smart account (not a plain EOA). The types on that overview are **native-token and ERC-20 allowances**. Users can revoke in MetaMask. ([Advanced Permissions](https://docs.metamask.io/smart-accounts-kit/concepts/advanced-permissions/); [Help Center](https://support.metamask.io/more-web3/dapps/advanced-permissions/).)
- Other wallets may implement the same RPC (Openfort documents `wallet_grantPermissions`; viem has an experimental helper). Broad, production wallet support beyond MetaMask is **unverified**.
- **Base Account / Coinbase** docs we opened on 14 November 2026 do **not** describe `wallet_requestExecutionPermissions` or ERC-7715. If we ship Base Account as the in-app wallet, we would need another path (see below) or to verify support later.

**How this meets "as few restrictions as possible."** We request the lightest permission the wallet will grant — ideally the ability to act from the user's account, limited by what they have funded, or by a single amount they confirm in the wallet UI, not by per-action, per-contract, or weekly caps we invent in this app. Documented MetaMask types today are token allowances, which already express "this much is available." That is a wallet-level amount, not an in-app policy.

**Unverified / limits for us:**

- Using MetaMask (or another 7715 wallet) as the embedded passkey wallet in this Expo / React Native app, end to end.
- Permission types beyond native and ERC-20 allowances — for example, a general "call this escrow contract as the user." **Unverified** on the official kit page we read. If the grant can only *transfer* tokens, we may still need a simple transfer-into-escrow path, or a later permission type.
- Whether the wallet we actually ship implements ERC-7715. If it does not, we should not pretend the official method is available.

### Trust Zones

Matt asked whether this is what [Trust Zones](https://synthesis.mandate.md/projects/trust-zones-2e08) uses. **No — not ERC-7715.** Trust Zones (Synthesis hackathon, Lyle's team; repo [spengrah/synthesis-hackathon](https://github.com/spengrah/synthesis-hackathon)) gives each party a scoped **[ERC-7579](https://eips.ethereum.org/EIPS/eip-7579)** smart account. Constraints are enforced by ERC-7579 hooks. Membership uses Hats Protocol; they also use ERC-6909, ERC-8004, and ERC-8128. Their public write-up and README do not mention ERC-7715 or ERC-7710. The overlapping idea is a scoped account an agent can act from. The grant *prompt* we want — one wallet RPC at setup — is 7715; the module layer that often enforces it can look like the same 7579 family Trust Zones is built on.

## Other options, briefly

Use these only if the wallet we ship does not implement ERC-7715, or if we need a fallback.

- **A dedicated, user-funded agent account** (including a Base Account [Sub Account](https://docs.cdp.coinbase.com/coinbase-wallet/improve-ux/sub-accounts) with `funding: 'manual'`). Light, and the cap is simply the balance. The agent signs from that account rather than redeeming a 7715 permission against the parent wallet.
- **[Coinbase Spend Permissions](https://docs.cdp.coinbase.com/wallets/using-wallets/spend-permissions)** — production on Base Account; revocable token spend only, not arbitrary contract calls. Manager: `0xf85210B21cC50302F477BA56686d2019dC9b67Ad`. ([coinbase/spend-permissions](https://github.com/coinbase/spend-permissions).)
- **Session keys without a 7715 prompt** (ZeroDev, Nexus, Safe + Safe7579, Smart Sessions used directly). Same enforcement family as above, but a custom setup instead of the standard wallet RPC. **Unverified** end to end in our Expo app.

See [open-questions.md](open-questions.md) for wallet choice and the unverified items above.

## Revocation

From the phone, the user can at any time:

- Revoke the ERC-7715 permission (officially `wallet_revokeExecutionPermission`, or the wallet's own revoke UI).
- Revoke the agent's messaging access so it can no longer read or send as that inbox.
- Turn the agent off entirely.

If leftover funds sit in a dedicated agent account rather than in the parent wallet, they should come back to the user's passkey wallet. The exact sweep is **unverified** until we know whether v1 uses a parent-account 7715 grant (no sweep needed) or a funded side account.

If the agent host is compromised, the attacker can spend what the grant still allows, and can read conversations that agent is a party to, until revocation lands. They cannot sign as the passkey, and they cannot reach funds that were never left within reach. How much the user funds, and what they confirm in the wallet prompt, is how much they are willing to have at reach. That is the tradeoff of a trusted, lightly restricted agent — not something this app tries to paper over with extra gates.
