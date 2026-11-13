# Social pressures

The mechanisms in this spec — conditional commitment, prepaid dues, a public quorum announcement, anonymous signals, first-come seats, budget-gated eligibility, check-in credit, labeled sponsorship, and a server-side agent that can say yes or no on the user's behalf — are not only technical. They work, when they work, by applying or relieving social pressure. Matt Lovan's point is that those pressures are critical to the theory and need to be delineated, not left implicit.

This is a design map, not a measured social-science result. Each section states what the pressure is, whether the design **harnesses** it or **dampens** it, the mechanism that does so, the failure mode, and an open question. Literature is cited only where a source was verified with a DOI or a publisher link; anything else is **unverified**.

The running examples (25 members, $10 monthly dues, a 9-seat table, a $125 booking, grants of about $20 per action and $50 per week) are the same ones already used in [frost-subscription-pool.md](frost-subscription-pool.md) and [permissions.md](permissions.md). They are not measured optima.

## The assurance game

- **What it is.** Everyone would rather do the thing together, but nobody wants to commit first and be stood up, so the safe move is to wait. Waiting is also an equilibrium. That is an assurance game, also called a stag hunt: a coordination failure, not a conflict of interest. Sources: Sen (1967); Skyrms, following Rousseau, with the "assurance game" name credited to Sen. See also the framing in [frost-subscription-pool.md](frost-subscription-pool.md#framing-everyone-wants-to-get-together-but-it-never-happens).
- **Stance.** Dampens the fear of committing alone. Harnesses the shared preference for actually getting together.
- **Mechanism.** Conditional commitment: "I'm in if eight others are." An [assurance contract](assurance-contracts.md) and a FROST quorum make a yes cheap unless the threshold is met, so there is no first-mover risk.
- **Failure mode.** If people do not trust that the threshold will be enforced, or never see that others are willing, waiting remains the stable outcome and the get-together still never happens.
- **Open question.** What threshold *k*, and what visibility into "how close we are," makes signaling comfortable without reintroducing first-mover fear or a rush that is only performative?

## Sunk cost and commitment from prepaid dues

- **What it is.** Equal dues paid up front into a shared pool. The money is committed either way, so the incremental cost of saying yes is low and sitting out wastes dues already paid. That is a commitment device in the same family as Tabarrok's dominant assurance contract, not a literal refund-bonus DAC (Tabarrok 1998; already distinguished in the subscription-pool doc). Calling it "sunk-cost pressure" is a description of the feeling, not a claim that a particular psychology experiment was replicated here (**unverified** as a measured effect).
- **Stance.** Harnesses commitment pressure to tip people toward yes, once they have joined the pool.
- **Mechanism.** Equal monthly subscriptions; booking is paid from the pot, not by a last-minute pledge that a hesitant member can still avoid.
- **Failure mode.** Members feel trapped into events they do not want, resent the dues, or leave the group. If leftovers are refunded too easily, the pressure disappears and waiting becomes cheap again.
- **Open question.** How leftover and refund policy should be set, so the pressure is enough to make joining the pot worthwhile and not so much that dues feel like a tax? This is already an open pool rule.

## Common knowledge and the announcement

- **What it is.** People need not only to be in, but to know that the others are in, and to know that the others know that, and so on. Chwe's *Rational Ritual* argues that public ceremonies and announcements work because they create this common knowledge, which is what coordination requires (Chwe 2001/2013).
- **Stance.** Harnesses the announcement moment.
- **Mechanism.** When a FROST quorum is reached, the aggregate signature and the paid reservation are announced: a public, verifiable fact that the table is on.
- **Failure mode.** If the announcement is too quiet, or only some members see it, common knowledge fails and people still behave as if the gathering might not be real. If it is too loud, it can leak who participated, or pressure people who stayed out.
- **Open question.** How public should the announcement be (the group, the wider app, a venue page), and what exactly is revealed besides "the quorum was met"?

## Anonymity and cheap nos

- **What it is.** Anonymous signals mean a "no" (or a silence) has no social cost: nobody can see who declined. The same hiding removes a public attendance list, so a member who signed and then skipped cannot be shamed or penalized by name.
- **Stance.** Mixed. Dampens the social cost of declining, which is what makes conditional commitment honest. Also dampens accountability for no-shows, which is a cost of that same hiding.
- **Mechanism.** Booking-scoped nullifiers and anonymous threshold signatures, as in [frost-subscription-pool.md](frost-subscription-pool.md#anonymity-inherited-from-the-parent-design). What to do about the accountability gap is in [No-shows](#no-shows).
- **Failure mode.** Timing, location, or the venue's own list can still de-anonymize a person. If anonymity is weakened to punish no-shows, a "no" stops being cheap and the assurance game creeps back in.
- **Open question.** How much accountability can the group add without making a decline visible? The options and their tradeoffs are in the next section.

## No-shows

A yes that nobody honors is as bad, in a different way, as a yes that never comes. This section is about what happens after the quorum is met and someone does not appear. The pool doc already flags the problem and one optional direction (reward showing up) in [frost-subscription-pool.md](frost-subscription-pool.md#no-shows). The options below are design choices, not a settled rule. Effects on actual attendance are **unverified**.

- **What it is.** A member signals, takes a seat or counts toward a booking, and then does not come. Why that matters depends on the [opportunity kind](frost-subscription-pool.md#opportunity-kinds).
  - On an **excludable** good (a poker table, a golf tee time), a no-show wastes a scarce chair. Someone on the ordered waitlist was shut out of a seat that then sat empty. The group paid for a table that was not full.
  - On a **non-excludable** good (a band, a food truck), nobody is kept out, but turnout is lower than the signals promised. The money is already spent from the pool (or by a sponsor). The event still happens; it is just thinner than the quorum made it look, and the common-knowledge announcement promised a gathering that only partly arrived.
- **Stance.** The design dampens public accountability, because anonymity is what makes a "no" cheap. It needs some other way to harness the pressure to actually show up, or to release a seat in time, without a shame list.
- **The core tension.** The same hiding that removes the social cost of declining also removes the usual tools against a no-show. There is no public attendance list to slash against, no named person for the group to complain to, and — if we add the extra FROST hiding still marked **unverified** — co-signers may not know who skipped either. Reward, deposits, deadlines, private scores, and the agent can all try to close that gap. Each one spends a little of the anonymity or of the "yes is cheap" property to buy reliability.

### Options

None of these is required for a first version; the pool doc already says a first version can book without attendance credit. Each has a tradeoff.

- **Anonymous check-in proofs.** At the venue, a member produces a slot-scoped proof that they came — for example a QR code scan or a [nullifier](frost-subscription-pool.md#no-shows) bound to that booked slot — and earns credit or modest priority next time, rather than a public penalty for those who stay quiet. *Tradeoff:* this preserves namelessness on the happy path and rewards showing up, which is the direction the pool doc already leans toward. The proof itself can leak identity through timing, location, or the venue's list (**unverified** that it can be done cleanly). Credit can be too weak to change behavior, or strong enough to become a de-facto identity, as noted under [reciprocity](#reciprocity-reputation-and-check-in-credit).
- **A small refundable stake per seat.** Each seated member (especially on an excludable booking) posts a deposit with the signal; it is returned if they check in or release in time, and **forfeited to the shared pool** on a no-show. The stake should be the same for every seat, so it is not a bid and does not decide who sits. *Tradeoff:* a deposit is a real cost for failing to appear, and the forfeiture helps fund the next event. It also makes a yes more expensive, which can reintroduce first-mover hesitation and [discourage casual joiners](#failure-modes). The size of the stake is a policy choice and is **unverified**; this doc does not pick a number. A stake also has to be reconciled with equal dues and with [budget-gated eligibility](preferences.md#budget-gated-eligibility): a deposit above the remaining grant would lock cautious members out of the race.
- **Release-by deadline, with automatic waitlist promotion.** A seated member can drop before a stated cutoff; the seat goes to the next person on the [ordered waitlist](frost-subscription-pool.md#excludable). *Tradeoff:* this turns a no-show into a late release, which is exactly what an excludable table needs, and it costs no social exposure if the release is anonymous. Too late a cutoff, and the waitlisted member cannot make it. Too early, and people hold seats until the last minute or drop before they know their plans. How a promotion is bound into an already-started or completed FROST ceremony is already **unverified** in the pool doc.
- **Per-identity reliability scoring, with no public shaming.** The system keeps a *private* reputation score bound to the membership (the FROST share, not a public profile). A weak record can lower first-come priority or tighten grant eligibility for the next race; a strong record can restore it. Other members never see a name or a score. *Tradeoff:* this reintroduces accountability where anonymity removed it, without a shame list. It also reintroduces *identity* at the protocol layer, and it is a new sorting mechanism on top of budget and race speed: reliable regulars move forward, newcomers with no history look like a risk. A private score that affects eligibility can quietly reproduce the "good stuff accelerates away" pattern for a different reason. Binding a persistent score to an anonymous share without leaking it, and without making the score gameable, is **unverified**.
- **The agent as buffer.** The [server-side agent](#the-agent-as-social-buffer) can release a seat on the user's behalf when a calendar conflict appears, so the waitlist moves before the cutoff and the user never has to be the person who drops. *Tradeoff:* this is a good use of delegated asymmetry — the agent protects both the table and the user's face. The failure is principal-agent drift: the agent releases too eagerly (the user would have made it) or too late (the seat dies anyway), or it releases in a way the user did not authorize. When the agent may release without asking is an open preference question.

### Failure modes

- **Sybil re-entry.** If a no-show can leave the group and come back under a new membership, stakes, credits, and private scores do not stick. Equal dues and one share per member help only while membership itself is hard to reset. How strongly the group binds a person to a single share over time is **unverified**.
- **Collusion on check-in proofs.** A friend scans a QR for someone who stayed home, a proof is reused, or a venue operator "checks in" a table that is not all present. A proof that is easy to pass around stops meaning "this member came." Venue presence without identity leak, and resistance to a proxy check-in, are **unverified**.
- **Discouraging casual joiners.** Stakes, tight release deadlines, and reliability gates make signaling costlier. That fights the assurance-game design, where a yes is supposed to be cheap unless the threshold is met. A table of only highly reliable regulars can also crowd out newcomers, which stacks with the [status and sorting](#status-and-sorting) pressure already accepted on budget and race speed.

### Open questions

- Which of these options, or which combination, is the default, and does it differ for `excludable` and `non_excludable` bookings? A wasted seat argues harder for stakes, deadlines, and waitlist promotion than a thinner party does.
- How large may a refundable stake be before it scares off casual members or exceeds a cautious grant? No number is set here.
- Can a private reliability score stay private, and should it be allowed to change first-come order or grant eligibility at all, given that first-come and budget are already settled sorting rules?
- When may the agent release a seat without a push, and how is that shown to the user afterward?
- The already-open questions stand: check-in without leaking identity, and waitlist promotion into a FROST ceremony, both **unverified**.

## FOMO and race pressure

- **What it is.** For excludable goods, seats are a [first-come on-chain race](frost-subscription-pool.md#excludable): the first *k* valid inclusions lock chairs, the rest go on a waitlist, and front-running or MEV reordering is accepted as fine for these low-stakes goods. Combined with [budget-gated eligibility](preferences.md#budget-gated-eligibility), people who hesitate, or whose grant is too small, watch the good seats go to whoever could act immediately. Fear of missing out is the felt pressure. That effect is **unverified** as a measured result here.
- **Stance.** Harnesses urgency so tables actually fill, which is a counterweight to the waiting equilibrium. Does not try to dampen the race itself.
- **Mechanism.** On-chain inclusion order, an ordered waitlist, and a hard budget filter. Opportunities above the remaining grant are not entered in the race; they are shown as **"above your budget — raise to compete,"** so the cost of a cautious grant is visible instead of silent.
- **Failure mode.** Anxiety, over-granting just to keep up, bots or always-on agents that turn the race into a machine contest, and a waitlist that never moves. Accepting MEV is a stated tradeoff for low stakes; it would not travel unchanged to high-stakes goods.
- **Open question.** How visible should remaining seats, waitlist position, and "you lost this race" be? More visibility makes the pressure honest; it can also make the FOMO worse.

## Status and sorting

- **What it is.** Budget becomes a sorting mechanism. Users with bigger grants see more opportunities as actionable and win more first-come races. Regulars who watch the chain and signal immediately can crowd out newcomers. As Matt put it, the good stuff accelerates away from the cautious. That is a [deliberate choice](preferences.md#budget-gated-eligibility) in the spec, not an accident.
- **Stance.** Harnesses budget and attention as a filter. Optional fairness tools (rotation, check-in credit) can dampen regulars locking the table, but they do not undo grant-size sorting.
- **Failure mode.** The group stratifies into a well-funded, fast in-crowd and cautious outsiders. Newcomers never get seats. Equal *dues* can still sit next to unequal *grants*, which starts to look like pay-to-play even though a payment cannot buy a FROST share.
- **Open question.** Should any seats be reserved for newcomers, or should grant size and race speed remain the only filters? How visible should budget tiers be to other members?

## Reciprocity, reputation, and check-in credit

- **What it is.** People often feel they should return a seat, a yes, or a hosted night, and that a reputation for showing up should matter next time. Anonymity blocks the usual public reputation path, so the design offers a softer substitute: credit for an anonymous check-in, which can discount later dues or give modest priority. Whether that substitute actually carries reciprocity is **unverified**.
- **Stance.** Dampens public reputation (on purpose, because of anonymity). Harnesses a light, nameless form of reciprocity through optional credit.
- **Mechanism.** [Anonymous check-in credit](frost-subscription-pool.md#no-shows), the broader options in [No-shows](#no-shows), and the fact that tit-for-tat against a named person is not available.
- **Failure mode.** Credit is too weak, and no-shows continue. Or credit becomes a shadow reputation score that re-identifies people. Friends who wanted personal reciprocity feel the system is cold.
- **Open question.** Is nameless credit enough for a group that still thinks of itself as friends, or does some non-punitive, still-anonymous acknowledgment need to be visible to the group?

## Sponsorship and gift pressure

- **What it is.** On a [non-excludable](frost-subscription-pool.md#non_excludable) opportunity (a band, a food truck), a labeled sponsor may cover a dollar shortfall. A gift can unlock the event, and it can also create obligation, gratitude, status display, or an unspoken "don't complain, they paid."
- **Stance.** Harnesses generosity to clear a funding gap. Dampens vote-buying by keeping the sponsor *outside* the quorum: no extra FROST shares, no extra signals, and the booking is shown as sponsored, not as group consent.
- **Mechanism.** The labeled sponsored path in the subscription-pool doc. Exact sponsor-contract mechanics remain **unverified**.
- **Failure mode.** Social debt to the funder, implicit control over which events happen (only the nights they will pay for), stigma or prestige around the "sponsored" label, or a gift that is labeled in the contract and still felt as pressure in the room.
- **Open question.** How loud should the label be, and can a repeat sponsor still shape the calendar by choosing what to fund, even without a vote?

## The agent as social buffer

- **What it is.** The first-party agent can say yes or no on the user's behalf. Friends often meet a delegated decision — a grant, a preference, an auto-act, a budget label — rather than a face-to-face yes, no, or hesitation. That is **delegated asymmetry**: the agent can be faster than the human (it can win a race at 2 a.m.) or more cautious (it will not spend above the grant), and the human does not have to be the person who declines a friend. This buffer is part of the same theory as anonymous nos, applied at the interpersonal layer. It is a design claim, **unverified** as a measured social effect.
- **Stance.** Harnesses the buffer to lower the social cost of deciding, and to let the user compete in races they are not watching. The grant and the "ask me every time" switch are the dampeners: the human can take the buffer back.
- **Mechanism.** A server-side agent with [preferences](preferences.md), a [session-key grant](permissions.md), auto-act, budget-gated eligibility, and labeled above-budget cards. Other agents do not see raw preferences; they see protocol acts.
- **Failure mode.** Principal-agent drift: the agent is too eager or too cautious, and the user is surprised by commitments or by silences. Friends feel they cannot reach the person, only the policy. Delegated nos pile up and relationships cool. The buffer becomes a way to avoid people, not a way to coordinate with them.
- **Open question.** When must the agent show the human the no (or the yes) it sent? How much may the agent's pace and personality differ from what the user would do face to face, and should a friend ever be told "this was my agent, not me"?

## How the pressures work together

The assurance game is the problem the whole design is aimed at. Conditional commitment and anonymity make a yes safe and a no cheap. Prepaid dues and the announcement try to make "all hunt stag" the outcome people can actually expect. First-come seating and budget gating then add time and money pressure so the cautious do not hold a scarce chair by delaying; the cost of that pair is sorting and FOMO, which this spec accepts and makes visible. No-show tools and the sponsored path try to handle empty chairs and funding gaps without a public shame list. The agent sits in front of all of it, as the person-shaped buffer that applies the rules without making the user perform them in public.

A pressure the design does *not* want is money deciding *whether the group consented*. Equal dues, one share, one signal, and a labeled sponsor path are there to stop that. Money may decide *who can race* (grant size) and may gift a public good (sponsorship). It may not buy a quorum.

## Sources

- Amartya K. Sen, "Isolation, Assurance and the Social Rate of Discount," *Quarterly Journal of Economics* 81, no. 1 (February 1967): 112–124. [doi:10.2307/1879675](https://doi.org/10.2307/1879675).
- Brian Skyrms, "The Stag Hunt," [PDF](https://sites.socsci.uci.edu/~bskyrms/bio/papers/StagHunt.pdf) on Skyrms's UC Irvine page (retrieved 13 November 2026). The published book is *The Stag Hunt and the Evolution of Social Structure* (Cambridge University Press, 2003/2004), [doi:10.1017/CBO9781139165228](https://doi.org/10.1017/CBO9781139165228).
- Alexander Tabarrok, "The private provision of public goods via dominant assurance contracts," *Public Choice* 96, no. 3–4 (1998): 345–362. [doi:10.1023/A:1004957109535](https://doi.org/10.1023/A:1004957109535). [Author PDF](https://mason.gmu.edu/~atabarro/PrivateProvision.pdf).
- Michael Suk-Young Chwe, *Rational Ritual: Culture, Coordination, and Common Knowledge* (Princeton University Press, 2001; 2013 paperback with afterword, ISBN 9780691158280). [doi:10.23943/princeton/9780691158280.001.0001](https://doi.org/10.23943/princeton/9780691158280.001.0001). [Publisher page](https://press.princeton.edu/books/paperback/9780691158280/rational-ritual).
