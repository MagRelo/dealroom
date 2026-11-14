# Open questions

Decisions already made in this revision are listed first so we do not reopen them casually. The XMTP-native transport lives in [transport.md](transport.md). Compatibility detail lives in [compatibility.md](compatibility.md). Wallet-grant research lives in [permissions.md](permissions.md). Preferences and personality live in [preferences.md](preferences.md). The social nudges those structures rely on live in [social-pressures.md](social-pressures.md). Mobile build and store publishing live in [mobile-release.md](mobile-release.md).

## Settled for this spec

- Default and only transport is **XMTP**, on a backend we operate. See [transport.md](transport.md). An internal WebSocket channel was considered and rejected so we could lean on an existing standard.
- Do not build the inbox on hosted XMTP (sunset **1 February 2027**). Self-host XMTP 8.x from day one. All participants in a conversation must use the same deployment.
- Phone holds the passkey and XMTP installation 1. Agent, if any, is a fully server-side process: a second, passkey-authorized installation of the same inbox, plus a scoped session key. Phones are not the background runtime. An on-device agent was considered and declined for now.
- Agents are optional. Agentless users get ordinary proposal messages.
- v1 ships a first-party LightForest agent as the default agent. The protocol stays open for BYO later, on the same LightForest XMTP backend. Safety rules (consent, rate limits, referral disclosure, signature-bounded spend) are enforced at protocol or contract layer. Third-party agents should use ERC-8004 identity / reputation.
- One grant at agent setup; defaults about $20 / action and $50 / week; "ask me every time" is offered. In-scope actions may be signed by the session key and land in the digest. Out-of-scope or "needs a human" is a push. Revocable in the app. Assurance refunds are automatic.
- Onboarding follows the referral-link path in [onboarding.md](onboarding.md), with progressive permissions and funding deferred until a real opportunity needs it. Default signup registers an XMTP inbox with the phone as installation 1; turning the agent on adds a second installation.
- Each user has a [profile and per-opportunity preferences](preferences.md) that the server agent must respect. Resolution is per-opportunity, then category/tag, then profile, then system defaults. Hard filters run in code (blocked types, mute, weekly cap unless `notify: always`, quiet hours defer pushes, grant is a ceiling auto-act cannot raise, budget-gated eligibility shows above-budget listings as "raise to compete" rather than hiding them). Soft style and ranking go in the prompt. Feedback is thumbs up/down plus a "why," with "less of this" and "mute this opportunity" writing overrides. Demo scope is one JSON column, one overrides table, a prompt template, the hard filters, and a feedback button. Because the agent is on the server, the profile lives there too; raw preferences are not shared with other agents.
- The phone app is Expo on React Native (TypeScript, Expo Router). Demo distribution is TestFlight internal testers plus Play internal testing, not a public store listing. See [mobile-release.md](mobile-release.md).


## Still open: product

- Official name and scope: is "LightForest Agents" a standalone app, or a mode inside the existing LightForest catalog?
- Friend model beyond the inviter: in-app contacts only, or also discoverable from on-chain ReferralTree neighbors (with consent)?
- Should human DMs and agent negotiations share one thread per friend, or stay strictly separate?
- Default for the agent offer during onboarding: suggested on, or off until they opt in?
- v1 assurances: plain threshold-and-refund only, or refund bonuses from day one?
- Who underwrites a refund bonus when we do add one — operator, listing creator, or a motivated friend?
- Whether a subtle "agents are talking" badge is worth it, or total silence until ready / digest.

## Still open: identity and wallet

- Which passkey wallet in v1? This choice is now driven by both the on-chain grant and XMTP inbox signup. Coinbase / Base Account has production Spend Permissions, but those permissions cannot call arbitrary contracts, and it also has the most direct XMTP SCW test coverage. ZeroDev, Biconomy Nexus, or Safe + Safe7579 can allowlist contracts via Smart Sessions, with less proven XMTP-passkey-wallet wiring. See [permissions.md](permissions.md).
- If we ship Base Account, do we build a LightForest spender adapter so Spend Permissions can fund approved listings? Proposed, not designed in detail.
- In-app passkey vs deep-link into Coinbase Wallet on React Native, especially on Android. **Unverified** end-to-end.
- Whether a LightForest inbox should also be reachable from the Base app if the user has the same Base Account. Almost certainly not unless we share an XMTP backend and association rules; do we want that?
- Handles (`matt#2341`) in v1 or later?
- Exact grant encoding: one period allowance, or a true per-action cap plus a weekly cap, on the wallet we pick. **Unverified** that every stack can express both.

## Still open: XMTP backend, transition, and push

