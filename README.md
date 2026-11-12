# LightForest Agents

Spec for a mobile app where each person has a passkey smart wallet and an XMTP inbox, and their agent quietly looks for ways to collaborate with friends — then surfaces a concrete proposal only when it is ready to tap-approve.

This repository is documentation only. Compatibility research is current as of 12 November 2026. Do not treat this as an implementation.

**This repo is private.** Do not change visibility without an explicit request from the owner.

## Product in one paragraph

The app looks like a messenger. Conversations are XMTP threads. Your passkey wallet is the account that signs into chat, pays, and receives referral payouts. Your agent talks to friends' agents in the background, but only about opportunities that are already approved in LightForest (contests you can play together, or referral programs). When both sides' agents agree something fits — or, for a group, when a conditional commitment is assembled — the app surfaces a ready proposal. You tap to send or sign. Nothing on-chain happens without that tap. Group collabs can settle as [assurance contracts](docs/assurance-contracts.md): funds sit in escrow on Base and activate only if enough people commit by a deadline; otherwise they are refunded.

## Quick architecture

```mermaid
flowchart TB
  subgraph Phone["Mobile app"]
    UI[Chat UI]
    PK[Passkey smart wallet]
    IN[XMTP inbox client]
    POL[Interrupt policy]
    UI --- PK
    UI --- IN
    UI --- POL
  end

  subgraph Server["Agent runtime - recommended"]
    AG[Your agent]
    MEM[Memory and preferences]
    INST[XMTP installation key]
    AG --- MEM
    AG --- INST
  end

  FA[Friend's agent]
  LF[LightForest opportunity registry]
  ESC[Assurance escrow on Base]
  CH[Base contracts: ReferralTree, contests]

  PK -->|registers installation once| INST
  IN <-->|same inbox, consent-gated| INST
  AG <-->|XMTP DM or group| FA
  AG -->|reads approved opportunities| LF
  AG -->|surfaces ready proposal| UI
  POL -->|push, digest, or stay quiet| UI
  PK -->|tap-sign: join, refer, or pledge| ESC
  ESC -->|threshold met: activate| CH
  ESC -->|threshold missed: refund| PK
  LF --- CH
```

## Docs

| Doc | What it covers |
| --- | --- |
| [docs/compatibility.md](docs/compatibility.md) | XMTP + passkey / smart-wallet / agent-key findings, with sources |
| [docs/architecture.md](docs/architecture.md) | App, wallet, inbox, agent runtime, LightForest, Base contracts |
| [docs/agent-protocol.md](docs/agent-protocol.md) | Agent-to-agent message schema, consent, rate limits, privacy |
| [docs/opportunity-discovery.md](docs/opportunity-discovery.md) | Quiet background loop, scoring, play vs referral, ready criteria |
| [docs/assurance-contracts.md](docs/assurance-contracts.md) | Threshold commitments, refunds, dominant assurance, escrow |
| [docs/open-questions.md](docs/open-questions.md) | Decisions still open, including unverified items |

## Compatibility in brief

XMTP's current V3/MLS SDKs (documented line: `8.0.0-rc4`, last updated mid-to-late October 2026) officially support four signer kinds: a local key pair, an EOA, an ERC-1271 smart contract wallet, and a native P-256 passkey identity. For this product, the passkey **wallet** path is the SCW signer (Ethereum address, verified with ERC-6492, including undeployed Coinbase Smart Wallet in libxmtp tests). A native XMTP passkey identity is a messaging key, not an Ethereum account, so it cannot by itself sign play or referral transactions.

A server-side agent can be a second **installation** on the user's inbox. After the passkey signs that registration, the agent holds only the installation key and talks without the passkey being present. That is the XMTP model; it is not ERC-7715. Humans still tap-approve every on-chain action. See [docs/compatibility.md](docs/compatibility.md) for chains, limits, and what remains unverified.

Hosted XMTP `dev` / `production` shut down on 1 February 2027. New work should target a self-hosted XMTP backend. Everyone in a conversation must use the same backend.

## Related work in this GitHub account

- [MagRelo/ie](https://github.com/MagRelo/ie) — product monorepo for the LightForest / ReferralTree catalog and graph health service.
- [MagRelo/referralTree](https://github.com/MagRelo/referralTree) — Solidity contracts for tree-based referral settlement.
- [MagRelo/contestCatalyst](https://github.com/MagRelo/contestCatalyst) and [MagRelo/cut](https://github.com/MagRelo/cut) — Play the Cut / contest mechanics.

A search of `ie` and `ie-landscape` on 12 November 2026 did not find the string "LightForest" in those repos; the live catalog UI has been branded LightForest ("Onchain system of record plus an opinionated graph health service"). This spec uses LightForest as the name of the approved-opportunity registry the agents read.
