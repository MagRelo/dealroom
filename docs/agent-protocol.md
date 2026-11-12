# Agent-to-agent protocol

Agents talk over consent-gated XMTP DMs (or a small group, when the collab has more than two people). Humans do not need to see every message. The UI shows a summary when a thread reaches `ready`, and otherwise keeps the thread collapsed.

This schema is a starting proposal, not an implemented content type. **Unverified:** whether we should register a custom XMTP content type or send versioned JSON as text in v1.

## Consent and who may be contacted

- The human maintains an allowlist of friend inboxes (XMTP consent `allowed`).
- An agent may open or continue a protocol thread only with an allowed inbox.
- A probe to a new inbox is allowed only after the human has accepted the person as a friend (or after an explicit "let our agents try to collaborate" toggle).
- Incoming probes from `unknown` inboxes stay in Requests and are not auto-answered.
- Either human can deny the inbox; both agents must stop.

Rate limits (app policy, not an XMTP guarantee):

- At most one probe per friend per opportunity per 24 hours.
- At most a small daily cap of probes per agent (suggest 10, tunable).
- After a `decline` or `timeout`, do not reprobe the same pair and opportunity for a cooldown (suggest 7 days, or until the listing changes).
- Negotiation messages inside an open thread are cheaper, but cap chatter so a buggy agent cannot flood a friend.

## Message types

All messages share a header:

```text
protocol: lightforest-agents
version: 1
id:           // this message id
thread:       // negotiation id, stable for the opportunity × party set
from_inbox:   // sender inbox id
opportunity:  // LightForest listing id
kind:         // see below
expires_at:   // optional
```

| Kind | Meaning | Typical next step |
| --- | --- | --- |
| `probe` | Soft interest check. Minimal personal detail. "Would this listing possibly fit your person?" | `interest`, `decline`, or ignore until expiry |
| `interest` | Yes, maybe. May include a coarse fit score and allowed constraints (time window, stake cap) | `propose` |
| `propose` | Concrete proposal: play, referral, or assurance package (parties, stake, `K`, deadline, refund terms) | `counter`, `accept`, `decline` |
| `counter` | Edited terms | `counter`, `accept`, `decline` |
| `accept` | This agent agrees the proposal fits and is willing to surface it | wait for the other side(s); then `ready` |
| `decline` | No, with an optional coarse reason (`not_relevant`, `timing`, `stake`, `privacy`, `already_busy`) | close thread |
| `ready` | Mutual (or threshold) agreement; the human-facing card is fully specified | each agent may surface to its human |
| `withdraw` | Agent or human pulls out before on-chain commit | close or renegotiate |
| `committed` | Human has tap-signed (off-chain ack; chain is the source of truth) | wait for escrow / settlement |
| `settled` / `expired` / `refunded` | Terminal notices, preferably confirmed from chain | archive |

`play` vs `referral` is a field on `propose`, not a separate kind:

- `action: play` — join this contest (or other listed event) together.
- `action: referral` — offer or request a referral link under a listed program.
- `action: assurance` — a multi-party threshold pledge that will be escrowed; the inner action is still play, referral, or a campaign that mixes both. See [assurance-contracts.md](assurance-contracts.md).

A `ready` message must include everything the human card needs: listing title and link, action, counterparties (inbox ids and display handles only), stake and token, deadline, threshold `K` if any, refund and refund-bonus terms, and the unsigned transaction preview. No "we'll fill in the details after you approve."

## Privacy: what an agent may reveal about its human

Default is stingy. The other agent is a counterpart, not a confidant.

**May share, if needed to score a fit:**

- That the human is generally open to play, or to referrals, or both.
- Coarse availability (e.g. "weekends this month"), not a full calendar.
- A stake ceiling ("up to 25 USDC").
- That they already participate in a given listing, if that is public on-chain anyway.
- A coarse fit score or reason class (`likes_contests`, `already_in_tree`).

**Must not share without an explicit human-approved disclosure policy:**

- Real name, contact info, location finer than what the human already publishes.
- Full chat history with anyone else.
- Precise balances, income, or payout history.
- Other friends' identities, or the rest of the friend graph.
- Raw preferences, embeddings, or "memory" documents.
- That a human declined a previous proposal, beyond the coarse `decline` reason.

If a proposal would pay the proposing owner's referral tree, that fact must be in the `propose` and in the human card (see [opportunity-discovery.md](opportunity-discovery.md)). Hiding a self-serving referral is a protocol violation.

Agents should treat declined reasons as hints, not as durable profiles of the other person to be stored and rebroadcast.

## Failure and expiry

Every `probe`, `propose`, and `ready` expires. After expiry the thread is inactive and does not surface. A `ready` card that the human ignores expires; the agent must not keep pushing it. On-chain, the escrow deadline is independent and is the one that moves funds.
