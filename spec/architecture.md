# Architecture

One new system: an Expo app and a gateway. The wallet is the member. The phone owner and each agent key are speakers on that wallet, and each has its own nonce on the log. The gateway does not store or enforce intent, preferences, policies, or limits. It does store the supervision score, and it does not read that score back into an action.

An agent is an endpoint the member connects. The gateway delivers events to that URL, and the agent calls back as a signer on the member's wallet. A default agent we later offer is registered the same way. It is not a separate driver or code path. No endpoint means only the owner acts, from the app. Instructions and preferences belong to the agent. The platform does not read them.

Nothing here is implemented. The design rationale stays in [docs/](../docs/).

## Packages

TypeScript. Shared rules sit in a pure library.

- `protocol/` has no I/O. Envelope hash-chain checks. Ballot public signals, without proving or verifying. Agreement rules for a given `kind` in `body`. Spitshake (`spitshake/0.10`) is the example module in this spec, from [docs/spitshake.md](../docs/spitshake.md) and [reference/ticket.ts](../reference/ticket.ts). Another protocol would be another module behind the same seam.
- `app/` is the Expo client. Privy session, Kernel address, connecting or removing an agent endpoint, rooms, review of an example agreement, and poll proofs.
- `gateway/` is the HTTP API and Postgres. Groups, the log, polls, prepared signatures, the member's agent endpoint, and the supervision score. Every authenticated call is for one member.

The app and any agent call the gateway as the member. They import `protocol`. They do not import each other. The gateway imports `protocol` and is the only runtime that writes Postgres.

```mermaid
flowchart TB
  subgraph appPkg [app]
    session[session]
    roomsUi[rooms and review]
    prove[poll prover]
  end

  subgraph gatewayPkg [gateway]
    groups[groups]
    log[log]
    polls[polls]
    sign[prepare signature]
    binding[agent endpoint]
  end

  protocol[protocol]
  member[member]
  agent[any agent]

  session --> member
  agent --> member
  member --> gatewayPkg
  binding --> agent
  appPkg --> protocol
  gatewayPkg --> protocol
  agent --> protocol
  polls --> log
```

## One actor

Authentication resolves a wallet and a signer. A Privy access token is the owner of that wallet. A P-256 signature is an agent key Privy lists on it. Both speakers share the wallet. Handlers authorize the wallet. They also see which signer asked. They do not see a role or a policy.

