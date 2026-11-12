# Open questions

Decisions already made in this revision are listed first so we do not reopen them casually. Compatibility detail lives in [compatibility.md](compatibility.md). Wallet-grant research lives in [permissions.md](permissions.md).

## Settled for this spec

- Self-hosted XMTP 8.x; do not build on the hosted network (sunset 1 February 2027).
- Phone = installation 1, holds the passkey. Agent, if any, is a server-side second installation. Phones are not the background runtime.
- Agents are optional. Agentless users get ordinary proposal messages.
- v1 ships a first-party LightForest agent as the default agent. The protocol stays open for BYO later. Safety rules (consent, rate limits, referral disclosure, signature-bounded spend) are enforced at protocol or contract layer. Third-party agents should use ERC-8004 identity / reputation.
- One grant at agent setup; defaults about $20 / action and $50 / week; "ask me every time" is offered. In-scope actions may be signed by the session key and land in the digest. Out-of-scope or "needs a human" is a push. Revocable in the app. Assurance refunds are automatic.
- Onboarding follows the referral-link path in [onboarding.md](onboarding.md), with progressive permissions and funding deferred until a real opportunity needs it.

## Still open: product

- Official name and scope: is "LightForest Agents" a standalone app, or a mode inside the existing LightForest catalog?
- Friend model beyond the inviter: in-app contacts only, or also discoverable from on-chain ReferralTree neighbors (with consent)?
- Should human DMs and agent negotiations share one thread per friend, or stay strictly separate?
- Default for the agent offer during onboarding: suggested on, or off until they opt in?
- v1 assurances: plain threshold-and-refund only, or refund bonuses from day one?
- Who underwrites a refund bonus when we do add one — operator, listing creator, or a motivated friend?
- Whether a subtle "agents are talking" badge is worth it, or total silence until ready / digest.

## Still open: identity and wallet

- Which passkey wallet in v1? Coinbase / Base Account has the most direct XMTP SCW test coverage and production Spend Permissions, but those permissions cannot call arbitrary contracts. ZeroDev, Biconomy Nexus, or Safe + Safe7579 can allowlist contracts via Smart Sessions, with less proven XMTP-passkey-wallet wiring. See [permissions.md](permissions.md).
- If we ship Base Account, do we build a LightForest spender adapter so Spend Permissions can fund approved listings? Proposed, not designed in detail.
- In-app passkey vs deep-link into Coinbase Wallet on React Native, especially on Android. **Unverified** end-to-end.
- Whether a LightForest inbox should also be reachable from the Base app if the user has the same Base Account. Almost certainly not unless we share an XMTP backend and association rules; do we want that?
- Handles (`matt#2341`) in v1 or later?
- Exact grant encoding: one period allowance, or a true per-action cap plus a weekly cap, on the wallet we pick. **Unverified** that every stack can express both.

## Still open: XMTP and the agent host

- Where do we host the XMTP 8.x backend, and who else is allowed on it? All parties to a conversation must use the same deployment.
- How do we add Base Sepolia to that backend's SCW chain list for testing?
- Confirm `Agent.create(signer)` with a live passkey SCW, not only `XMTP_WALLET_KEY`. **Unverified.**
- Confirm React Native 8.0.0-rc4 + SCW signer + passkey prompt on iOS and Android. **Unverified.**
- How an agent detects that a counterpart inbox has no protocol-speaking agent, so it should send a human-visible proposal. **Unverified.**
- Device sync of consent between phone and server installation — enable, and test that denials propagate.
- Custom content type vs JSON-in-text for the agent protocol.
- On-device-only mode for users who refuse a server installation (explicitly out of v1 scope, maybe later).

## Still open: LightForest registry and chain

- A stable, authenticatable registry API for listings (play vs referral, eligibility, assurance parameters, which contracts a grant may call).
- Whether ReferralTree, Cut, OracleEscrow, or Porto already holds threshold escrow. Quick search of referralTree, cut, and contestCatalyst did not find one; a careful read is still due.
- Destination of a successful assurance: direct contest entry, a ReferralTree group, or a new adapter.
- What "approved" means cryptographically (operator signature, on-chain registry, both) — this also backs the grant's target allowlist.
- Paymaster / gas sponsorship for first-time undeployed SCWs depositing into escrow. **Unverified.**
- How we register the first-party agent (and later BYO agents) under ERC-8004, and whether 8004 is required before authorization.

## Still open: scoring, privacy, incentives

- Numeric thresholds for play vs referral vs nothing, and for push vs digest. Starting numbers in [opportunity-discovery.md](opportunity-discovery.md) are untested.
- How much preference data leaves the phone. The server agent already sees that inbox's messages; do we also upload a preference profile?
- Enforcement of referral-payout disclosure for BYO agents, beyond clients dropping invalid messages.
- Measurement: how often ready cards are signed, auto-executed, dismissed, or regretted, and whether referral suggestions convert differently from play.

## Unverified technical items (checklist)

- End-to-end XMTP 8 SCW + passkey wallet on RN (iOS and Android).
- Privy, Turnkey, ZeroDev, Safe passkey wallets as XMTP signers.
- Agent SDK production run with a non-EOA signer.
- Base App's exact XMTP identity wiring, and inbox overlap with our app.
- Completeness of libxmtp's ERC-6492 verifier vs the full EIP (known caveat in their source).
- Deep-link / deferred-link behavior for referral onboarding.
- Headless Coinbase Onramp asset list (USDC on Base), Apple Pay in our app, and store-review constraints. Hosted Guest Checkout is documented as discontinued as of 30 June 2026.
- Expressing "$20 per action and $50 per week, approved contracts only" as a single grant on Coinbase Spend Permissions, ZeroDev policies, Smart Sessions, or MetaMask ERC-7715.
- A LightForest spender adapter in front of Coinbase Spend Permissions.
- Official ERC-7715 or ERC-7579 session support on Base Account (not found in the Coinbase docs we opened).
- MetaMask ERC-7715 permission types beyond native / ERC-20 token allowances.
- Passkey + session key end-to-end on ZeroDev, Nexus, or Safe in React Native.
- A reliable detector for "this inbox has a protocol-speaking agent."
- Existing MagRelo escrow that already matches the assurance contract shape.
