# Permissions

The agent should not interrupt the human for every on-chain action. At agent setup, the passkey signs **one grant**. After that, in-scope actions run under the session key and show up in a digest. Out-of-scope actions, and any time the agent needs a judgment call, arrive as a push for a passkey signature or a reply.

The grant is contract-enforced. The agent process promising to behave is not enough. The user can revoke it in the app at any time.

## What the grant is for

Two different keys, easy to confuse (a third appears only if the XMTP plug-in is on):

- The **agent device key** lets the agent read and send messages on the [internal channel](transport.md). That is not a spending permission. It is created when the agent is turned on.
- The **session key** (or spender key) can move funds or call approved contracts only within the grant. The agent holds this key on the server. It never holds the passkey.
- If the **XMTP plug-in** is later enabled, the agent also holds an **XMTP installation key** so it can read and send as a second installation of the user's XMTP inbox. That is still not a spending permission. See [compatibility.md](compatibility.md).

A user can authorize the agent device and still choose **ask me every time**, which means no spending grant (or a zero-cap grant). Their agent can negotiate and draft cards, but every on-chain action needs a passkey signature. Per-opportunity auto-act settings are ignored in this mode.

## Intended bounds

Starting defaults, shown clearly at the second passkey tap and editable later:

- **Targets:** approved LightForest contracts only (assurance escrow, listed contest entry, listed ReferralTree paths). Not arbitrary addresses.
- **Per-action cap:** about **$20**.
- **Period cap:** about **$50 per week** (a $50–$100 range is the design window; $50 is the shipped default unless we learn otherwise).
- **Expiry:** a finite end date, then the user re-grants if they want.
- **Counterparties:** in-scope only when the other party is already a consented friend (or a party already named in an accepted assurance). A new counterparty is out of scope.

