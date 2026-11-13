# FROST subscription pool: equal dues, quorum booking

This is an extension of the [FROST](https://www.rfc-editor.org/rfc/rfc9591.html) work already in this spec — the Chorus-inspired authority threshold, the comparison with mutual assurance contracts, and the [anonymous threshold](assurance-contracts.md#anonymous-threshold-everyone-knows-it-was-reached-nobody-knows-who) where everyone can verify that k-of-n was reached and nobody (at least no on-chain observer) learns who signed. It is a design proposal, not a v1 commitment and not an implementation. Example numbers below are Matt Lovan's; do not treat them as measured or optimized.

Credit and caveats for FROST itself stay where they are: [architecture.md](architecture.md#prior-art--inspiration), [FROST vs mutual assurance contracts](assurance-contracts.md#frost-vs-mutual-assurance-contracts), RFC 9591, and [Chorus](https://synthesis.mandate.md/projects/chorus-020a).

## The model

A group of members (example: **25**) each pay the **same** subscription (example: **$10 per month**) into a shared pool (about **$250 per month**). Booking is not triggered by paying more. It is triggered only by a **quorum**: when **9 of the 25** (a full table) anonymously agree on a time, the booking (example: **$125**) is paid from the pool.

Money and consent are decoupled:

- The subscription is what funds the pot and encourages people to stay in the group. Everyone's monthly payment is the same, so a payment cannot buy extra influence.
- The FROST threshold is what *authorizes* a booking. Nine members produce one aggregate Schnorr signature over a chosen time slot; that signature is what the pool contract checks before it pays.

This is the combination already sketched in the FROST section — a FROST-shared key over a pool, where each member's partial signature is their commitment, and k signatures execute a payment — applied to a recurring, equal-dues pot instead of a one-off pledge. It also fills in the anonymous-threshold assumption that "the pot already exists." Here the pot exists because everyone paid the same subscription.

FROST remains an *authority* threshold, not an economic one. The contract still has to hold the dues and enforce the spend limits; FROST only answers "did nine authorized members sign this slot?"

## Why equal dues, and why not a secret large funder

On a typical chain, **amounts leak**. A single $100 deposit in a world of $10 dues is obvious, and a payment trail can point back to a person. More important than secrecy: if one person could fund the whole $125 (or signal many times), the count would no longer mean "nine members want this." It would mean "someone wanted it enough to pay." That breaks the quorum.

So the quorum path **disallows** unequal payments and **disallows** extra votes. One subscription, one membership, one FROST share, one signal per booking (see below).

A person who simply wants to pay for the table can still do it, but only as a separate, **labeled "sponsored"** path *outside* the quorum. Sponsorship can unlock a booking from other funds; the group should see that it was sponsored, not that nine members agreed. A sponsor must not receive extra FROST shares or extra signals. Exact sponsor-contract mechanics are **unverified**.

## One signal per member per booking

The quorum is a headcount, not a weighted vote. Each member may help a given booking at most once.

Vanilla FROST already gives each member a single key share, which stops "one person, many shares" if membership and shares stay 1:1. It does not, by itself, stop a member from joining **two parallel signing ceremonies** for two competing time slots in the same booking window. The first slot to complete would win, but the same person would have counted toward two attempts.

So each booking window also needs a **nullifier scoped to that booking** (not to a single slot): a unique, unlinkable tag derived from the member's secret and the booking id, in the style already described for [Semaphore-style membership proofs](assurance-contracts.md#anonymous-threshold-everyone-knows-it-was-reached-nobody-knows-who). A second signal in the same window is rejected without naming the person. Official Semaphore docs on [nullifiers](https://docs.semaphore.pse.dev/guides/proofs) are the prior art for this pattern; using it next to FROST is a design combination, not a claim that FROST provides nullifiers on its own. How to bind a booking-scoped nullifier into a live FROST ceremony (and the gas for that) is **unverified**.

## Multiple time slots

Members may be offered several proposed times. Each slot is a distinct FROST message (for example, "book slot Tuesday 7pm, pay $125 from the pool").

- Members choose at most one slot in the window (enforced by the booking-scoped nullifier).
- The **first slot to reach a valid 9-of-25 signature** is booked, and the pool pays.
- The other slots are **released**: further signatures for them are ignored, and members who had not yet signed are free. Whether a member who already signed the losing slot should get their nullifier back so they can join a later window is a policy choice and is **unverified**.

FROST's threshold k is fixed at distributed key generation (the Shamir degree is `(MIN_PARTICIPANTS - 1)`; see RFC 9591). A quorum of 9 out of 25 therefore has to be chosen when shares are created. Changing the table size later means a new DKG, not a parameter tweak. That is the same constraint already noted in the anonymous-threshold section.

## Pool rules

The pool is a recurring account, not a one-shot escrow. After dues land, at least these policies need to be explicit. They are not settled here:

- **Leftovers** at the end of a month: roll them into the next month, refund them equally, or hold them toward a later, larger event.
- **A monthly cap on bookings**, so a burst of quorums cannot drain the pot faster than dues refill it. With the example numbers, about $250 covers at most two $125 bookings; the cap should be written down rather than left implicit.
- **Who may propose slots**, and when a window closes if no slot reaches 9.
- **Underfunding.** If dues are missed and the pot is below $125, no booking pays, even if nine members sign. FROST does not create funds.

Refunds of unused dues, if any, are a contract rule. As the parent FROST section says, FROST alone does not provide refunds.

## No-shows

Because the 9 are anonymous — at least to on-chain observers, and, if we add the extra hiding already flagged as **unverified** for FROST, to co-signers as well — the group cannot penalize a person who signed and then skipped. There is no public attendance list to slash against.

A workable direction is to **reward showing up**, not to punish absence:

- An **anonymous check-in** at the event (another nullifier, scoped to that booked slot) proves a member attended without naming them.
- Check-in can earn **credit** toward a future month (a dues discount, or a modest priority in the next slot list) rather than a penalty for those who stay quiet.

Whether check-in can be done without leaking identity through timing, location, or the venue's own list is **unverified**. This is optional; a first version can book without attendance credit.

## Anonymity, inherited from the parent design

The booking signature should work like the anonymous threshold: everyone can see that 9-of-25 was reached for a slot, and an on-chain observer who sees one aggregate FROST signature cannot tell which nine signed (RFC 9591; Chorus's on-chain signer-privacy claim). The eligible set of 25, and the fact of equal monthly dues, may be public. That is how shares and the pot work.

The known FROST gap still applies: standard ceremonies reveal participants to the coordinator and often to co-signers. Hiding the 9 from each other still needs something extra (blinding, a mix, or a Semaphore-style signal in front of the signing round). That remains **unverified** as a practical, safe deployment, including on the [active transport](transport.md).

Transaction metadata (timing of dues, timing of signatures) can also leak. Amounts already leak, which is why dues are uniform and large one-off funders are kept off this path.

## What this is not

- Not a v1 LightForest assurance contract. v1 pledges remain each party's own stake into escrow, with refunds if K is missed.
- Not a way for one member to quietly cover the bill and have it read as group consent.
- Not a settled contract spec. On-chain FROST still needs a Schnorr verifier (or a precompile). Chorus's reported ~5,300 gas verifier on Base is still **unverified** here, as in the parent doc.

Open policy choices (leftovers, the booking cap, check-in credit, sponsor mechanics, and hiding signers from co-signers) belong with the other FROST questions until someone picks them.
