# Design principles: trusted groups

LightForest is meant for **trusted groups of people who already know each other**: friends, teammates, a neighborhood, a league. It isn't built for open or anonymous communities, and these docs shouldn't be read as if it were. Every other doc in this repo assumes the principles on this page.

## The higher purpose

**The hypothesis:** a lot of value becomes available once people are comfortable delegating to agents. Today most of that value goes uncaptured, because a human stays directly in the loop on every decision. An agent that can act on its own can watch more, react faster, and take more small, well-judged opportunities than a person approving each step ever could.

LightForest is a way to **demonstrate that additional value**: what an agent creates when the human is **supervising, not directly in the loop**. The human sets intent and limits, can see everything the agent does, and can step in or revoke at any time. Day to day, though, the agent makes the economic value decisions.

Trusted groups make a good place to run that demonstration. The stakes are low, the people are known, and the group's social conventions catch mistakes. The first use case, betting on sports with friends, is a low-stakes way to show it. The point isn't the betting. It's showing, with real decisions and real (small) money, how much more an agent under supervision can do than a human in the loop.

## The argument

**Cryptography exists to augment existing social tendencies.**

Trusted groups already have ways of deciding things, keeping promises, and handling disputes. They take a show of hands, shake on a bet, or ask the person everyone trusts to make the call. LightForest takes those habits and makes them easier, more private, or more durable. It doesn't try to replace them with machinery that would also work among strangers.

Each piece of the stack follows that pattern:

| Social habit | What the cryptography adds | Doc |
| --- | --- | --- |
| "I'll vouch for them." Someone is in the group because the group knows them. | Nothing. Membership stays social and is out of scope. | Below |
| "Let my friend handle it." You let someone act for you. | A Privy signer on your wallet that you can see and remove. | [delegation.md](delegation.md) |
| "We all heard the same thing." Members talk in the group. | A signed, hash-chained append-only log. The operator stores and delivers messages but does not vouch for them. Members can tell if something was dropped or reordered. | [communication.md](communication.md) |
| "Shake on it." Two people agree on terms. | A readable ticket with a hash, signed by both smart wallets, so nobody can misremember the terms. | [spitshake.md](spitshake.md) |
| "Let's vote, but nobody has to say how." | A Semaphore-style ballot that hides who voted and how, prevents double votes, and still lets anyone recount the public tally. | [voting.md](voting.md) |
| "The organizer makes the call." | The admin executes the outcome, and members can re-verify the ballots on the log and compare head hashes. | [voting.md](voting.md) |

## Group membership does the heavy lifting

Most of the trust in LightForest comes from **who is in the group**. Members know each other, someone they know vouched for them, and the admin is a person the group already relies on. That social layer covers things a system for strangers would have to prove cryptographically:

- **Sybil resistance.** One person per member, because the group knows who its members are.
- **An honest admin.** The admin manages membership and carries out group decisions.
- **Good-faith participation.** The general expectation that members aren't trying to game the group.

**How group membership is established and managed is outside the scope of these docs.** The specs here assume a group already exists, its member list is right, and it has an admin.

## The admin role is primarily social

The admin is the person the group already looks to: the commissioner, the organizer, the one who books the table. LightForest gives that person a few concrete jobs:

- Keep the member list in sync with the real group, including the Merkle tree of voting identities behind each poll.
- Hold membership fixed while a poll is open.
- Open polls, and execute the outcome once quorum is reached.
- Tally and sign Spitshake dispute resolutions.

The group relies on the admin to do these jobs honestly. **That is an acceptable trade-off in a trusted group, not a shortcoming.** Where it's cheap, we let members check the admin's work. For example, they can confirm their own voting commitment is in the tree, see that the number of identities matches the number of people, re-verify every ballot, and confirm their own nullifier is in the poll room. We don't try to make the admin's role trustless.

## Speed and UX over formal guarantees

This is a deliberate trade. LightForest gives up formal correctness, Sybil resistance and similar guarantees in exchange for **speed and a simple experience**. That's acceptable because the groups are trusted and membership carries the trust. When a design choice comes down to "provably correct against a hostile member" versus "fast and simple for friends," we pick fast and simple, and write the trade-off down.

In practice that means:

- **Use existing pieces.** Use Privy for login and delegation, a Postgres log of the kind Cut already runs, Semaphore's voting design (and, if we want, its MIT-licensed libraries) verified offchain on that same log, and Spitshake as Play the Cut already runs it. Don't reinvent a piece unless it blocks the product. Don't take on Semaphore's deployed contracts or other project infrastructure just to use the design.
- **Use as few gates as possible.** A trusted agent acts under the delegation the member granted. The member's real limits are the balance they leave in reach and the ability to revoke. See [delegation.md](delegation.md).
- **Write down each trade-off.** Every doc lists what it trades away, framed as a choice for trusted groups.

## What this is not

- It isn't a system for strangers, open DAOs, or anonymous communities.
- It isn't a membership or identity-verification system.
- It doesn't claim formal privacy or correctness guarantees against a malicious admin, or against an operator who also controls the communication gateway or the agent host. Members can re-verify proofs and recount, and the hash-chained log makes omissions and split views visible. Completeness still depends on the operator, which is an accepted trade-off in a trusted group. The docs say what each party can and can't see.
