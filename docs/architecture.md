# Architecture

This is the intended product shape, not a built system. The default transport and the XMTP plug-in are in [transport.md](transport.md). XMTP compatibility findings (for the plug-in only) are in [compatibility.md](compatibility.md). Spending grants are in [permissions.md](permissions.md). Signup is in [onboarding.md](onboarding.md). Personality and preferences are in [preferences.md](preferences.md).

## Goals

- A mobile app that feels like a messaging app.
- One passkey smart wallet per user, held only on the phone: identity root for on-chain actions, agent authorization, and out-of-scope signatures. Messaging does not require a wallet-bound inbox.
- An internal chat channel for human chats and, when an agent is on, agent-to-agent threads: our backend, WebSockets, push, and end-to-end encryption with per-device keys. XMTP is an optional plug-in behind the same Transport interface, not the v1 default.
- Agents are optional. Agentless users have a chat inbox; they receive proposals as ordinary messages and answer them by hand.
- A first-party LightForest agent is the default for people who turn an agent on. It runs fully on a server (phones cannot reliably run background agents). An on-device agent was considered and declined for now. The protocol stays open so a bring-your-own agent can plug in later — typically by enabling the XMTP transport (or another external transport) when that need is real.
- The first-party agent quietly searches for collaborations with consented friends, but only about opportunities already approved in LightForest, and only in ways that respect the user's [profile and per-opportunity preferences](preferences.md).
- In-scope on-chain actions (approved contracts, within caps) can be signed by the agent's session key and recorded in a digest. Out-of-scope actions and requests for human feedback arrive as a push.
- Group collabs can be assurance contracts: escrow on Base, activate at threshold, otherwise refund.
- Rules that matter for safety (consent, rate limits, referral-payout disclosure, signature-bounded spend) are enforced at the protocol or contract layer, not only by trusting the first-party agent.

## Phone, agent, and the transport

```mermaid
flowchart LR
  subgraph Phone["Phone app"]
    UI[Chat UI]
    PK[Passkey — identity root]
    DK1[Phone device key]
  end

  subgraph Node["Node app — if agent is on"]
    AG[LightForest agent]
    DK2[Agent device key]
    SK[Session key]
  end

  T[Transport]
  BE[Internal channel — our backend]
  XMTP[Optional XMTP plug-in]

  UI --> PK
  UI --- DK1
  DK1 --- T
  AG --- DK2
  AG --- SK
  DK2 --- T
  T --- BE
  T -.-> XMTP
  PK -.->|one-time authorize| DK2
  PK -.->|one-time grant| SK
```

The phone holds the passkey, a device key for the internal channel, the chat UI, approvals, and signatures the grant does not cover.

The node app is created only if the user turns the agent on. The passkey authorizes that agent once, and at the same time (or as a second tap in the same setup — see [onboarding.md](onboarding.md)) grants a scoped spending permission to a session key the agent holds. After that:

- The agent is always on, on the server. It talks on the active transport with its device key. It never holds the passkey.
- It loads the user's profile and any overrides for the listing at hand, applies hard filters in code, and uses the rest as prompt and ranking guidance. See [preferences.md](preferences.md).
- In-scope chain actions are signed with the session key, and only if a preference has not tightened or disabled auto-act for that listing. The account contracts enforce the grant; preferences cannot widen it.
- If the agent needs a human reply, or a signature outside the grant (bigger amount, new contract, new counterparty), it sends a push to the phone, subject to quiet hours and notify settings.

A user who never turns the agent on has only the phone. They can still chat, receive proposals, and sign on-chain themselves.

If the **XMTP plug-in** is later enabled, the phone becomes installation 1 of an XMTP inbox and a turned-on agent becomes installation 2. Losing the phone's or the agent's local XMTP database creates a new installation and burns one of the inbox's installation slots (default cap 10). Persist both databases. That model is described in [compatibility.md](compatibility.md) and does not apply until the plug-in is on.

## First-party agent, then BYO

v1 ships one **first-party LightForest agent**. That is how we keep quality, interrupt policy, privacy defaults, and rate limits under control, and how we stop the obvious failure mode of an agent that nags friends with self-paying referrals.

The **message schema and contracts stay open**. A later bring-your-own agent should be able to speak the same protocol and use the same grant shape. In v1, first-party agents talk over the internal channel. BYO and cross-app messaging are the main reasons to enable the XMTP plug-in (or another external transport) later, so an outside agent can reach the user without our API. We will not rely on the first-party process being the only enforcer:

