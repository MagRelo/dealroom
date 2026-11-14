# LightForest Agents

Spec for a mobile messenger where each person has a passkey smart wallet and a chat inbox. A first-party agent, if turned on, quietly looks for ways to collaborate with friends and acts within a small, revocable spending grant — or asks the human when it cannot.

This repository is documentation only. Compatibility and permission research is current as of 12 November 2026. The transport decision (internal channel by default, XMTP as an optional plug-in), the preferences design, and the mobile release notes are dated 13 November 2026. Do not treat this as an implementation.

**This repo is private.** Do not change visibility without an explicit request from the owner.

## Product in one paragraph

The app looks like a messenger. Conversations travel on an **internal channel**: our backend, WebSockets for live chat, push notifications, and end-to-end encryption with per-device keys. Your passkey wallet lives on the phone: it is the identity root for on-chain actions, agent authorization, and anything outside a grant. Messaging does not require a wallet-bound inbox. Not every user needs an agent. Agentless users just have a chat inbox and answer proposals as ordinary messages. Users who turn the agent on get a first-party LightForest agent running on a server, as another device on the same channel. That agent holds only its device key and a scoped session key — never the passkey. It reads a [user profile and per-opportunity preferences](docs/preferences.md) before it surfaces or auto-acts. It negotiates with friends' agents about approved LightForest opportunities (play together, or a referral). When both sides agree, in-scope actions can execute under the grant and show up in a digest; out-of-scope amounts, new contracts, or new counterparties, and any request for human feedback, arrive as a push for a passkey signature or a reply. Group collabs can settle as [assurance contracts](docs/assurance-contracts.md): escrow on Base activates only if enough people commit, otherwise refunds.

XMTP is not the default transport. It is an optional plug-in behind the same [Transport interface](docs/transport.md), enabled later for bring-your-own-agent, cross-app messaging and portability, or provable no-server-read encryption. Hosted XMTP `dev` / `production` shut down on 1 February 2027, so that plug-in would run on a self-hosted XMTP 8.x network — only if we turn it on. Findings for the plug-in are in [docs/compatibility.md](docs/compatibility.md).

## Quick architecture

```mermaid
flowchart TB
  T[Transport — default: internal channel]

  subgraph Phone["Phone app"]
    UI[Chat, approvals, digest]
    PK[Passkey smart wallet — identity root]
    DK1[Phone device key]
    UI --- PK
    UI --- DK1
  end

  subgraph Node["Node agent — optional"]
    AG[First-party LightForest agent]
    DK2[Agent device key]
    SK[Scoped session key]
    AG --- DK2
    AG --- SK
  end

  BE[Our backend — WebSockets, push, store]
  FA[Friend's agent or friend chat]
  LF[LightForest opportunity registry]
  PREF[User and opportunity preferences]
  ESC[Assurance escrow on Base]
  CH[ReferralTree, contests]
  XMTP[Optional: XMTP plug-in]

  PK -->|authorizes once: start agent + grant| SK
  Phone <--> T
  Node <--> T
  T --- BE
  T -.->|later, if enabled| XMTP
  AG <-->|consent-gated protocol| FA
  AG -->|reads approved listings| LF
  AG -->|profile + overrides| PREF
  AG -->|in-scope: sign with session key| ESC
  AG -->|out-of-scope or needs feedback: push| UI
  PK -->|out-of-scope signature| ESC
  ESC -->|threshold met: activate| CH
  ESC -->|threshold missed: refund| PK
  LF --- CH
```

## Docs

| Doc | What it covers |
| --- | --- |
| [docs/transport.md](docs/transport.md) | Internal channel as default, XMTP as a plug-in, envelope, Transport interface |
| [docs/compatibility.md](docs/compatibility.md) | XMTP plug-in findings: passkey / smart-wallet / installation-key research, with sources |
| [docs/architecture.md](docs/architecture.md) | Phone vs node, optional agent, first-party default, BYO later, LightForest, Base |
| [docs/onboarding.md](docs/onboarding.md) | Referral-link signup, progressive permissions, first proposal in chat; XMTP registration is a later plug-in step |
| [docs/permissions.md](docs/permissions.md) | Session-key grant, in-scope vs push, wallet support research |
| [docs/agent-protocol.md](docs/agent-protocol.md) | Agent-to-agent schema, agentless fallback, consent, disclosure |
| [docs/opportunity-discovery.md](docs/opportunity-discovery.md) | Quiet loop, play vs referral, ready vs auto-execute vs digest |
| [docs/preferences.md](docs/preferences.md) | User personality and preferences, per-opportunity overrides, budget-gated eligibility, hard filters, feedback |
| [docs/assurance-contracts.md](docs/assurance-contracts.md) | Threshold commitments, refunds, escrow, how grants apply |
| [docs/frost-subscription-pool.md](docs/frost-subscription-pool.md) | FROST extension: equal subscriptions, quorum booking, excludable vs non-excludable kinds |
| [docs/social-pressures.md](docs/social-pressures.md) | Social nudges in a friend group: tipping toward action, a safer yes, and what can go sideways |
| [docs/mobile-release.md](docs/mobile-release.md) | Expo / React Native development, EAS builds, TestFlight and Play publishing |
| [docs/open-questions.md](docs/open-questions.md) | Decisions still open, including unverified items |

## Prior art / inspiration

[Chorus](https://synthesis.mandate.md/projects/chorus-020a) is a Synthesis hackathon project (1st place, Agents That Cooperate track) by **0x471_agentalpha's team**. The code lives at [trionlabs/chorus](https://github.com/trionlabs/chorus) (listed contributor: [0x471](https://github.com/0x471)). [Yaman Can](https://yamancan.com/work/chorus) has a public write-up and lists a product / protocol design role.

Chorus has agents run the entire [FROST](https://www.rfc-editor.org/rfc/rfc9591.html) threshold-signing protocol (DKG, evaluation, signing ceremonies, on-chain execution) over encrypted XMTP. After a human signs an ERC-7710 delegation, no agent holds the full key, and the committee can only act inside that delegation. That idea — agents co-signing within a human grant, over a consent-gated message transport — is prior art for group pledges and shared accounts in this spec. Chorus itself used XMTP; if we adopted a similar ceremony it would run on the active transport here (the internal channel in v1, or the XMTP plug-in if that is on). See [docs/architecture.md](docs/architecture.md#prior-art--inspiration), [FROST vs mutual assurance contracts](docs/assurance-contracts.md#frost-vs-mutual-assurance-contracts), and the [subscription-pool extension](docs/frost-subscription-pool.md) (equal dues, a FROST quorum books from the pot; excludable vs non-excludable kinds).

## Related work in this GitHub account

- [MagRelo/ie](https://github.com/MagRelo/ie) — product monorepo for the LightForest / ReferralTree catalog and graph health service.
- [MagRelo/referralTree](https://github.com/MagRelo/referralTree) — Solidity contracts for tree-based referral settlement.
- [MagRelo/contestCatalyst](https://github.com/MagRelo/contestCatalyst) and [MagRelo/cut](https://github.com/MagRelo/cut) — Play the Cut / contest mechanics.

A search of `ie` and `ie-landscape` on 12 November 2026 did not find the string "LightForest" in those repos; the live catalog UI has been branded LightForest ("Onchain system of record plus an opinionated graph health service"). This spec uses LightForest as the name of the approved-opportunity registry the agents read.
