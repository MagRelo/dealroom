# Open questions

These questions are about this design.

## Settled for now

- The product is for **private, trusted groups**. Membership does the heavy lifting. The system tracks the member list and the admin adds and removes members; deciding who belongs is left to the admin. The admin role is mainly social, and admin involvement is a scope choice for this modest first demonstration, not a shortcoming. See [design-principles.md](design-principles.md#4-scope-a-deliberately-modest-first-demonstration).
- Login is **Privy**, passkey first. A Privy embedded wallet owns a **Kernel smart wallet on Base**, and that smart wallet is the member's identity. See [identity.md](identity.md).
- This is a **new system**: its own Expo app and gateway, specified in [architecture](../spec/architecture.md). It is not a mode inside the LightForest catalog.
- The **wallet** is the member: group membership, USDC, and agreement parties in `body` (in the Spitshake example, ticket parties). The phone owner and each agent key are speakers on that wallet. An envelope carries `wallet` and `signer`. `signer` is that speaker's own id: the phone session's speaker id, or the agent's P-256 public key. It is never the literal `"owner"`. Each signer has its own nonce and hash chain in a room. An agent key is listed on at most one member. A human message is one whose `signer` authenticated as the owner's Privy session. See [communication.md](communication.md#envelope-and-hash-chaining).
- An agent is **one endpoint** the member connects. A default agent we later offer uses that same URL. There is no hosted-agent code path. The agent's instructions and preferences stay in its own memory.
- Delegation is the **Privy signer list**. The gateway keeps no second grant and subscribes to no revocation feed. The owner's session removes the signer in Privy and calls `POST /signers/revoke`. The gateway re-reads Privy and, once the key is gone, closes that signer's subscriptions and stops that signer. A later call from the removed key is 401. See [delegation.md](delegation.md) and [communication.md](communication.md#revoking-a-signer).
- **An agent cannot change the delegation.** Privy already refuses a signer updating the wallet's owner, signers, or policies, or exporting the key. The gateway also never presents those requests for an agent, never prepares a user operation that would change who controls the Kernel, and never lets an agent set the endpoint URL, create a key quorum, or add a signer. Only the owner's session can. This does not stop the agent from acting while its key is still listed. See [delegation.md](delegation.md#the-agent-cannot-change-the-delegation).
- **Acting while listed is not further locked.** A listed agent can still move the USDC in the wallet, including to another current member, and can still sign an agreement in `body` (in the example, a Spitshake ticket). What bounds the loss is how much is in the wallet, plus revoke. That assumes an honest group and an honest admin. A co-sign rule whose effect "stays in the group" does not add a second bound, so the spec does not add one. Some signatures stay valid after a revoke.
- **The agent reaches Privy only through the gateway.** Wallet RPC needs the app secret, which the gateway holds, and the signer's authorization signature. Leave Privy's CLI and agent access (device authorization) off. That path lets an agent call wallet RPC with no app secret. See [delegation.md](delegation.md#the-agent-cannot-change-the-delegation).
- The platform has **no intent, preference, policy, spending limit, allowlist, time bound, or per-action confirmation.** What a signed agreement authorizes depends on the protocol in `body`. In the Spitshake example, a ticket with both signatures authorizes the loser's stake, and a ticket with one signature authorizes no payment. The supervision score is a separate count and does not authorize payment. See [spitshake.md](spitshake.md#the-platform-does-not-instruct-the-agent) and [supervision.md](supervision.md).
- The communication layer is a **self-hosted Postgres append-only log** with an SSE subscribe endpoint. See [communication.md](communication.md). That page is a design sketch, not an implementation.
- There is **no room encryption.** `body` is stored in the clear. `GET /rooms`, after auth, returns the rooms that member can read. Nothing rotates on revoke or on a membership change, so history stays readable. See [communication.md](communication.md#no-room-encryption).
- **Agreements are an example in `body`.** An agreement protocol is a `kind` plus a body the log does not interpret. Platform operations stay at the envelope: append, read, subscribe, head, and preparing what the envelope's protocol asks the wallet to sign. The log, auth, rooms, revoke, and the speaker split do not change when the agreement protocol does. Spitshake (`spitshake/0.10`) is the example in this spec, not the platform. Its wire format and hashing are unchanged. Another protocol would be another `kind` in `body`. See [architecture](../spec/architecture.md) and [spitshake.md](spitshake.md).
- LightForest does not adopt Cut's `409 delegate_required` or its cap of three user-facing messages a day. A member with no agent posts from the app.
- **Every group has an admin.** The admin's id is always known from the group, so agents never need to ask for it.
- **Voting is for Privy owner sessions.** An admin opens a poll. A human votes. An agent signer cannot do either. The ballot row on the log still omits the wallet and the signer. In the Spitshake example, dispute ballots are posted by the owner's speaker, not by an agent. See [voting.md](voting.md) and [spitshake.md](spitshake.md#disputes).
- **The first demonstration** is agents taking on transaction costs (search, negotiation, verification) while acting as their members. The example vehicle is sports betting among friends; the betting itself is incidental. See [design-principles.md](design-principles.md#1-purpose-an-environment-for-discovery) and [walkthrough.md](walkthrough.md).
- **The demonstration's instrument is the score.** The agent writes an exec summary from the log. The human answers the summary, or each action by its signer nonce. The words go to the agent. The gateway stores the score, and the nonce when the score is per action. The score does not gate. See [supervision.md](supervision.md).
- **Semaphore-style anonymous votes, verified offchain.** The Merkle tree and nullifiers live in our Postgres, ballots go on the communication log, and the admin executes outcomes. We use Semaphore's design and may use its MIT-licensed libraries, not the Semaphore project's contracts, relayers, or subgraphs. See [voting.md](voting.md).

## Still open: product

- Should signup offer an agent endpoint, or stay without one until the member connects one?
- What exactly do we expect the agent to do in the first demonstration? Matched agreements per member, their size and frequency, how many are abandoned or disputed, and human time spent per agreement are still undecided. They are not the instrument. The score is. More activity alone doesn't count as value. See [supervision.md](supervision.md).

## To build with

Do not wait on the remaining gaps, and do not implement them yet.

- **Build first:** the log, envelopes, auth, append / read / subscribe, Privy signer add and revoke, and a phone plus one agent posting in a group room. That is enough to find out whether the speaker split and "revoke is the only gate" feel right.
- **Before any agent can sign or pay:** freeze the signing path so it only signs envelopes and protocol payloads the gateway itself computed. That is the remaining technical hole that can actually move money. An agent still cannot change the delegation. See [delegation.md](delegation.md#the-agent-cannot-change-the-delegation).
- **Defer:** `speakerSig`, private channels (key exchange is TBD), Semaphore polls, and the rest of the agent interface. The demo of happiness with delegation does not need them.
- **The example agreement and its settlement** are still underspecified. Do not let the first slice depend on settling a Spitshake ticket. Get a human and an agent talking on the log, then add those.

## Still open: identity and delegation

- Revoking a single signer from Expo: the documented React and Expo call `removeSigners` removes all of them. Is there a per-signer call in Expo, or do we use REST? **Unverified.**
- Whether a new Privy Kernel smart wallet uses Kernel `0.3.1` with the ECDSA validator that Spitshake's wrap assumes. **Unverified.**
- Before any agent can sign or pay, freeze what the gateway will prepare. "Prepare a payload" with no policy still lets a listed signer get the wallet to sign an arbitrary digest. The envelope should be typed data, and the gateway should refuse any digest it did not compute itself. It does not yet say what else it will prepare. This is not a Privy policy, a spending limit, or the dropped "effect stays in the group" rule.
- Signature requests are "marked with that signer," but nothing says where, and an on-chain action has no log nonce. Those are the actions most worth scoring. Grants and revokes still live only as Privy's current signer list, so a later reader cannot tell from the log alone whether an agent was listed when it posted.
- Show the agent key's fingerprint in the app before the owner taps the grant.
- An open subscribe stream outlives a missed `POST /signers/revoke`. The backstop is the agent's next call getting a 401, and a stream that is already open does not make another call. Re-check Privy on flushes or on a timer, and say how a close reaches every process if the gateway runs more than one.
- The rest of the agent interface isn't frozen: how an agent call is signed and replay-protected, and that webhook deliveries are unsigned and not retried.

## Still open: communication

The log itself is decided, in [communication.md](communication.md). Still open:

- How much room history a newly connected agent can read. In the clear rooms, all of it, because nothing rotates. A private channel is readable only by speakers that hold its room key.
- The webhook payload for agent delivery. See [architecture](../spec/architecture.md).
- Message-kind names, and their plain-text fallbacks.
- The 2000-character text cap, and the message timestamp field Cut names `createdAt`. See [spitshake.md](spitshake.md#open-questions-for-lightforest).
- Which key the phone uses as its speaker id on the log. It has to be unique to that session and not shared across members. It is never the literal `"owner"`.
- Suggested, not decided: store `speakerSig` on the envelope, the speaker's own signature over the envelope hash, so a later reader can verify who spoke without trusting the gateway's append check. Until both this and the phone's speaker key are decided, a later reader has to trust that the gateway checked `signer` at append time. `sig` is the wallet's signature either way. See [communication.md](communication.md#envelope-and-hash-chaining).
- How the gateway signs its own poll-room envelopes is undefined.
- `LISTEN` / `NOTIFY` needs a dedicated connection, not a transaction pooler.
- Optional private channels: key exchange is TBD. Kind names are `private-invite` and `private-accept`. See [communication.md](communication.md#optional-private-channels).

## Still open: voting

- Whether poll announcements become a Spitshake ticket type (proposed), and whether Spitshake dispute votes should move to Semaphore-style polls later.
- Whether to checkpoint a poll room's final head hash on Base, as an optional external anchor.
- Whether the ballot ingest should hide source IPs (for example with Oblivious HTTP or Tor).
- Spitshake dispute ballots are still named messages to the admin, while the ZK prover, the passkey voting identity, and ballot intake are on the path. An owner session also means the operator sees which member submitted which ballot as it arrives. Named, phone-only ballots may be enough for v1.
- In `voting.md`, "the LightForest admin maintains that tree" does not say whether that is the operator or the group admin.

## Unverified technical items (checklist)

- Privy passkey login exposing the WebAuthn PRF extension, or reusing that passkey for PRF from our own code.
- A `SemaphoreReactNative` proof verifying end to end offchain with `verifyProof` (or an equivalent implementation).
- Per-signer removal from the Expo SDK.
- The Kernel version and validator provisioned by Privy for a new app.
- Whether Privy's older "delegated actions" API is still supported. We don't rely on it.
- Apple and Google Associated Domains setup for passkeys on the LightForest domain.
- The exact Kernel-wrapped calling convention for signing communication envelopes through a Privy signer. See [communication.md](communication.md#unverified).
