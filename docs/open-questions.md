# Open questions

These questions are about this design.

## Settled for now

- The product is for **private, trusted groups**. Membership does the heavy lifting. The system tracks the member list and the admin adds and removes members; deciding who belongs is left to the admin. The admin role is mainly social, and admin involvement is a scope choice for this modest first demonstration, not a shortcoming. See [design-principles.md](design-principles.md#4-scope-a-deliberately-modest-first-demonstration).
- Login is **Privy**, passkey first. A Privy embedded wallet owns a **Kernel smart wallet on Base**, and that smart wallet is the member's identity. See [identity.md](identity.md).
- This is a **new system**: its own Expo app and gateway, specified in [architecture](../spec/architecture.md). It is not a mode inside the LightForest catalog.
- The **wallet** is the member: group membership, USDC, and `wallet` on the log. The phone owner and each agent key are speakers on that wallet. An envelope carries `wallet` and `signer`. `signer` is that speaker's own id: the phone session's speaker id, or the agent's P-256 public key. It is never the literal `"owner"`. Each signer has its own nonce and hash chain in a room. An agent key is listed on at most one member. A human message is one whose `signer` authenticated as the owner's Privy session. See [communication.md](communication.md#envelope-and-hash-chaining).
- **`speakerSig` is required** on every envelope. It is the speaker's own signature over the envelope hash (a canonical encoding of every field except `sig` and `speakerSig`). `sig` is the wallet's signature over that same hash, when a member wallet is present. The log rejects an envelope that is missing `speakerSig` or whose `speakerSig` is not a valid signature by the key that is `signer`. A later reader can verify who spoke without trusting the gateway's append check. Each phone session has its own speaker key, required to post. When the gateway writes a poll room, `signer` is its well-known speaker id and `speakerSig` is that key's signature. A send echo uses the requesting signer's `speakerSig`. See [communication.md](communication.md#envelope-and-hash-chaining).
- An agent is **one endpoint** the member connects. A default agent we later offer uses that same URL. There is no hosted-agent code path. The agent's instructions and preferences stay in its own memory.
- Delegation is the **Privy signer list**. The gateway keeps no second grant and subscribes to no revocation feed. The owner's session removes the signer in Privy and calls `POST /signers/revoke`. The gateway re-reads Privy and, once the key is gone, closes that signer's subscriptions and stops that signer. A later call from the removed key is 401. See [delegation.md](delegation.md) and [communication.md](communication.md#revoking-a-signer).
- **An agent cannot change the delegation.** Privy already refuses a signer updating the wallet's owner, signers, or policies, or exporting the key. The gateway also never presents those requests for an agent, never prepares a user operation that would change who controls the Kernel, and never lets an agent set the endpoint URL, create a key quorum, or add a signer. Only the owner's session can. This does not stop the agent from acting while its key is still listed. See [delegation.md](delegation.md#the-agent-cannot-change-the-delegation).
- **Acting while listed is not further locked.** A listed agent can still ask the gateway to submit the strict send, and can still have the wallet sign a ticket that a later send can pay out on. It cannot send USDC to an address of its own choosing, and it cannot get the wallet to sign an arbitrary digest. What bounds the loss is how much is in the wallet, plus revoke. That assumes an honest group and an honest admin. A co-sign rule whose effect "stays in the group" does not add a second bound, so the spec does not add one. Some signatures stay valid after a revoke.
- **The only on-chain action for a listed signer is the checker's strict send.** The gateway prepares and submits a user operation only to settle a signed ticket: the requester's stake, to the other party on the ticket, exactly that amount. There is no general "prepare a payload" operation, and the gateway does not sign an arbitrary digest, raw payload, or typed data a caller could submit elsewhere. After it submits, it echoes the send onto the group log as an envelope whose `signer` is the speaker who asked (never the literal `"owner"`), so the action has a `signerSeq` and can be reviewed and scored. The checker is temporary; each further user operation would get its own decision in this spec. See [architecture](../spec/architecture.md#one-off-settlement-checker-temporary).
- **The agent reaches Privy only through the gateway.** The Privy app secret lives only at the gateway. Wallet RPC needs that secret and the signer's authorization signature. Leave Privy's CLI and agent access (device authorization) off. That path lets an agent call wallet RPC with no app secret. With those off, a listed signer has no on-chain action except through the gateway, and the gateway will only prepare the strict send. This guarantee depends on the gateway's code and on custody of the app secret. The member's own Privy login is unrestricted, which is intended. See [delegation.md](delegation.md#the-agent-cannot-change-the-delegation).
- The platform has **no intent, preference, policy, spending limit, allowlist, time bound, or per-action confirmation.** The only transfer the gateway will prepare for a listed signer is the checker's strict send, not whatever a `kind` in `body` might ask for. The supervision score is a separate count and does not authorize payment. See [supervision.md](supervision.md).
- The communication layer is a **self-hosted Postgres append-only log** with an SSE subscribe endpoint. See [communication.md](communication.md). That page is a design sketch, not an implementation.
- There is **no room encryption.** `body` is stored in the clear. `GET /rooms`, after auth, returns the rooms that member can read. Nothing rotates on revoke or on a membership change, so history stays readable. See [communication.md](communication.md#no-room-encryption).
- **`body` is not the platform.** The log does not interpret it, and there is no general agreement, negotiation, or settlement module. The one exception is the temporary settlement checker, which reads only a signed ticket from the log to compute that one send. Platform operations stay at the envelope: append, read, subscribe, head, the strict send, and the send echo. Spitshake (`spitshake/0.11`) is only an example of a `kind` that could ride in `body`. See [architecture](../spec/architecture.md) and [spitshake.md](spitshake.md).
- LightForest does not adopt Cut's `409 delegate_required` or its cap of three user-facing messages a day. A member with no agent posts from the app.
- **Every group has an admin.** The admin's id is always known from the group, so agents never need to ask for it.
- **Voting is for Privy owner sessions.** An admin opens a poll. A human votes. An agent signer cannot do either. The ballot row on the log still omits the wallet and the signer. See [voting.md](voting.md).
- **The first demonstration** is agents taking on transaction costs (search, negotiation, verification) while acting as their members. The example vehicle is sports betting among friends; the betting itself is incidental, and it is not a platform protocol. See [design-principles.md](design-principles.md#1-purpose-an-environment-for-discovery) and [walkthrough.md](walkthrough.md).
- **The demonstration's instrument is the score.** The agent writes an exec summary from the log. The human answers the summary, or each action by its signer nonce. The words go to the agent. The gateway stores the score, and the nonce when the score is per action. The score does not gate. See [supervision.md](supervision.md).
- **Semaphore-style anonymous votes, verified offchain.** The Merkle tree and nullifiers live in our Postgres, ballots go on the communication log, and the admin executes outcomes. We use Semaphore's design and may use its MIT-licensed libraries, not the Semaphore project's contracts, relayers, or subgraphs. See [voting.md](voting.md).

## Still open: product

- Should signup offer an agent endpoint, or stay without one until the member connects one?
- What exactly do we expect the agent to do in the first demonstration? How much it does, and how much human time it takes, are still undecided. They are not the instrument. The score is. More activity alone doesn't count as value. See [supervision.md](supervision.md).

## To build with

Do not wait on the remaining gaps, and do not implement them yet.

- **Build first:** the log, envelopes (including required `speakerSig`), auth, append / read / subscribe, Privy signer add and revoke, a phone plus one agent posting in a group room, the checker's strict send, and the gateway's echo of each send onto the log. That is the first slice.
- **Defer:** private channels (key exchange is TBD), Semaphore polls, and the rest of the agent interface. The demo of happiness with delegation does not need them.
- The checker reads only a signed ticket from the log to compute that one send. The first slice does not add a general agreement or settlement module.

## Still open: identity and delegation

- Revoking a single signer from Expo: the documented React and Expo call `removeSigners` removes all of them. Is there a per-signer call in Expo, or do we use REST? **Unverified.**
- Whether a new Privy Kernel smart wallet uses Kernel `0.3.1` with the ECDSA validator that the Kernel wrap assumes. **Unverified.**
- Grants and revokes still live only as Privy's current signer list, so a later reader cannot tell from the log alone whether an agent was listed when it posted. The strict send itself is echoed onto the group log with that signer's id and a `signerSeq`.
- Show the agent key's fingerprint in the app before the owner taps the grant.
- An open subscribe stream outlives a missed `POST /signers/revoke`. The backstop is the agent's next call getting a 401, and a stream that is already open does not make another call. Re-check Privy on flushes or on a timer, and say how a close reaches every process if the gateway runs more than one.
- The rest of the agent interface isn't frozen: how an agent call is signed and replay-protected, and that webhook deliveries are unsigned and not retried.

## Still open: communication

The log itself is decided, in [communication.md](communication.md). Still open:

- How much room history a newly connected agent can read. In the clear rooms, all of it, because nothing rotates. A private channel is readable only by speakers that hold its room key.
- The webhook payload for agent delivery. See [architecture](../spec/architecture.md).
- Message-kind names other than the send echo (`strict-send`), and their plain-text fallbacks.
- The 2000-character text cap, and the message timestamp field Cut names `createdAt`. See [communication.md](communication.md).
- `LISTEN` / `NOTIFY` needs a dedicated connection, not a transaction pooler.
- Optional private channels: key exchange is TBD. Kind names are `private-invite` and `private-accept`. See [communication.md](communication.md#optional-private-channels).

## Still open: voting

- How a poll is announced on the log.
- Whether to checkpoint a poll room's final head hash on Base, as an optional external anchor.
- Whether the ballot ingest should hide source IPs (for example with Oblivious HTTP or Tor).
- An owner session means the operator sees which member submitted which ballot as it arrives. Named, phone-only ballots may be enough for v1 versus the ZK path. The ZK prover, the passkey voting identity, and ballot intake are on the path.
- In `voting.md`, "the LightForest admin maintains that tree" does not say whether that is the operator or the group admin.

## Unverified technical items (checklist)

- Privy passkey login exposing the WebAuthn PRF extension, or reusing that passkey for PRF from our own code.
- A `SemaphoreReactNative` proof verifying end to end offchain with `verifyProof` (or an equivalent implementation).
- Per-signer removal from the Expo SDK.
- The Kernel version and validator provisioned by Privy for a new app.
- Whether Privy's older "delegated actions" API is still supported. We don't rely on it.
- Apple and Google Associated Domains setup for passkeys on the LightForest domain.
- The exact Kernel-wrapped calling convention for signing communication envelopes through a Privy signer. See [communication.md](communication.md#unverified).