The envelope carries both. `wallet` is the member's smart wallet. `signer` is that speaker's own id: the phone session's speaker id, or the agent's public key. It is not a role name, and it is never the literal `"owner"`. Each signer has its own `signerSeq` in each room. An agent key is listed on at most one member. A reader tells a human message from an agent message by which credential `signer` was: the owner's Privy session, or a listed agent key. The wallet signature alone does not prove that. Suggested: store the speaker's own signature on the envelope. See [communication.md](../docs/communication.md#envelope-and-hash-chaining).

There is no intent API, no preference store, no spending limit, no allowlist, and no per-action confirmation in the app or the gateway. What an agent is supposed to do lives in that agent's own memory. The gateway never reads it and never checks an action against it. The one record it adds is the supervision score, which it does not read back. See [docs/supervision.md](../docs/supervision.md).

Privy is the delegation store. The gateway does not keep a second authorization record, and it does not subscribe to Privy for revocations. The owner's session removes a signer in Privy and then calls `POST /signers/revoke`. The gateway reads Privy's list. Once the key is gone, it closes that signer's subscriptions and stops delivery. API auth is the check on every later call. A phone call presents a Privy access token. An agent call presents a P-256 signature. For an agent key, auth asks Privy whether that key is still a signer. A missing key returns 401. If the owner's revoke call never arrived, that 401 is the backstop that stops the agent.

The wallet's balance is whatever the chain says. This system does not add a policy or a limit on top of the signer.

## Agent endpoint

The gateway stores at most one endpoint per member. The endpoint is where to POST that member's events. It is not an actor. Groups, the log, polls, and agreement verification do not branch on whether an endpoint is set.

- **No endpoint.** Only the phone session acts as the member.
- **An endpoint.** The gateway POSTs events to that URL. The service there, including a default one we run, calls back as the member.

**Events delivered.** New envelopes in rooms that member can read, and only while API auth still finds the agent's key on the wallet. This page names these events and does not freeze a payload schema.

**Calls back.** Append, read, subscribe, and request a signature, all as the member. Every agent uses this same API. Each call is accepted only while Privy still lists that key. An agent call cannot change the endpoint, create a key quorum, add a signer, change the wallet's owner, or change who controls the Kernel. Only the owner's session can. See [docs/delegation.md](../docs/delegation.md#the-agent-cannot-change-the-delegation).

**Disconnect.** The member's owner session removes the signer in Privy and calls `POST /signers/revoke`. The gateway confirms the key is gone and stops delivery. Earlier envelopes stay readable. An endpoint URL left in the gateway grants nothing. A later call from that key is 401.

## What each module owns

- **Session**, in the app. Privy login and the Kernel address. That address is the member id. See [docs/identity.md](../docs/identity.md).
- **Groups**, on the gateway. Group id, admin id, member list. The admin adds and removes addresses. The module does not decide who deserves to be in, . The log asks it who is a member when deciding which rooms to return.
- **Log**, on the gateway. Signed envelopes, group rooms, direct rooms, append, read, and subscribe. There is no room encryption, and `body` is stored in the clear, except in an optional private channel. Each envelope has `wallet` and `signer`, and the hash chain is per signer per room. `GET /rooms`, after API auth, returns the rooms that wallet can read. The phone and any agent use that same call. Nothing rotates when membership changes or when the owner revokes a signer, so a newly connected phone or agent can read history. The log checks the signature, that `signer` matches the credential, and that `wallet` is a member. It does not interpret `body`. Two members, phone or agent, can open an optional private channel by posting an invite and an accept in the clear, then encrypting `body` in its own direct room. The gateway does not hold that room key. Only the speakers who hold it can read the channel. A private channel is not the record. See [docs/communication.md](../docs/communication.md#optional-private-channels).

- **Signatures.** The owner, or a key Privy still lists, asks the gateway to prepare a payload. The request is marked with that signer. The gateway asks Privy to sign for the wallet. The chain transaction is still sent by the wallet. For an agent signer, the gateway does not prepare a user operation that would change the Kernel's owner, validators, or session keys, and it does not present a Privy request that would change the wallet's owner, signers, or policies, or export or delete it. The gateway does not attach a policy to the signer and does not remember authorization on its own. See [docs/delegation.md](../docs/delegation.md#the-agent-cannot-change-the-delegation).
- **Agreements**, as pure functions in `protocol`. An agreement protocol is a `kind` plus a `body` the log does not interpret. Readers of that kind derive state from the log. The log is the record. Whoever is acting as the member applies the module for that kind. The log, auth, rooms, revoke, and the speaker split do not change when the agreement protocol does. Spitshake is the example in this spec. Another protocol would be another `kind` in `body`. See [docs/spitshake.md](../docs/spitshake.md).
- **Polls**, on the gateway, with the secret and the prover on the phone. An admin opens a poll from their Privy owner session. A human votes from their Privy owner session. Ingest rejects an agent signer, verifies the proof, records the nullifier, and appends the ballot as the gateway writer with no wallet or signer on the row. Polls do not import agreement rules. In the Spitshake example, a dispute ballot is also posted by the owner's speaker, not by an agent. See [docs/voting.md](../docs/voting.md) and [docs/spitshake.md](../docs/spitshake.md#disputes).
- **Scores**, on the gateway. The owner's session records member, time, and score, plus the signer nonce when the human scored one action. There is no payload, and there is no supervision module. The phone sends the feedback words to the agent endpoint the member connected. The gateway does not see those words and does not read the score when it authorizes, delivers, or prepares a signature. See [docs/supervision.md](../docs/supervision.md).

## Seams

- **API auth.** A Privy access token, or an agent key that Privy currently lists as a signer. The owner's revoke call re-reads that same list. A later agent call is the backstop when that revoke call never arrived.
- **Delivery.** POST events to the member's endpoint only after that same auth check. No endpoint means nothing is delivered.
- **Act through the wallet.** Append, read, subscribe, and head, plus a request to prepare a signature. Handlers see the wallet and the signer. The chain transaction is the wallet's. The log row names the signer that asked.
- **Verify a ballot.** Ingest calls a proof check that returns a nullifier. The first check is Semaphore-style and offchain.
- **Prepare a signature.** The member asks the gateway to prepare a signature or user operation that the envelope's protocol asks for. What that is depends on the `kind` in `body`. The platform does not define a payment call of its own. Spitshake's settlement, as the example, is in [docs/spitshake.md](../docs/spitshake.md#settlement).

## One agreement

This path uses Spitshake as the example in `body`. Login, the admin adds the member, the member connects an agent endpoint and adds its key, the gateway delivers room events, the agent reads the log and offers and counters as that member, both signatures land, it settles, the agent summarizes, the member scores, and the member reads the rooms. With no endpoint, the member makes those calls from the app. A dispute posts the example protocol's dispute and stops at the named-ballot resolution. A group poll is the polls module on its own, not a step inside that dispute. [docs/walkthrough.md](../docs/walkthrough.md) follows the same path in the sports-bet example.

## Left open

The webhook payload schema, how much history a newly connected agent can read, whether signup offers an agent endpoint, what the agent should do in the demonstration, and message-kind names. What a given `kind` asks the wallet to sign is defined by that protocol, not by a platform payment call. The demonstration's instrument is the supervision score. See [docs/open-questions.md](../docs/open-questions.md).
