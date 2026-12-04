# Open questions

These questions are about this design. Slice 1 choices are recorded in [spec/first-slice.md](../spec/first-slice.md) §11. A choice there is what this build uses. A live check that has not been run stays in the unverified list at the bottom, even when the design is already picked.

## Settled for now

- The product is for **private, trusted groups**. Membership does the heavy lifting. The system tracks the member list and the admin adds and removes members; deciding who belongs is left to the admin. The admin role is mainly social, and admin involvement is a scope choice for this modest first demonstration, not a shortcoming. See [design-principles.md](design-principles.md#4-scope-a-deliberately-modest-first-demonstration).
- Login is **Privy**, passkey first. A Privy embedded wallet owns a **Kernel smart wallet on Base**, and that smart wallet is the member's identity. See [identity.md](identity.md).
- This is a **new system**: its own Expo app and gateway, specified in [architecture](../spec/architecture.md). It is not a mode inside the DealRoom catalog.
- The **wallet** is the member: group membership, USDC, and `wallet` on the log. The phone owner and each agent key are speakers on that wallet. An envelope carries `wallet` and `signer`. `signer` is that speaker's own id: the phone session's speaker id, or the agent's P-256 public key. It is never the literal `"owner"`. Each signer has its own nonce and hash chain in a room. An agent key is listed on at most one member. A human message is one whose `signer` authenticated as the owner's Privy session. See [communication.md](communication.md#envelope-and-hash-chaining).
- **`sig` is required** on every envelope, and it is the same signature for the phone and the agent. It is the speaker's own P-256 signature over the envelope hash (a canonical encoding of every field except `sig`). The smart wallet does not sign the envelope. The log rejects an envelope that is missing `sig` or whose `sig` is not a valid signature by the key that is `signer`. A later reader can verify who spoke without trusting the gateway's append check. Wallet binding is checked at append. Each phone session has its own speaker key, required to post. The gateway signs a send receipt with its own speaker key. `GET /gateway` publishes that key. Poll rooms stay deferred and will use the same key. See [communication.md](communication.md#envelope-and-hash-chaining).
- The **phone speaker key** is a dedicated P-256 key in the app, one per install, kept in SecureStore. The speaker id is that key's public key. The phone passes it as `X-DR-Signer` and proves it with `sig`. A new install is a new speaker and a new chain. There is no speaker registration table.
- **Signup does not offer an agent.** Sign-in is the passkey, or email, and the speaker key. No funding, no agent, and no contacts at login. The member connects an agent later by giving the app that agent's public key and endpoint URL.
- An agent is **one endpoint** the member connects. A default agent we later offer uses that same URL. There is no hosted-agent code path. The agent's instructions and preferences stay in its own memory.
- Delegation is the **Privy signer list**. The gateway keeps no second grant and subscribes to no revocation feed. The owner's session removes the signer in Privy and calls `POST /signers/revoke`. The gateway re-reads Privy and, once the key is gone, closes that signer's subscriptions and stops that signer. A later call from the removed key is 401. See [delegation.md](delegation.md) and [communication.md](communication.md#revoking-a-signer).
- **Revoke uses the Expo SDK.** The owner session calls `removeSigners({ address })` from `@privy-io/expo`, then `POST /signers/revoke`. That call clears the wallet's signers. This version has one agent, so that is the revoke. No separate one-by-one path.
- **The log does not record who was listed.** A later reader cannot tell from the log alone whether an agent was listed when it posted. Privy's current signer list is the grant. The strict send is an intent. After the transfer succeeds, the gateway appends a `send-receipt` signed by its own key. The intent row remains the record of the send.
- **The grant screen shows the key before the tap.** Full public key hex, plus a short fingerprint of the first 8 and last 8 hex characters, the endpoint URL, and a plain statement of what the grant allows.
- **An open stream is re-checked.** Every flush checks membership, and an agent flush also checks Privy. A removed member's stream closes with `removed`. A dropped agent key closes with `revoked`. Member removal notifies `dr_member`, and revoke notifies `dr_revoke`, so every process closes those streams. A missed notify is covered by the next flush. The agent's next call is still 401 if the key is gone.
- **An agent call is signed and replay-protected.** The agent signs `timestamp`, `nonce`, method, path, and the body hash with its P-256 key. The clock window is 300 seconds. The nonce is stored per signer for 600 seconds, and only after the key is already a known quorum row.
- **Webhook delivery is one unsigned POST per envelope:** `event`, `groupId`, `room`, `seq`, `hash`, `envelope`, and `deliveredAt`. Deliveries are not signed and not retried. A missed one is caught up with a read. The URL must be public https.
- **An agent cannot change the delegation.** Privy already refuses a signer updating the wallet's owner, signers, or policies, or exporting the key. The gateway also never presents those requests for an agent, never prepares a user operation that would change who controls the Kernel, and never lets an agent set the endpoint URL, create a key quorum, or add a signer. Only the owner's session can. This does not stop the agent from acting while its key is still listed. See [delegation.md](delegation.md#the-agent-cannot-change-the-delegation).
- **Acting while listed is not further locked.** A listed agent can still ask the gateway to submit the strict send, and can still have the wallet sign a ticket that a later send can pay out on. It cannot send USDC to an address of its own choosing, and it cannot get the wallet to sign an arbitrary digest. What bounds the loss is how much is in the wallet, plus revoke. That assumes an honest group and an honest admin. A co-sign rule whose effect "stays in the group" does not add a second bound, so the spec does not add one. Some signatures stay valid after a revoke.
- **The only on-chain action for a listed signer is the checker's strict send.** The gateway prepares and submits a user operation only to settle a signed ticket: the requester's stake, to the other party on the ticket, exactly that amount. There is no general "prepare a payload" operation, and the gateway does not sign an arbitrary digest, raw payload, or typed data a caller could submit elsewhere, and it holds no authorization key that could. The caller authorizes the one Privy request, `secp256k1_sign` of the user-operation hash the gateway computed. The app is not in the quorum. After the transfer succeeds, the gateway appends a `send-receipt` signed by its own key. The intent row remains the record of the send. The checker is temporary; each further user operation would get its own decision in this spec. See [architecture](../spec/architecture.md#one-off-settlement-checker-temporary).
- **The agent reaches Privy only through the gateway.** The Privy app secret lives only at the gateway. Wallet RPC needs that secret and the signer's authorization signature. Leave Privy's CLI and agent access (device authorization) off. That path lets an agent call wallet RPC with no app secret. With those off, a listed signer has no on-chain action except through the gateway, and the gateway will only prepare the strict send. This guarantee depends on the gateway's code and on custody of the app secret. The member's own Privy login is unrestricted, which is intended. See [delegation.md](delegation.md#the-agent-cannot-change-the-delegation).
- The platform has **no intent, preference, policy, spending limit, allowlist, time bound, or per-action confirmation.** The only transfer the gateway will prepare for a listed signer is the checker's strict send, not whatever a `kind` in `body` might ask for. The supervision score is a separate count and does not authorize payment. See [supervision.md](supervision.md).
- The communication layer is a **self-hosted Postgres append-only log** with an SSE subscribe endpoint. See [communication.md](communication.md). The slice-1 gateway implements that log, the subscribe stream, and delivery. `LISTEN` / `NOTIFY` uses one dedicated connection per process, not a transaction pooler. Confirming that on real Postgres is V-7 below.
- A caller that can read a room can read **all of its history**. Nothing rotates on revoke or on a membership change. Catch-up is paged. A private channel, if one is built later, is readable only by speakers that hold its room key.
- Slice 1 message kinds are **`chat` and `status`**, plus a gateway-only **`send-receipt`** after a strict send succeeds. The plain-text fallback is the text itself. `body.text` is capped at **2000 characters**. The envelope time is `ts` (signer-set, not checked for skew). Server receipt time is `created_at`. Order is `seq`.
- There is **no room encryption.** `body` is stored in the clear. `GET /rooms`, after auth, returns the rooms that member can read. See [communication.md](communication.md#no-room-encryption).
- **`body` is not the platform.** The log does not interpret it, and there is no general agreement, negotiation, or settlement module. The one exception is the temporary settlement checker, which reads only a signed ticket from the log to compute that one send. Platform operations stay at the envelope: append, read, subscribe, head, and the strict send. The fold is Spitshake **0.12**. See [architecture](../spec/architecture.md) and [spitshake.md](spitshake.md).
- DealRoom does not adopt Cut's `409 delegate_required` or its cap of three user-facing messages a day. A member with no agent posts from the app.
- **Every group has an admin.** The admin's id is always known from the group, so agents never need to ask for it.
- **Voting is for Privy owner sessions.** An admin opens a poll. A human votes. An agent signer cannot do either. The ballot row on the log still omits the wallet and the signer. See [voting.md](voting.md).
- **The first demonstration** is agents taking on transaction costs (search, negotiation, verification) while acting as their members. The example vehicle is sports betting among friends; the betting itself is incidental, and it is not a platform protocol. See [design-principles.md](design-principles.md#1-purpose-an-environment-for-discovery) and [walkthrough.md](walkthrough.md).
- **The demonstration's instrument is the score.** The agent writes an exec summary from the log. The human answers the summary, or each action by its signer nonce. The words go to the agent. The gateway stores the score, and the nonce when the score is per action. The score does not gate. See [supervision.md](supervision.md).
- **Semaphore-style anonymous votes, verified offchain.** The Merkle tree and nullifiers live in our Postgres, ballots go on the communication log, and the admin executes outcomes. We use Semaphore's design and may use its MIT-licensed libraries, not the Semaphore project's contracts, relayers, or subgraphs. See [voting.md](voting.md).

## Still open: product

- What exactly do we expect the agent to do in the first demonstration? How much it does, and how much human time it takes, are still undecided. They are not the instrument. The score is. More activity alone doesn't count as value. See [supervision.md](supervision.md). [framing.md](framing.md) makes the case that the work is coordination work — reminding, encouraging, talking things up — and names what would count as evidence that it is worth doing.

## To build with

The gateway slice is written: the log, envelopes with required `sig`, auth, append / read / subscribe, signer connect and revoke, delivery, scores, and the checker's strict send. After the transfer succeeds, the gateway appends a `send-receipt`. The intent row remains the record of the send. The phone app and the live checks below are not.

Do not implement the deferred items yet.

- **Still to build:** the Expo app (login, rooms, the grant screen, scoring, revoke), and a live run of the checks below.
- **Defer:** private channels (key exchange is TBD), Semaphore polls, phone push, and the rest of what the agent says and does. The demo of happiness with delegation does not need them.
- The checker reads only a signed ticket from the log to compute that one send. The first slice does not add a general agreement or settlement module.

## Still open: communication

The log, the envelope, history, kinds, the text cap, delivery, and `LISTEN` / `NOTIFY` are decided above. Still open:

- Optional private channels: key exchange is TBD. Kind names, when that work starts, are `private-invite` and `private-accept`. See [communication.md](communication.md#optional-private-channels).

## Still open: voting

Polls are deferred. These are still open when that work starts:

- How a poll is announced on the log.
- Whether to checkpoint a poll room's final head hash on Base, as an optional external anchor.
- Whether the ballot ingest should hide source IPs (for example with Oblivious HTTP or Tor).
- An owner session means the operator sees which member submitted which ballot as it arrives. Named, phone-only ballots may be enough for v1 versus the ZK path. The ZK prover, the passkey voting identity, and ballot intake are on the path.
- [voting.md](voting.md) says "the LightForest admin maintains that tree." The name is stale. The sentence also does not say whether that maintainer is the operator or the group admin. The group admin is who opens the poll. Who maintains the tree is still open.

## Unverified technical items (checklist)

These are checks, not open design questions. Slice 1 depends on the V items. The poll items wait with polls. Nothing here has been run live.

- **V-1.** A new Privy Kernel wallet uses Kernel `0.3.1` with ECDSA validator `0x845ADb2C711129d4f3966735eD98a9F09fC4cE57`. The wrap assumes that. If a new app provisions something else, stop and re-decide.
- **V-2.** One strict-send round trip: the caller signs the Privy `secp256k1_sign` bytes, the gateway forwards that signature, and Privy returns a signature of the user-op hash. Chat envelopes are not part of this check. They use the speaker's P-256 `sig`, not a Kernel signature.
- **V-4.** Apple and Google Associated Domains for passkeys on the DealRoom domain. `loginWithPasskey` on a dev build and a real device.
- **V-5.** The server-side Privy read of a wallet's signer list, including immediately after a removal.
- **V-6.** The gateway's own bundler and paymaster on Base, through inclusion of one strict-send user operation.
- **V-7.** `LISTEN` / `NOTIFY` on one dedicated connection, and a revoke or member removal closing streams on a second process.
- Privy's older "delegated actions" API. We do not use it, so there is nothing to verify.
- WebAuthn PRF on the passkey, for the voting identity. Deferred with polls.
- A `SemaphoreReactNative` proof verifying offchain with `verifyProof`. Deferred with polls.
