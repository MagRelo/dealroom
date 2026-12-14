# Architecture

The built system is the protocol library, the gateway, and an Expo shell in `app/`. The phone is email login, the rooms list, a live thread, Account, and this install's speaker. How to run it is in [Working on the phone app](../docs/expo.md). The gateway runs the log, delegation, the settlement checker, scores, and the first poll (member tree, open, ballot ingest, tally, close). Private channels are designed in [docs/](../docs/) and are not built. Design rationale stays in docs/. The HTTP surface is [api.md](api.md).

The wallet is the member. The phone owner and each agent key are speakers on that wallet, and each has its own nonce on the log. Speaker keys follow Privy's P-256 authorization keys; the encodings are in [crypto](crypto.md). The gateway does not store preferences, policies, or limits, and it does not read the supervision score back into an action. It does store a strict-send intent for the one transfer it prepares.

An agent is an endpoint the member connects. The gateway delivers events to that URL, and the agent calls back as a signer on the member's wallet. No endpoint means only the owner session acts. Instructions and preferences belong to the agent. The platform does not read them.

## Packages

TypeScript. Shared checks sit in a pure library.

- `protocol/` has no I/O. Envelope shape, hash, speaker sign, and `sig` checks, the per-signer chain, the agent request signature, and the Kernel signature wrap used by the ticket fold. It has no agreement or settlement rules.
- `gateway/` is the HTTP API and Postgres. Groups, the log, subscribe, delivery, the agent endpoint, scores, polls and the member tree, and the strict send. It is the only runtime that writes Postgres. It calls Privy with the app secret and, when `PIMLICO_API_KEY` is set, sponsors the strict-send user operation on Base.
- `app/` is an Expo development build. The stack is rooms, Account, a live thread, members for a group this wallet admins, connect/revoke for one agent, and scores for that agent's actions (the thread control, the Account row, and the agent page). The Privy app id and client id are public build config. The install's P-256 speaker key is in SecureStore. Owner calls send it as `X-DR-Signer`. `GET /rooms` includes `adminWallet`.

```mermaid
flowchart TB
  subgraph gatewayPkg [gateway]
    groups[groups]
    log[log]
    sign[strict send]
    binding[agent endpoint]
    deliver[delivery]
    polls[polls and tree]
    scores[scores]
  end

  protocol[protocol]
  owner[owner session]
  agent[agent]

  owner --> gatewayPkg
  agent --> gatewayPkg
  binding --> deliver
  deliver --> agent
  gatewayPkg --> protocol
  agent --> protocol
  owner --> protocol
```

One Node process listens on `HOST` and `PORT` (defaults `127.0.0.1:8787`). It does not migrate; `npm run db:migrate` applies `gateway/sql/schema.sql`. Postgres `LISTEN`/`NOTIFY` wakes subscribe and delivery in that process. A nonce sweep runs every 60 seconds. When a gateway signer and a Pimlico key are both set, a receipt check runs every 15 seconds.

## Store

The DDL is in [gateway/sql/](../gateway/sql/). The process follows these rules:

- `dr_messages` is insert-only. `seq` is the delivery cursor. The per-signer chain is `(group_id, room, signer, signer_seq)` plus `prev_hash` and a unique `hash`. Append takes `pg_advisory_xact_lock(hashtext(group_id || '/' || room || '/' || signer))` before reading the head.
- `dr_groups`, `dr_members`, `dr_endpoints`, `dr_scores`, `dr_nonces`, and `dr_send_intents`. Intent ids are `snd_` plus 16 hex characters. Statuses are `pending`, `submitting`, `submitted`, `failed`, and `expired`.
- Voting: `dr_tree_members` (one identity commitment per member, ordered by tree position), `dr_polls` (`pol_` plus 16 hex characters, the frozen root, the quorum, `open` or `closed`, and the recorded result), and `dr_nullifiers` (the latest accepted ballot per nullifier, with its vote, proof, revision, and log `seq`). A tree change takes `pg_advisory_xact_lock(hashtext('tree/' || group_id))`.
- An insert on `dr_messages` notifies `dr`. Revoke notifies `dr_revoke`. Member removal notifies `dr_member`. One dedicated connection per process holds `LISTEN`.

## One actor

Authentication resolves a wallet and a signer. Handlers authorize the wallet. They also see which signer asked.

**Owner.** `Authorization: Bearer` is a Privy access token. `X-DR-Signer` is the phone speaker id, an uncompressed P-256 public key the client chooses. The token's user must have a Kernel smart wallet. That address is the member. The speaker id is not stored. An envelope still has to carry a `sig` that verifies under that key.

**Agent.** `X-DR-Signer`, `X-DR-Timestamp`, `X-DR-Nonce`, and `X-DR-Signature`. The signature is P-256 over `timestamp`, `nonce`, method, path, and the SHA-256 hex of the body, joined by newlines. The clock window is 300 seconds. The nonce is 32 hex characters, stored per signer for 600 seconds, and only after the key already has a quorum row. Auth then asks Privy whether that quorum is still a signer on the embedded wallet. A positive answer is remembered for 15 minutes. Revoke drops that entry. A missing key is 401.

