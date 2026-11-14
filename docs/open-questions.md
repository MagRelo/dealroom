# Open questions

Decisions already made in this revision are listed first so we do not reopen them casually. The XMTP-native transport lives in [transport.md](transport.md). Compatibility detail lives in [compatibility.md](compatibility.md). Wallet-grant research lives in [permissions.md](permissions.md). Preferences and personality live in [preferences.md](preferences.md). The social nudges those structures rely on live in [social-pressures.md](social-pressures.md). Mobile build and store publishing live in [mobile-release.md](mobile-release.md).

## Settled for this spec

- Default and only transport is **XMTP**, on a backend we operate. See [transport.md](transport.md). An internal WebSocket channel was considered and rejected so we could lean on an existing standard.
- Do not build the inbox on hosted XMTP (sunset **1 February 2027**). Self-host XMTP 8.x from day one. All participants in a conversation must use the same deployment.
- Phone holds the passkey and XMTP installation 1. Agent, if any, is a fully server-side process: a second, passkey-authorized installation of the same inbox, plus a session account that redeems an ERC-7715 spending grant. Phones are not the background runtime. An on-device agent was considered and declined for now.
- Agents are optional. Agentless users handle each cycle in the group chat themselves.
- v1 ships a first-party LightForest agent as the default agent. It talks to its own user over XMTP and posts only a tiny group status (in/out, paid, lineup set). There is no heavy agent-to-agent negotiation in v1; see [agent-protocol.md](agent-protocol.md). A later bring-your-own agent should use the same user-facing messages, the same group status, and the same ERC-7715 grant shape. Spend is bounded by the grant and the available balance, which the user can revoke. ERC-8004 identity can wait until BYO is in scope.
- The agent is trusted to act in the user's interest. One smooth [ERC-7715](permissions.md) grant at agent setup gives a session account permission to act from the user's wallet. There are no per-contract, per-action, or weekly spend caps of our own, and no "ask me every time" spending mode. The real limit is the available balance, funded outside the app (and any single amount the user confirms in the wallet prompt). When that balance covers a cycle fee, and the external service allows the action, the agent can pay or join and the result lands in the digest. Fees above it are shown as "above your budget — top up to stay in." Otherwise the agent reminds and deep-links. Revocable in the app.
- In v1, an [opportunity](opportunity-discovery.md) is mostly a **dynamic recurring subscription** a friend group already shares, usually pointing at an external service. The worked example is a fantasy league: a recurring cycle, a deadline, per-member status, and an agent that nudges, joins or pays if it can, suggests picks, and confirms. Auto-renew vs re-confirm is a per-opportunity preference. [Assurance contracts](assurance-contracts.md) and a [FROST subscription pool](frost-subscription-pool.md) are later extensions.
- Onboarding follows the referral-link path in [onboarding.md](onboarding.md), with progressive permissions and funding deferred until a real opportunity needs it. Default signup registers an XMTP inbox with the phone as installation 1; turning the agent on adds a second installation.
- Each user has a [profile and per-opportunity preferences](preferences.md) that the server agent must respect, including pick style and auto-renew vs re-confirm. Resolution is per-opportunity, then category/tag, then profile, then system defaults. Hard filters run in code (blocked types, mute, weekly cap unless `notify: always`, quiet hours defer pushes but do not stop cycle work, budget-gated eligibility is the available balance and shows above-budget cycles as "top up to stay in" rather than hiding them). Soft style and pick suggestions go in the prompt. Feedback is thumbs up/down plus a "why," with "less of this" and "mute this opportunity" writing overrides. Demo scope is one JSON column, one overrides table, a prompt template, the hard filters, and a feedback button. Because the agent is on the server, the profile lives there too; raw preferences are not shared with other agents and are not posted to the group.
- The phone app is Expo on React Native (TypeScript, Expo Router). Demo distribution is TestFlight internal testers plus Play internal testing, not a public store listing. See [mobile-release.md](mobile-release.md).


## Still open: product

