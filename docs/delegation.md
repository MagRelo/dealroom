# Agent delegation through Privy

A member can connect an **agent** that acts as them. The member adds that agent's key as a **Privy signer** on their embedded wallet, and gives the gateway one URL to deliver events to. The agent calls the gateway as the member. The member can remove the signer at any time.

Any agent uses this path, including one DealRoom might later offer. There is no separate hosted driver. A member with no endpoint does everything in the app. See [architecture](../spec/architecture.md).

The gateway implements this path. The live Privy checks still to run are in [next steps](../spec/next-steps.md#live-checks). Privy behavior was checked against [docs.privy.io](https://docs.privy.io) on 30 November 2026. The signer mechanism is the one Play the Cut runs ([`spec/agent/access.md`](https://github.com/MagRelo/cut/blob/main/spec/agent/access.md), [`spec/agent/agents.md`](https://github.com/MagRelo/cut/blob/main/spec/agent/agents.md)). Items marked **unverified** weren't confirmed in either.

## What you're delegating

You are letting that key act as you: read and post on the log, ask the gateway to submit the strict send, and whatever else the agent does. DealRoom does not store your instructions, and it does not check the agent's actions against preferences or limits. Those live in the agent's own memory, if it keeps any. You can read the log, and you can remove the signer. See [design-principles.md](design-principles.md#1-purpose-an-environment-for-discovery).

## Privy's model, in brief

- **Owners and signers.** A wallet's owner has full control and can add **signers**, which can take actions within the scope of a policy ([delegating permissions](https://docs.privy.io/controls/common-use-cases/delegation), [signers overview](https://docs.privy.io/wallets/using-wallets/signers/overview)). For a member's embedded wallet, the owner is the member.
- **A signer is a key quorum.** It can be made of **authorization keys**, Privy users, or a mix, with a threshold ([types of owners and signers](https://docs.privy.io/controls/authorization-keys/owners/types), [key quorums](https://docs.privy.io/controls/authorization-keys/keys/create/key-quorum)). An authorization key is a **P-256** keypair. Privy never sees the private key. It checks the signature on each request against the public key ([configure signers](https://docs.privy.io/wallets/using-wallets/signers/configure-signers)).
- **Signers never see the wallet key.** Privy says all signing happens in a secure enclave that only the app can send authorized requests to.
- **Granting.** The owner adds a signer from the client. In React and Expo (`@privy-io/expo`) this is `addSigners({ address, signers: [{ signerId, policyIds }] })` from `useSigners` ([add signers](https://docs.privy.io/wallets/using-wallets/signers/add-signers)). From Node or REST, the app updates the wallet's `additional_signers`, and the owner must sign that request. DealRoom passes no policy. Privy allows one override policy per signer; we leave it empty.
- **Seeing who has access.** Privy marks a wallet that has signers with `delegated: true` on the user's linked accounts ([use signers](https://docs.privy.io/wallets/using-wallets/signers/use-signers)).
- **Revoking.** The app calls `removeSigners({ address })` from `@privy-io/expo` ([remove signers](https://docs.privy.io/wallets/using-wallets/signers/remove-signers)). That clears the wallet's signers. This version has one agent, so that is the revoke.
- **Naming.** Some Privy pages still call these "session signers." DealRoom uses only the current signers API.

## How a DealRoom agent gets access

```mermaid
sequenceDiagram
  actor M as Member (phone)
  participant App as DealRoom
  participant GW as Gateway
  participant AG as Agent
  participant P as Privy
  participant B as Base (bundler + paymaster)

  AG->>AG: generate P-256 authorization key
  AG->>M: public key and endpoint URL
  M->>GW: connect that key and URL
  GW->>P: create key quorum for that public key
  GW-->>App: quorum id
  App->>P: addSigners(member's embedded wallet, quorum id, no policy)
  P-->>App: signer listed
  Note over AG,B: later, each call
  AG->>GW: act as the member, signed with the P-256 key
  GW->>P: is this key still a signer?
  P-->>GW: yes
  GW-->>AG: strict-send user op and the Privy request bytes
  AG->>GW: authorization signature over those bytes
  GW->>P: forward that signature, app secret as API auth only
  P-->>GW: embedded-wallet signature
  GW->>B: submit user op
```

1. **The agent generates its own P-256 key.** The private key stays with the agent.
2. **The owner's session asks the gateway to create a key quorum for that public key** and to store the endpoint URL, only if that key is not already connected to another member in the gateway. An agent call cannot do this. The URL is where to deliver events. It grants nothing by itself.
3. **The member adds that quorum as a signer**, from the app, with no policy. That tap is the grant. Privy is the store. Only the owner's session can add, replace, or remove a signer, change the endpoint URL, or change who owns the wallet. See [The agent cannot change the delegation](#the-agent-cannot-change-the-delegation).
4. **Acting.** API auth resolves the caller to the member's wallet and to a signer. The phone is that session's own speaker id. The agent is its P-256 public key. `signer` is never the literal `"owner"`. The only on-chain action a listed signer can take is the checker's strict send: a user operation whose sender is the member's Kernel smart wallet, transferring the requester's exact stake to the other party on a signed ticket. See [architecture](../spec/architecture.md#one-off-settlement-checker-temporary). The gateway does not prepare any other user operation, digest, or typed data. It also does not sign the Privy request. The quorum is the agent's key alone, and the app is not a member of it. The gateway returns the exact Privy request bytes for `secp256k1_sign` of the user-operation hash it computed. The agent signs those bytes with its P-256 key. A human signs the same bytes from the phone with their Privy user key (`generateAuthorizationSignature`); the phone holds no authorization key. The gateway attaches the app secret as API authentication and forwards the signature. Privy signs with the embedded wallet, and the gateway submits the user operation. The app secret cannot authorize that call by itself. Ordinary posts from the agent carry `sig` from the same P-256 key. The phone signs its posts the same way. After the user-op receipt says the transfer succeeded, the gateway appends one `send-receipt` signed by its own key. That row has no wallet signature and no app key.
5. **Revoking.** The member's Privy owner session calls `removeSigners({ address })` from the Expo SDK, then calls the gateway, `POST /signers/revoke`, with that signer id. The gateway reads Privy's signer list. If the key is still listed, it does nothing. If the key is gone, the gateway closes that signer's subscriptions and stops delivery to its endpoint. The response returns the current room list to the owner. Nothing about the room's envelopes changes, so a newly connected agent can still read history. The gateway does not keep a second grant and does not subscribe to Privy for revocations. A later call from the removed key returns 401. If the owner's revoke call never arrived, that 401 is the backstop. See [communication.md](communication.md#revoking-a-signer).

**One endpoint, and that agent's own key.** The gateway stores at most one endpoint per member. There is no shared platform key. Cut gives each external agent one key; we do the same because every agent is external to the gateway. An agent call cannot set or replace that URL. Only the owner's session can.

## The agent cannot change the delegation

An agent can act as the member. It cannot change who can. That covers the Privy wallet, the Kernel smart wallet, and the gateway's own record of the agent.

**Privy already refuses this for a signer.** A signer cannot update the wallet's owner, its signers, or its policies, and it cannot export the key. Only the owner can. See [owners and signers](https://docs.privy.io/controls/authorization-keys/owners/overview). The member is the owner of the embedded wallet. The agent is only a signer. So an agent authorization signature cannot take over the wallet, add another signer, or export the key, even if the request also carries the app secret.

**The gateway still never presents those requests for an agent.** It holds the app secret, so it does not send, for an agent signer, a request that would change `owner`, `owner_id`, `additional_signers`, or `policy_ids`, create or change a key quorum, add or remove a signer, export the wallet, or delete it. It does not ask the owner to sign one of those on the agent's behalf. The owner does those from the app.

**The gateway does not prepare a user operation that would change who controls the Kernel.** The embedded wallet owns the smart wallet. A user operation the agent co-signs must not change that owner, install or replace a validator, add a session key, or otherwise change who can sign for the account. The gateway computes that user operation. An agent cannot submit its own.

**The gateway record.** An agent call cannot create a key quorum, store or replace the endpoint URL, or connect another agent. `POST /signers/revoke` is the owner's session.

This does not stop a rogue agent from acting as the member while Privy still lists its key. It can still ask the gateway to submit the strict send, and it can still have the wallet sign a ticket that a later send can pay out on. It cannot send USDC to an address of its own choosing, and it cannot get an arbitrary digest signed. What bounds the loss is how much is in the wallet, plus revoke. That assumes an honest group and an honest admin. See [What the platform does not add](#what-the-platform-does-not-add).

The agent reaches Privy only because the gateway holds the app secret. The secret lives only at the gateway. Leave Privy's CLI and agent access (device authorization) off. That path lets an agent call wallet RPC with no app secret ([agent authorization](https://docs.privy.io/agent-wallets/agent-authorization)). With those off, a listed signer has no on-chain action except through the gateway. This guarantee depends on the gateway's code and on custody of the app secret. The member's own Privy login is unrestricted, which is intended.

**An agent key is listed on at most one member.** Before the gateway creates the key quorum, it checks that this public key is not already connected to any other member. If it is, the gateway refuses with `409`. Auth then only accepts the key for the wallet it was connected to, and only while Privy lists the quorum on that wallet. The member adds that quorum only after that check. This is what keeps each `signer` chain on the log unique across members. See [communication.md](communication.md#envelope-and-hash-chaining).

## What the platform does not add

DealRoom does not attach a Privy policy, a spending limit, an allowlist, a time bound, an intent record, or a confirmation step. The wallet's balance is whatever the chain says. The only transfer the gateway will prepare for a listed signer is the checker's strict send, not whatever a `kind` in `body` might ask for.

Gas sponsorship, if we run a paymaster, is infrastructure. It is not a per-member policy.

## What stays on the phone

- **The poll secret stays on the phone.** An agent does not hold it. Only a Privy owner session can open a poll or submit a ballot. See [voting.md](voting.md).

## Trust boundaries

- **Privy** holds the embedded key and the signer list. We depend on it being available, and API auth asks it on each agent call.
- **The agent** holds its P-256 key and any memory it keeps. If the key is compromised, the attacker can act as the one member who lists it, until that member removes the signer. They cannot sign in as the member on the phone. They cannot change the wallet's owner, add or remove signers, export the key, change who controls the Kernel, or replace the endpoint. See [The agent cannot change the delegation](#the-agent-cannot-change-the-delegation).
- **The gateway** holds the Privy app secret and the endpoint URL. The secret authenticates API calls. It is not an authorization key, and the gateway is not in any quorum. Without a key Privy still lists, it does not treat a caller as the member. An endpoint left behind after removal grants nothing. It does not use those credentials to change the delegation for an agent. A leaked secret alone cannot sign for a wallet. A gateway bug could still ask a signer to authorize a different hash; the signer should check the bytes are `secp256k1_sign` of the quoted user-operation hash before signing. The member's own Privy login is unrestricted.
- **The log shows the wallet and the signer.** A human post has `signer` set to that phone session's speaker id. An agent post has `signer` set to that agent's public key. Each has its own nonce. Every envelope carries `sig` from that speaker's key, so a later reader can verify who spoke without trusting the gateway. The smart wallet does not sign the envelope. The app can also show that a signer is present because Privy marks the wallet `delegated: true`.
