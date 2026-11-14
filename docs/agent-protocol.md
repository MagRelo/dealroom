# Agent protocol

v1 does not have a heavy agent-to-agent negotiation protocol. Opportunities are mostly [external recurring subscriptions](opportunity-discovery.md) a group of friends already shares — a fantasy league, a weekly night — and each person's agent helps *that person* stay in and finish the cycle before the deadline.

The agent talks to **its own user** over [XMTP](transport.md). The only group-facing surface is a small status that friends can see: who is in, who has paid, who has their lineup (or other cycle task) set. That is enough common knowledge for the group, without agents bargaining with each other in the background.

This is a design proposal, not an implementation. Exact content-type IDs are **unverified** until we register them. Official custom-type guidance is in [Understand content types](https://xmtp.org/content-types/overview/). See [transport.md](transport.md#envelopes-and-content-types).

## Agent ↔ its user

The agent is a second, passkey-authorized installation of the user's inbox. It messages its human in a DM (or in a thread the UI presents as "your agent") using ordinary XMTP types plus a few LightForest custom ones.

| Kind | Typical XMTP type | What it is for |
| --- | --- | --- |
| Cycle nudge | custom, e.g. `lightforest.app/opportunitySuggestion:1.0`, or a `feedback_request` | A reminder before the deadline: you are not yet in, not yet paid, or your lineup is not set. Fallback: the same thing in plain text. |
| Pick suggestion | custom, e.g. `lightforest.app/pickSuggestion:1.0` | A proposed lineup or other cycle choice, worded from the user's [pick style and notes](preferences.md). Fallback: a short list. |
| Feedback request | `lightforest.app/feedbackRequest:1.0` | A yes/no or a preference the agent does not have — for example, "are you in this week?" when renewal is re-confirm. |
| Digest | `lightforest.app/digest:1.0` | What already happened under the [ERC-7715 grant](permissions.md): paid, joined, lineup confirmed. |
| Approval request | `lightforest.app/approvalRequest:1.0` | Rare. A passkey signature to revoke or widen the grant, not an ordinary cycle action. |
| Chat | `xmtp.org/text:1.0` (replies and reactions as official types) | The human answers, tweaks a pick, mutes, or changes auto-renew in the same thread. |

If the user has no agent, there is no background loop. Friends still see them in the group chat; they handle join, pay, and picks themselves, or tap a deep link the group already has.

The agent must respect [preferences](preferences.md): mutes, quiet hours (defer a push, do not stop cycle work), and [budget-gated eligibility](preferences.md#budget-gated-eligibility). If a cycle fee is above the available balance, say so and do not pretend the agent can pay.

When the agent cannot act on the external service — no usable API, or we have not verified one — it only reminds and deep-links. It must not claim it joined, paid, or set a lineup it did not. That limit is spelled out in [opportunity-discovery.md](opportunity-discovery.md#acting-on-an-external-service).

## A tiny group surface

The friend group is an ordinary XMTP **group**. In that group, a small status card is enough:

- Who is **in** or **out** for this cycle.
- Who has **paid**, when a fee is due.
- Who has their **lineup set** (or the equivalent cycle task).
- A simple count against the deadline, for example "6 of 8 lineups are in."

A starting custom type is `lightforest.app/memberStatus:1.0`, with a plain-language fallback so a client that does not know the type still shows "Alex is in, lineup set." Exact fields and whether we edit one card or post a new line each time are **unverified**.

An agent posts or updates **only its own user's** status. It does not infer or overwrite anyone else's. An agentless member can set their own status by hand, or leave it blank.

This is not a negotiation. Agents do not probe, counter, or privately accept on behalf of the group. Friends already share the chat; the status is just so everyone can see how the cycle is going, which is the same kind of shared moment already described in [social-pressures.md](social-pressures.md).

## Later

The earlier agent-to-agent schema — `probe`, `interest`, `propose`, `counter`, `accept`, `ready`, hidden play-versus-referral bargaining, packaging an [assurance](assurance-contracts.md) between agents — is out of v1. If we later want agents to *find* new collabs, not only tend a subscription the group already has, that is the place to start. A bring-your-own agent in v1 only needs to talk to its own user the same way, use the same ERC-7715 grant shape, and post the same tiny group status. [ERC-8004](https://eips.ethereum.org/EIPS/eip-8004) identity can wait until BYO is actually in scope.