- Official name and scope: is "LightForest Agents" a standalone app, or a mode inside the existing LightForest catalog?
- Friend model beyond the inviter: in-app contacts only, or also discoverable from on-chain ReferralTree neighbors (with consent)?
- Should the agent-to-user thread and the friend group chat stay strictly separate? Starting stance: yes — a DM (or "your agent" thread) plus status in the group.
- Default for the agent offer during onboarding: suggested on, or off until they opt in?
- Default renewal for a new opportunity: `auto` or `reconfirm`? Starting stance in preferences is `auto`.
- How a group creates or joins a recurring opportunity in v1: a simple form (name, URL, cadence, deadline, fee), or something more?
- Which external fantasy (or other) services, if any, have a documented API the agent can use to join, pay, or set a lineup? Until one is verified, the agent only reminds and deep-links. See [opportunity-discovery.md](opportunity-discovery.md#acting-on-an-external-service).
- Whether later assurances are plain threshold-and-refund only, or refund bonuses from the start, and who underwrites a bonus.

## Still open: identity and wallet

- Which passkey wallet in v1? The recommended grant is ERC-7715, whose clearly documented implementation today is MetaMask Smart Accounts (v13.23.0 or later, token-allowance types). Coinbase / Base Account has the most direct XMTP SCW test coverage, plus production Sub Accounts and Spend Permissions, but we did not find official ERC-7715 support there. ZeroDev, Biconomy Nexus, or Safe + Safe7579 can enforce a session key (the usual 7715 backing), with less proven XMTP-passkey-wallet wiring. See [permissions.md](permissions.md).
- End-to-end ERC-7715 (`wallet_requestExecutionPermissions` / `wallet_revokeExecutionPermission`) in our Expo app, on the wallet we ship. **Unverified.**
- In-app passkey vs deep-link into Coinbase Wallet or MetaMask on React Native, especially on Android. **Unverified** end-to-end.
- Whether a LightForest inbox should also be reachable from the Base app if the user has the same Base Account. Almost certainly not unless we share an XMTP backend and association rules; do we want that?
- Handles (`matt#2341`) in v1 or later?
- If v1 uses a dedicated funded side account instead of a parent-account 7715 grant, the exact sweep of leftover funds on revoke. **Unverified.**

## Still open: XMTP backend, transition, and push

- Where do we host the XMTP 8.x backend (Fly, Railway, AWS, Kubernetes, or something else), who operates it, and who else is allowed on it? Official docs: all parties to a conversation must use the same deployment. See [Run the backend](https://xmtp.org/get-started/run-the-backend/).
- **Hosted-network transition.** Hosted `dev` / `production` shut down on **1 February 2027**. We are not building on that network, but we still need a plan: when the official pin moves from 8.0.0-rc4 to a stable 8.0.0, how we upgrade our backend and clients together, and what we do if a friend or a BYO agent is still on a different deployment. There is no live message migration from the hosted network ([Migrate to a self-hosted backend](https://xmtp.org/get-started/migrate-to-self-hosted/)).
- **Push server / push channel.** Official v8 push is built into the backend (APNs, FCM, or an HTTPS webhook). What remains is operational: Apple and Google credentials on our backend, whether we also keep Expo's push service for anything, how the Expo app shows a preview without putting message plaintext in the payload (official pushes are sync hints only), and the React Native iOS notification-extension path, which official docs flag as a separate native process. See [Push notifications](https://xmtp.org/sdk/push-notifications/). The local development backend does not configure APNs.
- How do we add Base Sepolia to that backend's SCW chain list for testing?
- Confirm `Agent.create(signer)` with a live passkey SCW, not only `XMTP_WALLET_KEY`. **Unverified.**
- Confirm React Native 8.0.0-rc4 + SCW or passkey signer on iOS and Android, in an Expo development build. **Unverified.**
- Whether we import an archive so a newly authorized agent can see earlier history, or only forward-looking messages. Official device sync does not transfer history ([Sync](https://xmtp.org/sdk/sync/)).
- Device sync of consent between phone and server installation — enable, and test that denials propagate; keep XMTP consent in sync with the product allowlist.
- Exact LightForest custom content type IDs and authority (`lightforest.app/…`) for cycle nudges, pick suggestions, and member status, and whether some approval requests can use official `walletSendCalls`.
- Whether two self-hosted backends will later interconnect, so a BYO agent on another operator's network can reach a LightForest inbox. Not something we should assume for v1.
- On-device-only mode for users who refuse a server agent remains out of scope (declined for now; maybe later).
- Metadata retention on our XMTP backend (who messaged whom, when, size).

## Still open: opportunities and external services

- The exact opportunity record and cycle-status schema (ids, fee fields, how a season contains weekly deadlines). Starting sketch is in [opportunity-discovery.md](opportunity-discovery.md); **unverified** in use.
- Whether we can read a member's already-completed action from the external site (already paid, lineup already set) so the agent does not nag. **Unverified** per service.
- How `member_status` is presented in the group: one edited card, or a new line each update. **Unverified.**
- A later catalog of approved LightForest listings (play vs referral, assurance parameters) can sit beside group-created subscriptions; it is not required for the v1 cycle loop.
- Whether ReferralTree, Cut, OracleEscrow, or Porto already holds threshold escrow, if we later add assurance. Quick search of referralTree, cut, and contestCatalyst did not find one; a careful read is still due.
- Paymaster / gas sponsorship for first-time undeployed SCWs, if a cycle fee is paid on Base. **Unverified.**
- How we register the first-party agent (and later BYO agents) under ERC-8004, and whether 8004 is required before authorization. Later than the v1 loop.

## Still open: preferences

The two-layer model itself is settled. What remains:

- Stable opportunity ids, types, and tag/category vocabulary for scopes and `blocked_opportunity_types`. **Unverified** until group subscription records are stable.
- Conflict among several matching tag/category overrides: starting rule is latest-updated wins, mute still wins, opportunity scope always beats tag/category. **Unverified** in use.
- Quiet-hours timezone if the profile zone is missing or disagrees with the device zone. **Unverified.**
- How (or whether) we parse a free-text "why" into a scope and field. Demo uses explicit buttons, not inference from prose.
- Starting cap of 20 learned notes, boost/demote factor of 2, and default `max_suggestions_per_week` of 5 are untested.
- Retention, export, and deletion policy for profiles, overrides, and learned notes. **Unverified.**
- Whether a muted opportunity is also hidden in the UI, or only ignored by the agent.
- Whether an above-budget card counts against `max_suggestions_per_week`. **Unverified.**
- Whether an above-budget cycle should wait for a top-up until the deadline, or drop out of the actionable set as soon as the balance is short. Starting stance: it is not actionable (except a remind-and-deep-link) until the account is topped up.
- Starting values and vocabulary for `pick_style` (`safe` / `balanced` / `upside`) are untested in a real league.

## Still open: mobile release

The Expo + EAS + internal-testing path is settled. What remains:

- Enroll the Apple Developer account as an organization vs an individual. Guideline 3.1.5(i) requires an organization for wallet apps that facilitate virtual currency storage; whether App Review treats this product as that is **unverified** until we submit. Plan to enroll as an organization.
- Bundle ID, Android package name, and the exact domain that will serve `apple-app-site-association` and `assetlinks.json`.
- Whether a Mac is needed at all (only if we want the iOS Simulator). A physical iPhone plus cloud builds is enough on paper.
- Public App Store and Play production review duration. Official docs do not publish a typical wall-clock time; treat folklore as **unverified**.
- Play 12-tester / 14-day closed testing for an *organization* account (the official article is written for personal accounts created after 13 November 2023).

## Still open: scoring, privacy, incentives

- When a deadline nudge should push vs go to the digest. Starting interrupt rules in [opportunity-discovery.md](opportunity-discovery.md) are untested.
- Preference data lives on the server with the agent in this revision. What remains is how much *additional* context (full chat history, richer memory, past lineups) the agent is allowed to keep, and retention of that.
- Measurement: how often nudges are acted on, dismissed, or regretted, and whether suggested picks are accepted or rewritten.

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
- ERC-7715 (`wallet_requestExecutionPermissions`) end to end in our Expo app, including revoke, on the wallet we ship.
- Official ERC-7715 support on Base Account (not found in the Coinbase docs we opened on 14 November 2026).
- MetaMask (or other) ERC-7715 permission types beyond native / ERC-20 token allowances — needed if the agent must call an escrow or listing contract as the user, not only transfer tokens.
- Using MetaMask Smart Accounts as the embedded passkey wallet in this phone app.
- Passkey + session key end-to-end on ZeroDev, Nexus, or Safe in React Native, if the v1 wallet is one of those and we fall back to a session module without a 7715 RPC.
- Which external services, if any, expose a documented join / pay / lineup API the v1 agent can call. Until verified, remind-and-deep-link only.
- Existing MagRelo escrow that already matches the assurance contract shape, if we later add that path.
- Opportunity id, type, and tag vocabulary used as preference scopes.
- Quiet-hours timezone behavior when profile and device disagree.
- Retention, export, and deletion of preference profiles and learned notes.
- Whether App Review treats the passkey smart wallet as "virtual currency storage" under guideline 3.1.5(i).
- Public store review durations (Apple and Google).
