> **Archived — not the current design.** Kept as prior art. See [prior-art/README.md](README.md) for why it was archived and [the main README](../README.md) for the current design.

# FROST subscription pool: equal dues, quorum booking

This is an extension of the [FROST](https://www.rfc-editor.org/rfc/rfc9591.html) work already in this spec — the Chorus-inspired authority threshold, the comparison with mutual assurance contracts, and the [anonymous threshold](assurance-contracts.md#anonymous-threshold-everyone-knows-it-was-reached-nobody-knows-who) where the group can see that enough people are in, without anyone being singled out as having said yes or no. It is a design proposal, **not a v1 commitment**, and not an implementation. v1 coordination is lighter: each member's agent tends a [recurring external subscription](opportunity-discovery.md) and posts a small in/out/paid/lineup status in the group chat. A shared pot and a FROST quorum to book from it can come later. Example numbers below are Matt Lovan's; do not treat them as measured or optimized.

Credit and caveats for FROST itself stay where they are: [architecture.md](architecture.md#prior-art--inspiration), [FROST vs mutual assurance contracts](assurance-contracts.md#frost-vs-mutual-assurance-contracts), RFC 9591, and [Chorus](https://synthesis.mandate.md/projects/chorus-020a).

## Framing: everyone wants to get together, but it never happens

The premise is a familiar one among friends: everyone would rather do the thing together, but nobody wants to be the one who commits and gets stood up, so waiting feels safer. Waiting is also an easy place to land, which is why the get-together never happens even though everyone wants it. This is not a fight; it is the awkwardness of going first.

In the literature that awkwardness is an **assurance game**, also called a **stag hunt** (Sen 1967; Skyrms, following Rousseau — sources below). The design answers it with a few social nudges, not with a formula for dividing things up:

- **A yes that is safe.** "I'm in if eight others are" costs nothing unless enough friends are in too, so going first is no longer a risk. That is the core of an **assurance contract**, already in [assurance-contracts.md](assurance-contracts.md). Social cover adds a further cut: a "no" (or a silence) costs nothing, because nobody has to be seen as the one who declined.
- **Dues already in the pot.** Once the monthly dues are in, saying yes is easier, because the money is there either way. That nudge is in the spirit of Tabarrok's dominant assurance contract, though prepaid equal dues are not his refund-bonus version (Tabarrok 1998; sources below).
- **The shared moment of *we're doing this*.** People need not only to be in, but to feel that the others are in too. When the quorum fills and the booking is announced — a reservation is paid, the night is on — that is the moment the gathering becomes real. Chwe's *Rational Ritual* is about that kind of shared knowledge (sources below).

"Precondition game" is a useful informal name for this setup; it is **not** a standard term in the sources above.

The social nudges this design relies on — the awkwardness of going first, dues already in the pot, the announcement, a no that costs nothing, empty chairs, a little urgency and a budget the agent can use, a gift toward the night, and the agent as a buffer — are laid out in [social-pressures.md](social-pressures.md).

## The model

A group of members (example: **25**) each pay the **same** subscription (example: **$10 per month**) into a shared pool (about **$250 per month**). Booking is not triggered by paying more. It is triggered only by a **quorum**: when **9 of the 25** (a full table) agree on a time, without anyone being singled out, the booking (example: **$125**) is paid from the pool. That running example is a night with limited chairs. The same pool can also fund a night that is open to everyone who comes, such as a band or food truck; the rules switch on a `kind` field, below.

Money and a yes mean different things, on purpose:

- The subscription is what funds the pot and gives people a reason to stay in the group. Everyone's monthly payment is the same, so a payment cannot buy an extra say.
- The FROST threshold is what *authorizes* a booking. It answers a social question — "are enough of us in?" — with one aggregate signature over a chosen time (and, for an open night, over a funded spend). That signature is what the pool contract checks before it pays.

This is the combination already sketched in the FROST section — a shared key over a pool, where each member's partial signature is their yes, and enough yeses pay the bill — applied to a recurring, equal-dues pot instead of a one-off pledge. It also fills in the anonymous-threshold assumption that "the pot already exists." Here the pot exists because everyone paid the same subscription.

FROST still only answers "did enough members sign this?" The contract still has to hold the dues and the spend limits.

## Opportunity kinds

Each opportunity has a `kind` of `excludable` or `non_excludable`. The quorum does a different social job in each case. This matches a distinction already noted as a design question in [assurance-contracts.md](assurance-contracts.md#parameter-choices-design-not-settled).

### `excludable`

A night with **limited chairs**: a poker table, a golf tee time. Some friends will be seated and some will not. The problem is not that people will come without chipping in; it is that a chair is scarce, and filling it should not feel like a contest with a price.

The **quorum is also the size of the table**. In the example, 9 is both "enough of us to book" and "no more chairs." The signature still decides *whether* the table is on: you need k distinct yeses. Who sits, when more than k people want the same night, is just who said yes first.

**Over-subscription is first-come.** The first k valid signals take the seats. Later yeses go on an **ordered waitlist**. If someone lets go of a seat, it goes to the next friend in line. A yes therefore both helps make the night real and, if a chair is still open, holds that chair. Each person can only signal once in a booking window, so they are not holding two times at once. How a waitlist handoff is bound into an already-booked table is **unverified**.

Seat and waitlist order is the order those yeses land on-chain. That is simply how "first" is decided. Agents whose available balance is below what the night would cost are not entered for a chair they cannot actually take; the listing is shown as above budget, not hidden. See [budget-gated eligibility](preferences.md#budget-gated-eligibility) and [social-pressures.md](social-pressures.md#a-little-urgency-and-a-budget-you-can-actually-use).

A sealed Vickrey (or other) bid was considered for this and **rejected**, so that money does not decide who gets a seat.

**Fairness over time** still matters, because first-come can favor friends who are quicker to say yes. Rotation or a quiet thank-you for showing up (see [No-shows](#no-shows)) can remain optional, gentle tools; they do not replace first-come.

**Funding** can be per seat (only those seated pay, which is natural when only they benefit) or equal dues (which work if chairs rotate fairly). The running $10-per-month example assumes the latter.

For this kind, the FROST quorum is the table: once enough friends say yes, those seats are the ones that are booked, and extra would-be players wait their turn. Because FROST's k is fixed at distributed key generation, changing the table size later means a new DKG.

### `non_excludable`

A night **open to everyone who comes**: a band or a food truck for the whole party. Extra people make it a better night; there is **no chair limit** and no one to keep out.

The main hesitation is "I'll come either way, so why say I'm in?" Prepaid equal dues ease that, because everyone has already chipped in. A yes is about wanting the night, not about paying at the door.

The **threshold is in dollars**, with a **minimum number of distinct members**. You need enough money in the pool (example: the booking costs $125) *and* enough friends signaling so the night still feels like a group yes, not one person's taste. Extra yeses past that floor are welcome; they do not bump anyone out.

The **labeled sponsored path** (see below) is a good fit here. A gift that covers the band does not shut anyone out, so it can unlock the night as long as it is not counted as extra yeses and is shown as a gift.

For this kind, the FROST quorum is a funding trigger and a consent floor: the signature authorizes a spend once the pot covers the cost and at least k friends have said yes. The dollar check is a contract rule on the pot (and on any gift). k can be smaller than a "full table." Changing k still requires a new DKG; changing the dollar target does not.

### How `kind` switches the FROST rules

| | `excludable` | `non_excludable` |
| --- | --- | --- |
| What the night is | Limited chairs | Open to everyone who comes |
| What FROST's k is | Enough friends for a full table | A floor of yeses, plus enough in the pot |
| When more people want in | First k yeses get seats; an ordered waitlist; a released seat goes to the next friend | Not a problem; extra yeses are welcome |
| Dollar target | Price of the reservation, paid when the table fills | The main threshold; also require k distinct yeses |
| A gift toward the night | Allowed, but it must not buy a seat or an extra say; label it | A natural way to cover a shortfall; label it, no extra say |
| A gentle fairness tool | Rotation or a thank-you for coming, so the same friends do not always fill the table | Equal dues already spread the cost |

The same pool, shares, and one-signal-per-booking rule can serve both kinds. The opportunity record chooses the rule set.

## Why equal dues, and why not a secret large funder

If one person could fund the whole $125 (or say yes many times), the count would no longer mean "enough of us want this." It would mean "someone wanted it enough to pay." That breaks the feeling of a group yes, especially for a table with limited chairs.

So the quorum path **disallows** unequal payments and **disallows** extra votes. One subscription, one membership, one FROST share, one signal per booking (see below).

A person who simply wants to pay for the table or the band can still do it, but only as a separate, **labeled "sponsored"** path *outside* the quorum. The gift can unlock a booking from other funds; the group should see that it was a gift, not that a quorum of friends agreed. A sponsor must not receive extra FROST shares or extra signals. Exact sponsor-contract mechanics are **unverified**.

(On a typical chain, amounts also happen to leak, which is a second, narrower reason to keep dues uniform. The social reason is the one that matters here.)

## One signal per member per booking

The quorum is a headcount of people, not a weighted vote. Each friend may help a given booking at most once, so a yes is one person's yes.

Vanilla FROST already gives each member a single key share, which keeps membership and say 1:1 if shares stay 1:1. It does not, by itself, stop someone from saying yes to two competing times in the same window. The first slot to fill would win, but the same person would have counted twice.

So each booking window also needs a **tag scoped to that booking** (not to a single slot): a unique, unlinkable tag derived from the member's secret and the booking id, in the style already described for [anonymous threshold signals](assurance-contracts.md#anonymous-threshold-everyone-knows-it-was-reached-nobody-knows-who). A second signal in the same window is set aside without naming the person. Official Semaphore docs on [nullifiers](https://docs.semaphore.pse.dev/guides/proofs) are the prior art for this pattern; using it next to FROST is a design combination, not a claim that FROST provides these tags on its own. How to bind a booking-scoped tag into a live FROST ceremony (and the gas for that) is **unverified**.

For nights with limited chairs, this is also how a friend avoids holding two times at once; a first-come seat lock, above, is the stronger version of that.

## Multiple time slots

Members may be offered several proposed times. Each slot is a distinct FROST message (for example, "book slot Tuesday 7pm, pay $125 from the pool").

- Members choose at most one slot in the window (enforced by the booking-scoped tag). For nights with limited chairs, a valid yes locks a seat if one is open, or else a place on the waitlist.
- The **first slot to reach a valid quorum signature** is booked, and the pool pays. For limited chairs, that means k seated yeses; for an open night, the dollar target plus at least k distinct friends.
- The other slots are **released**: further signatures for them are ignored, and members who had not yet signed are free. Whether a member who already signed the losing slot should get their tag back so they can join a later window is a policy choice and is **unverified**.

FROST's threshold k is fixed at distributed key generation (the Shamir degree is `(MIN_PARTICIPANTS - 1)`; see RFC 9591). A quorum of 9 out of 25 therefore has to be chosen when shares are created. Changing the table size or the consent floor later means a new DKG, not a parameter tweak. That is the same constraint already noted in the anonymous-threshold section. A dollar target for an open night can change without a new DKG.

## Pool rules

The pool is a recurring account, not a one-shot escrow. After dues land, at least these policies need to be explicit. They are not settled here:

- **Leftovers** at the end of a month: roll them into the next month, refund them equally, or hold them toward a later, larger event.
- **A monthly cap on bookings**, so a burst of nights cannot drain the pot faster than dues refill it. With the example numbers, about $250 covers at most two $125 bookings; the cap should be written down rather than left implicit.
- **Who may propose times**, and when a window closes if no slot reaches quorum.
- **Underfunding.** If dues are missed and the pot is below the booking price, no booking pays, even if enough members sign — unless a labeled gift covers the gap on an open night. FROST does not create funds.

Refunds of unused dues, if any, are a contract rule. As the parent FROST section says, FROST alone does not provide refunds.

## No-shows

Among friends, an empty chair is a disappointment, not a case for a public call-out. Someone on the waitlist may have missed a night they wanted, or the party may be thinner than it felt when everyone said they were in. Because a yes is allowed to be quiet, there is also no attendance list to read from. That tension, and the gentler options — a reminder, the agent releasing a seat, a waitlist handoff, a quiet thank-you for coming — are in [social-pressures.md](social-pressures.md#no-shows).

A workable starting direction is to **thank people for showing up**, not to punish absence:

- A **quiet check-in** at the event (another tag, scoped to that booked slot) can mark that a member came without naming them.
- Check-in can earn **credit** toward a future month (a dues discount, or, especially for a limited table, modest priority next time) as a small thanks, rather than a penalty for those who stay quiet.

Whether check-in can stay a thank-you, and not feel like a roll call (including through timing, location, or the venue's own list), is **unverified**. This is optional; a first version can book without attendance credit.

## Anonymity, inherited from the parent design

The point of the cover is social: the group can see that the table is on, and nobody has to be singled out as having said yes, or as having held back. The public announcement of a filled quorum is also the *we're doing this* moment in the framing above. The eligible set of members, and the fact of equal monthly dues, may be public. That is how shares and the pot work.

Technically, that cover looks like the anonymous threshold: an on-chain observer who sees one aggregate FROST signature cannot tell which members signed (RFC 9591; Chorus's on-chain signer-privacy claim). The known FROST gap still matters here socially: standard ceremonies reveal participants to the coordinator and often to co-signers, which would let friends see who held back. Hiding signers from each other still needs something extra (blinding, a mix, or a Semaphore-style signal in front of the signing round). That remains **unverified** as a practical, safe deployment, including once a communication layer is chosen. See [transport.md](../docs/communication.md).

Transaction metadata (timing of dues, timing of signatures) can also leak, and amounts already leak, which is a narrower reason to keep dues uniform. The social reason — a yes should mean a person wanted it — is the one that matters.

## What this is not

- Not a v1 LightForest assurance contract. v1 pledges remain each party's own stake into escrow, with refunds if K is missed.
- Not a way for one member to quietly cover the bill and have it read as a group yes.
- Not a settled contract spec. On-chain FROST still needs a Schnorr verifier (or a precompile). Chorus's reported ~5,300 gas verifier on Base is still **unverified** here, as in the parent doc.

Open policy choices (leftovers, the booking cap, the gentle no-show options in [social-pressures.md](social-pressures.md#no-shows), waitlist handoff after a booking, sponsor mechanics, and keeping a decline from being visible to co-signers) belong with the other FROST questions until someone picks them.

## Sources

- Amartya K. Sen, "Isolation, Assurance and the Social Rate of Discount," *Quarterly Journal of Economics* 81, no. 1 (February 1967): 112–124. [doi:10.2307/1879675](https://doi.org/10.2307/1879675).
- Brian Skyrms, "The Stag Hunt," [PDF](https://sites.socsci.uci.edu/~bskyrms/bio/papers/StagHunt.pdf) on Skyrms's UC Irvine page (retrieved 13 November 2026). The published book is *The Stag Hunt and the Evolution of Social Structure* (Cambridge University Press, 2003/2004), [doi:10.1017/CBO9781139165228](https://doi.org/10.1017/CBO9781139165228).
- Alexander Tabarrok, "The private provision of public goods via dominant assurance contracts," *Public Choice* 96, no. 3–4 (1998): 345–362. [doi:10.1023/A:1004957109535](https://doi.org/10.1023/A:1004957109535). [Author PDF](https://mason.gmu.edu/~atabarro/PrivateProvision.pdf).
- Michael Suk-Young Chwe, *Rational Ritual: Culture, Coordination, and Common Knowledge* (Princeton University Press, 2001; 2013 paperback with afterword, ISBN 9780691158280). [doi:10.23943/princeton/9780691158280.001.0001](https://doi.org/10.23943/princeton/9780691158280.001.0001). [Publisher page](https://press.princeton.edu/books/paperback/9780691158280/rational-ritual).
