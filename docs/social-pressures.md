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

## Anonymity, cheap nos, and no-shows

- **What it is.** Anonymous signals mean a "no" (or a silence) has no social cost: nobody can see who declined. The same hiding removes a public attendance list, so a member who signed and then skipped cannot be shamed or penalized by name.
- **Stance.** Mixed. Dampens the social cost of declining, which is what makes conditional commitment honest. Also dampens accountability for no-shows, which is a cost of that same hiding.
- **Mechanism.** Booking-scoped nullifiers and anonymous threshold signatures, as in [frost-subscription-pool.md](frost-subscription-pool.md#anonymity-inherited-from-the-parent-design). Optional **anonymous check-in credit** tries to reward showing up without naming anyone, rather than punish absence.
- **Failure mode.** Chronic no-shows rot the group because there is no one to hold to account. Timing, location, or the venue's own list can still de-anonymize a person. Check-in credit might be too weak to matter, or strong enough to become a de-facto identity.
- **Open question.** Can check-in credit change behavior while staying anonymous, and can check-in itself be done without leaking identity? Already marked **unverified** in the pool doc.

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
- **Mechanism.** [Anonymous check-in credit](frost-subscription-pool.md#no-shows), and the fact that tit-for-tat against a named person is not available.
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

The assurance game is the problem the whole design is aimed at. Conditional commitment and anonymity make a yes safe and a no cheap. Prepaid dues and the announcement try to make "all hunt stag" the outcome people can actually expect. First-come seating and budget gating then add time and money pressure so the cautious do not hold a scarce chair by delaying; the cost of that pair is sorting and FOMO, which this spec accepts and makes visible. Credit and the sponsored path are narrow tools for no-shows and funding gaps. The agent sits in front of all of it, as the person-shaped buffer that applies the rules without making the user perform them in public.

A pressure the design does *not* want is money deciding *whether the group consented*. Equal dues, one share, one signal, and a labeled sponsor path are there to stop that. Money may decide *who can race* (grant size) and may gift a public good (sponsorship). It may not buy a quorum.

## Sources

- Amartya K. Sen, "Isolation, Assurance and the Social Rate of Discount," *Quarterly Journal of Economics* 81, no. 1 (February 1967): 112–124. [doi:10.2307/1879675](https://doi.org/10.2307/1879675).
- Brian Skyrms, "The Stag Hunt," [PDF](https://sites.socsci.uci.edu/~bskyrms/bio/papers/StagHunt.pdf) on Skyrms's UC Irvine page (retrieved 13 November 2026). The published book is *The Stag Hunt and the Evolution of Social Structure* (Cambridge University Press, 2003/2004), [doi:10.1017/CBO9781139165228](https://doi.org/10.1017/CBO9781139165228).
- Alexander Tabarrok, "The private provision of public goods via dominant assurance contracts," *Public Choice* 96, no. 3–4 (1998): 345–362. [doi:10.1023/A:1004957109535](https://doi.org/10.1023/A:1004957109535). [Author PDF](https://mason.gmu.edu/~atabarro/PrivateProvision.pdf).
- Michael Suk-Young Chwe, *Rational Ritual: Culture, Coordination, and Common Knowledge* (Princeton University Press, 2001; 2013 paperback with afterword, ISBN 9780691158280). [doi:10.23943/princeton/9780691158280.001.0001](https://doi.org/10.23943/princeton/9780691158280.001.0001). [Publisher page](https://press.princeton.edu/books/paperback/9780691158280/rational-ritual).