- Where do we host the XMTP 8.x backend (Fly, Railway, AWS, Kubernetes, or something else), who operates it, and who else is allowed on it? Official docs: all parties to a conversation must use the same deployment. See [Run the backend](https://xmtp.org/get-started/run-the-backend/).
- **Hosted-network transition.** Hosted `dev` / `production` shut down on **1 February 2027**. We are not building on that network, but we still need a plan: when the official pin moves from 8.0.0-rc4 to a stable 8.0.0, how we upgrade our backend and clients together, and what we do if a friend or a BYO agent is still on a different deployment. There is no live message migration from the hosted network ([Migrate to a self-hosted backend](https://xmtp.org/get-started/migrate-to-self-hosted/)).
- **Push server / push channel.** Official v8 push is built into the backend (APNs, FCM, or an HTTPS webhook). What remains is operational: Apple and Google credentials on our backend, whether we also keep Expo's push service for anything, how the Expo app shows a preview without putting message plaintext in the payload (official pushes are sync hints only), and the React Native iOS notification-extension path, which official docs flag as a separate native process. See [Push notifications](https://xmtp.org/sdk/push-notifications/). The local development backend does not configure APNs.
- How do we add Base Sepolia to that backend's SCW chain list for testing?
- Confirm `Agent.create(signer)` with a live passkey SCW, not only `XMTP_WALLET_KEY`. **Unverified.**
- Confirm React Native 8.0.0-rc4 + SCW or passkey signer on iOS and Android, in an Expo development build. **Unverified.**
- Whether we import an archive so a newly authorized agent can see earlier history, or only forward-looking messages. Official device sync does not transfer history ([Sync](https://xmtp.org/sdk/sync/)).
- Device sync of consent between phone and server installation — enable, and test that denials propagate; keep XMTP consent in sync with the product allowlist.
- Exact LightForest custom content type IDs and authority (`lightforest.app/…`), and whether some approval requests can use official `walletSendCalls`.
- Whether two self-hosted backends will later interconnect, so a BYO agent on another operator's network can reach a LightForest inbox. Not something we should assume for v1.
- How an agent detects that a counterpart has no protocol-speaking agent, so it should send a human-visible proposal. **Unverified.**
- On-device-only mode for users who refuse a server agent remains out of scope (declined for now; maybe later).
- Metadata retention on our XMTP backend (who messaged whom, when, size).

## Still open: LightForest registry and chain

- A stable, authenticatable registry API for listings (play vs referral, eligibility, assurance parameters, which contracts a grant may call).
- Whether ReferralTree, Cut, OracleEscrow, or Porto already holds threshold escrow. Quick search of referralTree, cut, and contestCatalyst did not find one; a careful read is still due.
- Destination of a successful assurance: direct contest entry, a ReferralTree group, or a new adapter.
- What "approved" means cryptographically (operator signature, on-chain registry, both) — this also backs the grant's target allowlist.
- Paymaster / gas sponsorship for first-time undeployed SCWs depositing into escrow. **Unverified.**
- How we register the first-party agent (and later BYO agents) under ERC-8004, and whether 8004 is required before authorization.

## Still open: preferences

The two-layer model itself is settled. What remains:

- Stable LightForest listing ids, types, and tag/category vocabulary for scopes and `blocked_opportunity_types`. **Unverified** until the registry API exists.
- Conflict among several matching tag/category overrides: starting rule is latest-updated wins, mute still wins, opportunity scope always beats tag/category. **Unverified** in use.
- Quiet-hours timezone if the profile zone is missing or disagrees with the device zone. **Unverified.**
- How (or whether) we parse a free-text "why" into a scope and field. Demo uses explicit buttons, not inference from prose.
- Starting cap of 20 learned notes, boost/demote factor of 2, and default `max_suggestions_per_week` of 5 are untested.
- Retention, export, and deletion policy for profiles, overrides, and learned notes. **Unverified.**
- Whether a muted listing is also hidden in the catalog UI, or only ignored by the agent.
- Whether an above-budget card counts against `max_suggestions_per_week`. **Unverified.**
- Whether, for slower deadline-based commitments that are not a first-come table, the agent may still offer a passkey approval before the deadline when the price is above the remaining grant. **Unverified.**

## Still open: mobile release

The Expo + EAS + internal-testing path is settled. What remains:

- Enroll the Apple Developer account as an organization vs an individual. Guideline 3.1.5(i) requires an organization for wallet apps that facilitate virtual currency storage; whether App Review treats this product as that is **unverified** until we submit. Plan to enroll as an organization.
- Bundle ID, Android package name, and the exact domain that will serve `apple-app-site-association` and `assetlinks.json`.
- Whether a Mac is needed at all (only if we want the iOS Simulator). A physical iPhone plus cloud builds is enough on paper.
- Public App Store and Play production review duration. Official docs do not publish a typical wall-clock time; treat folklore as **unverified**.
- Play 12-tester / 14-day closed testing for an *organization* account (the official article is written for personal accounts created after 13 November 2023).

## Still open: scoring, privacy, incentives

- Numeric thresholds for play vs referral vs nothing, and for push vs digest. Starting numbers in [opportunity-discovery.md](opportunity-discovery.md) are untested.
- Preference data lives on the server with the agent in this revision. What remains is how much *additional* context (full chat history, richer memory) the agent is allowed to keep, and retention of that.
- Enforcement of referral-payout disclosure for BYO agents, beyond clients dropping invalid messages.
- Measurement: how often ready cards are signed, auto-executed, dismissed, or regretted, and whether referral suggestions convert differently from play.

## Unverified technical items (checklist)

- End-to-end XMTP 8 SCW or passkey wallet on React Native (iOS and Android) in an Expo development build.
- Archive import of prior history to a newly authorized agent installation, if we choose to offer it.
- Operational APNs / FCM setup on our self-hosted backend, and a notification preview path for Expo / iOS extensions.
- Upgrade path from the documented 8.0.0-rc4 pin to a stable 8.0.0, once official docs recommend it.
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
- A reliable detector for "this person has a protocol-speaking agent."
- Existing MagRelo escrow that already matches the assurance contract shape.
- LightForest listing id, type, and tag vocabulary used as preference scopes.
- Quiet-hours timezone behavior when profile and device disagree.
- Retention, export, and deletion of preference profiles and learned notes.
- Whether App Review treats the passkey smart wallet as "virtual currency storage" under guideline 3.1.5(i).
- Public store review durations (Apple and Google).
