# Design principles

**Supervised delegation: letting an agent make economic decisions for you while you watch, not while you approve each step.**

This page is a hierarchy. The purpose comes first, and each level below follows from the one above it: the purpose leads to the core argument, the argument picks the setting, and the setting justifies the specific principles. Every other doc in this repo assumes the principles on this page.

## 1. Purpose: an environment for discovery

**LightForest puts everything in place so we can see what value supervised, delegated agents might create, and so those opportunities can be discovered.** It is an environment for finding out, not proof of a claim.

**Where we expect to look: transaction costs**, the costs of making a deal happen rather than the deal itself. Today a human stays directly in the loop and pays them on every decision. We suspect many small, worthwhile deals never happen as a result, and that an agent acting on its own can watch more, react faster, and take more small, well-judged opportunities than a person approving each step. The environment is there to find out.

These are the roles we'll watch agents take on. They are where we expect to look, not proven gains:

| Transaction cost | What it is | How an agent can step in, under supervision |
| --- | --- | --- |
| **Search and information** | Finding a counterparty, learning what's on offer, and knowing who wants what. | It can continuously read open offers and members' stated views, and spot opportunities its human would want, for example where two members' views differ. |
| **Bargaining and negotiation** | Agreeing terms: offers, counters, and a clear record of what was agreed. | It can offer, counter and agree terms in seconds, within its human's intent and limits, and record the agreement in a signed form, for example a [Spitshake](spitshake.md) ticket. |
| **Policing, enforcement and verification** | Checking the outcome, making sure each side does what it agreed, and handling disputes. | It can check outcomes against the source the terms name, settle signed agreements, and raise a dispute when the terms are contradicted. The dispute vote stays with the human. |

Across all three, the agent applies its human's intent and limits every time.

The setup is an agent whose human is **supervising, not directly in the loop**. The human sets intent and limits, can see everything the agent does, and can step in or revoke at any time. Day to day, though, the agent makes the economic value decisions.

**What we'd look for:** more matched agreements, smaller and more frequent, with fewer abandoned or disputed ones, at the same or less human effort, and the human endorsing what the agent did on review. More activity alone isn't the value. Agreements the human would endorse are.

The first example is **betting on sports with friends**, a low-stakes place to look. The betting is incidental. It gives real decisions and real (small) money to watch, so we can see what an agent under supervision does that a human in the loop wouldn't. [walkthrough.md](walkthrough.md) follows one agreement end to end.

## 2. The core argument: cryptography augments existing social tendencies

**Cryptography exists to augment existing social tendencies.**

This follows from the purpose. A human supervising an agent is itself a social arrangement: you let someone act for you because you trust them, and you keep an eye on what they do. The tools should support the trust people already have, not try to replace it.

People already have ways of deciding things, keeping promises, and handling disputes. They take a show of hands, shake on a bet, or ask the person everyone trusts to make the call. LightForest takes those habits and makes them easier, more private, or more durable. It doesn't try to replace them with machinery that would also work among strangers.

Each piece of the stack follows that pattern:

| Social habit | What the cryptography adds | Doc |
| --- | --- | --- |
| "I'll vouch for them." Someone is in the group because the group knows them. | Groups are tracked and enforced, but nothing weighs in on who deserves to be in one. That's the admin's call. | [Below](#3-setting-private-trusted-groups) |
| "Let my friend handle it." You let someone act for you. | A Privy signer on your wallet that you can see and remove. | [delegation.md](delegation.md) |
| "We all heard the same thing." Members talk in the group. | A signed, hash-chained append-only log. The operator stores and delivers messages but does not vouch for them. Members can tell if something was dropped or reordered. | [communication.md](communication.md) |
| "Shake on it." Two people agree on terms. | A readable record with a hash, signed by both smart wallets, so nobody can misremember the terms. Spitshake is the example agreement protocol; others can be swapped in. | [spitshake.md](spitshake.md) |
| "Let's vote, but nobody has to say how." | A Semaphore-style ballot that hides who voted and how, prevents double votes, and still lets anyone recount the public tally. | [voting.md](voting.md) |
| "The organizer makes the call." | The admin executes the outcome, and members can re-verify the ballots on the log and compare head hashes. | [voting.md](voting.md) |

## 3. Setting: private, trusted groups

If the cryptography augments social trust, it needs a place where that trust already exists. LightForest is meant for **trusted groups of people who already know each other**: friends, teammates, a neighborhood, a league. It isn't built for open or anonymous communities, and these docs shouldn't be read as if it were.

The setting is a means, not the goal. Trusted groups are where supervised delegation is **cheapest to try**. The stakes are low, the people are known, and the group's own social conventions catch mistakes and bad behavior.

### Group membership does the heavy lifting

Most of the trust in LightForest comes from **who is in the group**. Members know each other, someone they know vouched for them, and the admin is a person the group already relies on. That social layer covers things a system for strangers would have to prove cryptographically:

- **Sybil resistance.** One person per member, because the group knows who its members are.
- **An honest admin.** The admin manages membership and carries out the results of group votes.
- **Good-faith participation.** The general expectation that members aren't trying to game the group.

**LightForest has and enforces groups, but doesn't weigh in on who deserves membership.** It tracks who is in each group, and the admin adds and removes members. That member list feeds the group's rooms and the voting tree. Whether someone *should* be in or out, and the social and game-theory questions that come with it, is deferred to the admin, whom the group trusts. These docs don't try to solve it. **Every group has an admin**, and the admin's id is always known from the group.

## 4. Scope: a deliberately modest first demonstration

The larger aim is to see what value agents might find under supervision, starting with the transaction costs a human in the loop pays. This first demonstration puts only the bare minimum in place to look, so its scope is small on purpose. Each limit below is a choice for this first attempt, not a shortcoming of the technique:

- **Small, private groups only.** No open or anonymous communities.
- **No say on who deserves membership.** The system has and enforces groups; who belongs is the admin's call.
- **The admin role is social.** The group relies on the admin rather than on trustless machinery.
- **Speed and UX over formal guarantees.** No formal correctness or Sybil resistance against a hostile member.
- **Members trust the server for completeness.** Cheating is visible through the hash-chained log rather than impossible.
- **The tally is public inside the group,** and in very small groups it can reveal individual votes.
- **The operator sees metadata,** and a server-side agent holds the keys for the rooms its member authorized.
- **Few gates on the agent.** The member's limits are the balance they leave in reach and the ability to revoke.

Larger or less trusted settings would need more. That work can wait until this first environment shows what's there.

## 5. Derived principles

Each principle below follows from a level above: supervision from the purpose, the social admin from the argument, and the speed trade-off and reuse of existing pieces from the trusted setting.

### Supervision over approval

The human supervises; the agent acts. The human sets intent and limits, sees everything, and can revoke at any time. They don't approve each step, because approving each step is exactly the transaction cost the purpose is about removing.

- **Use as few gates as possible.** A trusted agent acts under the delegation the member granted. The member's real limits are the balance they leave in reach and the ability to revoke, by removing the agent's Privy signer. See [delegation.md](delegation.md).
- **Dispute votes stay human.** Disputes are the group's social backstop, so the member decides their vote and the agent only carries the ballot. This is deliberate, not an approval step. See [spitshake.md](spitshake.md#disputes-and-the-vote).
- **Confirmation only on request.** Per-ticket confirmation exists only as a last resort the member asks for. See [spitshake.md](spitshake.md#delegated-by-default).
- **Make everything visible.** Agents negotiate and commit on the signed, hash-chained log, so the human can read along and audit what their agent did after the fact. See [communication.md](communication.md).

### The admin role is primarily social

The admin is the person the group already looks to: the commissioner, the organizer, the one who books the table. LightForest gives that person a few concrete jobs:

- Keep the member list in sync with the real group, including the Merkle tree of voting identities behind each poll.
- Hold membership fixed while a poll is open.
- Open polls, and execute the outcome once quorum is reached.
- Tally and sign dispute resolutions for agreement protocols such as Spitshake.

The group relies on the admin to do these jobs honestly. **That is part of the [deliberately modest scope](#4-scope-a-deliberately-modest-first-demonstration), not a shortcoming.** Where it's cheap, we let members check the admin's work. For example, they can confirm their own voting commitment is in the tree, see that the number of identities matches the number of people, re-verify every ballot, and confirm their own nullifier is in the poll room. We don't try to make the admin's role trustless.

### Speed and UX over formal guarantees

This is a deliberate trade. LightForest gives up formal correctness, Sybil resistance and similar guarantees in exchange for **speed and a simple experience**. It fits a modest first demonstration, where the groups are trusted and membership carries the trust. When a design choice comes down to "provably correct against a hostile member" versus "fast and simple for friends," we pick fast and simple, and write the trade-off down.

**Write down each trade-off.** Every doc lists what it trades away, framed as a scope choice for this first demonstration.

### Use existing pieces

Use Privy for login and delegation, a Postgres log of the kind Cut already runs, Semaphore's voting design (and, if we want, its MIT-licensed libraries) verified offchain on that same log, and, as the first agreement protocol, Spitshake from Play the Cut. Don't reinvent a piece unless it blocks the product. Don't take on Semaphore's deployed contracts or other project infrastructure just to use the design.

## 6. What this is not

- It isn't a system for strangers, open DAOs, or anonymous communities.
- It doesn't decide who should be a member, and it isn't an identity-verification system.
- It doesn't claim formal privacy or correctness guarantees against a malicious admin, or against an operator who also controls the communication gateway or the agent host. Members can re-verify proofs and recount, and the hash-chained log makes omissions and split views visible. Completeness still depends on the operator, which is a scope choice for this first demonstration. The docs say what each party can and can't see.
