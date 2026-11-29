# LightForest Agents

Spec for a mobile messenger where each person has a passkey smart wallet and a chat inbox. A first-party agent, if turned on, is trusted to act in that person's interest among friends. A one-time ERC-7715 grant gives it access to the wallet account; the available balance is the limit, and access is revocable at any time.

This repository is documentation only. Compatibility and permission research began 12 November 2026. Preferences, mobile release, and the social-nudge framing are dated 13–14 November 2026. The transport decision — XMTP native, self-hosted 8.x, hosted network shut down 1 February 2027 — was rechecked against official XMTP docs on 14 November 2026. The spending-grant model (a trusted agent, a one-time ERC-7715 grant, as few restrictions as possible) was refocused on 14 November 2026. Opportunities were reframed the same day as dynamic recurring subscriptions, with the agent-to-agent protocol slimmed down. Do not treat this as an implementation.

**This repo is private.** Do not change visibility without an explicit request from the owner.

**Spitshake** is the primary agent-to-agent communication protocol. See [docs/spitshake.md](docs/spitshake.md). A reference implementation of ticket hashing and Kernel signature wrapping is in [reference/ticket.ts](reference/ticket.ts).

## Product in one paragraph

The app looks like a messenger. Conversations travel on **[XMTP](docs/transport.md)**, an existing encrypted messaging standard we run on a backend we operate. Your passkey wallet lives on the phone: it is the identity root for the XMTP inbox, on-chain actions, and agent authorization. Not every user needs an agent. Agentless users just have a chat inbox and handle things in the group themselves. Users who turn the agent on authorize a first-party LightForest agent as a **second installation** of the same XMTP inbox — explicitly, and revocably, with their passkey — and grant it a one-time [ERC-7715](docs/permissions.md) spending permission for a session account it holds, never the passkey. We trust it to act in the user's interest; the real limit is the available balance under that grant. In v1, an [opportunity](docs/opportunity-discovery.md) is mostly a **dynamic recurring subscription** a friend group already shares — for example a fantasy league on an external service. Each cycle has a deadline. The agent nudges its own user, joins or pays if the grant covers it and the service allows it, [suggests picks](docs/preferences.md) from their style, and confirms. The group chat sees who is in, paid, and set. If a fee is above the available balance, the cycle is still shown, labeled "above your budget — top up to stay in." When the agent cannot act on the external site, it reminds and deep-links; it does not pretend it acted. Heavier agent-to-agent negotiation, [assurance contracts](docs/assurance-contracts.md), and a [FROST subscription pool](docs/frost-subscription-pool.md) are later extensions, not the v1 loop.

Hosted XMTP `dev` / `production` shut down on 1 February 2027, so this app uses a self-hosted XMTP 8.x backend from day one. Compatibility notes are in [docs/compatibility.md](docs/compatibility.md).

## Quick architecture

```mermaid
flowchart TB
  T[XMTP — self-hosted backend]

  subgraph Phone["Phone app"]
    UI[Chat, approvals, digest]
    PK[Passkey smart wallet — identity root]
    INST1[XMTP installation 1]
    UI --- PK
    UI --- INST1
  end

  subgraph Node["Node agent — optional"]
    AG[First-party LightForest agent]
    INST2[XMTP installation 2]
    SK[Session account — ERC-7715]
    AG --- INST2
    AG --- SK
  end

  BE[LightForest XMTP backend]
  GRP[Friend group chat]
  OPP[Recurring opportunity: deadline, external service]
  PREF[User and opportunity preferences]
  EXT[External service, e.g. fantasy league]

  PK -->|authorizes once: agent installation + account access| INST2
  PK -->|authorizes once: account access| SK
  Phone <--> T
  Node <--> T
  T --- BE
  AG -->|nudges, pick suggestions, digest| UI
  AG -->|profile, pick style, renew| PREF
  AG -->|reads the group's cycles| OPP
  AG -->|posts this member's status| GRP
  Phone <--> GRP
  GRP --- T
  AG -->|pay or join only if the service allows it, under the grant| EXT
  AG -->|otherwise: remind and deep-link| UI
  OPP --- EXT
```

