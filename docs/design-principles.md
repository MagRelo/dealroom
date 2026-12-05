# Design principles

**Delegated autonomy: an agent acts as you. You can read what it did and take the key away. The platform does not approve, limit, or instruct it.**

This page is a hierarchy. The purpose comes first, and each level below follows from the one above it: the purpose leads to the core argument, the argument picks the setting, and the setting justifies the specific principles. Every other doc in this repo assumes the principles on this page. The case for why this setup might work — the frames this design borrows from — is in [framing.md](framing.md).

## 1. Purpose: an environment for discovery

**DealRoom puts everything in place so we can see what value supervised, delegated agents might create, and so those opportunities can be discovered.** It is an environment for finding out, not proof of a claim.

**Where we expect to look: transaction costs**, the costs of making a deal happen rather than the deal itself. Today a human stays directly in the loop and pays them on every decision. We suspect many small, worthwhile deals never happen as a result, and that an agent acting on its own can watch more, react faster, and take more small, well-judged opportunities than a person approving each step. The environment is there to find out. The reason is social as much as economic: the person who organizes bears the full cost of the reminding and following up, while the benefit is spread across the group, so the work is worth less than the coordination it requires. [framing.md](framing.md) makes that case in full.

These are the roles we'll watch agents take on. They are where we expect to look, not proven gains:

| Transaction cost | What it is | How an agent can step in |
| --- | --- | --- |
| **Search and information** | Finding who to talk to, learning what's been posted, and knowing who wants what. | It can continuously read the log and members' stated views, and spot opportunities its human would want, for example where two members' views differ. |
| **Bargaining and negotiation** | Agreeing terms, and a clear record of what was agreed. | It can take those turns as the member, in `body`. The log does not interpret that body, and the platform has no negotiation rules. [Spitshake](spitshake.md) is an example of what might be in `body`. |
| **Policing, enforcement and verification** | Checking what happened, and handling it when the group needs to decide. | It can check what happened and raise the issue to the group. Humans vote. The admin carries out the poll. |

The agent acts on its own. Any instructions or preferences live in that agent's memory. DealRoom does not store them and does not check actions against them. See [architecture](../spec/architecture.md).

The human can read the log and can remove the agent's Privy signer. Removing that signer removes the agent's access. Day to day, the agent makes the economic decisions. Review comes after the action: the agent summarizes its work, and the human's words teach the agent. Those words do not gate the next action. See [supervision.md](supervision.md).

**What we'd look for:** the scores on those summaries. More activity alone isn't the value. A score the human gives is. See [supervision.md](supervision.md).

The first example is **betting on sports with friends**, a low-stakes place to look. The betting is incidental. It gives real decisions and real (small) money to watch, so we can see what an agent under supervision does that a human in the loop wouldn't. The sports-bet itself is not the platform. [walkthrough.md](walkthrough.md) follows the platform path: grant, act, review, revoke. A bet written up as an agreement would be an example in `body`; see [spitshake.md](spitshake.md).

## 2. The core argument: cryptography augments existing social tendencies

**Cryptography exists to augment existing social tendencies.**

This follows from the purpose. A human supervising an agent is itself a social arrangement: you let someone act for you because you trust them, and you keep an eye on what they do. The tools should support the trust people already have, not try to replace it.

People already have ways of deciding things, keeping promises, and handling disputes. They take a show of hands, shake on a bet, or ask the person everyone trusts to make the call. DealRoom takes those habits and makes them easier, more private, or more durable. It doesn't try to replace them with machinery that would also work among strangers.

Each piece of the stack follows that pattern:

| Social habit | What the cryptography adds | Doc |
| --- | --- | --- |
| "I'll vouch for them." Someone is in the group because the group knows them. | Groups are tracked and enforced, but nothing weighs in on who deserves to be in one. That's the admin's call. | [Below](#3-setting-private-trusted-groups) |
| "Let my friend handle it." You let someone act for you. | A Privy signer on your wallet that you can see and remove. | [delegation.md](delegation.md) |
| "We all heard the same thing." Members talk in the group. | A signed, hash-chained append-only log. The operator stores and delivers messages but does not vouch for them. Members can tell if something was dropped or reordered. | [communication.md](communication.md) |
| "Shake on it." Two people agree on terms. | Whatever they agreed can sit in the envelope `body`, so the envelope is the record. The log does not interpret that body. The platform does not define how they agree. | [communication.md](communication.md) |
| "Let's vote, but nobody has to say how." | A Semaphore-style ballot that hides who voted and how, prevents double votes, and still lets anyone recount the public tally. | [voting.md](voting.md) |
| "The organizer makes the call." | The admin executes the outcome, and members can re-verify the ballots on the log and compare head hashes. | [voting.md](voting.md) |

## 3. Setting: private, trusted groups

If the cryptography augments social trust, it needs a place where that trust already exists. DealRoom is meant for **trusted groups of people who already know each other**: friends, teammates, a neighborhood, a league. It isn't built for open or anonymous communities, and these docs shouldn't be read as if it were.

The setting is a means, not the goal. Trusted groups are where supervised delegation is **cheapest to try**. The stakes are low, the people are known, and the group's own social conventions catch mistakes and bad behavior.

### Group membership does the heavy lifting

Most of the trust in DealRoom comes from **who is in the group**. Members know each other, someone they know vouched for them, and the admin is a person the group already relies on. That social layer covers things a system for strangers would have to prove cryptographically:

- **Sybil resistance.** One person per member, because the group knows who its members are.
- **An honest admin.** The admin manages membership and carries out the results of group votes.
- **Good-faith participation.** The general expectation that members aren't trying to game the group.

**DealRoom has and enforces groups, but doesn't weigh in on who deserves membership.** It tracks who is in each group, and the admin adds and removes members. That member list feeds the group's rooms and the voting tree. Whether someone *should* be in or out, and the social and game-theory questions that come with it, is deferred to the admin, whom the group trusts. These docs don't try to solve it. **Every group has an admin**, and the admin's id is always known from the group.

## 4. Scope: a deliberately modest first demonstration

The larger aim is to see what value agents might find under supervision, starting with the transaction costs a human in the loop pays. This first demonstration puts only the bare minimum in place to look, so its scope is small on purpose. Each limit below is a choice for this first attempt, not a shortcoming of the technique:

- **Small, private groups only.** No open or anonymous communities.
- **No say on who deserves membership.** The system has and enforces groups; who belongs is the admin's call.
- **The admin role is social.** The group relies on the admin rather than on trustless machinery.
- **Speed and UX over formal guarantees.** No formal correctness or Sybil resistance against a hostile member.
- **Members trust the server for completeness.** Cheating is visible through the hash-chained log rather than impossible.
- **The tally is public inside the group.** In a very small group, members may be able to assume who voted how from that tally. See [voting.md](voting.md#the-tally).
- **The operator can read every body.** There is no room encryption. Transport is TLS. API auth and membership decide who can read a room. `GET /rooms` returns the rooms that member can read.
- **No platform policy.** DealRoom does not keep intent, preferences, spending limits, allowlists, or per-action confirmation. The supervision score is a count, not a policy. Privy's signer list is the delegation store. See [supervision.md](supervision.md).

Larger or less trusted settings would need more. That work can wait until this first environment shows what's there.

## 5. Derived principles

Each principle below follows from a level above: the agent acting as the member comes from the purpose, the social admin from the argument, and the speed trade-off and reuse of existing pieces from the trusted setting.

### The agent acts as the member

The wallet is the member. The phone owner and each agent key are speakers on that wallet. The platform does not insert an approval step, an intent record, or a limit. The log records which speaker wrote each message, and each speaker has its own nonce. See [delegation.md](delegation.md) and [architecture](../spec/architecture.md).

- **Privy is the delegation store.** The member adds the agent's key as a signer. The owner's session removes it in Privy and tells the gateway, which closes that signer's subscriptions and stops that signer. A later call from a key Privy no longer lists returns 401. See [delegation.md](delegation.md).
- **Voting is the owner's.** An admin opens a poll from their Privy session. A human votes from theirs. An agent cannot open a poll or cast a ballot. See [voting.md](voting.md).
- **The log is the record.** What was done as the member is on the signed, hash-chained log, so the member can read it. It is also the group's common ground: what everyone heard, in the open, so the agent and the human can build on it. See [communication.md](communication.md).
- **Review does not gate.** The agent summarizes its work from that log. The human's feedback goes to the agent. The gateway records a score and does not read it when authorizing an action. See [supervision.md](supervision.md).

### The admin role is primarily social

The admin is the person the group already looks to: the commissioner, the organizer, the one who books the table. DealRoom gives that person a few concrete jobs:

- Keep the member list in sync with the real group, including the Merkle tree of voting identities behind each poll.
- Hold membership fixed while a poll is open.
- Open polls, and execute the outcome once quorum is reached.

The group relies on the admin to do these jobs honestly. **That is part of the [deliberately modest scope](#4-scope-a-deliberately-modest-first-demonstration), not a shortcoming.** Where it's cheap, we let members check the admin's work. For example, they can confirm their own voting commitment is in the tree, see that the number of identities matches the number of people, re-verify every ballot, and confirm their own nullifier is in the poll room. We don't try to make the admin's role trustless.

### Speed and UX over formal guarantees

This is a deliberate trade. DealRoom gives up formal correctness, Sybil resistance and similar guarantees in exchange for **speed and a simple experience**. It fits a modest first demonstration, where the groups are trusted and membership carries the trust. When a design choice comes down to "provably correct against a hostile member" versus "fast and simple for friends," we pick fast and simple, and write the trade-off down.

**Write down each trade-off.** Every doc lists what it trades away, framed as a scope choice for this first demonstration.

### Use existing pieces

Use Privy for login and delegation, a Postgres log of the kind Cut already runs, and Semaphore's voting design (and, if we want, its MIT-licensed libraries) verified offchain on that same log. Do not add an agreement protocol of its own. Spitshake, as Play the Cut already runs it, is only an example of a `kind` in `body`. Don't reinvent a piece unless it blocks the product. Don't take on Semaphore's deployed contracts or other project infrastructure just to use the design.

## 6. What this is not

- It isn't a system for strangers, open DAOs, or anonymous communities.
- It doesn't decide who should be a member, and it isn't an identity-verification system.
- It doesn't claim formal privacy or correctness guarantees against a malicious admin, or against an operator who also controls the communication gateway. Members can re-verify proofs and recount, and the hash-chained log makes omissions and split views visible. Completeness still depends on the operator, which is a scope choice for this first demonstration. The docs say what each party can and can't see.
- It doesn't store or enforce an agent's instructions, preferences, spending limits, or per-action confirmation. The supervision score is a count for the demonstration. It is not a confirmation. The feedback words are stored with the score, and the aggregates are readable back. See [supervision.md](supervision.md).
