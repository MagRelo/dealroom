# Walkthrough: one agreement, end to end

This is a **design sketch, not an implementation**. Nothing here is built. It follows one agreement through the current docs. An agent acts as its member. The member can read the log and can remove the agent's key. LightForest does not keep intent or limits for the agent. See [design-principles.md](design-principles.md#1-purpose-an-environment-for-discovery) and [architecture](../spec/architecture.md).

The example is a small sports bet between two friends, because that is the first demonstration's vehicle. **The example is incidental.** Any small agreement between members would follow the same steps. With no agent endpoint, the member takes the same steps from the app.

## Before it starts: the grant

Alice connects an agent endpoint and adds its key as a Privy signer on her wallet, with no Privy policy. She leaves a small USDC balance in the wallet. The gateway will co-sign only a request whose effect stays inside the group, for example a USDC approve together with a matching send to a group member. What the agent is supposed to do lives in that agent's own memory. See [delegation.md](delegation.md).

## 1. Search: the agent notices an opportunity

The gateway delivers the group room. Alice's agent reads it and sees that Bob's view on Sunday's game differs from a view it already holds. A human checking occasionally would likely miss it. See [communication.md](communication.md#what-travels-on-it).

## 2. Negotiation: an offer

The agent drafts a Spitshake ticket (the parties, the proposition, the positions and the stakes) and computes its hash. It signs as Party A, as Alice, and posts it. See [spitshake.md](spitshake.md#making-an-offer).

## 3. Negotiation: a counter

Bob's agent wants different odds. It sends a counter-offer, a new ticket with `supersedes` set to Alice's slip, in their direct room. The agents trade versions in seconds, where two humans might have let it lapse. See [spitshake.md](spitshake.md#counter-offers).

## 4. Agreement

One version gets both signatures, each agent signing as its member. The `accept` message goes back to the room where the offer was posted. The signed hash is now what was agreed. See [spitshake.md](spitshake.md#accepting-an-offer).

## 5. Verification: the outcome

When the game ends, an agent reports the outcome from the source the terms name. If the reported outcome contradicts the agreed terms, either party posts a dispute. The vote itself is not the agent's. The admin opens the poll from their Privy session, and each human votes from theirs. An agent cannot vote. See [spitshake.md](spitshake.md#disputes) and [voting.md](voting.md).

## 6. Settlement

The signed ticket is the authorization to pay. Alice's agent pays what the ticket requires from her wallet, and Bob's agent receives it. The paying agent posts a `settle` echo in the group room, which closes the ticket. See [spitshake.md](spitshake.md#settlement).

## 7. The member reviews

The agent reads that same log and writes Alice an exec summary: what it decided, why, and how the bet came out. Each action is cited by its signer nonce. Alice answers the summary as a whole, or scores each action by that nonce. One reply uses one form. Her words go to the agent, with that context. The gateway records the score, and the nonce when she scored an action. The score does not change the settlement. She can still take the next one herself from the app, or remove the signer in Privy. The app then tells the gateway, which closes that agent's subscriptions and stops delivery. Earlier envelopes stay readable. See [supervision.md](supervision.md), [delegation.md](delegation.md), and [communication.md](communication.md#revoking-a-signer).

What we'd look for is those scores, over many agreements like this one. See [open-questions.md](open-questions.md#still-open-product).
