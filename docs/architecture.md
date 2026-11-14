# Architecture

This is the intended product shape, not a built system. The XMTP-native transport is in [transport.md](transport.md). Compatibility notes are in [compatibility.md](compatibility.md). Spending grants are in [permissions.md](permissions.md). Signup is in [onboarding.md](onboarding.md). Personality and preferences are in [preferences.md](preferences.md).

## Goals

- A mobile app that feels like a messaging app.
- One passkey smart wallet per user, held only on the phone: identity root for the XMTP inbox, on-chain actions, and agent authorization.
- Chat, the agent's messages to its own user, and a small group status travel on **XMTP**, on a backend we operate. Encryption is MLS. The agent is a second installation of the user's inbox, authorized with the passkey and revocable. See [transport.md](transport.md). There is no heavy agent-to-agent negotiation in v1; see [agent-protocol.md](agent-protocol.md).
- Agents are optional. Agentless users have a chat inbox and handle each cycle in the group themselves.
- A first-party LightForest agent is the default for people who turn an agent on. It runs fully on a server (phones cannot reliably run background agents). An on-device agent was considered and declined for now. The protocol stays open so a bring-your-own agent can join later, on the same LightForest XMTP backend.
- In v1, an [opportunity](opportunity-discovery.md) is mostly a dynamic recurring subscription a friend group already shares (for example a fantasy league on an external service). The first-party agent helps its own user through each cycle — nudge, join or pay, suggest picks, confirm — in ways that respect the user's [profile and per-opportunity preferences](preferences.md).
- When the available balance under the ERC-7715 grant covers a cycle fee, and the external service actually allows the agent to act, the agent can pay or join and the result is recorded in a digest. We trust the agent; that balance is the limit. If the agent cannot act on the service, it reminds and deep-links. Requests for human feedback arrive as a push.
- Group coordination in v1 is a tiny status in the group chat (who is in, paid, and set). [Assurance contracts](assurance-contracts.md) and a [FROST subscription pool](frost-subscription-pool.md) remain later extensions.
- Spend is bounded by the ERC-7715 grant and the available balance, which the user can revoke. An agent posts only its own user's group status, and must not claim it acted on an external service unless it did.

## Phone, agent, and the transport

```mermaid
flowchart LR
  subgraph Phone["Phone app"]
    UI[Chat UI]
    PK[Passkey — identity root]
    INST1[XMTP installation 1]
  end

  subgraph Node["Node app — if agent is on"]
    AG[LightForest agent]
    INST2[XMTP installation 2]
    SK[Session account — ERC-7715]
  end

  T[XMTP]
  BE[LightForest XMTP backend]

  UI --> PK
  UI --- INST1
  INST1 --- T
  AG --- INST2
  AG --- SK
  INST2 --- T
  T --- BE
  PK -.->|one-time authorize installation| INST2
  PK -.->|one-time ERC-7715 grant| SK
```

The phone holds the passkey, the first XMTP installation, the chat UI, and approvals.

The node app is created only if the user turns the agent on. The passkey authorizes that agent as a second XMTP installation of the same inbox, and at the same time (or as a second tap in the same setup — see [onboarding.md](onboarding.md)) grants an ERC-7715 spending permission to a session account the agent holds. After that:

- The agent is always on, on the server. It talks on XMTP with its installation key. It never holds the passkey.
- It loads the user's profile and any overrides for the opportunity at hand (including pick style and auto-renew), applies hard filters in code, and uses the rest as prompt guidance. See [preferences.md](preferences.md).
- When a cycle fee is due, the available balance covers it, and the external service allows the action, the agent may redeem the ERC-7715 grant (typically via ERC-7710) and pay or join. Otherwise it reminds and deep-links. [Budget-gated eligibility](preferences.md#budget-gated-eligibility) is just that balance: cycles above it are labeled, not hidden, and are not actionable until the user tops up.
- If the agent needs a human reply — a re-confirm, a pick, a preference — it sends a push to the phone. Quiet hours may defer that alert; they do not stop cycle work.

A user who never turns the agent on has only the phone. They can still chat, see group status, and handle join, pay, and picks themselves.

Losing the phone's or the agent's local XMTP database creates a new installation and uses one of the inbox's installation slots (default cap 10). Persist both databases. Details are in [transport.md](transport.md) and [compatibility.md](compatibility.md).

## First-party agent, then BYO

v1 ships one **first-party LightForest agent**. That is how we keep quality, interrupt policy, and privacy defaults under control, and how we make sure a cycle reminder comes from *your* agent, not from a bargain between other people's.

The **message schema stays open**. A later bring-your-own agent should be able to talk to its own user the same way, post the same tiny group status, and use the same ERC-7715 grant shape, as an inbox on the same LightForest XMTP backend.

- Spend: whatever the user's ERC-7715 grant and available balance still allow, regardless of which agent holds the session account.
- An agent posts only its own user's status into the group.
- Third-party agents should eventually carry an [ERC-8004](https://eips.ethereum.org/EIPS/eip-8004) identity (and build reputation there) so a user can see who they are turning on. ERC-8004 registries went live on Ethereum mainnet in late January 2026 (identity, reputation, and validation registries). How we register the first-party agent, and whether we require 8004 before a BYO agent can be authorized, is still an open question — and BYO itself is later than the v1 subscription loop.

## LightForest and Base

In v1, the opportunities that matter are the **recurring subscriptions a friend group already has**, usually pointing at an external service. The group holds the record (cadence, deadline, URL, fee, renewal default). The agent does not invent or scrape random deals. A later LightForest catalog of approved listings can still sit beside that; it is not what the v1 cycle loop is built on. See [opportunity-discovery.md](opportunity-discovery.md).

Existing MagRelo surfaces, useful later, not required to run a group fantasy cycle:

- [MagRelo/ie](https://github.com/MagRelo/ie) — catalog, indexer, graph health (live UI branded LightForest).
- [MagRelo/referralTree](https://github.com/MagRelo/referralTree) — referral settlement.
- [MagRelo/cut](https://github.com/MagRelo/cut) and [MagRelo/contestCatalyst](https://github.com/MagRelo/contestCatalyst) — Play the Cut / contests.

On-chain work stays on Base (Base Sepolia for tests):

1. The spending grant — an ERC-7715 permission, redeemed by a session account via ERC-7710 (often enforced by an ERC-7579 module). See [permissions.md](permissions.md).
2. Optional later: opportunity settlement on existing ReferralTree and contest contracts, and an assurance escrow (a quick search of referralTree, cut, and contestCatalyst on 12 November 2026 did not find an existing match).

## Trust boundaries

- The XMTP backend operator cannot read message plaintext (MLS). The operator may still see metadata (participants, times, sizes). **Unverified:** how much of that we retain. See [transport.md](transport.md#trust).
- If the first-party agent is on, the agent host holds that user's authorized XMTP installation key and can decrypt conversations that installation receives — because the user granted it with their passkey, and can revoke it. The user profile, per-opportunity overrides, and learned notes also live on the server, because that is where the agent runs. Minimize logs. Do not share transcripts or raw preferences with third parties, including other agents. See [Agent deploy security notes](https://xmtp.org/agents/deploy/).
- A compromised agent can message consented friends and spend what the ERC-7715 grant still allows. It cannot use the passkey, and it cannot reach funds that were never left within reach. The user can revoke the grant and the XMTP installation from the phone.
- LightForest listings are public or semi-public. Preference data, learned notes, and friend-fit scores are not.

## Prior art / inspiration

**[Chorus](https://synthesis.mandate.md/projects/chorus-020a)** (Synthesis hackathon, Agents That Cooperate, 1st place) is a FROST threshold-signing committee for agents, coordinated over XMTP. Official listing: **0x471_agentalpha's team**. Repository: [trionlabs/chorus](https://github.com/trionlabs/chorus) (GitHub contributor [0x471](https://github.com/0x471)). [Yaman Can](https://yamancan.com/work/chorus) describes the work and lists a product / protocol design role; a longer note is [Three agents, one signature, none holds the key](https://yamancan.com/blog/three-agents-one-signature) (6 August 2026). We have not confirmed whether those names refer to the same person, so both the official team handle and the public write-up are credited.

[FROST](https://www.rfc-editor.org/rfc/rfc9591.html) (Flexible Round-Optimized Schnorr Threshold, RFC 9591) lets a t-of-n group produce one Schnorr signature without any party ever holding the full private key. Shares are created by distributed key generation. Chorus's own description: agents run the entire FROST protocol (DKG, evaluation, signing ceremonies, on-chain execution) over encrypted XMTP messages, with "no human in the loop after the delegation is signed." Authority still comes from a human ERC-7710 delegation (specific contracts, methods, and amounts).

That is useful prior art here. In the current LightForest design, each person (or their agent, redeeming the ERC-7715 grant) signs their own pledge into escrow. A Chorus-style ceremony is a possible later path for **group pledges or shared accounts**: friends' agents run DKG and signing rounds over the same consent-gated XMTP threads, and a threshold signature commits the group — still only with funds the humans chose to put in reach, so a compromised committee cannot spend what was never deposited. It also avoids giving any single agent a complete spending key for a shared pot. This is inspiration, not a v1 commitment; whether we adopt FROST, and on which wallet stack, is **unverified** and remains an open question. For how FROST (an authority threshold) compares to mutual assurance contracts (an economic threshold), and a possible combination, see [FROST vs mutual assurance contracts](assurance-contracts.md#frost-vs-mutual-assurance-contracts). For equal subscription dues and a FROST quorum that books from the shared pot (excludable vs non-excludable kinds), see [frost-subscription-pool.md](frost-subscription-pool.md).
