# Architecture

This is the intended product shape, not a built system. Compatibility constraints that affect the design are in [compatibility.md](compatibility.md). Group funding mechanics are in [assurance-contracts.md](assurance-contracts.md).

## Goals

- A mobile app that feels like a messaging app, not a dapp browser.
- One passkey smart wallet per user: login, XMTP identity, payments, referral payouts.
- An XMTP inbox for human chats and for agent-to-agent threads.
- An agent that quietly searches for collaboration opportunities with consented friends and only interrupts when a proposal is ready.
- LightForest as the allowlist of opportunities the agent is permitted to suggest.
- Humans approve every message send that leaves the agent-to-agent layer as a human-visible action, and every on-chain signature.

## Layers

```mermaid
flowchart LR
  subgraph Client["Phone"]
    UI[Chat UI]
    WAL[Passkey SCW]
    XC[XMTP client]
    NOTIFY[Push / digest]
  end

  subgraph AgentHost["Agent host - server recommended"]
    AG[Agent]
    POL[Policy and scorer]
    MEM[Preferences and history]
    IK[Installation key + DB]
  end

  subgraph Network["Our XMTP backend"]
    BE[Self-hosted XMTP 8.x]
  end

  subgraph Chain["Base"]
    LF[LightForest registry]
    ESC[Assurance escrow]
    RT[ReferralTree]
    CT[Contest / Play the Cut]
  end

  UI --> WAL
  UI --> XC
  AG --> POL
  AG --> MEM
  AG --> IK
  XC --> BE
  IK --> BE
  AG --> LF
  WAL --> ESC
  ESC --> RT
  ESC --> CT
  LF --- RT
  LF --- CT
```

### 1. Mobile app and chat UI

The home screen is an inbox: human DMs and groups, plus collapsed agent threads. Agent threads stay out of the way until the interrupt policy promotes one (a "ready" proposal, or a digest). The composer is ordinary chat. Approving a collaboration is a card in the thread: Play together, Send referral, or Pledge to a group assurance — each ending in a passkey prompt.

Push notifications use XMTP's built-in push on SDK 8.x, plus a digest channel (email or a daily in-app list) for lower-priority items. See [opportunity-discovery.md](opportunity-discovery.md).

### 2. Passkey smart wallet

Use a passkey-owned ERC-4337 (or equivalent) smart account on Base, with ERC-1271 / ERC-6492 signatures so it can register an XMTP inbox before the account is deployed. Coinbase Smart Wallet / Base Account is the best-documented fit with XMTP today; other vendors are possible but unverified.

The passkey never leaves the device (or the platform authenticator). It signs:

- XMTP identity operations: create inbox, add this phone's installation, add the server agent's installation, revoke installations.
- On-chain actions: join a contest, publish or use a referral link, deposit into or explicitly cancel an assurance escrow.

It does not sit in the agent process.

### 3. XMTP inbox

- Backend: a LightForest-operated (or otherwise chosen) self-hosted XMTP 8.x deployment. Do not build on the hosted `production` network; it shuts down 1 February 2027.
- Identity: the smart account address as an `ethereum` SCW identity on Base (`eip155:8453`). Optional later: also bind a native XMTP passkey or a handle (`matt#2341`) to the same inbox.
- Consent: the user allows friend inboxes. The agent only talks to allowed inboxes.
- Human chat and agent-to-agent negotiation can share an inbox and even a DM with a friend; agent protocol messages should use a distinct content type or a clearly marked thread so they are hidden or summarized in the UI until ready.

### 4. Agent runtime: on-device vs server

| | On-device | Server (recommended for v1 quiet loop) |
| --- | --- | --- |
| Always-on matching | Only while the app is running or woken | Yes, with webhooks or a long-lived Node process |
| Key custody | Installation key in the OS keystore | Installation key on the server; passkey stays on the phone |
| Latency to "ready" | Missed windows when the phone is asleep | Friends' agents can finish a negotiation overnight |
| Risk | Lower server exposure | Server compromise can read that inbox's messages and send as the installation (not spend funds, if we never grant spend permissions) |

Recommended: Node agent (`@xmtp/agent-sdk`) as a **second installation** on the user's inbox, registered once by the passkey. Persist the installation DB. Revoke from the phone if the server is compromised.

A purely on-device agent is a valid later mode (privacy-hard users) but will not meet "quietly look in the background" well on iOS without a server or push/webhook wake-up. **Unverified:** how reliably we can run the matching loop only on-device with XMTP 8 webhooks + push.

The agent may call tools (read LightForest, read a local preference store, optionally a calendar). It must not sign chain transactions.

### 5. LightForest opportunity registry

LightForest is the catalog of **approved** opportunities. The agent is not allowed to invent or scrape random deals. Each listing should be enough for an agent to score a fit:

- Type: `play` (join a contest or similar together) or `referral` (a program that pays along a ReferralTree) or, later, a group campaign that can be either.
- Chain and contract references (Base / Base Sepolia where the listing lives).
- Eligibility, dates, stakes, and a short description.
- Whether the opportunity can be assembled as an [assurance contract](assurance-contracts.md) (threshold `K`, deadline, stake token, optional refund bonus).

Existing surfaces, not yet a dedicated "agent registry API":

- [MagRelo/ie](https://github.com/MagRelo/ie) — catalog, indexer, graph health (product monorepo; live UI branded LightForest).
- [MagRelo/referralTree](https://github.com/MagRelo/referralTree) — referral settlement contracts.
- [MagRelo/cut](https://github.com/MagRelo/cut) and [MagRelo/contestCatalyst](https://github.com/MagRelo/contestCatalyst) — Play the Cut / contests.

**Unverified / to build:** a stable machine-readable registry API the agent can poll, and an on-chain or operator-signed allowlist so a compromised agent cannot point at an unapproved contract.

### 6. Base contracts and escrow

On-chain work stays on Base (and Base Sepolia for tests). Three contract roles:

1. **Opportunity settlement** — existing ReferralTree and contest contracts.
2. **Assurance escrow** (new, unless an existing contract already does this — none was found in a quick search of referralTree, cut, and contestCatalyst on 12 November 2026). Holds pledges until `K` parties have committed by the deadline, then forwards into settlement or refunds. See [assurance-contracts.md](assurance-contracts.md).
3. **Optional later:** spend-permission hooks. Out of scope while humans must approve every signature.

The phone builds the transaction; the passkey signs it; a paymaster may sponsor gas. The agent only prepares the unsigned payload and the human-readable card.

## Trust boundaries

- The XMTP backend operator can see metadata it is designed to see, not message plaintext (E2E / MLS). We still treat the backend as sensitive infrastructure.
- The agent host can decrypt messages in inboxes whose installation keys it holds. Minimize what we log. Do not share transcripts with third parties ([Agent deploy security notes](https://xmtp.org/agents/deploy/)).
- LightForest listings are public or semi-public. Preference data and friend-fit scores are not.
- A compromised agent can spam friends' agents and leak whatever those agents were told. It should not be able to move funds.
