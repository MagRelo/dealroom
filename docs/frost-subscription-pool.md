# FROST subscription pool: equal dues, quorum booking

This is an extension of the [FROST](https://www.rfc-editor.org/rfc/rfc9591.html) work already in this spec — the Chorus-inspired authority threshold, the comparison with mutual assurance contracts, and the [anonymous threshold](assurance-contracts.md#anonymous-threshold-everyone-knows-it-was-reached-nobody-knows-who) where everyone can verify that k-of-n was reached and nobody (at least no on-chain observer) learns who signed. It is a design proposal, not a v1 commitment and not an implementation. Example numbers below are Matt Lovan's; do not treat them as measured or optimized.

Credit and caveats for FROST itself stay where they are: [architecture.md](architecture.md#prior-art--inspiration), [FROST vs mutual assurance contracts](assurance-contracts.md#frost-vs-mutual-assurance-contracts), RFC 9591, and [Chorus](https://synthesis.mandate.md/projects/chorus-020a).

## Framing: everyone wants to get together, but it never happens

The premise is a coordination failure, not a conflict of interest. Everyone would rather do the thing together, but nobody wants to be the one who commits and gets stood up, so the safe move is to wait. Waiting is also a stable outcome, which is why the get-together never happens even though everyone wants it.

In the literature this is an **assurance game**, also called a **stag hunt**. Both "all hunt stag" (get together) and "all hunt hare" (wait, stay home) are equilibria. The stag outcome is better for everyone, but it is risky: if the others do not show up, the person who committed is worse off than if they had waited. Brian Skyrms, following Rousseau's story in the *Discourse on Inequality*, treats the stag hunt as a prototype of this kind of social contract; he notes that the same payoff structure is sometimes called an assurance game, following Amartya Sen (1967). Sources: Skyrms, "The Stag Hunt," [PDF from Skyrms's page](https://sites.socsci.uci.edu/~bskyrms/bio/papers/StagHunt.pdf); Skyrms, *The Stag Hunt and the Evolution of Social Structure* (Cambridge University Press, 2003/2004), [doi:10.1017/CBO9781139165228](https://doi.org/10.1017/CBO9781139165228); Sen, "Isolation, Assurance and the Social Rate of Discount," *Quarterly Journal of Economics* 81, no. 1 (1967): 112–124, [doi:10.2307/1879675](https://doi.org/10.2307/1879675).

The design answers that failure in three ways:

- **Conditional commitment.** "I'm in if eight others are" costs nothing unless the threshold is met, so there is no first-mover risk. That is the core of an **assurance contract**: contribute if and only if enough others do; otherwise you are not left holding the bag. In this spec that logic already lives in [assurance-contracts.md](assurance-contracts.md). Anonymity adds a further cut: a "no" (or a silence) has no social cost, because nobody can see who declined.
- **Dues paid up front.** Money already in the pool changes the payoff to waiting, because the dues are committed either way. That is in the same family as Alexander Tabarrok's **dominant assurance contract**, a modified assurance contract that makes contributing a dominant strategy — in Tabarrok's paper, by adding a refund bonus if the threshold is missed. Prepaid equal dues are a related commitment device, not a literal refund-bonus DAC. A full Tabarrok DAC would still add a bonus when a quorum fails. Source: Tabarrok, "The private provision of public goods via dominant assurance contracts," *Public Choice* 96 (1998): 345–362, [doi:10.1023/A:1004957109535](https://doi.org/10.1023/A:1004957109535), [author PDF](https://mason.gmu.edu/~atabarro/PrivateProvision.pdf).
- **Common knowledge when the quorum fills.** People need not only to be in, but to know that the others are in, and to know that the others know that, and so on. Michael Chwe's *Rational Ritual* argues that rituals and public announcements work because they create this **common knowledge**, which is what coordination requires. The moment the quorum is reached and the booking is announced — a public, verifiable FROST signature and a paid reservation — is where that comes from. Source: Chwe, *Rational Ritual: Culture, Coordination, and Common Knowledge* (Princeton University Press, 2001; 2013 paperback with afterword, ISBN 9780691158280), [doi:10.23943/princeton/9780691158280.001.0001](https://doi.org/10.23943/princeton/9780691158280.001.0001), [publisher page](https://press.princeton.edu/books/paperback/9780691158280/rational-ritual).

"Precondition game" is a useful informal name for this setup; it is **not** a standard term in the sources above.

The social pressures this design relies on — fear of committing alone, prepaid-dues commitment, the announcement that creates common knowledge, anonymity, no-shows, race and budget FOMO, sponsorship, and the agent as a social buffer — are laid out in [social-pressures.md](social-pressures.md).

## The model

A group of members (example: **25**) each pay the **same** subscription (example: **$10 per month**) into a shared pool (about **$250 per month**). Booking is not triggered by paying more. It is triggered only by a **quorum**: when **9 of the 25** (a full table) anonymously agree on a time, the booking (example: **$125**) is paid from the pool. That running example is an *excludable* opportunity (capped seats). The same pool can also fund a *non-excludable* one, such as a band or food truck; the rules switch on a `kind` field, below.

Money and consent are decoupled:

- The subscription is what funds the pot and encourages people to stay in the group. Everyone's monthly payment is the same, so a payment cannot buy extra influence.
- The FROST threshold is what *authorizes* a booking. Members produce one aggregate Schnorr signature over a chosen time slot (and, for a non-excludable opportunity, over a funded spend); that signature is what the pool contract checks before it pays.

This is the combination already sketched in the FROST section — a FROST-shared key over a pool, where each member's partial signature is their commitment, and k signatures execute a payment — applied to a recurring, equal-dues pot instead of a one-off pledge. It also fills in the anonymous-threshold assumption that "the pot already exists." Here the pot exists because everyone paid the same subscription.

FROST remains an *authority* threshold, not an economic one. The contract still has to hold the dues and enforce the spend limits; FROST only answers "did enough authorized members sign this?"

## Opportunity kinds

Each opportunity has a `kind` of `excludable` or `non_excludable`. The FROST quorum does a different job in each case. This matches the excludable-vs-public distinction already noted as a design question in [assurance-contracts.md](assurance-contracts.md#parameter-choices-design-not-settled).

### `excludable`

A **club good** with capped seats: a poker table, a golf tee time. The good is rival up to capacity, and people who are not seated can be kept out. Free-riding is not the main problem, because you either have a seat or you do not.

The **quorum is also the cap**. In the example, 9 is both "enough to book" and "no more chairs." The FROST signature still decides *whether* the table is booked: you need k distinct signals. Who sits, when more than k people want the same slot, is a separate **allocation** problem.

**Over-subscription is first-come.** The first k valid signals lock the seats. Later valid signals go on an **ordered waitlist**. If a seated member releases their seat, it goes to the next person in line. A signal therefore both counts toward the quorum and, if a chair is still open, holds that chair. The booking-scoped nullifier still limits a member to one slot in a window, so people cannot hold places in several slots at once. How a waitlist promotion is bound into an already-started or completed FROST ceremony is **unverified**.

The race is **on-chain**: seat and waitlist order is the order of on-chain inclusion, and front-running or MEV reordering is accepted as fine for these low-stakes goods. Agents whose remaining session-key grant is below the actionable price are not entered in that race; the listing is shown as above budget, not hidden. See [budget-gated eligibility](preferences.md#budget-gated-eligibility) and [social-pressures.md](social-pressures.md#fomo-and-race-pressure).

A sealed Vickrey (or other) bid was considered for this allocation and **rejected**, so that money does not decide who gets a seat.

**Fairness over time** still matters, because first-come can favor members who watch the list and signal immediately. Rotation or check-in credit (see [No-shows](#no-shows)) can remain optional fairness tools; they do not replace the first-come rule.

**Funding** can be per seat (only those seated pay, which is natural when only they benefit) or equal dues (which work if seats rotate fairly). The running $10-per-month example assumes the latter.

For this kind, FROST is a **seat-allocation** system: the threshold k is the table size, a successful signature assigns the seats, and extra would-be players are not added past the cap. Because FROST's k is fixed at distributed key generation, changing the table size later means a new DKG.

### `non_excludable`

A **public good** once it is provided: a band or a food truck for the whole party. Anyone present benefits whether or not they signaled. Extra people make it a better party; there is **no capacity cap** and nothing to allocate.

The main risk is **free-riding** ("I'll come either way, so why signal?"). Prepaid equal dues close that gap, because everyone has already paid their share.

The **threshold is in dollars**, with a **minimum number of distinct members**. You need enough money in the pool (example: the booking costs $125) *and* a floor of distinct signals so the event still represents group consent, not one person's taste. Extra signals past that floor are welcome; they do not bump anyone out.

The **labeled sponsored path** (see below) is a good fit here. A gift that covers the band does not shut anyone out, so it can unlock the event as long as it is not counted as quorum votes and is shown as sponsored.

For this kind, FROST is a **funding trigger**, not a seating chart: the signature authorizes a spend once the dollar target is met and at least k distinct members have signed. The dollar check is a contract rule on the pot (and on any sponsor funds). k is a consent floor and can be smaller than a "full table." Changing k still requires a new DKG; changing the dollar target does not.

### How `kind` switches the FROST rules

| | `excludable` | `non_excludable` |
| --- | --- | --- |
| What the good is | Club good, capped seats | Public good, no seat cap |
| What FROST's k is | Capacity and quorum together (seat allocation) | Minimum distinct members (funding trigger / consent floor) |
| Over-subscription | First k valid signals get seats; ordered waitlist; a released seat goes to the next in line | Not applicable; extra signals are fine |
| Dollar target | Price of the reservation, paid when k seats are filled | The primary threshold; also require k distinct members |
| Sponsored path | Allowed, but it must not buy a seat or an extra share; label it | A natural way to cover a dollar shortfall; label it, no extra votes |
| Fairness tool | Rotation or check-in credit so regulars do not lock the table | Equal dues already spread the cost |

The same pool, shares, and booking-scoped nullifier can serve both kinds. The opportunity record chooses the rule set.

## Why equal dues, and why not a secret large funder

On a typical chain, **amounts leak**. A single $100 deposit in a world of $10 dues is obvious, and a payment trail can point back to a person. More important than secrecy: if one person could fund the whole $125 (or signal many times), the count would no longer mean "nine members want this." It would mean "someone wanted it enough to pay." That breaks the quorum, especially for an `excludable` table.

So the quorum path **disallows** unequal payments and **disallows** extra votes. One subscription, one membership, one FROST share, one signal per booking (see below).

A person who simply wants to pay for the table or the band can still do it, but only as a separate, **labeled "sponsored"** path *outside* the quorum. Sponsorship can unlock a booking from other funds; the group should see that it was sponsored, not that a quorum of members agreed. A sponsor must not receive extra FROST shares or extra signals. Exact sponsor-contract mechanics are **unverified**.

## One signal per member per booking

The quorum is a headcount, not a weighted vote. Each member may help a given booking at most once.

Vanilla FROST already gives each member a single key share, which stops "one person, many shares" if membership and shares stay 1:1. It does not, by itself, stop a member from joining **two parallel signing ceremonies** for two competing time slots in the same booking window. The first slot to complete would win, but the same person would have counted toward two attempts.

So each booking window also needs a **nullifier scoped to that booking** (not to a single slot): a unique, unlinkable tag derived from the member's secret and the booking id, in the style already described for [Semaphore-style membership proofs](assurance-contracts.md#anonymous-threshold-everyone-knows-it-was-reached-nobody-knows-who). A second signal in the same window is rejected without naming the person. Official Semaphore docs on [nullifiers](https://docs.semaphore.pse.dev/guides/proofs) are the prior art for this pattern; using it next to FROST is a design combination, not a claim that FROST provides nullifiers on its own. How to bind a booking-scoped nullifier into a live FROST ceremony (and the gas for that) is **unverified**.

For `excludable` opportunities, this is also the first line of defense against hedging across slots; a first-come seat lock, above, is the stronger version of that.

## Multiple time slots

Members may be offered several proposed times. Each slot is a distinct FROST message (for example, "book slot Tuesday 7pm, pay $125 from the pool").

- Members choose at most one slot in the window (enforced by the booking-scoped nullifier). For `excludable` slots, a valid signal locks a seat if one is open, or else a place on the waitlist.
- The **first slot to reach a valid quorum signature** is booked, and the pool pays. For `excludable`, that means k seated signatures; for `non_excludable`, the dollar target plus at least k distinct members.
- The other slots are **released**: further signatures for them are ignored, and members who had not yet signed are free. Whether a member who already signed the losing slot should get their nullifier back so they can join a later window is a policy choice and is **unverified**.

FROST's threshold k is fixed at distributed key generation (the Shamir degree is `(MIN_PARTICIPANTS - 1)`; see RFC 9591). A quorum of 9 out of 25 therefore has to be chosen when shares are created. Changing the table size or the consent floor later means a new DKG, not a parameter tweak. That is the same constraint already noted in the anonymous-threshold section. A non-excludable dollar target can change without a new DKG.

## Pool rules

The pool is a recurring account, not a one-shot escrow. After dues land, at least these policies need to be explicit. They are not settled here:

- **Leftovers** at the end of a month: roll them into the next month, refund them equally, or hold them toward a later, larger event.
- **A monthly cap on bookings**, so a burst of quorums cannot drain the pot faster than dues refill it. With the example numbers, about $250 covers at most two $125 bookings; the cap should be written down rather than left implicit.
- **Who may propose slots**, and when a window closes if no slot reaches quorum.
- **Underfunding.** If dues are missed and the pot is below the booking price, no booking pays, even if enough members sign — unless a labeled sponsor covers the gap on a `non_excludable` opportunity. FROST does not create funds.

Refunds of unused dues, if any, are a contract rule. As the parent FROST section says, FROST alone does not provide refunds.

## No-shows

Because the signers are anonymous — at least to on-chain observers, and, if we add the extra hiding already flagged as **unverified** for FROST, to co-signers as well — the group cannot penalize a person who signed and then skipped. There is no public attendance list to slash against. That tension, why it bites differently on excludable vs non-excludable bookings, and a wider set of options (check-in credit, a refundable seat stake, a release deadline with waitlist promotion, a private reliability score, and the agent releasing a seat) are in [social-pressures.md](social-pressures.md#no-shows).

A workable starting direction is to **reward showing up**, not to punish absence:

- An **anonymous check-in** at the event (another nullifier, scoped to that booked slot) proves a member attended without naming them.
- Check-in can earn **credit** toward a future month (a dues discount, or, especially for `excludable` tables, modest priority in the next slot list) rather than a penalty for those who stay quiet.

Whether check-in can be done without leaking identity through timing, location, or the venue's own list is **unverified**. This is optional; a first version can book without attendance credit.

## Anonymity, inherited from the parent design

The booking signature should work like the anonymous threshold: everyone can see that the quorum was reached for a slot, and an on-chain observer who sees one aggregate FROST signature cannot tell which members signed (RFC 9591; Chorus's on-chain signer-privacy claim). The eligible set of members, and the fact of equal monthly dues, may be public. That is how shares and the pot work. The public announcement of a filled quorum is also the common-knowledge step in the framing above.

The known FROST gap still applies: standard ceremonies reveal participants to the coordinator and often to co-signers. Hiding signers from each other still needs something extra (blinding, a mix, or a Semaphore-style signal in front of the signing round). That remains **unverified** as a practical, safe deployment, including on the [active transport](transport.md).

Transaction metadata (timing of dues, timing of signatures) can also leak. Amounts already leak, which is why dues are uniform and large one-off funders are kept off the quorum path.

## What this is not

- Not a v1 LightForest assurance contract. v1 pledges remain each party's own stake into escrow, with refunds if K is missed.
- Not a way for one member to quietly cover the bill and have it read as group consent.
- Not a settled contract spec. On-chain FROST still needs a Schnorr verifier (or a precompile). Chorus's reported ~5,300 gas verifier on Base is still **unverified** here, as in the parent doc.

Open policy choices (leftovers, the booking cap, no-show options in [social-pressures.md](social-pressures.md#no-shows), waitlist promotion after a booking, sponsor mechanics, and hiding signers from co-signers) belong with the other FROST questions until someone picks them.

## Sources

- Amartya K. Sen, "Isolation, Assurance and the Social Rate of Discount," *Quarterly Journal of Economics* 81, no. 1 (February 1967): 112–124. [doi:10.2307/1879675](https://doi.org/10.2307/1879675).
- Brian Skyrms, "The Stag Hunt," [PDF](https://sites.socsci.uci.edu/~bskyrms/bio/papers/StagHunt.pdf) on Skyrms's UC Irvine page (retrieved 13 November 2026). The published book is *The Stag Hunt and the Evolution of Social Structure* (Cambridge University Press, 2003/2004), [doi:10.1017/CBO9781139165228](https://doi.org/10.1017/CBO9781139165228).
- Alexander Tabarrok, "The private provision of public goods via dominant assurance contracts," *Public Choice* 96, no. 3–4 (1998): 345–362. [doi:10.1023/A:1004957109535](https://doi.org/10.1023/A:1004957109535). [Author PDF](https://mason.gmu.edu/~atabarro/PrivateProvision.pdf).
- Michael Suk-Young Chwe, *Rational Ritual: Culture, Coordination, and Common Knowledge* (Princeton University Press, 2001; 2013 paperback with afterword, ISBN 9780691158280). [doi:10.23943/princeton/9780691158280.001.0001](https://doi.org/10.23943/princeton/9780691158280.001.0001). [Publisher page](https://press.princeton.edu/books/paperback/9780691158280/rational-ritual).
