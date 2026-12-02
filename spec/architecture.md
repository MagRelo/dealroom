# Architecture

One new system: an Expo app and a gateway. The wallet is the member. The phone owner and each agent key are speakers on that wallet, and each has its own nonce on the log. The gateway does not store or enforce intent, preferences, policies, or limits. It does store the supervision score, and it does not read that score back into an action.

An agent is an endpoint the member connects. The gateway delivers events to that URL, and the agent calls back as a signer on the member's wallet. A default agent we later offer is registered the same way. It is not a separate driver or code path. No endpoint means only the owner acts, from the app. Instructions and preferences belong to the agent. The platform does not read them.

Nothing here is implemented. The design rationale stays in [docs/](../docs/).

## Packages

TypeScript. Shared rules sit in a pure library.

- `protocol/` has no I/O. Envelope hash-chain checks and `speakerSig` verification. Ballot public signals, without proving or verifying. It has no agreement, negotiation, or settlement rules. The temporary settlement checker lives in the gateway, not here. An example of a `kind` that can ride in `body` is [docs/spitshake.md](../docs/spitshake.md); that page is not this library.
- `app/` is the Expo client. Privy session, Kernel address, connecting or removing an agent endpoint, rooms, and poll proofs.
- `gateway/` is the HTTP API and Postgres. Groups, the log, polls, the strict send, the member's agent endpoint, and the supervision score. Every authenticated call is for one member.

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
    sign[strict send]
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

The envelope carries both. `wallet` is the member's smart wallet. `signer` is that speaker's own id: the phone session's speaker id, or the agent's public key. It is not a role name, and it is never the literal `"owner"`. Each signer has its own `signerSeq` in each room. An agent key is listed on at most one member. A reader tells a human message from an agent message by which credential `signer` was: the owner's Privy session, or a listed agent key. The wallet signature alone does not prove that. Every envelope carries `speakerSig`, the speaker's own signature over the envelope hash, so a later reader can verify who spoke without trusting the gateway's append check. See [communication.md](../docs/communication.md#envelope-and-hash-chaining).

There is no intent API, no preference store, no spending limit, no allowlist, and no per-action confirmation in the app or the gateway. What an agent is supposed to do lives in that agent's own memory. The gateway never reads it and never checks an action against it. The one record it adds is the supervision score, which it does not read back. See [docs/supervision.md](../docs/supervision.md).

Privy is the delegation store. The gateway does not keep a second authorization record, and it does not subscribe to Privy for revocations. The owner's session removes a signer in Privy and then calls `POST /signers/revoke`. The gateway reads Privy's list. Once the key is gone, it closes that signer's subscriptions and stops delivery. API auth is the check on every later call. A phone call presents a Privy access token. An agent call presents a P-256 signature. For an agent key, auth asks Privy whether that key is still a signer. A missing key returns 401. If the owner's revoke call never arrived, that 401 is the backstop that stops the agent.

The wallet's balance is whatever the chain says. This system does not add a policy or a limit on top of the signer.

## Agent endpoint

The gateway stores at most one endpoint per member. The endpoint is where to POST that member's events. It is not an actor. Groups, the log, and polls do not branch on whether an endpoint is set.

- **No endpoint.** Only the phone session acts as the member.
- **An endpoint.** The gateway POSTs events to that URL. The service there, including a default one we run, calls back as the member.

**Events delivered.** New envelopes in rooms that member can read, and only while API auth still finds the agent's key on the wallet. This page names these events and does not freeze a payload schema.

