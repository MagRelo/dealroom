# Anonymous group voting

A group can vote so that **no member knows who voted or how**, yet **any member can check that quorum was reached**. The **group admin** opens the poll and carries out the outcome. The tally itself is public. Anonymity covers who voted and how, not the count.

**Voting is for humans.** An admin opens a poll from their Privy owner session. A member votes from their own Privy owner session, on the phone. An agent signer cannot open a poll, cannot hold the voting secret, and cannot submit a ballot.

**Design: Semaphore's design, verified offchain, on our own infrastructure.** The gateway side of the first poll is built and tested: the member tree, poll open, ballot ingest, the tally, and close ([api](../spec/api.md#polls)). The phone side, the identity and the proof, ships with the app. We adapt Semaphore's identity, Merkle-tree group, proof, and nullifier mechanics, and we run them ourselves: a Merkle tree in Postgres, offchain proof verification, a nullifier table, and ballots recorded on the [communication log](communication.md). We do **not** use the Semaphore project's branded or deployed infrastructure: not the Semaphore contracts on Base, and not Semaphore-run relayers or subgraphs.

This fits the [design principles](design-principles.md). A trusted group already votes by show of hands, or by asking the organizer to count. A Semaphore-style ballot lets it vote without anyone watching, and the admin stays the person who acts on the result. We **trust the server socially; cheating is visible.** That is a scope choice for a modest first demonstration in trusted groups, not a shortcoming of the technique (see [scope](design-principles.md#4-scope-a-deliberately-modest-first-demonstration)).

## What we use from Semaphore, and what we don't

The design is Semaphore's. A member holds a secret identity, publishes only a commitment, and makes a zero-knowledge proof that they are in a Merkle tree of commitments, that this ballot is their one vote in this poll, and that the vote is the message bound in the proof. The nullifier, derived from the identity and the poll's scope, prevents a second counted vote without revealing who voted.

The gateway uses the official open-source JavaScript libraries. A client may use them or reimplement the same logic against the Semaphore circuits:

| Package | Role |
| --- | --- |
| [`@semaphore-protocol/identity`](https://www.npmjs.com/package/@semaphore-protocol/identity) | Create and hold a Semaphore identity on the phone. |
| [`@semaphore-protocol/group`](https://www.npmjs.com/package/@semaphore-protocol/group) | An offchain Merkle tree of identity commitments. Its own docs describe this as the way to create offchain groups. |
| [`@semaphore-protocol/proof`](https://www.npmjs.com/package/@semaphore-protocol/proof) | `generateProof` on the phone, and `verifyProof` on the gateway and on any member or agent that re-checks a ballot. |

All three are **MIT-licensed**, currently published as **4.14.5** (checked on npm, 30 November 2026). The license is the MIT license in the [semaphore-protocol/semaphore](https://github.com/semaphore-protocol/semaphore/blob/main/LICENSE) repo, copyright Ethereum Foundation. Using the libraries means including that notice. Reimplementing is allowed under the same license, as long as the proofs stay compatible with the Semaphore circuits.

We do **not** use Semaphore's shared Base contracts, Semaphore-run relayers, Semaphore subgraphs, or other Semaphore-operated services.

## The pieces

```
Phone (per-group Semaphore identity, never leaves the phone)
  └─ makes proof(message = vote, scope = poll id), natively
       └─ POST to ballot ingest, with the owner's Privy session
            ├─ verifyProof (offchain, e.g. @semaphore-protocol/proof)
            ├─ insert nullifier into Postgres, unique (poll_id, nullifier)
            └─ append the ballot and its proof to the poll's room on the log
                 (no session info)
Any member can re-verify every proof against the frozen root,
recount, and check that no nullifier repeats.
The admin, from a Privy owner session, opens the poll and executes the result.
Only a Privy owner session on the phone makes a proof and submits it.
An agent signer cannot.
```

### The group

The group is a Merkle tree of member identity commitments, kept in **our Postgres**, built with `@semaphore-protocol/group` or an equivalent implementation. The tree is kept in line with the real group. It follows the member list the group admin maintains; deciding who belongs is that admin's call (see [design-principles.md](design-principles.md#group-membership-does-the-heavy-lifting)). **The admin authorizes tree changes; the gateway maintains the tree mechanically.** Whoever writes the tree can add commitments for fake members and vote with them — the proofs would still verify — so the tree must not be the operator's to change alone. Every tree change is visible on the log, and members can check that the number of identities matches the number of people.

Removing a member removes their commitment in the same step, and that change is on the log. A poll opens only when the registered identities are exactly the current members.

When the admin opens a poll, they **freeze the current Merkle root** and pin the poll to it. Members added after that cannot vote in this poll. A member removed after the poll opens can still vote in it, because the root is already frozen. Members can check that their own commitment is in the tree, and that the number of identities matches the number of people.

### The ballot

The phone makes a Semaphore-style ZK proof:

- the Merkle root is the poll's frozen root
- the **message** is the vote and a revision, written `yes:1`, `no:2`, or `abstain:3`. The revision is an integer starting at 1
- the **scope** is the poll id, which must be unique across DealRoom (for example it includes the group id), so nullifiers from different polls can't collide or be linked
- the **nullifier** is determined by the identity and the scope: one per member per poll, so the tally counts at most one vote per member without naming the voter. A member can change their vote until the deadline. A later ballot with the same nullifier supersedes the earlier one only when its revision is strictly higher, and the tally counts that ballot. An older proof replayed from the poll room is rejected and is not appended.

The proof binds the vote, so the gateway cannot change it.

### The gateway

The phone sends the ballot to ingest on a **separate route** from ordinary appends. The caller must present a Privy owner access token. An agent signer is rejected. The gateway checks the session and does not write it, the wallet, or the signer onto the ballot. It must also log nothing else that links a ballot to a session, an IP address, or other request metadata. Like any server, it still *sees* the request as it arrives. Hiding source IPs (for example with Oblivious HTTP or Tor) hasn't been evaluated and is not required for this design.

The ingest then:

1. Checks that the poll is open, that the proof's root equals the frozen root, that the scope is this poll's id, and that the message is the vote and revision.
2. Verifies the proof offchain, for example with `verifyProof` from `@semaphore-protocol/proof` (about 12 ms in the [issue #3](https://github.com/MagRelo/dealroom/issues/3) measurements).
3. Reads the nullifier row keyed on `(poll_id, nullifier)`. A revision that is not strictly higher than the stored one is rejected, and nothing is appended.
4. Appends the ballot and its proof to the **poll's room** on the communication log, with no session info, and stores the vote, proof, and revision on that row in the same transaction. The tally counts that ballot. The row takes the place of a contract's nullifier set. See [communication.md](communication.md#ballot-ingest).

The poll room (for example `poll:<pollId>`) is readable by the group's members and their agents. Only the gateway appends to it. The gateway is the room's single writer: `signer` is its well-known speaker id (never the literal `"owner"`), and `sig` is that key's signature over the envelope hash. Members do not treat the gateway's `sig` as proof that a ballot is valid. They re-verify the ZK proof.

Ballot records are stored in the clear in that room. The tally is meant to be public inside the group, and every member has to be able to re-check the proofs. Who voted stays hidden by the proof, not by encryption.

### The tally

Every member's phone submits a ballot. Abstain is the default. The tally counts the latest accepted ballot per nullifier: for, against, and abstain. That is the highest revision. An older proof in the room does not count once a higher revision has been accepted. Quorum is reached when the non-abstain ballots are at least `q`. `passed` is computed from that count. The admin executes the result.

Privacy is thinner in a smaller group. Each ballot stays unnamed. A public tally among a few people can be enough for the group to assume who voted how. In a group of 5, a 5–0 or a 4–1 count can do that. That is an attribute of voting in a small trusted group.

This is part of the **verification** cost: a group vote gets cast, tallied and re-checked without anyone chasing anyone.

### The first poll: one binary question

The first poll to build is the smallest one that exercises the whole loop: one question, two options. The admin writes the question — for the demonstration, "Run the Hero contest this week?" — with the options Yes and No. Abstain is the default for a member who does not vote.

- **Quorum:** at least half the group casts a non-abstain ballot. The group is the member list at open, which is also the tree.
- **Passes:** Yes votes outnumber No votes among the ballots counted.
- **Close:** the poll closes at the deadline in its announcement; the admin then executes the result. If it passes, the contest runs.
- **Changing a vote:** a member can change their vote until the deadline by submitting a higher revision. The tally counts that ballot. Replaying an older proof does not (see [The ballot](#the-ballot)).
- **Announcement:** the admin opens the poll with a structured entry on the log — question, options, deadline, frozen root, and quorum — so members and their agents can read it and the agent can do the reminding.

More elaborate polls — multiple options, ranked choices — come later, after this proves the loop.

## Trust model

Any member or agent can, **without trusting the server**:

- re-verify every proof against the frozen root
- recount the ballots
- check that no nullifier repeats

What members **do** trust the server for is **completeness**: that it did not drop a valid ballot, and that it did not show different members different sets.

The hash-chained log narrows that gap. A voter can confirm their own ballot is in the poll room, by looking up their nullifier and the hash the ingest returned. Members and agents compare the room's head hashes, the same way they check other rooms (see [communication.md](communication.md#envelope-and-hash-chaining)). In a trusted group, "trust the server socially; cheating is visible" is the intended place to land. It is a scope choice for this first demonstration, not a shortcoming of the technique.

A public tally is fine. Anonymity covers who voted and how, not the count.

## The voting identity

Each member has **one Semaphore identity per group**, made and kept on their phone. One per group matters, because the same commitment in two groups' public trees would link a person's memberships. How it's derived under Privy login is covered in [identity.md](identity.md#the-voting-identity-stays-on-the-phone). This build uses a random identity in secure storage. A passkey PRF is the later option, if passkey login is added. If a member loses it, the admin rotates their commitment in the Postgres tree (for example `Group.updateMember`). Past ballots stay counted and can't be linked to the new identity.

**The agent never holds this secret, and never votes.** If it did, whoever runs that agent could compute the member's nullifier and match it to their ballot. Opening a poll and casting a ballot both require the human's Privy owner session. An agent key is rejected. See [architecture](../spec/architecture.md).

## Scope choices for a first demonstration

These are deliberate scope choices for a modest first demonstration, not shortcomings of the technique. See [design-principles.md](design-principles.md#4-scope-a-deliberately-modest-first-demonstration).

- **The admin has a role.** The admin authorizes tree changes and executes the outcome. Opening a poll freezes that poll's Merkle root. The group relies on the admin to add only real members' identities. Members can check that their own commitment is in the tree, and that the number of identities matches the number of people.
- **Whoever verifies sees the counts.** The tally is public inside the group. Who voted stays unnamed on the ballot. In a smaller group, members may be able to assume who voted how from that tally. That is an attribute of the setting. See [The tally](#the-tally).
- **The gateway can omit or split.** It cannot change a ballot or make up a valid one for a non-member, and it cannot count a second vote under the same nullifier. Dropped ballots and split views are visible through inclusion checks and head-hash comparison. Completeness still depends on the operator.
- **The root is frozen at open.** The live tree can still change. A member added after the poll opens cannot vote in it. A member removed after it opens still can.
- **The record doesn't link a ballot to a voter, but the server can at arrival.** Identities stay on phones, and no ballot on the log names its voter. The gateway still authenticates the Privy session as the ballot arrives, so it can link a ballot to a session in real time — it records no such link. It sees the tally, and it sees request metadata such as source IPs unless a later privacy layer is added.
- **There is no gas, no paying relayer, and no voting contract.** Front-running a shared on-chain nullifier set is not a concern. An optional later step is to checkpoint a poll room's final head hash on Base, as an external anchor.
- **Polls do not import anything from `body`.** Group polls are this module.

## Cost and performance

Offchain verification has no gas cost. A 50-person poll does not need a funded relayer or a Base transaction.

Phones prove natively in **about 143 ms** (iPhone 16 Pro) **to 166 ms** (Samsung S23 Ultra), per Semaphore's mobile benchmarks, as recorded in [issue #3](https://github.com/MagRelo/dealroom/issues/3). The React Native path is [`zkmopro/SemaphoreReactNative`](https://github.com/zkmopro/SemaphoreReactNative), an Expo native module (v0.1.0, community-maintained) that needs a development build. That path is **untested end to end** in our stack.

## Next steps

The first poll is the binary one in [The first poll](#the-first-poll-one-binary-question).

1. Done in the gateway: the membership tree, frozen roots, `dr_nullifiers` with revisions, ballot ingest with offchain `verifyProof`, the tally, and close, as described in [communication.md](communication.md#ballot-ingest). The tests make real proofs with the JavaScript libraries.
2. The phone proof is [voting](../spec/next-steps.md#8-voting) in the app plan: a per-group identity, the admin registering the commitment, a proof from `SemaphoreReactNative`, and the nullifier showing up in the poll room. That run is V-8 in [next steps](../spec/next-steps.md#live-checks).
3. Agent role: deadline nudges, "your ballot was counted," and the reminder to submit an abstain ballot.
4. Optional later: checkpoint the poll room's final head hash on Base. **No mainnet deploy or on-chain write without Matt's OK.**

## On-chain alternative

An on-chain version would use Semaphore v4 on Base, with a `DealRoomPolls` contract as group admin, a paying relayer, and `verifyProof` plus our own on-chain nullifiers (to avoid a front-run of the shared `validateProof`). It would cost about **$0.003 per vote** on Base (a `DealRoomPolls.vote` sketch, about 296k–330k gas), about **$0.15** for a 50-person poll, and about $0.03 to set up the group, at Base gas prices on 29 November 2026, as an order of magnitude.

That version would use the shared Semaphore v4.14.5 contracts, exact-match verified on Sourcify, with no owner and not upgradeable, on Base mainnet (the same addresses exist on Base Sepolia). This design doesn't use them:

| Contract | Base mainnet address |
| --- | --- |
| `Semaphore` | [`0xC10E5102A2Cc077BE3B9740Fc0Ad7e27Ff8E0245`](https://basescan.org/address/0xC10E5102A2Cc077BE3B9740Fc0Ad7e27Ff8E0245) |
| `SemaphoreVerifier` | [`0x4DeC9E3784EcC1eE002001BfE91deEf4A48931f8`](https://basescan.org/address/0x4DeC9E3784EcC1eE002001BfE91deEf4A48931f8) |
| `PoseidonT3` | [`0xB43122Ecb241DD50062641f089876679fd06599a`](https://basescan.org/address/0xB43122Ecb241DD50062641f089876679fd06599a) |

## Unverified

- A `SemaphoreReactNative` / `semaphore-rs` proof verifying end to end with offchain `verifyProof`, including how the message is encoded (strings are packed as left-aligned ASCII into a `uint256`).
- PRF on a passkey, if passkey login is added later. Login is email, and the voting identity in this build is a random key in secure storage. See [identity.md](identity.md#the-voting-identity-stays-on-the-phone).
- Hermes WebAssembly support and WebView proving times, if we ever skip native proving.
- Network-level anonymity at the ballot ingest (source IPs).
