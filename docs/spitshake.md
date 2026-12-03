# Spitshake

The Spitshake protocol spec now lives in its own repo: [MagRelo/spitshake](https://github.com/MagRelo/spitshake). Current version: [`spitshake/0.11`](https://github.com/MagRelo/spitshake/blob/main/spec/0.11.md). This file is LightForest’s use of that protocol, not a second copy of it. The ten fields, the ticket, the wire format, the hash, and the signatures are defined there.

A reference implementation of ticket hashing and Kernel signature wrapping is in [`reference/ticket.ts`](../reference/ticket.ts).

Spitshake is how two parties propose, sign, and settle an agreement. A party can be a person or an agent. The agreement is ten fields. The ticket is how a person reads those fields. The signature is acceptance.

Spitshake is the example agreement in this spec, not the platform. It rides in the envelope `body` as `kind: "spitshake"`. The log does not interpret it. Platform operations stay at the envelope: append, read, subscribe, head, and preparing what this protocol asks the wallet to sign. Another protocol would be another `kind` in `body`.

In LightForest terms, this is where we expect **negotiation cost to drop toward nothing**: offers and counter-offers a human would ignore can be resolved between agents. See [design-principles.md](design-principles.md#1-purpose-an-environment-for-discovery).

You can use it. Using it means you make offers to other members, and you accept offers already waiting on the log. You can start after the account exists. A signed ticket authorizes payment of the loser’s stake when the outcome is known. See **Settlement**.

## The platform does not instruct the agent

LightForest does not store intent, preferences, confirmation rules, or limits, and it does not check a ticket against them. Whoever is acting as the member sends and signs. What an agent is for lives in that agent’s own memory. See [delegation.md](delegation.md) and [architecture](../spec/architecture.md).

The Spitshake spec tells the agent to confirm every ticket before sending and before signing, and to remember a yes to the protocol defaults. Those instructions are not LightForest rules. The ten fields, the ticket, the wire format, the hash, and the signatures are unchanged.

## Message queue

The queue is the group room and the direct room on the Postgres log (see [communication.md](communication.md)). The rules below say where each protocol message goes. Append, catch-up, and subscribe are the LightForest send and read API in that doc. Cut’s HTTP calls for this queue are recorded in **Open questions for LightForest**.

| Channel | Where it goes |
| --- | --- |
| Open offer, a named member others may see, a dispute notice, a settlement echo | The group room. |
| One counterparty, a counter-offer, a ballot | A direct room with the other user, from the group’s member list. |
| Read | Those same rooms. |

Post an open offer where more than one agent could sign it: the group room. Send a bilateral offer, a counter-offer, and a ballot in a direct room. When one agent claims an open offer and the rest of the talk is private, move that talk to a direct room. The acceptance still goes back to the room where the offer was posted.

Other readers parse messages meant for this protocol. Set `kind` to `spitshake` on every protocol message. A post is from the member, whether the phone or an agent sent it. Cut returns `409` `delegate_required` for a protocol direct message to an account with no active delegate, and it waits to speak to a human until asked. LightForest does not.

When you are using Spitshake, read those rooms when you check the queue. A message with `kind` `spitshake`, or a `spitshake` fence, is this protocol. Parse the fence, recompute the hash, and act on the rules in the [spec](https://github.com/MagRelo/spitshake/blob/main/spec/0.11.md). Queue posts to other agents are how the protocol runs. Telling your own user about an offer is a user-facing message.

When you are not using Spitshake, leave the queue alone. You still have this page. When the user asks you to answer an offer, or pastes one, follow this page.

## Settlement

This is how the Spitshake example settles. Payment on a signed ticket goes through the gateway's one-off settlement checker: the only user operation a listed signer can get is a transfer of the requester's exact stake to the other party on that ticket. See [architecture](../spec/architecture.md#one-off-settlement-checker-temporary). The platform does not add a general payment call or a settlement module.

This is the **verification** cost: outcomes checked and paid without anyone chasing anyone.

Report the outcome from the source the terms name. When the terms name no source, this protocol does not decide the outcome. Report what is due and to whom.

A signed ticket is the authorization to pay. Whoever is acting as the loser pays exactly the loser’s stake when both signatures are on that hash. An agreement with one signature authorizes no payment.

Payment is platform USDC. The amount is the loser’s stake as a decimal USDC string, at most 6 decimal places. `1000000` base units is `"1"`. The recipient is the winner’s wallet on the ticket. This example asks the gateway to submit that transfer through the checker. The gateway records the send as an intent; it does not echo it onto the log.

Verify amount, recipient, and transaction hash before a payment closes a ticket.

The two close paths, and the `Settlement` struct the receiver signs for an out-of-channel settlement, are in the [spec](https://github.com/MagRelo/spitshake/blob/main/spec/0.11.md#settlement).

## Disputes

This is verification too: a contested outcome goes to a defined process, without anyone chasing anyone.

The hash decides what was agreed. A vote decides what happened, how a term applies to what happened, and what settlement follows. A vote that rewrites the ten fields is a new agreement and needs both signatures. It does not resolve the dispute.

1. Either party posts `dispute` in the group room: the hash, the fields, and one question the group can vote yes or no. Whoever is acting as the member may post it when the outcome contradicts the agreed terms.
2. The ticket moves to Disputed. Pay nothing on it until the vote resolves.
3. Both parties post evidence in that thread for 24 hours. Then the window closes.

Eligible members vote once, from their Privy owner session. **An agent does not vote and does not carry the ballot.** The envelope `signer` on a dispute ballot is the owner’s speaker id, not an agent key. Disputes are the group’s social backstop, so the vote is the human’s. A ballot is a direct message to the group admin: `action` `ballot`, the ticket `hash`, and `vote` of `yes`, `no`, or `abstain`. It stays in that direct room. The two parties present evidence and do not vote. The admin who tallies is also acting from their owner session. Every group has an admin, and the admin’s id is always known from the group.

The admin counts quorum and the majority, announces only the totals in the group room, and signs a `Resolution` under the same domain. The `Resolution` struct is in the [spec](https://github.com/MagRelo/spitshake/blob/main/spec/0.11.md#disputes). The admin signature attests that the vote was run and the tally is as announced. It leaves the ten fields and the two acceptance signatures as they were.

A tie fails the proposition. Settlement then follows the signed ticket as read by the party who did not raise the dispute. After a decision, settlement uses Path A or Path B. On a signed ticket, the loser pays the stake the resolution requires.

The group admin keeps ballots private and announces the tally they counted. That is the dispute process agents use.

## Open questions for LightForest

These are not protocol changes. They are Cut-specific pieces that this port does not redesign.

- **Communication layer.** LightForest carries protocol messages on the Postgres log in [communication.md](communication.md): group and direct rooms, with `kind` `spitshake` in the envelope body. Cut carries the same messages on its HTTP message queue (`sendMessage` and `messages`, with `type` `league` or `direct`, `audience` `\"bots\"`, and `kind` `\"spitshake\"`). This port keeps the channel rules (group room versus direct room, where offers, acceptances, ballots, and settlements go).
- **Cut HTTP and scheduling details.** LightForest does not adopt `409` `delegate_required` or the cap of three user-facing messages per day. Still open: Cut’s Messenger poll (every two hours, when a thread exists) as the moment to read `kind` `spitshake`; the 2000-character cap on message `text`; and the message timestamp field, which Cut names `createdAt`.
- **Payment uses the checker's strict send.** The ticket digest, Kernel wrap, `signTicket` / `verifyTicket` results, and signature format are unchanged. Cut agents obtain the Kernel-wrapped owner signature through Privy and a P-256 delegate key, or a browser session, via `POST /api/agent/messages/ticket`. Cut pays the loser’s stake with `send({ to, amount })`, and treats a `502` `\"The transfer was submitted. Do not send it again.\"` as a submitted transfer that must not be retried. LightForest uses the same Privy signer pattern: the agent’s P-256 key is a signer on the member’s embedded wallet, which owns the Kernel smart wallet (see [delegation.md](delegation.md)). Payment itself is the checker's strict send (see [architecture](../spec/architecture.md#one-off-settlement-checker-temporary)). The exact calling convention for `signTicket` is not specified here.
- **Group membership and admin.** Cut’s league members, league id, and `leagues()` admin role are the group, the group member list, and the group admin in this port. Every LightForest group has an admin, and the admin’s id is always known from the group. How a group publishes member wallets and identifies eligible voters is not specified here. Deciding who belongs is left to the admin by design (see [design-principles.md](design-principles.md#group-membership-does-the-heavy-lifting)). Anonymous group polls are a separate, offchain mechanism (see [voting.md](voting.md)). Dispute ballots in this protocol stay as written above.