The envelope carries both. `wallet` is the member's smart wallet. `signer` is that speaker's own id. It is never the literal `"owner"`. Each signer has its own `signerSeq` in each room. An agent public key is stored on at most one member. `GET /gateway` publishes the gateway's own speaker id. That key signs send receipts and cannot be used by a caller.

There is no preference store, no spending limit, no allowlist, and no per-action confirmation. What an agent is supposed to do lives in that agent's own memory. The gateway never reads it. The supervision score is a row the owner's session inserts. Nothing in authorize, deliver, or the strict send reads it.

Privy is the live delegation check. The gateway also stores the endpoint URL, the agent public key, and the Privy quorum id on `dr_endpoints`. That row is how it knows which key to ask about. A URL left there grants nothing. The owner's session removes the signer in Privy and then calls `POST /signers/revoke`. If Privy no longer lists the quorum, the gateway notifies `dr_revoke` and open streams for that signer close. A failed Privy read is 503 `unavailable` and does not notify or close those streams. A later call from a key Privy does not list is 401 even if the revoke call never arrived.

The wallet's balance is whatever the chain says. This system does not add a limit on top of the signer.

## Agent endpoint

The gateway stores one endpoint URL per member. The endpoint is where to POST that member's events. It is not an actor. Groups, the log, and the strict send do not branch on whether a URL is set.

- **No URL.** Only the owner session acts as the member. A row may still hold the quorum id after a disconnect.
- **A URL.** The gateway POSTs each new envelope the member can read. The service there calls back with the agent credential.

`POST /members/me/agent` is owner-only. The first call creates a Privy key quorum of that one P-256 key and inserts the row. It does not add that quorum as a signer on the wallet. The owner does that in Privy. A later call, after the URL was cleared, writes the URL back onto the same quorum. A second URL while one is set is 409. The URL has to be public `https`, with no userinfo, and every resolved address has to be a public IP. Delivery connects to those addresses and does not resolve the name again.

**Events delivered.** One unsigned JSON POST per envelope: `event`, `groupId`, `room`, `seq`, `hash`, `envelope`, `deliveredAt`. Delivery runs only while Privy still lists the quorum. A failed or timed-out POST is dropped. The agent catches up with a read. The timeout is 5 seconds.

**Calls back.** Append, read, subscribe, head, list rooms, and the strict send, all as the member. An agent call cannot set or clear the endpoint, create a quorum, revoke a signer, create a group, add or remove a member, or record a score. Only the owner session can.

**Disconnect.** `DELETE /members/me/agent` clears the URL and leaves the quorum. `POST /signers/revoke` does not remove the signer in Privy. The owner does that first. Once the quorum is gone, streams close and later calls are 401. Earlier envelopes stay readable.

## What each module owns

