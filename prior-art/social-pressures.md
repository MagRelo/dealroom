> **Archived — not the current design.** Kept as prior art. See [prior-art/README.md](README.md) for why it was archived and [the main README](../README.md) for the current design.

# Social pressures

The structures in this spec — a yes that only counts if enough others are in, dues already in a shared pot, the moment a booking is announced, a no that nobody has to see, first-come seats, a budget the agent can actually use, a quiet check-in, a labeled gift, and an agent that can speak for you — work by how they feel in a group of people who already know each other. The point is to tip the group toward actually doing the thing: to make going first less awkward, to make a yes feel safe, to create a shared moment of *we're doing this*, and to offer a few gentle nudges when someone might otherwise wait.

This is a design map, not a measured social-science result. Each section says what the pressure feels like, what it nudges, how it can go sideways among friends, and an open question. Literature is cited only lightly, where it helps the social point, and only where a source was verified with a DOI or a publisher link; anything else is **unverified**.

The running examples (25 members, $10 monthly dues, a 9-seat table, a $125 booking) are the same ones already used in [frost-subscription-pool.md](frost-subscription-pool.md). They are not measured optima. Spend is limited by the available balance under the [ERC-7715 grant](permissions.md), not by in-app per-action or weekly caps.

## The awkwardness of going first

