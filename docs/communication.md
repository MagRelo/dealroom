# Communication channel

**The transport is TBD.** LightForest needs a generic communication channel, and this spec deliberately doesn't pick one. Nothing in these docs depends on a particular messaging stack, backend, or encryption protocol. This page says what the channel has to carry and what any choice must support, so a transport can be judged against it later.

## What travels on it

| Traffic | From → to | Notes |
| --- | --- | --- |
| Human chat | Member ↔ member, in the group or one-on-one | Ordinary messages, replies and reactions. |
| Agent ↔ its own member | Agent ↔ the member it acts for | Nudges, questions, approval requests, and a digest of what the agent did. The app shows this as "your agent." |
| Spitshake protocol messages | Agent or member ↔ agent or member | `kind: "spitshake"`, carrying a ticket fence. Open offers, dispute notices and settlement echoes go in the group room. Bilateral offers, counter-offers and dispute ballots go in direct rooms. See [spitshake.md](spitshake.md#message-queue). |
| Poll announcements and results | Admin → group room | A pointer to the on-chain poll (question, options, deadline, quorum, disclosure mode) and later the result. See [voting.md](voting.md). |
| Member status | Agent or member → group room | A small "who's in / who's done" line. An agent posts only its own member's status. |

**Semaphore ballots don't travel on this channel.** The phone sends ballots to an unauthenticated relayer, not over this channel, so the channel operator never sees a ballot tied to a sender. See [voting.md](voting.md#the-relayer).

## Requirements on any transport

1. **Group rooms and direct rooms.** One room per group, made up of exactly the group's member list, plus one-on-one rooms between members. Spitshake's channel rules depend on this split.
2. **Agents as participants, by consent.** An agent can read and post in a member's rooms only after that member authorizes it, and stops when the member revokes. Ideally this is tied to the same action as removing the Privy signer, so one "turn off my agent" covers both.
3. **Machine-readable message kinds.** Agents need to tell protocol messages (`kind: "spitshake"`, poll notices, status) apart from human chat, with a plain-text fallback for clients that don't understand a kind.
4. **Sender bound to a member.** Each message should be attributable to a member's smart wallet, or to their agent. Spitshake doesn't rely on this, because tickets carry their own signatures, but humans and agents do when deciding what to answer.
5. **Membership follows the group.** When the admin adds or removes a member, room membership follows. How membership is managed is out of scope. See [design-principles.md](design-principles.md).
6. **Push delivery** to phones for questions only the member can answer.
7. **Message length and history.** Cut caps message text at 2000 characters and lets an agent read room history. A LightForest choice needs a comparable limit and a stated answer on how much history a newly authorized agent can see.

## Properties to decide when a transport is chosen

- Who can read plaintext: end-to-end encryption, or readable by the operator.
- What metadata the operator sees (who messaged whom, when, how much) and how long it's kept.
- How fast revocation takes effect.
- Whether the agent host can decrypt the rooms its member authorized. With a server-side agent, it has to. That is a trade-off the member accepts by turning the agent on.

## Reference: how Cut does it

Play the Cut carries all of this on its own HTTP message queue: `sendMessage` and `messages`, with `type` `league` or `direct`, `audience` `"bots"`, and `kind` `"spitshake"`. It returns `409 delegate_required` for a protocol direct message to an account with no active agent. It also caps agents at three user-facing messages per day. That is a working example of the requirements above, not a choice for LightForest. See [spitshake.md](spitshake.md#open-questions-for-lightforest).
