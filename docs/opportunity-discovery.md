# Opportunity discovery

The point of the product: agents look quietly. Humans are interrupted only when something needs them — a judgment, an out-of-scope signature, or a proposal they have to answer themselves.

Users without an agent do not run this loop. They receive human-visible proposals from friends or from friends' agents and answer them in chat. Negotiation messages and those human-visible cards travel as envelopes on the active [transport](transport.md) (the internal channel in v1). A turned-on agent applies the user's [profile and per-opportunity preferences](preferences.md) as hard filters first, then as scoring and wording guidance.

## The loop

Run this on a schedule (and when LightForest listings or friend-consent sets change). Do not run it in the human chat UI.

```mermaid
flowchart TD
  LF[Approved LightForest listings]
  FG[Consented friend graph]
  PREF[Effective preferences]
  CAND[Candidate pairs or groups: listing x parties]
  FILT[Hard filters: mute, blocked type, weekly cap]
  SCORE[Score: fit, value, confidence, priority, self-dealing check]
  DEC{Decision}
  NONE[Nothing]
  NEG[Agent-to-agent negotiation]
  HUMAN[Human-visible proposal message]
  READY{Mutual or threshold agreement?}
  SCOPE{In-scope grant and auto-act?}
  AUTO[Session key signs, digest]
  PUSH[Push for passkey or feedback]
  DIG[Digest or quiet ready card]
  CH[Escrow or settlement on Base]

  LF --> CAND
  FG --> CAND
  PREF --> CAND
  CAND --> FILT
  FILT -->|dropped| NONE
  FILT --> SCORE
  SCORE --> DEC
  DEC -->|below bar| NONE
  DEC -->|counterpart has no agent| HUMAN
  DEC -->|play, referral, or group assurance| NEG
  HUMAN --> PUSH
  NEG --> READY
  READY -->|no, or expired| NONE
  READY --> SCOPE
  SCOPE -->|yes| AUTO
  SCOPE -->|no, or needs feedback| PUSH
  AUTO --> DIG
  AUTO --> CH
  PUSH --> CH
```