If an action is bigger, hits a new contract, or introduces a new counterparty — or if the remaining cap is too small — the agent **pushes** and the passkey signs that one transaction, **except** on a [first-come table](frost-subscription-pool.md#excludable). There, a late approval arrives after the seats are gone, so the night is not treated as actionable; it is shown as "above your budget — raise to compete." See [budget-gated eligibility](preferences.md#budget-gated-eligibility). For slower, deadline-based commitments, a passkey approval before the deadline may still land; whether to offer that path is noted as **unverified** there. In-scope executions are listed in the digest, not pushed, unless the user asked for more noise. A [per-opportunity auto-act or compete cap](preferences.md) may set a lower limit (for example, auto-commit or compete up to $10 when the grant allows $20) or turn auto-act off for that listing. It cannot raise a cap, add a contract, or bypass "ask me every time." The contract-enforced grant is always the ceiling.

Assurance pledges made under the grant still sit in escrow. If the threshold is not met by the deadline, the escrow **refunds** automatically. A refund does not require a push. See [assurance-contracts.md](assurance-contracts.md).

How we encode "per-action" and "weekly" together depends on the wallet stack (some primitives have a period allowance but not a separate per-call cap; some have call policies but not a USD period cap). That mapping is **unverified** until we pick a wallet and prototype the grant. The user-facing policy stays the same.

## In-scope vs out-of-scope

| Situation | Who signs | How the human hears about it |
| --- | --- | --- |
| Ready proposal, within grant *and* the listing's auto-act cap, approved contract, known counterparty | Session key | Digest ("your agent pledged $15 to Play the Cut with Alex") |
| Ready proposal, in grant, but auto-act is off or the amount is above the preference cap | Passkey | Push, or digest if `notify` is `digest_only` |
| Amount over the per-action or weekly cap, first-come table | Nobody yet | Shown as "above your budget — raise to compete"; not entered for a chair |
| Amount over the per-action or weekly cap, slower deadline-based commitment | Passkey | Push, if we offer that path (see preferences; **unverified**) |
| Contract not on the LightForest allowlist | Passkey | Push |
| New counterparty | Passkey | Push |
| No grant, or "ask me every time" | Passkey | Push or an ordinary message, depending on urgency |
| Agentless user | Passkey (the user) | Ordinary message in chat |
| Agent needs a preference or a yes/no that is not a signature | Nobody yet | Push for feedback (quiet hours defer it) |
| Assurance refund after a failed threshold | Escrow contract | Digest |

## Wallet and standard support

Research date: 12 November 2026. We need a passkey smart wallet that can grant *bounded* authority to an agent key. Three families of primitive show up in the docs. They are not interchangeable.

1. **ERC-7715 / ERC-7710** — a wallet RPC, `wallet_requestExecutionPermissions`, for requesting scoped execution rights, redeemed as an ERC-7710 delegation by a session account. This is the clean "one prompt at setup" API if the wallet implements it.
2. **ERC-7579 session modules** (especially Rhinestone / Biconomy **Smart Sessions**) — the account installs a module; the owner authorizes a session key with call-target, selector, amount, and time policies. Good fit for "only these LightForest contracts."
3. **Coinbase Spend Permissions** — a Base Account / Coinbase Smart Wallet primitive for recurring **token** spend (native or ERC-20) to a spender, with allowance, period, and expiry. Deliberately **not** arbitrary calls from the user's account.

### Coinbase Smart Wallet / Base Account — Spend Permissions

**Confirmed:** users can designate a spender that pulls native tokens or ERC-20s (including USDC on Base) within an allowance and time period; the permission is revocable; Coinbase documents this for "agentic payments." Manager contract `0xf85210B21cC50302F477BA56686d2019dC9b67Ad` on Base, Base Sepolia, and several other chains. ([CDP Spend Permissions](https://docs.cdp.coinbase.com/wallets/using-wallets/spend-permissions); [coinbase/spend-permissions](https://github.com/coinbase/spend-permissions) README.)

**Confirmed limitation:** the same README states Spend Permissions "only supports spending Native (e.g. ETH) and ERC-20 (e.g. USDC) tokens" and "**does not** enable apps to make arbitrary external calls from user accounts." Calls are spender-originated into `SpendPermissionManager.spend`, which then transfers tokens. That does not, by itself, let the agent call a contest or escrow contract as the user.

A workable design, if we ship Base Account, is a LightForest **spender / adapter** contract: the Spend Permission names that adapter as spender; the adapter only forwards USDC into approved listings or the assurance escrow. That adapter is a design proposal and is **unverified** (not built, not reviewed).

**Unverified:** official Coinbase support for ERC-7715 or an ERC-7579 session module on Base Account. No current Coinbase doc we opened on 12 November 2026 describes `wallet_requestExecutionPermissions` or Smart Sessions on this wallet. Base also has **Sub Accounts** (app-specific accounts under a parent, funded by Spend Permissions); whether that is a better fit is **unverified**.

### ZeroDev Kernel

**Confirmed:** Kernel is an ERC-4337 / ERC-7579 account with passkey signers. Permissions are composed as one signer plus policies plus an action. Policies include call (certain contracts, functions, and parameter conditions), gas, signature, rate limit, and timestamp. Session keys are documented, and ZeroDev's passkey overview answers "Can I use passkeys with session keys?" with yes — the passkey signs the session once, then an ECDSA session key can send UserOps without further passkey prompts. ([Permissions intro](https://docs.zerodev.app/smart-accounts/permissions/intro); [Session keys](https://docs.zerodev.app/smart-accounts/permissions/session-keys); [Passkeys](https://docs.zerodev.app/onboarding/passkeys/overview).) Base is on ZeroDev's list of chains with native passkey precompiles.

This is a close match for "approved contracts only + caps + expiry," implemented as call policies and timestamps rather than as ERC-7715. **Unverified:** a single built-in policy that is exactly "$20 per call and $50 per week in USDC," and a production React Native + passkey + session-key path for our app.

### Rhinestone Smart Sessions

**Confirmed:** Smart Sessions is an ERC-7579 module (a Rhinestone / Biconomy collaboration) for granular session keys: which contracts and functions, with amount, recipient, and expiry policies, checked on-chain. The GitHub repo describes it as "optimized for ERC-7715 flow." Rhinestone wallets use passkeys; session execution is meant to use an app-held ECDSA session key so the passkey is not prompted each time. Documented as working on ERC-7579 accounts, including ZeroDev Kernel, Biconomy Nexus, and Safe via the Safe7579 adapter. ([Session keys concept](https://docs.rhinestone.dev/home/concepts/session-keys); [Create a session](https://docs.rhinestone.dev/wallets/session-keys/create-a-session); [erc7579/smartsessions](https://github.com/erc7579/smartsessions).)

**Unverified:** using a passkey *as the unattended session signer* is a poor fit (Rhinestone notes a passkey ceremony is interactive and recommends an ECDSA session owner for automation). End-to-end with our mobile app is untested.

### Safe

**Confirmed:** Safe supports passkeys on versions `≥ 1.3.0` ([Safe and Passkeys](https://docs.safe.global/advanced/passkeys/passkeys-safe)). ERC-7579 is not native; it comes through the **Safe7579 Adapter**, a Safe module and fallback handler built with Rhinestone, which then can use Rhinestone modules including Smart Sessions ([Safe and ERC-7579](https://docs.safe.global/advanced/erc-7579/7579-safe)).

**Unverified:** a first-party passkey Safe, with Safe7579 + Smart Sessions, as the default wallet inside this mobile app — wiring, UX, and gas, all untested here.

### Biconomy Nexus

**Confirmed:** Nexus is an ERC-7579 account. Docs list passkey authentication and session keys as features. Smart Sessions can be installed as a module; the owner grants a session signer specific `actionTarget` contracts and function selectors, with policies and an optional `maxPaymentAmount`. The session signer then acts within that scope. A passkey validator module exists for Nexus (`@biconomy/passkey`, ERC-7579). ([Nexus overview](https://docs.biconomy.io/new/learn-about-biconomy/nexus); [Smart Sessions](https://docs.biconomy.io/sdk-reference/sessions); [Execute on the user's behalf](https://docs.biconomy.io/new/smart-sessions/execute-transactions-on-users-behalf); [bcnmy/passkey](https://github.com/bcnmy/passkey).)

**Unverified:** passkey owner + Smart Sessions session key, together, in a React Native app, against our contracts.

### MetaMask Delegation Toolkit / Smart Accounts Kit (ERC-7715, ERC-7710)

**Confirmed:** MetaMask's Smart Accounts Kit documents **Advanced Permissions (ERC-7715)**. A dapp or agent requests `wallet_requestExecutionPermissions`; the user (who must be upgraded to a MetaMask smart account) sees a human-readable confirmation and can adjust parameters; a session account later redeems the permission per **ERC-7710**. This requires MetaMask v13.23.0 or later. The documented permission types on that overview are **ERC-20 token permissions and native token permissions** (for example, 10 USDC per day). ([Advanced Permissions](https://docs.metamask.io/smart-accounts-kit/concepts/advanced-permissions/).) MetaMask extension v13.32.0 release notes add `native-token-allowance` and `erc20-token-allowance` execution permissions via `wallet_requestExecutionPermissions`, and "Enabled the Passkey feature in all builds."

**Unverified / limited for our grant as documented:** the official kit page we read describes token allowances, not a general "call only these LightForest contracts" permission. Whether later permission types cover arbitrary contract allowlists is **unverified**. MetaMask is also an extension / wallet-app relationship, not obviously the embedded passkey wallet in *our* phone app. Using it as the v1 in-app wallet is **unverified**.

## Practical reading for v1

No single passkey wallet we reviewed is a documented, drop-in match for "call only these contracts, $20 per action, $50 per week, expiry, revoke in-app, agent key on a server," all in one official recipe.

- If the v1 wallet is **Base Account**, Spend Permissions are real and production-documented, but they only move tokens. We would need a LightForest spender adapter (proposed, not built) to get from "spend USDC" to "join this listing / pledge this escrow."
- If we need the contract allowlist itself to be enforced on the account, **ERC-7579 Smart Sessions** (ZeroDev, Biconomy Nexus, or Safe + Safe7579) is the documented path. The passkey remains the owner; an ECDSA session key is what the agent holds.
- **ERC-7715** is the preferred *request* API if the wallet we ship implements it. Today that is clearly documented for MetaMask Smart Accounts (token permissions). Rhinestone Smart Sessions is "optimized for" that flow. Base Account does not document it.

Wallet choice is still open. See [open-questions.md](open-questions.md).

## Revocation and compromise

From the phone, the user can:

- Switch to "ask me every time" (revoke or zero the grant; agent may keep messaging).
- Revoke the spending grant on-chain.
- Disable the agent's device key so it can no longer read or send on the internal channel.
- If the XMTP plug-in is on, revoke the agent's XMTP installation (it can no longer read or send as that inbox).
- Turn the agent off entirely.

If the agent host is compromised, the attacker can spend only what remains of the grant, only at approved contracts, until revocation lands. They can also read conversations the agent is a party to until the agent device (and, if applicable, the XMTP installation) is revoked. They cannot sign as the passkey.
