# Design principles

**Supervised delegation: letting an agent make economic decisions for you while you watch, not while you approve each step.**

This page is a hierarchy. The purpose comes first, and each level below follows from the one above it: the purpose leads to the core argument, the argument picks the setting, and the setting justifies the specific principles. Every other doc in this repo assumes the principles on this page.

## 1. Purpose: the hypothesis

**A lot of value becomes available once people are comfortable delegating to agents.** Specifically, that value is in offloading **transaction costs** (in Coase's sense), such as search, negotiation and verification, to the agent. Today a human stays directly in the loop and pays those costs on every decision, so most of that value goes uncaptured and many small, worthwhile deals never happen. An agent that can act on its own can watch more, react faster, and take more small, well-judged opportunities than a person approving each step ever could.

LightForest is a way to **demonstrate that additional value**: what an agent creates when the human is **supervising, not directly in the loop**. The human sets intent and limits, can see everything the agent does, and can step in or revoke at any time. Day to day, though, the agent makes the economic value decisions.

Concretely, the agent takes on each cost for its human:

- **Search.** It continuously finds opportunities its human would want, for example where two members' views differ.
- **Negotiation.** It offers, counters and agrees terms in seconds.
- **Verification.** It checks outcomes, settles and handles disputes without anyone chasing anyone.
- **Consistency.** It applies the human's intent and limits every time.

**What success looks like:** more matched agreements, smaller and more frequent, with fewer abandoned or disputed ones, at the same or less human effort, and the human endorsing what the agent did on review. More activity alone isn't the value. Agreements the human would endorse are.

The first example is **betting on sports with friends**, a low-stakes way to show it. The betting is incidental. The point is showing, with real decisions and real (small) money, how much more an agent under supervision can do than a human in the loop. [walkthrough.md](walkthrough.md) follows one agreement end to end.

## 2. The core argument: cryptography augments existing social tendencies

**Cryptography exists to augment existing social tendencies.**

This follows from the purpose. A human supervising an agent is itself a social arrangement: you let someone act for you because you trust them, and you keep an eye on what they do. The tools should support the trust people already have, not try to replace it.

People already have ways of deciding things, keeping promises, and handling disputes. They take a show of hands, shake on a bet, or ask the person everyone trusts to make the call. LightForest takes those habits and makes them easier, more private, or more durable. It doesn't try to replace them with machinery that would also work among strangers.

Each piece of the stack follows that pattern:

| Social habit | What the cryptography adds | Doc |
| --- | --- | --- |
| "I'll vouch for them." Someone is in the group because the group knows them. | Nothing. Membership stays social and is out of scope. | [Below](#3-setting-private-trusted-groups) |
| "Let my friend handle it." You let someone act for you. | A Privy signer on your wallet that you can see and remove. | [delegation.md](delegation.md) |
| "We all heard the same thing." Members talk in the group. | A signed, hash-chained append-only log. The operator stores and delivers messages but does not vouch for them. Members can tell if something was dropped or reordered. | [communication.md](communication.md) |
| "Shake on it." Two people agree on terms. | A readable ticket with a hash, signed by both smart wallets, so nobody can misremember the terms. | [spitshake.md](spitshake.md) |
| "Let's vote, but nobody has to say how." | A Semaphore-style ballot that hides who voted and how, prevents double votes, and still lets anyone recount the public tally. | [voting.md](voting.md) |
| "The organizer makes the call." | The admin executes the outcome, and members can re-verify the ballots on the log and compare head hashes. | [voting.md](voting.md) |

## 3. Setting: private, trusted groups

If the cryptography augments social trust, it needs a place where that trust already exists. LightForest is meant for **trusted groups of people who already know each other**: friends, teammates, a neighborhood, a league. It isn't built for open or anonymous communities, and these docs shouldn't be read as if it were.

The setting is a means, not the goal. Trusted groups are where supervised delegation is **cheapest to try**. The stakes are low, the people are known, and the group's own social conventions catch mistakes and bad behavior.

### Group membership does the heavy lifting

Most of the trust in LightForest comes from **who is in the group**. Members know each other, someone they know vouched for them, and the admin is a person the group already relies on. That social layer covers things a system for strangers would have to prove cryptographically:

- **Sybil resistance.** One person per member, because the group knows who its members are.
- **An honest admin.** The admin manages membership and carries out group decisions.
- **Good-faith participation.** The general expectation that members aren't trying to game the group.

**How group membership is established and managed is outside the scope of these docs.** The specs here assume a group already exists and its member list is right. **Every group has an admin**, and the admin's id is always known from the group.

## 4. Scope: a deliberately modest first demonstration

The larger point is that agents can find value: under supervision, they capture the transaction-cost value a human in the loop leaves on the table. This first demonstration sets out to show only the bare minimum of that point, so its scope is small on purpose. Each limit below is a choice for this first attempt, not a shortcoming of the technique:

- **Small, private groups only.** No open or anonymous communities.
- **Group membership is out of scope.** The group already exists and knows who its members are.
- **The admin role is social.** The group relies on the admin rather than on trustless machinery.
- **Speed and UX over formal guarantees.** No formal correctness or Sybil resistance against a hostile member.
- **Members trust the server for completeness.** Cheating is visible through the hash-chained log rather than impossible.
- **The tally is public inside the group,** and in very small groups it can reveal individual votes.
- **The operator sees metadata,** and a server-side agent holds the keys for the rooms its member authorized.
- **Few gates on the agent.** The member's limits are the balance they leave in reach and the ability to revoke.

Larger or less trusted settings would need more. That work can wait until the basic point is shown.

## 5. Derived principles

Each principle below follows from a level above: supervision from the purpose, the social admin from the argument, and the speed trade-off and reuse of existing pieces from the trusted setting.

### Supervision over approval

The human supervises; the agent acts. The human sets intent and limits, sees everything, and can revoke at any time. They don't approve each step, because approving each step is exactly the transaction cost the purpose is about removing.

- **Use as few gates as possible.** A trusted agent acts under the delegation the member granted. The member's real limits are the balance they leave in reach and the ability to revoke, by removing the agent's Privy signer. See [delegation.md](delegation.md).
- **Dispute votes stay human.** Disputes are the group's social backstop, so the member decides their vote and the agent only carries the ballot. This is deliberate, not an approval step. See [spitshake.md](spitshake.md#disputes).
- **Confirmation only on request.** Per-ticket confirmation exists only as a last resort the member asks for. See [spitshake.md](spitshake.md#delegated-by-default).
- **Make everything visible.** Agents negotiate and commit on the signed, hash-chained log, so the human can read along and audit what their agent did after the fact. See [communication.md](communication.md).

### The admin role is primarily social

The admin is the person the group already looks to: the commissioner, the organizer, the one who books the table. LightForest gives that person a few concrete jobs:

- Keep the member list in sync with the real group, including the Merkle tree of voting identities behind each poll.
- Hold membership fixed while a poll is open.
- Open polls, and execute the outcome once quorum is reached.
- Tally and sign Spitshake dispute resolutions.

The group relies on the admin to do these jobs honestly. **That is part of the [deliberately modest scope](#4-scope-a-deliberately-modest-first-demonstration), not a shortcoming.** Where it's cheap, we let members check the admin's work. For example, they can confirm their own voting commitment is in the tree, see that the number of identities matches the number of people, re-verify every ballot, and confirm their own nullifier is in the poll room. We don't try to make the admin's role trustless.

### Speed and UX over formal guarantees

This is a deliberate trade. LightForest gives up formal correctness, Sybil resistance and similar guarantees in exchange for **speed and a simple experience**. It fits a modest first demonstration, where the groups are trusted and membership carries the trust. When a design choice comes down to "provably correct against a hostile member" versus "fast and simple for friends," we pick fast and simple, and write the trade-off down.

**Write down each trade-off.** Every doc lists what it trades away, framed as a scope choice for this first demonstration.

### Use existing pieces

Use Privy for login and delegation, a Postgres log of the kind Cut already runs, Semaphore's voting design (and, if we want, its MIT-licensed libraries) verified offchain on that same log, and Spitshake as Play the Cut already runs it. Don't reinvent a piece unless it blocks the product. Don't take on Semaphore's deployed contracts or other project infrastructure just to use the design.

## 6. What this is not

- It isn't a system for strangers, open DAOs, or anonymous communities.
- It isn't a membership or identity-verification system.
- It doesn't claim formal privacy or correctness guarantees against a malicious admin, or against an operator who also controls the communication gateway or the agent host. Members can re-verify proofs and recount, and the hash-chained log makes omissions and split views visible. Completeness still depends on the operator, which is a scope choice for this first demonstration. The docs say what each party can and can't see.