## Docs

| Doc | What it covers |
| --- | --- |
| [docs/transport.md](docs/transport.md) | XMTP-native transport, content types, groups, installations, push, self-hosted backend |
| [docs/compatibility.md](docs/compatibility.md) | XMTP compatibility: passkey / smart-wallet / installation-key research, with sources |
| [docs/architecture.md](docs/architecture.md) | Phone vs node, optional agent, first-party default, BYO later, LightForest, Base |
| [docs/onboarding.md](docs/onboarding.md) | Referral-link signup, XMTP inbox, progressive permissions, land in the group |
| [docs/permissions.md](docs/permissions.md) | One-time ERC-7715 grant, revocation, wallet-standard research |
| [docs/spitshake.md](docs/spitshake.md) | Spitshake: the primary agent-to-agent communication protocol (tickets, signatures, settlement) |
| [docs/agent-protocol.md](docs/agent-protocol.md) | Agent ↔ its user over XMTP, plus a tiny group status surface |
| [docs/opportunity-discovery.md](docs/opportunity-discovery.md) | Dynamic recurring subscriptions, the cycle loop, fantasy-league example, external-service limits |
| [docs/preferences.md](docs/preferences.md) | User personality and preferences, pick style, auto-renew, budget-gated eligibility, feedback |
| [docs/assurance-contracts.md](docs/assurance-contracts.md) | Threshold commitments, refunds, escrow |
| [docs/frost-subscription-pool.md](docs/frost-subscription-pool.md) | FROST extension: equal subscriptions, quorum booking, excludable vs non-excludable kinds |
| [docs/social-pressures.md](docs/social-pressures.md) | Social nudges in a friend group: tipping toward action, a safer yes, and what can go sideways |
| [docs/mobile-release.md](docs/mobile-release.md) | Expo / React Native development, EAS builds, TestFlight and Play publishing |
| [docs/open-questions.md](docs/open-questions.md) | Decisions still open, including unverified items |

## Prior art / inspiration

[Chorus](https://synthesis.mandate.md/projects/chorus-020a) is a Synthesis hackathon project (1st place, Agents That Cooperate track) by **0x471_agentalpha's team**. The code lives at [trionlabs/chorus](https://github.com/trionlabs/chorus) (listed contributor: [0x471](https://github.com/0x471)). [Yaman Can](https://yamancan.com/work/chorus) has a public write-up and lists a product / protocol design role.

Chorus has agents run the entire [FROST](https://www.rfc-editor.org/rfc/rfc9591.html) threshold-signing protocol (DKG, evaluation, signing ceremonies, on-chain execution) over encrypted XMTP. After a human signs an ERC-7710 delegation, no agent holds the full key, and the committee can only act inside that delegation. That idea — agents co-signing within a human grant, over a consent-gated message transport — is prior art for group pledges and shared accounts in this spec. Chorus itself used XMTP; if we adopted a similar ceremony it would run on XMTP here too. See [docs/architecture.md](docs/architecture.md#prior-art--inspiration), [FROST vs mutual assurance contracts](docs/assurance-contracts.md#frost-vs-mutual-assurance-contracts), and the [subscription-pool extension](docs/frost-subscription-pool.md) (equal dues, a FROST quorum books from the pot; excludable vs non-excludable kinds).

## Related work in this GitHub account

- [MagRelo/ie](https://github.com/MagRelo/ie) — product monorepo for the LightForest / ReferralTree catalog and graph health service.
- [MagRelo/referralTree](https://github.com/MagRelo/referralTree) — Solidity contracts for tree-based referral settlement.
- [MagRelo/contestCatalyst](https://github.com/MagRelo/contestCatalyst) and [MagRelo/cut](https://github.com/MagRelo/cut) — Play the Cut / contest mechanics.

A search of `ie` and `ie-landscape` on 12 November 2026 did not find the string "LightForest" in those repos; the live catalog UI has been branded LightForest ("Onchain system of record plus an opinionated graph health service"). This spec uses LightForest as the name of the approved-opportunity registry the agents read.
