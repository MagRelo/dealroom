# LightForest Agents

Spec for a mobile messenger where each person has a passkey smart wallet and an XMTP inbox. A first-party agent, if turned on, quietly looks for ways to collaborate with friends and acts within a small, revocable spending grant — or asks the human when it cannot.

This repository is documentation only. Compatibility and permission research is current as of 12 November 2026. Do not treat this as an implementation.

**This repo is private.** Do not change visibility without an explicit request from the owner.

## Product in one paragraph

The app looks like a messenger. Conversations are XMTP threads, relayed by a self-hosted XMTP 8.x network (the old hosted `dev` / `production` networks shut down on 1 February 2027). Your passkey wallet lives on the phone: it is the identity root, and it signs inbox setup, agent authorization, and anything outside a grant. Not every user needs an agent. Agentless users just have an inbox and answer proposals as ordinary messages. Users who turn the agent on get a first-party LightForest agent running on a server, as a second installation of the same inbox. That agent holds only its XMTP installation key and a scoped session key — never the passkey. It negotiates with friends' agents about approved LightForest opportunities (play together, or a referral). When both sides agree, in-scope actions can execute under the grant and show up in a digest; out-of-scope amounts, new contracts, or new counterparties, and any request for human feedback, arrive as a push for a passkey signature or a reply. Group collabs can settle as [assurance contracts](docs/assurance-contracts.md): escrow on Base activates only if enough people commit, otherwise refunds.

## Quick architecture

```mermaid
flowchart TB
  XMTP[Self-hosted XMTP 8.x network]

  subgraph Phone["Phone app — installation 1"]
    UI[Chat, approvals, digest]
    PK[Passkey smart wallet — identity root]
    UI --- PK
  end

  subgraph Node["Node agent — installation 2, optional"]
    AG[First-party LightForest agent]
    IK[XMTP installation key]
    SK[Scoped session key]
    AG --- IK
    AG --- SK
  end

  FA[Friend's agent or friend inbox]
  LF[LightForest opportunity registry]
  ESC[Assurance escrow on Base]
  CH[ReferralTree, contests]

  PK -->|authorizes once: install agent + grant| SK
  Phone <--> XMTP
  Node <--> XMTP
  AG <-->|consent-gated protocol| FA
  AG -->|reads approved listings| LF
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
| [docs/compatibility.md](docs/compatibility.md) | XMTP + passkey / smart-wallet / installation-key findings, with sources |
| [docs/architecture.md](docs/architecture.md) | Phone vs node, optional agent, first-party default, BYO later, LightForest, Base |
| [docs/onboarding.md](docs/onboarding.md) | Referral-link signup, progressive permissions, first proposal in chat |
| [docs/permissions.md](docs/permissions.md) | Session-key grant, in-scope vs push, wallet support research |
| [docs/agent-protocol.md](docs/agent-protocol.md) | Agent-to-agent schema, agentless fallback, consent, disclosure |
| [docs/opportunity-discovery.md](docs/opportunity-discovery.md) | Quiet loop, play vs referral, ready vs auto-execute vs digest |
| [docs/assurance-contracts.md](docs/assurance-contracts.md) | Threshold commitments, refunds, escrow, how grants apply |
| [docs/open-questions.md](docs/open-questions.md) | Decisions still open, including unverified items |

## Prior art / inspiration

[Chorus](https://synthesis.mandate.md/projects/chorus-020a) is a Synthesis hackathon project (1st place, Agents That Cooperate track) by **0x471_agentalpha's team**. The code lives at [trionlabs/chorus](https://github.com/trionlabs/chorus) (listed contributor: [0x471](https://github.com/0x471)). [Yaman Can](https://yamancan.com/work/chorus) has a public write-up and lists a product / protocol design role.

Chorus has agents run the entire [FROST](https://www.rfc-editor.org/rfc/rfc9591.html) threshold-signing protocol (DKG, evaluation, signing ceremonies, on-chain execution) over encrypted XMTP. After a human signs an ERC-7710 delegation, no agent holds the full key, and the committee can only act inside that delegation. That idea — agents co-signing within a human grant, over XMTP — is prior art for group pledges and shared accounts in this spec. See [docs/architecture.md](docs/architecture.md#prior-art--inspiration) and [FROST vs mutual assurance contracts](docs/assurance-contracts.md#frost-vs-mutual-assurance-contracts).

## Related work in this GitHub account

- [MagRelo/ie](https://github.com/MagRelo/ie) — product monorepo for the LightForest / ReferralTree catalog and graph health service.
- [MagRelo/referralTree](https://github.com/MagRelo/referralTree) — Solidity contracts for tree-based referral settlement.
- [MagRelo/contestCatalyst](https://github.com/MagRelo/contestCatalyst) and [MagRelo/cut](https://github.com/MagRelo/cut) — Play the Cut / contest mechanics.

A search of `ie` and `ie-landscape` on 12 November 2026 did not find the string "LightForest" in those repos; the live catalog UI has been branded LightForest ("Onchain system of record plus an opinionated graph health service"). This spec uses LightForest as the name of the approved-opportunity registry the agents read.
