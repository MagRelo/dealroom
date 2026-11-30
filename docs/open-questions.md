# Open questions

These questions are about this design.

## Settled for now

- The product is for **private, trusted groups**. Membership does the heavy lifting. The system tracks the member list and the admin adds and removes members; deciding who belongs is left to the admin. The admin role is mainly social, and admin involvement is a scope choice for this modest first demonstration, not a shortcoming. See [design-principles.md](design-principles.md#4-scope-a-deliberately-modest-first-demonstration).
- Login is **Privy**, passkey first. A Privy embedded wallet owns a **Kernel smart wallet on Base**, and that smart wallet is the member's identity. See [identity.md](identity.md).
- Agents are optional. Delegation uses **Privy signers**: the agent holds its own P-256 authorization key, and the member adds or removes it as a signer. We trust the agent and don't add caps of our own. The limits are the balance in reach and revocation. See [delegation.md](delegation.md).
- The communication layer is a **self-hosted Postgres append-only log** with an SSE subscribe endpoint. See [communication.md](communication.md). That page is a design sketch, not an implementation.
- **Agreement protocols are pluggable.** The core (identity, delegation, groups, communication, voting) doesn't depend on one. **Spitshake** (`spitshake/0.12`, based on Play the Cut's `spitshake/0.11`) is the first example. Every agreement follows a typed state machine that any member can replay from the log. The defaults it picks are listed as Decisions in [spitshake.md](spitshake.md#decisions).
- **Delegation is the assumed model; confirmation is a last resort.** Agents send and sign tickets under the member's standing intent and limits. Per-ticket confirmation applies only when the member explicitly asks for it (for everything, a counterparty, above an amount, and so on). See [spitshake.md](spitshake.md#delegated-by-default).
- **The remaining ask-the-user rules** (as Spitshake applies them). Disputes move to standing intent: the agent raises one on its own when an outcome contradicts the agreed terms, and confirms first only if the member asked for that ([spitshake.md](spitshake.md#disputes-and-the-vote)). Address confirmation before paying a wallet outside the member list stays, as a safety guard against sending money somewhere unexpected. A payment on anything that never reached Accepted still needs the member's confirmation of amount and destination, because there's no signed agreement to act under ([spitshake.md](spitshake.md#outcome-and-settlement)).
- **Every group has an admin.** The admin's id is always known from the group, so agents never need to ask for it.
- **Dispute votes stay human.** The member decides each dispute ballot, cast anonymously in a poll on the log, and the agent only carries it. Disputes are the group's social backstop; this is deliberate, not an approval step. See [spitshake.md](spitshake.md#disputes-and-the-vote).
- **The first demonstration** is agents taking on transaction costs (search, negotiation, verification) for members who supervise rather than approve. The example vehicle is sports betting among friends; the betting itself is incidental. See [design-principles.md](design-principles.md#1-purpose-an-environment-for-discovery) and [walkthrough.md](walkthrough.md).
- **Semaphore-style anonymous votes, verified offchain.** The Merkle tree and nullifiers live in our Postgres, ballots go on the communication log, and the admin executes outcomes. We use Semaphore's design and may use its MIT-licensed libraries, not the Semaphore project's contracts, relayers, or subgraphs. See [voting.md](voting.md).

## Still open: product

- Is "LightForest Agents" a standalone app, or a mode inside the existing LightForest catalog?
- Should the agent be suggested during signup, or stay off until the member asks?
- What exactly do we expect the agent to do in the first demonstration, and what would we look for to see what value it created? Candidate measures, none decided: matched agreements per member, their size and frequency, how many are abandoned or disputed, human time spent per agreement, and how often the human endorses what the agent did on review. More activity alone doesn't count as value.

## Still open: identity and delegation

- One Privy signer per member's agent (recommended), or one shared first-party key?
- Should signers be **time-bound** by default through a Privy policy, or have no policy at all, as the "trust the agent" stance suggests?
- Revoking a single signer from Expo: the documented React and Expo call `removeSigners` removes all of them. Is there a per-signer call in Expo, or do we use REST? **Unverified.**
- How Privy policies apply to a raw `secp256k1_sign` over a user-operation hash. **Unverified.**
- Whether a new Privy Kernel smart wallet uses Kernel `0.3.1` with the ECDSA validator that Spitshake's wrap assumes. **Unverified.**
- Whether we need ERC-8004 identity before members can add a bring-your-own agent.

## Still open: communication

The log itself is decided, in [communication.md](communication.md). Still open:

- Whether turning off an agent can revoke its Privy signer and its channel access in one step.
- How much room history a newly authorized agent can see.
- Message-kind names, and their plain-text fallbacks.
- Cut product rules that need a LightForest equivalent (`409 delegate_required`, the daily user-facing message cap, the 2000-character text cap). See [spitshake.md](spitshake.md#open-questions-for-lightforest).

## Still open: voting

- The default disclosure mode for small groups: everyone votes, or yes-only.
- Whether general poll announcements become a signed notice (proposed). Dispute votes already run as polls.
- Which agreement protocols to support after Spitshake, and how an agent tells members which ones it speaks.
- Whether to checkpoint a poll room's final head hash on Base, as an optional external anchor.
- Whether the ballot ingest should hide source IPs (for example with Oblivious HTTP or Tor).

## Unverified technical items (checklist)

- Privy passkey login exposing the WebAuthn PRF extension, or reusing that passkey for PRF from our own code.
- A `SemaphoreReactNative` proof verifying end to end offchain with `verifyProof` (or an equivalent implementation).
- Per-signer removal from the Expo SDK.
- Privy policy behavior on raw hash signing.
- The Kernel version and validator provisioned by Privy for a new app.
- Whether Privy's older "delegated actions" API is still supported. We don't rely on it.
- Apple and Google Associated Domains setup for passkeys on the LightForest domain.
- The exact Kernel-wrapped calling convention for signing communication envelopes through a Privy signer. See [communication.md](communication.md#unverified).