**Calls back.** Append, read, subscribe, and request the strict send, all as the member. Every agent uses this same API. Each call is accepted only while Privy still lists that key. An agent call cannot change the endpoint, create a key quorum, add a signer, change the wallet's owner, or change who controls the Kernel. Only the owner's session can. See [docs/delegation.md](../docs/delegation.md#the-agent-cannot-change-the-delegation).

**Disconnect.** The member's owner session removes the signer in Privy and calls `POST /signers/revoke`. The gateway confirms the key is gone and stops delivery. Earlier envelopes stay readable. An endpoint URL left in the gateway grants nothing. A later call from that key is 401.

## What each module owns

- **Session**, in the app. Privy login and the Kernel address. That address is the member id. See [docs/identity.md](../docs/identity.md).
- **Groups**, on the gateway. Group id, admin id, member list. The admin adds and removes addresses. The module does not decide who deserves to be in, . The log asks it who is a member when deciding which rooms to return.
- **Log**, on the gateway. Signed envelopes, group rooms, direct rooms, append, read, and subscribe. There is no room encryption, and `body` is stored in the clear, except in an optional private channel. Each envelope has `wallet` and `signer`, and the hash chain is per signer per room. `GET /rooms`, after API auth, returns the rooms that wallet can read. The phone and any agent use that same call. Nothing rotates when membership changes or when the owner revokes a signer, so a newly connected phone or agent can read history. The log checks the wallet signature (when a member wallet is present), that `signer` matches the credential, that `speakerSig` is a valid signature by `signer` over the envelope hash, and that `wallet` is a member. It does not interpret `body`. Two members, phone or agent, can open an optional private channel by posting an invite and an accept in the clear, then encrypting `body` in its own direct room. The gateway does not hold that room key. Only the speakers who hold it can read the channel. A private channel is not the record. See [docs/communication.md](../docs/communication.md#optional-private-channels).

- **Signatures.** For a listed signer, the only user operation the gateway prepares or submits is the checker's strict send: the requester's exact stake, to the other party on a signed ticket. There is no general "prepare a payload" operation. The gateway does not sign an arbitrary digest, a raw payload, or typed data a caller could submit elsewhere. The request is marked with that signer. The gateway computes the user operation, asks Privy to sign, and submits it. After it submits, it appends an envelope to the group room that records the send, so the action has a `signerSeq` and can be reviewed and scored. `wallet` is the member. `signer` is the speaker who asked: the phone session's speaker id, or the agent's public key. It is never the literal `"owner"`. For an agent signer, the gateway does not prepare a user operation that would change the Kernel's owner, validators, or session keys, and it does not present a Privy request that would change the wallet's owner, signers, or policies, or export or delete it. The gateway does not attach a policy to the signer and does not remember authorization on its own. See [docs/delegation.md](../docs/delegation.md#the-agent-cannot-change-the-delegation) and the checker below.
- **Body.** The log does not interpret `body`. Nothing in the app, the gateway, or `protocol/` is a general agreement, negotiation, or settlement module. The one exception is the temporary settlement checker: it reads only a signed ticket from the log, enough to compute that one send, and nothing else in `body`. A `kind` that happens to be an agreement is someone else's rules, riding in `body`. Spitshake is the example of that, on its own page. See [docs/spitshake.md](../docs/spitshake.md).
- **Polls**, on the gateway, with the secret and the prover on the phone. An admin opens a poll from their Privy owner session. A human votes from their Privy owner session. Ingest rejects an agent signer, verifies the proof, records the nullifier, and appends the ballot as the gateway writer: no member `wallet` or wallet `sig`, `signer` is the gateway's well-known speaker id, and `speakerSig` is that key's signature. Polls do not import anything from `body`. See [docs/voting.md](../docs/voting.md).
- **Scores**, on the gateway. The owner's session records member, time, and score, plus the signer nonce when the human scored one action. There is no payload, and there is no supervision module. The phone sends the feedback words to the agent endpoint the member connected. The gateway does not see those words and does not read the score when it authorizes, delivers, or prepares a signature. See [docs/supervision.md](../docs/supervision.md).

## One-off settlement checker (temporary)

This is a one-off, not a general settlement module. It is the only on-chain action a listed signer can take, until there is more experience and data on how the gateway should interact with the protocol. Each further user operation the gateway will ever prepare gets its own decision, in this spec, before the gateway prepares it.

The Privy app secret lives only at the gateway. Privy's CLI and agent access (device authorization) stay off. A listed signer cannot call wallet RPC except through the gateway, so it cannot submit its own user operation or obtain a signature the gateway did not prepare.

Before the gateway prepares any user operation, it runs this check. The only user operation it prepares or submits is a transfer that settles a signed ticket:

- The request names a ticket by hash. That ticket is on the log, both parties have signed it, and the fold state is Accepted. Anything else — no ticket, one signature, Disputed, Resolved, Settled, Expired, or already Paid — is refused.
- The requester is a party to that ticket.
- The transfer goes to the other party on the ticket, and nowhere else.
- The transfer amount is exactly the requester's stake on that ticket, in USDC base units.

A request that fails any of these is refused, with the reason named. Nothing is prepared, nothing is submitted. The gateway does not prepare or return an arbitrary digest, a raw or typed-data signature, or any other user operation. A caller cannot take a signature elsewhere and submit a permit or a different user operation.

What this does not check: whether the requester actually lost. That needs the outcome, and the outcome is the group's to check from the source the terms name. The checker only establishes that the transfer matches a signed ticket. A false loss claim still gets through it and is caught by the group, not by the check.

### Echo on the log

When the gateway submits the strict send, it appends an envelope to the group room. Envelope fields are unchanged. `wallet` is the member. `signer` is the speaker who asked: the phone session's speaker id, or the agent's public key. It is never the literal `"owner"`. The envelope takes that signer's next `signerSeq` in the room, so the send can be reviewed and scored.

`body` records the send: a kind that names it (`strict-send`), the ticket hash, the amount, the counterparty, the user operation hash, and the transaction hash when the gateway has it. The gateway computes this envelope and obtains the wallet's `sig`. `speakerSig` is the requesting signer's signature over the same envelope hash. The gateway collects it on the computed envelope before it submits the user operation, so the echo cannot be skipped after the send is on chain. The agent does not choose the payload.

### Residual risks

A listed signer can still have the wallet sign a Spitshake ticket (off-chain acceptance). That is what a later strict send can pay out on. The most a rogue agent can lose that way is the stake on those tickets, bounded by how much is in the wallet, plus revoke. The group, not the checker, catches a false loss claim.

This guarantee depends on the gateway's code and on custody of the app secret. A leaked secret or a gateway bug would break it. The member's own Privy login is unrestricted, which is intended.

## Seams

- **API auth.** A Privy access token, or an agent key that Privy currently lists as a signer. The owner's revoke call re-reads that same list. A later agent call is the backstop when that revoke call never arrived.
- **Delivery.** POST events to the member's endpoint only after that same auth check. No endpoint means nothing is delivered.
- **Act through the wallet.** Append, read, subscribe, and head, plus a request for the strict send. Handlers see the wallet and the signer. The chain transaction is the wallet's. The log row names the signer that asked.
- **Verify a ballot.** Ingest calls a proof check that returns a nullifier. The first check is Semaphore-style and offchain.
- **Strict send.** A listed signer asks the gateway to settle a signed ticket. The gateway prepares that one user operation if it passes the checker, submits it, and echoes the send onto the group log. It does not prepare any other user operation, digest, or typed data. See the checker above and [docs/delegation.md](../docs/delegation.md).

## A member and an agent

Login, the admin adds the member, the member connects an agent endpoint and adds its key, the gateway delivers room events, the agent reads the log and posts envelopes as that member, it may ask the gateway to submit the strict send, the gateway echoes that send onto the log, the agent summarizes, the member scores, and the member can revoke. With no endpoint, the member makes those calls from the app. A group poll is the polls module on its own. [docs/walkthrough.md](../docs/walkthrough.md) follows this path.

## Left open

The webhook payload schema, how much history a newly connected agent can read, whether signup offers an agent endpoint, what the agent should do in the demonstration, and message-kind names other than the send echo. The demonstration's instrument is the supervision score. See [docs/open-questions.md](../docs/open-questions.md).