- Consent and rate limits: protocol and client rules, applied even to third-party agents.
- Referral-pays-sender disclosure: required in `propose` / `ready` and in the human card; treat a missing disclosure as invalid.
- Spend: contract-enforced caps and allowlists, regardless of which agent holds the session key.
- Third-party agents should carry an [ERC-8004](https://eips.ethereum.org/EIPS/eip-8004) identity (and build reputation there) so a user can see who they are turning on. ERC-8004 registries went live on Ethereum mainnet in late January 2026 (identity, reputation, and validation registries). How we register the first-party agent, and whether we require 8004 before a BYO agent can be authorized, is still an open question.

## LightForest and Base

LightForest is the catalog of **approved** opportunities. The agent may not invent or scrape random deals. Each listing should say whether it is `play` or `referral`, the contracts involved, stakes and dates, and whether it can be packed as an [assurance contract](assurance-contracts.md).

Existing surfaces, not yet a dedicated agent registry API:

- [MagRelo/ie](https://github.com/MagRelo/ie) — catalog, indexer, graph health (live UI branded LightForest).
- [MagRelo/referralTree](https://github.com/MagRelo/referralTree) — referral settlement.
- [MagRelo/cut](https://github.com/MagRelo/cut) and [MagRelo/contestCatalyst](https://github.com/MagRelo/contestCatalyst) — Play the Cut / contests.

On-chain work stays on Base (Base Sepolia for tests):

1. Opportunity settlement — existing ReferralTree and contest contracts.
2. Assurance escrow — proposed; a quick search of referralTree, cut, and contestCatalyst on 12 November 2026 did not find an existing match.
3. The spending grant — session module, ERC-7715/7710 delegation, or a Coinbase Spend Permission, depending on the wallet we ship. See [permissions.md](permissions.md).

## Trust boundaries

- The internal backend operator sees metadata (participants, times, sizes) and relays ciphertext. Per-device E2E is intended to keep human-to-human plaintext off the backend; the exact scheme is **unverified**, so "the server cannot read DMs" is not yet a proof. See [transport.md](transport.md#trust).
- If the first-party agent is on, the agent host holds that user's agent device key and can decrypt conversations the agent is a party to. The user profile, per-opportunity overrides, and learned notes also live on the server, because that is where the agent runs. Minimize logs. Do not share transcripts or raw preferences with third parties, including other agents.
- A compromised agent can message consented friends and, if a grant is active, spend up to the remaining cap at approved contracts. It cannot use the passkey, raise its own cap, or call an unapproved contract. The user can revoke the grant and disable the agent device from the phone.
- LightForest listings are public or semi-public. Preference data, learned notes, and friend-fit scores are not.
- If the XMTP plug-in is on: the XMTP backend operator cannot read message plaintext (E2E / MLS), but we still treat that backend as sensitive infrastructure. The agent host can decrypt messages in inboxes whose installation keys it holds. See [Agent deploy security notes](https://xmtp.org/agents/deploy/). Provable no-server-read in conversations the operator does not hold a key in is a reason to enable this plug-in.

## Prior art / inspiration

**[Chorus](https://synthesis.mandate.md/projects/chorus-020a)** (Synthesis hackathon, Agents That Cooperate, 1st place) is a FROST threshold-signing committee for agents, coordinated over XMTP. Official listing: **0x471_agentalpha's team**. Repository: [trionlabs/chorus](https://github.com/trionlabs/chorus) (GitHub contributor [0x471](https://github.com/0x471)). [Yaman Can](https://yamancan.com/work/chorus) describes the work and lists a product / protocol design role; a longer note is [Three agents, one signature, none holds the key](https://yamancan.com/blog/three-agents-one-signature) (6 August 2026). We have not confirmed whether those names refer to the same person, so both the official team handle and the public write-up are credited.

[FROST](https://www.rfc-editor.org/rfc/rfc9591.html) (Flexible Round-Optimized Schnorr Threshold, RFC 9591) lets a t-of-n group produce one Schnorr signature without any party ever holding the full private key. Shares are created by distributed key generation. Chorus's own description: agents run the entire FROST protocol (DKG, evaluation, signing ceremonies, on-chain execution) over encrypted XMTP messages, with "no human in the loop after the delegation is signed." Authority still comes from a human ERC-7710 delegation (specific contracts, methods, and amounts).

That is useful prior art here. In the current LightForest design, each person (or their scoped session key) signs their own pledge into escrow. A Chorus-style ceremony is a possible later path for **group pledges or shared accounts**: friends' agents run DKG and signing rounds over the same consent-gated threads on the active transport (the internal channel in v1, or XMTP if that plug-in is on), and a threshold signature commits the group — still only inside a human-signed grant, so a compromised committee cannot exceed the delegation. It also avoids giving any single agent a complete spending key for a shared pot. This is inspiration, not a v1 commitment; whether we adopt FROST, and on which wallet stack, is **unverified** and remains an open question. For how FROST (an authority threshold) compares to mutual assurance contracts (an economic threshold), and a possible combination, see [FROST vs mutual assurance contracts](assurance-contracts.md#frost-vs-mutual-assurance-contracts). For equal subscription dues and a FROST quorum that books from the shared pot (excludable vs non-excludable kinds), see [frost-subscription-pool.md](frost-subscription-pool.md).