- **What it feels like.** Everyone would rather do the thing together, but nobody wants to be the one who commits and gets stood up, so waiting feels safer. Waiting is also a stable place to land, which is why the get-together never happens even though everyone wants it. That is an assurance game, or stag hunt, in Sen and Skyrms (sources below). See also the framing in [frost-subscription-pool.md](frost-subscription-pool.md#framing-everyone-wants-to-get-together-but-it-never-happens).
- **What it nudges.** Conditional commitment — "I'm in if eight others are" — takes the sting out of going first. A yes is safe unless enough friends are in too. An [assurance contract](assurance-contracts.md) and a FROST quorum are just how that promise is kept.
- **How it can go sideways.** If people never get a sense that others are willing, or do not trust that the "if enough of us are in" promise will be kept, everyone still waits.
- **Open question.** How much should the group see of "we're getting close"? A little visibility can make a yes feel shared. Too much, and people may perform enthusiasm they do not feel, or feel watched for not jumping in.

## Dues already in the pot

- **What it feels like.** Equal dues paid up front into a shared pool. Once the money is in, saying yes is easier, because the pot is already there either way, and sitting out can feel like wasting a month you already paid for. That nudge is in the spirit of Tabarrok's dominant assurance contract, though prepaid dues are not his refund-bonus version (Tabarrok 1998; already distinguished in the subscription-pool doc). The felt pressure is **unverified** as a measured effect here.
- **What it nudges.** Toward yes, once someone has joined the pool. Booking comes from the pot, not from a last-minute pledge a hesitant friend can still dodge.
- **How it can go sideways.** Friends feel stuck going to nights they do not want, resent the dues, or quietly leave. If leftovers are always refunded, the nudge disappears and waiting becomes easy again.
- **Open question.** How should leftovers and refunds work, so the pot feels like a reason to get together and not like a tax? This is already an open pool rule.

## The announcement: "we're doing this"

- **What it feels like.** People need to know the night is really on — not just that they themselves said yes, but that the others did too, and that everyone can see that. The announcement is the shared moment. Chwe's *Rational Ritual* is about that kind of common knowledge (sources below).
- **What it nudges.** When a quorum is reached, the booking is announced and the reservation is paid. The group gets a clear, shared *we're doing this*, which is often what finally makes it real.
- **How it can go sideways.** If only some people hear it, others still behave as if the night might not happen. If it is too loud, or too specific, it can single people out, or make those who sat out feel left off the list.
- **Open question.** Who is the announcement for (just the group, or a wider circle), and what does it need to say besides "it's on"?

## A no that costs nothing

- **What it feels like.** Social cover: a "no," or a silence, does not have to be a slight. Nobody gets singled out as the one who declined, or as the one who went first. The same cover means there is no public list of who failed to show up later. See [frost-subscription-pool.md](frost-subscription-pool.md#anonymity-inherited-from-the-parent-design).
- **What it nudges.** Honest answers. A yes is a real yes, because a no is allowed to be quiet. What to do, gently, when someone said yes and then does not come is in [No-shows](#no-shows).
- **How it can go sideways.** If the cover slips — a friend can tell who held back, or a check-in at the door feels like a roll call — saying no gets awkward again, and people go back to waiting. If the cover is used to avoid friends rather than to make a yes safe, the group cools.
- **Open question.** How much of a gentle follow-up can the group have without making a decline visible?

## No-shows

A yes that nobody honors is a different disappointment from a yes that never comes. After the group has already said *we're doing this*, an empty chair is felt among friends: someone on the waitlist missed a night they wanted, or the party is thinner than it had felt when everyone said they were in. The pool doc starts from rewarding showing up, not punishing absence, in [frost-subscription-pool.md](frost-subscription-pool.md#no-shows). The options below are design choices, not a settled rule. Effects on actual attendance are **unverified**.

- **What it feels like.** A friend signaled, took a seat or counted toward the booking, and then did not come. Why that stings depends on the [kind of night](frost-subscription-pool.md#opportunity-kinds).
  - On a night with **limited chairs** (a poker table, a golf tee time), an empty seat is a wasted place. Someone waiting in line could have had it.
  - On a night **open to everyone who comes** (a band, a food truck), nobody was kept out, but turnout is lower than the signals promised. The money is already spent. The event still happens; it just does not match the feeling of the announcement.
- **What it nudges.** Not a public call-out. The useful pressure is the soft kind: a reminder, a chance to pass the chair along, a little thanks for coming, and an agent that can let go of a seat when plans change, so nobody has to be the person who flakes or the person who nagged.

### Gentle options

None of these is required for a first version; a first version can book without any of them. Each is a nudge, with a social cost if it is pushed too hard.

- **A quiet reminder, then a handoff.** Before the night, the agent can nudge you — "still good for Thursday?" — and if plans have changed, [release the seat](#the-agent-as-a-buffer) so the next friend on the [waitlist](frost-subscription-pool.md#excludable) can take it. A stated cutoff helps the person waiting actually make it. *Watch for:* a reminder that feels like nagging; a cutoff so late the next person cannot come, or so early that people drop before they know their plans. How a handoff fits an already-booked table is **unverified** in the pool doc.
- **Light reciprocity for showing up.** A quiet check-in at the event (the pool doc's optional [nullifier or similar proof](frost-subscription-pool.md#no-shows)) can earn a little credit or modest priority next time — more a thank-you than a scoreboard. *Watch for:* a door check that feels like a roll call, or credit that starts to look like a ranking among friends, as noted under [reciprocity](#reciprocity-and-a-quiet-thank-you).
- **The agent lets go for you.** When your calendar conflicts, the agent can give up the seat on your behalf, so a friend on the waitlist gets in and you never have to be the one who cancels. *Watch for:* the agent dropping a night you still wanted, or holding a seat you had already abandoned. When it may do this without asking is an open preference question.

Heavier options — a small refundable deposit on a seat, or a private reliability note that tweaks priority later — can be considered, but they start to feel like enforcement. They make a yes more expensive, or quietly sort regulars ahead of people who are newer or more casual, which works against a yes that is supposed to feel safe. If they are used at all, they should stay in the background and never become a public record. How large a deposit could be, or whether a private note should affect first-come or budget at all, is **unverified** and not settled here.

### How it can go sideways

The risk is not that friends will game a proof or rejoin under a new name. The risk is that the group starts to feel policed: reminders become nagging, a check-in becomes a roll call, credit becomes a scoreboard, and casual friends stop saying yes because it no longer feels light. A table of only the most reliable regulars can also quietly leave people out, which stacks with the [split that budget and speed can already create](#when-some-friends-always-get-there-first).

### Open questions

- Which of the gentle options, if any, should be the default, and does a limited table need a handoff more than an open party does?
- When may the agent remind you, or release a seat, without a push, and how is that shown afterward?
- The already-open questions stand: a check-in that does not feel like a roll call, and a waitlist handoff into a booked table, both **unverified**.

## A little urgency, and a budget you can actually use

- **What it feels like.** On a night with limited chairs, [first-come](frost-subscription-pool.md#excludable) is simply who said yes first. That can add a little urgency, which is often enough to tip someone out of waiting. Friends who hesitate, or whose agent cannot spend enough, see the table fill without them. Combined with [budget-gated eligibility](preferences.md#budget-gated-eligibility), the honest label is "you'd need to raise your budget to be in on this," so the cost of a cautious budget is visible instead of silent. Whether that feeling is useful FOMO or just a scramble is **unverified** here.
- **What it nudges.** Toward saying yes while there is still a chair, instead of waiting until the night has already been decided. The waitlist is a soft landing: you are not out, you are next. The budget label is a nudge to loosen the agent's room for the nights you actually care about, not a hidden filter.
- **How it can go sideways.** The urgency turns into anxiety, or into a habit of always saying yes so as not to miss out. Friends who leave their agent more room, or who are quicker to tap, end up at more of the good nights, and that can quietly split the group.
- **Open question.** How much should people see of "the table is filling" or "you're next on the list"? A little makes the night feel real. A lot can make the urgency feel unfriendly.

## When some friends always get there first

- **What it feels like.** People who give their agent more room, or who say yes faster, will see more nights as something they can actually join, and they will get more of the chairs. Regulars can crowd out friends who are newer, slower, or more cautious. As Matt put it, the good stuff accelerates away from the cautious. That is a [deliberate choice](preferences.md#budget-gated-eligibility), not an accident — and it is a social cost to watch among the same group of friends.
- **What it nudges.** Budget and attention as a quiet filter: the agent only reaches for what it can actually get. Optional rotation or check-in thanks can soften a table that the same people always fill, but they do not undo a tighter or looser budget.
- **How it can go sideways.** The group quietly splits into the friends who are always there and the friends who keep missing it. Equal dues can sit next to unequal budgets, and it can start to feel as if some people are more "in" than others, even though a payment cannot buy an extra say.
- **Open question.** Should a night ever save a place for someone who has not been in a while, or is first-come and budget enough? How visible, if at all, should one friend's budget be to another?

## Reciprocity and a quiet thank-you

- **What it feels like.** Friends often want to return a seat, a yes, or a hosted night, and for showing up to matter a little next time. Social cover means there is no public reputation board, so the design offers a softer substitute: a quiet thank-you in the form of check-in credit — a little dues discount, or modest priority. Whether that actually feels like reciprocity among friends is **unverified**.
- **What it nudges.** A light, nameless form of "you came, it counted," without calling anyone out for staying home. See [anonymous check-in credit](frost-subscription-pool.md#no-shows) and the options in [No-shows](#no-shows).
- **How it can go sideways.** The thanks is too small to notice, or it starts to feel like a ranking. Friends who wanted a personal "thanks for coming" feel the system is cold.
- **Open question.** Is a nameless thank-you enough in a group that still thinks of itself as friends, or does something warmer need to be visible without naming who stayed home?

## A gift toward the night

- **What it feels like.** On a night [open to everyone who comes](frost-subscription-pool.md#non_excludable) (a band, a food truck), a friend may want to cover a shortfall. A gift can make the night possible. It can also create obligation, or an unspoken "don't complain, they paid."
- **What it nudges.** Generosity, when it helps. The gift stays *outside* the count of who said yes: no extra say, and the night is labeled as sponsored, so the group is not asked to confuse a present with "we all agreed."
- **How it can go sideways.** Social debt to the person who paid, a sense that only the nights they will fund happen, or a label that feels either embarrassing or like a status display. Exact sponsor mechanics remain **unverified**.
- **Open question.** How quietly should the gift be named, and can a repeat gift still shape the calendar by choosing what to fund, even without an extra say?

## The agent as a buffer

- **What it feels like.** The agent can say yes or no for you. Friends often meet a decision that has already been made — a preference, a budget label, an agent that already had permission to act — rather than a face-to-face hesitation. You do not have to be the person who declines a friend, or the person who looks too eager. The agent can also say yes at a time you would have missed. This buffer is the interpersonal version of a no that costs nothing. It is a design claim, **unverified** as a measured social effect.
- **What it nudges.** Lower awkwardness around deciding, and a way to be in on a night you were not watching. Revoking the grant, or leaving the account unfunded, is how you take the buffer back.
- **How it can go sideways.** The agent is too eager or too cautious, and you are surprised by plans you are in, or by silences. Friends feel they cannot reach you, only a policy. The buffer becomes a way to avoid people, not a way to get together with them.
- **Open question.** When must the agent show you the no (or the yes) it sent? How much may its pace differ from what you would do face to face, and should a friend ever be told "this was my agent, not me"?

## How these nudges work together

The awkwardness of going first is the problem the whole design is aimed at. A yes that only counts if enough others are in, and a no that costs nothing, make it safe to speak up. Dues already in the pot, and the announcement that *we're doing this*, try to make getting together the thing people can actually expect. First-come seats and a budget the agent can use add a little urgency so waiting does not quietly hold a chair; the cost of that pair is that some friends will get there more often, which this spec accepts and tries to make visible rather than silent. A reminder, a handoff, a quiet thank-you, and a labeled gift are there for empty chairs and funding gaps, without a public call-out. The agent sits in front of all of it, so the user does not have to perform the decision in the group.

What the design is careful about is a yes that really means someone paid. Equal dues, one say per person, and a labeled gift are there so the count still means *enough of us wanted this*.

## Sources

- Amartya K. Sen, "Isolation, Assurance and the Social Rate of Discount," *Quarterly Journal of Economics* 81, no. 1 (February 1967): 112–124. [doi:10.2307/1879675](https://doi.org/10.2307/1879675).
- Brian Skyrms, "The Stag Hunt," [PDF](https://sites.socsci.uci.edu/~bskyrms/bio/papers/StagHunt.pdf) on Skyrms's UC Irvine page (retrieved 13 November 2026). The published book is *The Stag Hunt and the Evolution of Social Structure* (Cambridge University Press, 2003/2004), [doi:10.1017/CBO9781139165228](https://doi.org/10.1017/CBO9781139165228).
- Alexander Tabarrok, "The private provision of public goods via dominant assurance contracts," *Public Choice* 96, no. 3–4 (1998): 345–362. [doi:10.1023/A:1004957109535](https://doi.org/10.1023/A:1004957109535). [Author PDF](https://mason.gmu.edu/~atabarro/PrivateProvision.pdf).
- Michael Suk-Young Chwe, *Rational Ritual: Culture, Coordination, and Common Knowledge* (Princeton University Press, 2001; 2013 paperback with afterword, ISBN 9780691158280). [doi:10.23943/princeton/9780691158280.001.0001](https://doi.org/10.23943/princeton/9780691158280.001.0001). [Publisher page](https://press.princeton.edu/books/paperback/9780691158280/rational-ritual).