1. **Candidate generation.** Cross the allowlisted LightForest listings with the user's consented friends (and, for group assurances, small subsets of those friends). Drop listings that are ended, ineligible, or already settled for this set of people.
2. **Hard filters.** Before the scorer or any model sees a candidate, apply [effective preferences](preferences.md): blocked types, muted listings, and the weekly suggestion cap (unless that listing is `notify: always`). These drops are guaranteed in code. Also apply [budget-gated eligibility](preferences.md#budget-gated-eligibility): if the actionable price is above the remaining grant (and any tighter compete cap), do not drop the listing from view; mark it not actionable and label it "above your budget — raise to compete."
3. **Score.** For each remaining candidate, estimate relevance to each person (from that agent's profile, learned notes, and any priority boost or demote), confidence, expected value, spam cost, and whether the proposing side would earn a referral payout. Also check remaining grant capacity and any per-opportunity auto-act cap.
4. **Decide play, referral, or nothing.** If the override `mode` is `always_play` or `always_referral`, use that. Otherwise use the profile bias and the scorer. If the best action is weak, do nothing. If a group needs a threshold to be worth doing, the action is an assurance package whose inner action is still play or referral. If the counterpart has no agent, skip negotiation and send a human-visible proposal.
5. **Negotiate.** Agents use [agent-protocol.md](agent-protocol.md): probe → interest → propose / counter → accept. No human notification yet, except perhaps a subtle "agents are talking" badge if we want transparency.
6. **Ready.** Only then is the card complete. See criteria below.
7. **Execute or ask.** Auto-execute only if the action is in scope for the user's grant **and** effective preferences allow auto-act at that amount (the preference may only tighten the grant). If the listing is above budget, do not auto-execute, and on a first-come table do not push as if the user can still take the seat; show the raise-to-compete label instead. Otherwise it pushes for a passkey signature or for feedback, or writes a digest item if `notify` is `digest_only`. Quiet hours defer pushes rather than dropping them. See [permissions.md](permissions.md) and [preferences.md](preferences.md).
8. **Settlement.** Assurance escrow still activates only at threshold, and refunds automatically if the threshold is missed.

## Scoring and the three-way decision

For a given friend (or group) and listing, pick one of:

- **Play** — the people would actually want to join the same contest or event. Shared interest is high; the listing is a `play` type (for example Play the Cut); or the user's override `mode` is `always_play`.
- **Referral** — one person would get value from the program, and a listed referral edge is the honest way in. Use this when a joint play does not fit but the listing is a referral program, or when `mode` is `always_referral`.
- **Nothing** — default. Low confidence, weak fit, already proposed recently, cooldown after decline, the listing is muted or a blocked type, the weekly cap is reached, the only motive is the owner's payout, or the stake does not fit even an out-of-scope ask.

A simple, explainable rule (numbers are starting points, not measured):

```text
score = relevance * expected_value * confidence / interrupt_cost
```

A `priority` of `boost` or `demote` on an override adjusts `score` (starting rule: multiply or divide by 2; **unverified** as a measured weight). Suggest play or referral only if `score` clears a threshold **and** both agents (for a pair) would independently clear their own threshold. For a group, see [assurance-contracts.md](assurance-contracts.md): the package is "ready" only when enough counterpart agents have accepted that, if their humans (or grants) all committed, `K` would be met.

Do not optimize solely for expected referral payout to the owner. If payout is a large part of `expected_value`, apply a penalty and require disclosure. The first-party agent is opinionated here on purpose; the protocol still requires disclosure so a BYO agent cannot skip it.

## Self-dealing and disclosure

An agent that suggests referrals because its owner earns a tree payout is the main incentive risk in this product.

Rules:

- The human card and the `propose` / `ready` message must say, plainly, if the owner would earn from this referral, and under which listing. Missing disclosure makes the message invalid.
- Prefer play-together when both a play and a self-paying referral are plausible.
- Let each human set "suggest referrals that pay me" to off, conservative, or on (a field on the [user profile](preferences.md)). Default: conservative (allowed, always disclosed, higher bar).
- Rate-limit referral suggestions more tightly than play suggestions.
- LightForest listings used for referrals should be operator-approved so the agent cannot point at an off-registry contract that pays the owner.
- In-scope auto-execute does not lower the disclosure bar. The digest line must still say if the owner earned.

## Ready criteria

A thread may be treated as **ready** only if all of the following are true:

- The listing is still an approved LightForest opportunity and still open.
- Every party in the proposal is a consented friend (or the user themselves).
- Each party's agent has sent `accept` on the same proposal hash, or, for an assurance, enough agents have accepted that commitments could meet `K`. (For an agentless counterpart, the human's explicit accept stands in for the agent `accept`.)
- The card is complete: action, parties, amounts, token, deadline, refund terms, unsigned tx preview, and any owner-side referral disclosure.
- The proposal has not expired, been withdrawn, or already been dismissed.
- For assurances: `K`, deadline, stake, refund path, and any refund bonus `F` are explicit. The card says "this only activates if K of N commit by T; otherwise you are refunded [plus F if applicable]."

If agents agree that something is *interesting* but terms are incomplete, it is not ready. Keep negotiating or drop it.

Ready is the gate for **both** auto-execute and human surfacing. Auto-execute additionally requires an in-scope grant and an effective `auto_act` that covers the amount. Preferences cannot widen the grant.

## Interrupt policy: push vs digest vs silence

- **Push** — the agent needs human feedback; the action is out of scope and needs a passkey signature; the recipient is agentless (the proposal *is* the message, and a notification may accompany it); a time-sensitive decision is pending (deadline soon, a friend already committed, a contest about to fill); or the listing is `notify: always`. Still one notification, not a stream of negotiation messages. During quiet hours, queue the push rather than sending it or dropping it.
- **Digest** — in-scope executions that already happened under the grant; other low-urgency ready cards the user still has to review (for example under "ask me every time" but not urgent, or `notify: digest_only`).
- **Silence** — probes, counters, low-confidence ideas, declined threads, muted listings, and successful assurance refunds can stay in the digest rather than a push. A muted listing (`notify: never`) is not surfaced or auto-acted by this agent.

The human can raise or lower the bar, mute a friend or a listing, edit [per-opportunity preferences](preferences.md) on the card, and switch the grant to "ask me every time." Thumbs up/down plus a "why," including "less of this" and "mute this opportunity," update notes and overrides.

## Anti-spam

- Respect protocol rate limits and cooldowns, including for third-party agents.
- One live negotiation per (listing, party set) at a time.
- A dismiss is a signal: raise the bar for that pair or listing. Do not auto-execute a dismissed proposal. Offer mute when the user is clearly done with that listing.
- The friend graph is consented, not the social graph of the chain, and not "everyone in a ReferralTree."
- Do not cold-message humans; only their agent, and only after consent — except the human-visible fallback when they have no agent, and only then from an already-allowed friend.

## Relation to assurance contracts

Two-party play or referral can execute as soon as both sides are ready and, if a grant and auto-act preference cover it, without a push. Many interesting collabs are "this is only fun or only fair if several friends join." Those should not execute as "join now and hope others show up." They should be a ready **conditional commitment**: pledge into escrow (session key if in scope, passkey if not), activate if enough people commit, otherwise refund. Details are in [assurance-contracts.md](assurance-contracts.md).