- **Groups.** `POST /groups` creates `grp_` plus 16 hex characters. The caller is the admin and the first member. An optional `name` is stored and returned on `GET /rooms`. The admin adds and removes wallets. Removing a member notifies `dr_member`, which closes that wallet's streams in the group. The module does not decide who belongs.
- **Log.** Signed envelopes in `main` and in `dm:` rooms whose two addresses are the sorted member pair. There is no rooms table. `GET /rooms` returns each group room, and a direct room only after that pair has a row in `dr_messages`. It includes `adminWallet` and `name` from `dr_groups`, and looks up a head in `dr_messages`. Poll rooms stay off this list. A room has rows only after an append. Append, read, head, and subscribe. There is no room encryption. `body` is stored in the clear. Nothing rotates when membership changes or when a signer is revoked, so a new speaker can read history. Append checks the envelope shape, requires `wallet`, rejects the gateway signer id, checks `sig`, checks that `signer` and `wallet` match the caller, checks membership and the room, then the per-signer chain. `body.text` longer than 2000 characters is refused when `kind` is `chat`. A `ticketHash` of 32 bytes is stored as lowercase `0x` hex. The log does not interpret `body` except on the strict-send path below.
- **Subscribe.** `GET .../subscribe` is `text/event-stream`. Each row is `id: <seq>` and `data` set to the envelope. A comment ping is sent every 25 seconds. An agent flush re-checks Privy. A dropped key ends the stream with `event: revoked`. A removed member ends it with `event: removed`. The cursor is `Last-Event-ID` or `after`.
- **Polls.** `POST .../polls` is the admin's owner session. It refuses unless every group member has a commitment in the tree, freezes the root, sets the quorum to half the members rounded up, and appends a `poll-open` entry to `main`. Ballot ingest accepts only an owner session, checks the root, the scope, and the `<vote>:<revision>` message, verifies the Semaphore proof offchain, and appends a `ballot` to `poll:<pollId>` with no wallet or signer. A revision that is not strictly higher is refused. Close is the admin, at or after the deadline, and appends `poll-closed`. Every tree add, rotate, or remove appends a `tree-change` entry to `main`. The gateway signs all of these with its own speaker key. See [api](api.md#polls) and [voting](../docs/voting.md).
- **Scores.** `dr_scores` stores one row per tap: `-1`, `0`, or `1`, the words, and a `target_type` / `target_id` pointer (`summary` or `action`). `POST /scores` is the owner session. `GET /scores/summary` returns aggregates to any authenticated caller, including an agent, across every group the gateway serves. Whether to scope them per group is [open question 3](../docs/open-questions.md#3-who-can-read-the-score-aggregates). The score does not gate an action. See [scores](../docs/scores.md).
- **Signatures.** The only user operation the gateway prepares or submits is the checker's strict send: the requester's stake, in USDC base units on Base, to the other party on a signed ticket. The gateway holds no signing key for that operation. It computes the user operation, returns the Privy `secp256k1_sign` request bytes, and on confirm forwards the caller's authorization signature with the app secret. Privy signs with the embedded wallet. The app is not in the quorum. The quorum is the agent's P-256 key alone. For an agent, confirm checks that the authorization signature is that key's P-256 signature over the quoted bytes before Privy is called. The owner's signature is checked by Privy. The gateway does not prepare a user operation that would change the Kernel's owner, validators, or session keys, and it does not present a Privy request that would change the wallet's owner, signers, or policies.

## One-off settlement checker (temporary)

This is the only on-chain action the gateway prepares. The fold is the Spitshake 0.12 subset in `gateway/src/spitshake-fold.ts`. It reads `offer`, `accept`, `dispute`, and `settle` envelopes in the room whose `ticketHash` matches. A submitted intent counts as Paid even though the fold itself never emits Paid. The Kernel wrap assumes version 0.3.1 and ECDSA validator `0x845ADb2C711129d4f3966735eD98a9F09fC4cE57`. The gateway does not read the validator on the deployed wallet.

`POST .../strict-send` with `{ ticketHash }` runs the check before anything is prepared:

- The ticket is on the log in that room, both parties have signed it, and the fold state is Accepted. No ticket is 404. One signature is 400. Open, Disputed, Settled, Expired, or already Paid is 409.
- The caller is a party.
- The quoted transfer goes to the other party, for exactly the caller's stake.

A passing check stores a pending intent for 300 seconds and returns `intentId`, `userOpHash`, the unsigned user operation, and `authorizationPayload` (base64). One open intent per ticket, in any room. `POST .../strict-send/:intentId/confirm` with `{ authorizationSignature }` re-checks the fold, asks Privy to sign, stores the signature, and submits to the bundler. `submitted` means the bundler accepted the operation. A rejected submission is `failed`. A timeout leaves the intent in `submitting` and a retry of confirm resubmits the same signed operation. Confirm of an already submitted intent returns the hash again.

The Privy app secret lives only at the gateway. A listed signer has no other path in this process to a user operation.

### Send receipt

`submitted` is not a payment. When `GATEWAY_SIGNER_KEY` and `PIMLICO_API_KEY` are set, the process asks the bundler for the user-operation receipt. After that receipt says the transfer succeeded, the gateway appends one envelope with `body.kind` `send-receipt`, signed by its own key, with no `wallet`. The body names the ticket, the stake, the counterparty, the user-op hash, the intent id, and the transaction hash. A revert or a still-pending operation does not post one. The intent row remains the record of the attempt.

### Residual risks

A listed signer can still post a ticket acceptance. That is what a later strict send can pay. The most a rogue agent can move this way is the stake on those tickets, bounded by the wallet balance and by revoke. The checker does not decide who won. A false loss claim still gets through and is caught by the group.

This guarantee depends on the gateway's code and on the caller checking the Privy request before signing it. A leaked app secret cannot sign by itself: Privy still requires an authorization signature from the owner or from the agent's quorum. The member's own Privy login is unrestricted.

## Seams

- **API auth.** A Privy access token plus `X-DR-Signer`, or an agent key whose quorum Privy still lists. The request body is capped at 64 KiB before the handler runs.
- **Delivery.** POST the envelope event to the member's URL only after that same Privy check. No URL means nothing is delivered.
- **Act through the wallet.** Append, read, subscribe, head, and the two strict-send calls. The chain transaction is the wallet's. The log row names the signer that asked. The receipt names the gateway.
- **Strict send.** Quote, then confirm. See the checker above.

## Not built yet

The Expo client is the chunk plan in [next-steps.md](next-steps.md). Private channels and phone push stay outside that plan. The live checks still to run are there too. [docs/communication.md](../docs/communication.md#optional-private-channels) describes private channels. [docs/open-questions.md](../docs/open-questions.md) is the list of decisions still open for V1. [docs/walkthrough.md](../docs/walkthrough.md) is the path the clients are meant to follow.
