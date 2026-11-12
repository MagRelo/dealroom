# Open questions

Decisions and unverified items to resolve before or during a first prototype. Compatibility detail lives in [compatibility.md](compatibility.md).

## Product

- Official name and scope: is "LightForest Agents" the product, a mode inside the existing LightForest catalog, or a new app that only reads the registry?
- Friend model: in-app contacts only, or also discoverable from on-chain ReferralTree neighbors (with consent)?
- Should human DMs and agent negotiations share one thread per friend, or stay strictly separate?
- Default interrupt policy, and whether a "let our agents collaborate" toggle is on or off for new friends.
- v1 assurances: plain threshold-and-refund only, or refund bonuses from day one?
- Who underwrites a refund bonus when we do add one — operator, listing creator, or a motivated friend?
- May an agent ever send a human-visible chat message without a ready card, or is all human-visible output a card or a digest?

## Identity and wallet

- Which passkey wallet in v1: Coinbase Smart Wallet / Base Account, a first-party account (ZeroDev, Safe, etc.), or a vendor like Privy / Turnkey? Only Coinbase Smart Wallet has direct libxmtp ERC-6492 tests among the options we looked at.
- In-app passkey vs deep-link into Coinbase Wallet on React Native, especially on Android. **Unverified** end-to-end.
- Whether a LightForest inbox should also be reachable from the Base app if the user has the same Base Account. Almost certainly not unless we share an XMTP backend and association rules; do we want that?
- Handles (`matt#2341`) in v1 or later?

## XMTP and the agent host

- Where do we host the XMTP 8.x backend, and who else is allowed on it? All parties to a conversation must use the same deployment.
- How do we add Base Sepolia to that backend's SCW chain list for testing?
- Confirm `Agent.create(signer)` with a live passkey SCW, not only `XMTP_WALLET_KEY`. **Unverified.**
- Confirm React Native 8.0.0-rc4 + SCW signer + passkey prompt on iOS and Android. **Unverified.**
- Agent as a second installation on the user's inbox (recommended) vs a separate agent inbox. If we use a separate inbox, how do friends' agents know it speaks for the human?
- Device sync of consent between phone and server installation — enable, and test that denials propagate.
- Custom content type vs JSON-in-text for the agent protocol.
- On-device-only mode for users who refuse a server installation.

## LightForest registry and chain

- A stable, authenticatable registry API for listings (play vs referral, eligibility, assurance parameters).
- Whether ReferralTree, Cut, or another existing contract can already hold threshold escrow. Quick search did not find one; a careful read is still due (also OracleEscrow, Porto).
- Destination of a successful assurance: direct contest entry, a ReferralTree group, or a new adapter.
- What "approved" means cryptographically (operator signature, on-chain registry, both).
- Paymaster / gas sponsorship for first-time undeployed SCWs depositing into escrow. **Unverified.**

## Scoring, privacy, incentives

- Numeric thresholds for play vs referral vs nothing, and for push vs digest. Starting numbers in [opportunity-discovery.md](opportunity-discovery.md) are untested.
- How much preference data leaves the phone. If the scorer runs on the server, the server already sees that inbox's messages; do we also upload a preference profile?
- Enforcement of referral-payout disclosure, beyond good faith in the client.
- Measurement: we should know, later, how often ready cards are signed, dismissed, or regretted, and whether referral suggestions convert differently from play.

## Unverified technical items (checklist)

Copied here so they are not only buried in the compatibility note:

- End-to-end XMTP 8 SCW + passkey wallet on RN (iOS and Android).
- Privy, Turnkey, ZeroDev, Safe passkey wallets as XMTP signers.
- Agent SDK production run with a non-EOA signer.
- Base App's exact XMTP identity wiring, and inbox overlap with our app.
- Completeness of libxmtp's ERC-6492 verifier vs the full EIP (known caveat in their source).
- ERC-7715 / 7710 as a path for anything in v1 (not required for messaging; not designed in).
- Reliability of a phone-only background matching loop.
- Existing MagRelo escrow that already matches the assurance contract shape.
