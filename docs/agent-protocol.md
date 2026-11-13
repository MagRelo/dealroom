# Agent-to-agent protocol

Agents talk over consent-gated threads on the active [transport](transport.md) (or a small group, when the collab has more than two people). In v1 that transport is the internal channel. Humans do not need to see every negotiation message. The UI shows a summary when a thread is ready — or, if the action was in-scope and auto-executed, a digest line.

Negotiation kinds (`probe`, `ready`, and the rest) travel in the same transport-agnostic envelope as human-facing types (`opportunity_suggestion`, `feedback_request`, `approval_request`, `digest`, `ack`). Agent logic should not care which transport is underneath.

This schema is a starting proposal, not an implemented content type. **Unverified:** if we later enable the XMTP plug-in, whether we should register a custom XMTP content type or send versioned JSON as text.

The schema is **open**. The first-party LightForest agent is the v1 default, but a later bring-your-own agent should speak the same messages. BYO is a reason to enable the XMTP plug-in (or another external transport). Rules that prevent spam and hidden self-dealing belong here and in the contracts, not only in our agent binary. Third-party agents should also present an [ERC-8004](https://eips.ethereum.org/EIPS/eip-8004) identity. See [architecture.md](architecture.md).

## Agentless users

Not every user has an agent. An agentless user still has a passkey wallet and a phone on the internal channel. Proposals to them are **ordinary, human-visible messages** (the same card a user would see at `ready`, delivered as an `opportunity_suggestion` envelope), not a hidden probe/interest loop. They answer by hand: accept, decline, or ignore. Their passkey signs any on-chain action. A friend's agent must detect "this person has no agent we can talk to" (or no agent that speaks this protocol) and fall back to that human-visible message. **Unverified:** a reliable, privacy-preserving way to detect a protocol-speaking agent; until then, a first human-visible proposal is the safe default for new contacts.

## Consent and who may be contacted

- The human maintains an allowlist of friends on the internal channel. Onboarding from a referral link auto-allowlists the inviter. This is product consent, not XMTP consent. If the XMTP plug-in is later enabled, XMTP consent should follow the same allowlist.
- An agent may open or continue a protocol thread only with an allowed friend.
- A probe to a new person is allowed only after the human has accepted them as a friend (or after an explicit "let our agents try to collaborate" toggle).
- Incoming probes from unknown senders stay in Requests and are not auto-answered.
- Either human can deny the other; both agents must stop.

Rate limits (app and protocol policy; our backend can also cap traffic, and a self-hosted XMTP backend can too if that plug-in is on):

- At most one probe per friend per opportunity per 24 hours.
- At most a small daily cap of probes per agent (suggest 10, tunable).
- After a `decline` or `timeout`, do not reprobe the same pair and opportunity for a cooldown (suggest 7 days, or until the listing changes).
- Negotiation messages inside an open thread are cheaper, but cap chatter so a buggy or third-party agent cannot flood a friend.

## Message types

Negotiation messages use the shared [envelope](transport.md#envelope). `type` is one of the kinds below. `thread` is stable for the opportunity × party set. Two extra fields belong in the payload (or as envelope extensions):

```text
from_agent:   // optional ERC-8004 identity or "lightforest-first-party"
opportunity:  // LightForest listing id
```

| Kind | Meaning | Typical next step |
| --- | --- | --- |
| `probe` | Soft interest check. Minimal personal detail. "Would this listing possibly fit your person?" | `interest`, `decline`, or ignore until expiry |
| `interest` | Yes, maybe. May include a coarse fit score and allowed constraints (time window, stake cap) | `propose` |
| `propose` | Concrete proposal: play, referral, or assurance package (parties, stake, `K`, deadline, refund terms) | `counter`, `accept`, `decline` |
| `counter` | Edited terms | `counter`, `accept`, `decline` |
| `accept` | This agent agrees the proposal fits | wait for the other side(s); then `ready` |
| `decline` | No, with an optional coarse reason (`not_relevant`, `timing`, `stake`, `privacy`, `already_busy`) | close thread |
| `ready` | Mutual (or threshold) agreement; the human-facing card is fully specified | in-scope execute, or surface to the human |
| `withdraw` | Agent or human pulls out before on-chain commit | close or renegotiate |
| `committed` | Signed — either the session key (in-scope) or the passkey (out-of-scope). Chain is still the source of truth | wait for escrow / settlement |
| `settled` / `expired` / `refunded` | Terminal notices, preferably confirmed from chain | archive |

`play` vs `referral` is a field on `propose`, not a separate kind:

- `action: play` — join this contest (or other listed event) together.
- `action: referral` — offer or request a referral link under a listed program.
- `action: assurance` — a multi-party threshold pledge that will be escrowed; the inner action is still play, referral, or a campaign that mixes both. See [assurance-contracts.md](assurance-contracts.md).

A `ready` message must include everything the card needs: listing title and link, action, counterparties (app user ids, or XMTP inbox ids if that plug-in is on, and display handles only), stake and token, deadline, threshold `K` if any, refund and refund-bonus terms, the unsigned transaction preview, and whether the sender would earn a referral payout. No "we'll fill in the details after you approve." A `ready` without required disclosure is invalid and must not be executed or shown as complete.

## After `ready`: execute or ask

`ready` is not automatically a chain transaction.

- If the user has a spending grant, the action is **in scope** (approved contract, consented counterparty, within per-action and weekly caps), **and** effective [preferences](preferences.md) allow auto-act at that amount, the first-party agent may sign with the session key, emit `committed`, and put a line in the digest. A preference may only tighten the grant. See [permissions.md](permissions.md).
- If the user chose **ask me every time**, has no grant, would exceed the grant or the listing's auto-act cap, auto-act is off for that listing, or the action is otherwise out of scope, the agent **pushes** an `approval_request` (or writes a digest item if `notify` is `digest_only`; or, for an agentless recipient, the `ready` card *is* the chat message, as an `opportunity_suggestion`) and waits for a passkey signature. Quiet hours defer pushes.
- If the agent needs a preference it does not have, it pushes for feedback and does not execute.

## Privacy: what an agent may reveal about its human

Default is stingy. The other agent is a counterpart, not a confidant.

**May share, if needed to score a fit:**

- That the human is generally open to play, or to referrals, or both.
- Coarse availability (e.g. "weekends this month"), not a full calendar.
- A stake ceiling ("up to 25 USDC"), which should also respect the remaining grant.
- That they already participate in a given listing, if that is public on-chain anyway.
- A coarse fit score or reason class (`likes_contests`, `already_in_tree`).

**Must not share without an explicit human-approved disclosure policy:**

- Real name, contact info, location finer than what the human already publishes.
- Full chat history with anyone else.
- Precise balances, income, or payout history.
- Other friends' identities, or the rest of the friend graph.
- Raw preferences, per-opportunity overrides, learned notes, embeddings, or "memory" documents.
- That a human declined a previous proposal, beyond the coarse `decline` reason.

If a proposal would pay the proposing owner's referral tree, that fact must be in the `propose` and in the human card (see [opportunity-discovery.md](opportunity-discovery.md)). Hiding a self-serving referral is a protocol violation; clients should drop or flag the message.

Agents should treat declined reasons as hints, not as durable profiles of the other person to be stored and rebroadcast. Thumbs up/down and a "why" on a suggestion update only *this* user's learned notes or overrides (including "less of this" and "mute this opportunity"). That feedback stays private. See [preferences.md](preferences.md#learning-from-feedback).

## Failure and expiry

Every `probe`, `propose`, and `ready` expires. After expiry the thread is inactive and does not surface or auto-execute. A `ready` card that the human ignores expires; the agent must not keep pushing it. On-chain, the escrow deadline is independent and is the one that moves funds. Failed assurances refund without a new signature.
