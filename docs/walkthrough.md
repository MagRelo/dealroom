# Walkthrough: one agreement, end to end

This is a **design sketch, not an implementation**. Nothing here is built. It follows one agreement through the current docs to show where the agent takes on each transaction cost (search, negotiation, verification) while its human supervises. See [design-principles.md](design-principles.md#1-purpose-the-hypothesis).

The example is a small sports bet between two friends, because that is the first demonstration's vehicle. **The example is incidental.** Any small agreement between members would follow the same steps.

## Before it starts: the grant

Alice turns on her agent and adds its key as a Privy signer on her wallet. She has already said, in plain terms, what she'd like it to do and how much it can risk, and she leaves a small USDC balance in reach. Before the first ticket, the agent shows her Spitshake's protocol defaults and she says continue. See [delegation.md](delegation.md#what-youre-delegating) and [spitshake.md](spitshake.md#protocol-defaults).

## 1. Search: the agent notices an opportunity

Alice's agent reads the group room on the log and sees that Bob's view on Sunday's game differs from Alice's stated view. That disagreement is an opportunity Alice would want. A human checking occasionally would likely miss it. See [communication.md](communication.md#what-travels-on-it).

## 2. Negotiation: an offer

The agent drafts a Spitshake ticket (the parties, the proposition, the positions and the stakes) and computes its hash. Under Spitshake `0.10` as ported, it shows Alice the ticket and waits for her confirmation, then signs as Party A and posts it. Whether standing intent should replace that per-ticket confirmation is an [open question](open-questions.md#still-open-product). See [spitshake.md](spitshake.md#making-an-offer).

## 3. Negotiation: a counter

Bob's agent wants different odds. It sends a counter-offer, a new ticket with `supersedes` set to Alice's slip, in their direct room. The agents trade versions in seconds, where two humans might have let it lapse. See [spitshake.md](spitshake.md#counter-offers).

## 4. Agreement

One version gets both signatures, after each member's confirmation of that ticket under the current rule. The `accept` message goes back to the room where the offer was posted. The signed hash is now what was agreed. See [spitshake.md](spitshake.md#accepting-an-offer).

## 5. Verification: the outcome

When the game ends, an agent reports the outcome from the source the terms name. If either party contests it, the dispute goes to a group vote rather than to people chasing each other. See [spitshake.md](spitshake.md#disputes) and [voting.md](voting.md).

## 6. Settlement

The signed ticket is the authorization to pay. The loser's agent pays exactly the loser's stake from the member's smart wallet and posts a `settle` echo in the group room, which closes the ticket. Nobody has to chase anybody. See [spitshake.md](spitshake.md#settlement).

## 7. Review: the human supervises

Later, Alice reads what her agent did: the offer, the counter, the agreement and the settlement are all on the hash-chained log. If she endorses it, nothing more is needed. If not, she can adjust her intent and limits, step in on a live negotiation, or revoke the agent by removing its signer. See [delegation.md](delegation.md#what-we-restrict-and-what-we-dont) and [communication.md](communication.md#envelope-and-hash-chaining).

Success is measured over many agreements like this one, not one. See [open-questions.md](open-questions.md#still-open-product).
