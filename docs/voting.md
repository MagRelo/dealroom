# Anonymous group voting

A group can vote so that **nobody knows who voted or how**, yet **everyone can check that quorum was reached**. The **group admin** then carries out the outcome.

**Decision (29 November 2026): Semaphore v4 on Base, accepted directionally.** This is a design direction, not an implementation commitment. Nothing here is deployed. The strategy survey, measurements and full reasoning are in [issue #3](https://github.com/MagRelo/lightforest-agents/issues/3) and its [feasibility comment](https://github.com/MagRelo/lightforest-agents/issues/3#issuecomment-7259633876). This page is the current design. Phase 2 could add tallying that hides the counts (homomorphic or threshold), but only if it turns out to be needed.

This fits the [design principles](design-principles.md). A trusted group already votes by show of hands, or by asking the organizer to count. Semaphore lets it vote without anyone watching, and the admin stays the person who acts on the result.

## The pieces

```
Phone (per-group Semaphore identity, never leaves the phone)
  └─ makes proof(message = vote, scope = poll), natively
       └─ POST to an unauthenticated relayer ──► LightForestPolls.vote(proof) on Base
                                                   ├─ Semaphore.verifyProof (view, shared deployment)
                                                   ├─ own nullifier set + tally
                                                   └─ quorumReached(pollId) → the admin executes
Agent: nudges before the deadline, checks "your ballot was counted", never holds the identity secret
```

### Semaphore v4 on Base (shared deployment)

| Contract | Base mainnet address |
| --- | --- |
| `Semaphore` | [`0xC10E5102A2Cc077BE3B9740Fc0Ad7e27Ff8E0245`](https://basescan.org/address/0xC10E5102A2Cc077BE3B9740Fc0Ad7e27Ff8E0245) |
| `SemaphoreVerifier` | [`0x4DeC9E3784EcC1eE002001BfE91deEf4A48931f8`](https://basescan.org/address/0x4DeC9E3784EcC1eE002001BfE91deEf4A48931f8) |
| `PoseidonT3` | [`0xB43122Ecb241DD50062641f089876679fd06599a`](https://basescan.org/address/0xB43122Ecb241DD50062641f089876679fd06599a) |

These are version v4.14.5. All three are exact-match verified on Sourcify. They have no owner and can't be upgraded, and the same addresses exist on Base Sepolia. Anyone can call `createGroup`, and each group has its own admin, Merkle tree and nullifiers, so the shared deployment is fine. (Issue #3, section 1.)

### `LightForestPolls` (to be written)

One contract is the Semaphore admin for every LightForest group. That way no human admin's personal wallet shows up on-chain as "runs a group of N people." It takes instructions from each group's LightForest admin.

- `createPoll(groupId, scope, root, q, deadline, mode)` pins the poll to the group's **current Merkle root**, so nobody added mid-poll can vote.
- `vote(proof)` checks the scope, the pinned root, the option range and **its own nullifier record**, then calls Semaphore's **view** `verifyProof`, then counts.
- `quorumReached(pollId)` and `passed(pollId)` are views that anyone can read, and that a contract running the admin's action can check.

**Why `verifyProof` plus our own nullifiers.** The shared `validateProof` stores nullifiers in the shared contract. Anyone who sees a ballot's proof, including the relayer, could submit it there first and "burn" the nullifier, and our contract's call would then fail. Base has no public mempool, so this is unlikely, but building it right costs nothing. This was tested on a Base mainnet fork (issue #3).

**Scope and message.** `scope = hash(chainId, pollsContract, pollId)` gives every poll its own scope. A member gets one nullifier per poll, which blocks double votes, and nullifiers from different polls can't be linked to each other. The `message` is the plain vote, for example no, yes or abstain, and the proof binds it so the relayer can't change it.

**Membership freeze.** Semaphore accepts a replaced root only for `merkleTreeDuration`, which defaults to one hour. So the admin either freezes membership while a poll is open, or creates the group with a longer duration.

### The relayer

A ballot sent from the member's own smart wallet would name them, so ballots go through a relayer. It is a public, unauthenticated endpoint on the LightForest gateway, on a **separate route** from the communication log, and it must log nothing that links a ballot to a session. Ballots never go on the log (see [communication.md](communication.md#the-relayer)). It checks proofs off-chain first (about 12 ms), then submits them from a funded account. It can batch ballots and submit them in random order at the deadline, so nobody can watch a live tally. The relayer can drop a ballot, but it can't change one, and members can check that their own nullifier landed on-chain. Like any server, it sees source IP addresses. Hiding those (for example with Oblivious HTTP or Tor) hasn't been evaluated.

### The voting identity

Each member has **one Semaphore identity per group**, made and kept on their phone. One per group matters, because the same commitment in two groups' public trees would link a person's memberships. How it's derived under Privy login is covered in [identity.md](identity.md#the-voting-identity-stays-on-the-phone). Preferred is a passkey PRF, with a random identity in secure storage as the fallback. If a member loses it, the admin rotates their commitment with `updateMember`. Past ballots stay counted and can't be linked to the new identity.

**The agent never holds this secret.** If it did, the operator could compute every delegating member's nullifier and match it to their ballot. The agent can nudge, fetch the roster and root, and pass along a proof the phone already made. It can't vote *as* the member.

## Disclosure modes for small groups

The vote is a plain value in each proof, so whoever verifies ballots sees the counts. In a group of 5, a 5–0 or 4–1 result can reveal how people voted. Each poll picks a mode:

| Mode | How | Shows |
| --- | --- | --- |
| **Everyone votes** | Every member's phone submits a ballot, with abstain as the default. Quorum means "non-abstain ≥ q." | Turnout is always *n*, so who voted can't be learned. The tally is visible. |
| **Yes-only** | The only ballot is yes, and silence means not-yes. Quorum means "yes ≥ q." This is the old "anonymous threshold" idea. | Only the yes count. |
| **Quorum-only, admin-reported** | Ballots go to the admin's verifier off-chain, and only "quorum met" and "passed" are published, along with the list of accepted nullifiers. | Members see that turnout is real. Only the admin sees the counts. |

For groups under about 8 people, the app should warn that results can reveal individual votes, or default to quorum-only. Which default to pick is open.

## Trade-offs, accepted for trusted groups

These are deliberate choices, not shortcomings. See [design-principles.md](design-principles.md).

- **The admin has a role.** The admin manages the Semaphore group, keeps membership fixed during a poll, and executes the outcome. In quorum-only mode the admin also reports the result. The group relies on the admin to add only real members' identities. Members can check that their own commitment is in the tree, and that the number of identities matches the number of people.
- **Whoever verifies sees the counts.** With on-chain counting, the tally is public. In quorum-only mode, only the admin sees it. Who voted stays hidden either way.
- **Ballots go through a relayer**, which is trusted to submit ballots, but not to keep them correct.
- **Membership is fixed while a poll is open.**
- **LightForest doesn't see votes**, because identities stay on phones.

## Relation to Spitshake

- **Ballots are never Spitshake tickets.** Tickets are signed by named parties, and a ballot must not be.
- **Proposed:** the admin announces a poll as a Spitshake-style ticket carrying the question, options, `scope`, pinned `root`, `q`, deadline, mode and `pollsContract`. The result then settles against that ticket's hash. This would be an extension, not part of `spitshake/0.10`.
- **Spitshake disputes are unchanged.** In `spitshake/0.10`, eligible members send named ballots to the admin in direct rooms. The admin keeps them private, announces totals, and signs a `Resolution` (see [spitshake.md](spitshake.md#disputes)). Running dispute votes as Semaphore polls is a possible later change, and this doc doesn't make it.

## Cost and performance (measured in issue #3)

- About **$0.003 per vote** on Base (`LightForestPolls.vote` sketch, about 296k–330k gas). A 50-person poll costs about **$0.15**, and setting up the group about $0.03. These USD figures come from Base gas prices on 29 November 2026, so treat them as an order of magnitude.
- Phones prove natively in **about 143 ms** (iPhone 16 Pro) **to 166 ms** (Samsung S23 Ultra), per Semaphore's mobile benchmarks. The React Native path is [`zkmopro/SemaphoreReactNative`](https://github.com/zkmopro/SemaphoreReactNative), an Expo native module (v0.1.0, community-maintained) that needs a development build.

## Next steps (from issue #3; nothing deployed)

1. Prototype on Base Sepolia: create a group, add 5 identities, vote through a relayer, and read `quorumReached`.
2. Write `LightForestPolls.sol`, with tests and a review. **No mainnet deploy without Matt's OK.**
3. Build the relayer endpoint.
4. Expo development build with `SemaphoreReactNative`: Privy login → per-group identity → the admin registers the commitment → vote screen → nullifier check.
5. Spitshake poll-announcement ticket (proposed above).
6. Agent role: deadline nudges, "your ballot was counted," and the reminder to submit an abstain ballot.

## Unverified

- A `SemaphoreReactNative` / `semaphore-rs` proof verifying on the deployed Base verifier end to end, including how the message is encoded (strings are packed as left-aligned ASCII into a `uint256`).
- PRF on the passkey stack we actually ship, now under Privy login. See [identity.md](identity.md#the-voting-identity-stays-on-the-phone).
- Hermes WebAssembly support and WebView proving times, if we ever skip native proving.
- Network-level anonymity for the relayer.
