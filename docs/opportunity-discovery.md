# Opportunity discovery

The point of the product: agents look quietly, and humans are interrupted only when something is ready.

## The loop

Run this on a schedule (and when LightForest listings or friend-consent sets change). Do not run it in the human chat UI.

```mermaid
flowchart TD
  LF[Approved LightForest listings]
  FG[Consented friend graph]
  CAND[Candidate pairs or groups: listing x parties]
  SCORE[Score: fit, value, confidence, self-dealing check]
  DEC{Decision}
  NONE[Nothing]
  NEG[Agent-to-agent negotiation]
  READY{Mutual or threshold agreement?}
  SUR[Surface ready card to each human]
  DIG[Optional digest, no push]
  TAP[Human tap-approves or ignores]
  CH[Sign escrow or settlement on Base]

  LF --> CAND
  FG --> CAND
  CAND --> SCORE
  SCORE --> DEC
  DEC -->|below bar| NONE
  DEC -->|play, referral, or group assurance| NEG
  NEG --> READY
  READY -->|no, or expired| NONE
  READY -->|yes, high urgency| SUR
  READY -->|yes, low urgency| DIG
  SUR --> TAP
  DIG --> TAP
  TAP --> CH
```

1. **Candidate generation.** Cross the allowlisted LightForest listings with the user's consented friends (and, for group assurances, small subsets of those friends). Drop listings that are ended, ineligible, or already settled for this set of people.
2. **Score.** For each candidate, estimate relevance to each person (from that agent's private preferences), confidence, expected value, spam cost, and whether the proposing side would earn a referral payout.
3. **Decide play, referral, or nothing.** If the best action is weak, do nothing. If a group needs a threshold to be worth doing, the action is an assurance package whose inner action is still play or referral.
4. **Negotiate.** Agents use [agent-protocol.md](agent-protocol.md): probe → interest → propose / counter → accept. No human notification yet, except perhaps a subtle "agents are talking" badge if we want transparency.
5. **Ready.** Only then build the human card. See criteria below.
6. **Surface.** Push vs digest vs stay quiet, per the interrupt policy.
7. **Human decision.** Tap-approve (passkey sign), dismiss, or edit terms (which sends a `counter` or `withdraw`). The agent never signs.

## Scoring and the three-way decision

For a given friend (or group) and listing, pick one of:

- **Play** — the people would actually want to join the same contest or event. Shared interest is high; the listing is a `play` type (for example Play the Cut).
- **Referral** — one person would get value from the program, and a listed referral edge is the honest way in. Use this when a joint play does not fit but the listing is a referral program.
- **Nothing** — default. Low confidence, weak fit, already proposed recently, cooldown after decline, or the only motive is the owner's payout.

A simple, explainable rule (numbers are starting points, not measured):

```text
score = relevance * expected_value * confidence / interrupt_cost
```

Suggest play or referral only if `score` clears a threshold **and** both agents (for a pair) would independently clear their own threshold. For a group, see [assurance-contracts.md](assurance-contracts.md): the agent package is "ready" only when enough counterpart agents have accepted that, if their humans all signed, `K` would be met.

Do not optimize solely for expected referral payout to the owner. If payout is a large part of `expected_value`, apply a penalty and require disclosure.

## Self-dealing and disclosure

An agent that suggests referrals because its owner earns a tree payout is the main incentive risk in this product.

Rules:

- The human card and the `propose` message must say, plainly, if the owner would earn from this referral, and under which listing.
- Prefer play-together when both a play and a self-paying referral are plausible.
- Let each human set "suggest referrals that pay me" to off, conservative, or on. Default: conservative (allowed, always disclosed, higher bar).
- Rate-limit referral suggestions more tightly than play suggestions.
- LightForest listings used for referrals should be operator-approved so the agent cannot point at an off-registry contract that pays the owner.

These are policy. They are not enforced by XMTP. Enforcement belongs in the client, in reviews of the scorer, and eventually in escrow/listing rules if we can encode them.

## Ready criteria

A thread may surface as **ready** only if all of the following are true:

- The listing is still an approved LightForest opportunity and still open.
- Every party in the proposal is a consented friend (or the user themselves).
- Each party's agent has sent `accept` (or the equivalent) on the same proposal hash, or, for an assurance, enough agents have accepted that human signatures could meet `K`.
- The card is complete: action, parties, amounts, token, deadline, refund terms, and an unsigned tx preview.
- The proposal has not expired, been withdrawn, or already been shown and dismissed.
- Disclosure of any owner-side referral payout is present.
- For assurances: `K`, deadline, stake, refund path, and any refund bonus `F` are explicit. The card says "this only activates if K of N commit by T; otherwise you are refunded [plus F if applicable]."

If agents agree that something is *interesting* but terms are incomplete, it is not ready. Keep negotiating or drop it.

## Interrupt policy: push vs digest vs silence

- **Push** — time-sensitive ready cards (deadline soon, a friend already committed on-chain, a contest about to fill). Still one notification, not a stream of negotiation messages.
- **Digest** — other ready cards, batched once or twice a day.
- **Silence** — probes, counters, low-confidence ideas, declined threads.

The human can raise or lower the bar, and can mute a friend or a listing.

## Anti-spam

- Respect protocol rate limits and cooldowns.
- One live negotiation per (listing, party set) at a time.
- A dismiss is a signal: raise the bar for that pair or listing.
- The friend graph is consented, not the social graph of the chain, and not "everyone in a ReferralTree."
- Do not cold-message humans; only their agent, and only after consent.

## Relation to assurance contracts

Two-party play or referral can be an immediate tap-to-join once both agents agree. Many of the interesting collabs are "this is only fun or only fair if several friends join." Those should not surface as "you should join now and hope others show up." They should surface as a ready **conditional commitment**: pledge into escrow, activate if enough people commit, otherwise refund. That is the same ready card, with threshold terms filled in. Details and sources are in [assurance-contracts.md](assurance-contracts.md).
