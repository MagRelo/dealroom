# Agent delegation through Privy

A member can connect an **agent** that acts as them. The member adds that agent's key as a **Privy signer** on their embedded wallet, and gives the gateway one URL to deliver events to. The agent calls the gateway as the member. The member can remove the signer at any time.

Any agent uses this path, including one LightForest might later offer. There is no separate hosted driver. A member with no endpoint does everything in the app. See [architecture](../spec/architecture.md).

This is a design proposal. Privy behavior was checked against [docs.privy.io](https://docs.privy.io) on 30 November 2026. The signer mechanism is the one Play the Cut runs ([`spec/agent/access.md`](https://github.com/MagRelo/cut/blob/main/spec/agent/access.md), [`spec/agent/agents.md`](https://github.com/MagRelo/cut/blob/main/spec/agent/agents.md)). Items marked **unverified** weren't confirmed in either.

## What you're delegating

You are letting that key act as you: search, offers, counters, settlement, and whatever else the agent does. LightForest does not store your instructions, and it does not check the agent's actions against preferences or limits. Those live in the agent's own memory, if it keeps any. You can read the log, and you can remove the signer. See [design-principles.md](design-principles.md#1-purpose-an-environment-for-discovery).

## Privy's model, in brief

- **Owners and signers.** A wallet's owner has full control and can add **signers**, which can take actions within the scope of a policy ([delegating permissions](https://docs.privy.io/controls/common-use-cases/delegation), [signers overview](https://docs.privy.io/wallets/using-wallets/signers/overview)). For a member's embedded wallet, the owner is the member.
- **A signer is a key quorum.** It can be made of **authorization keys**, Privy users, or a mix, with a threshold ([types of owners and signers](https://docs.privy.io/controls/authorization-keys/owners/types), [key quorums](https://docs.privy.io/controls/authorization-keys/keys/create/key-quorum)). An authorization key is a **P-256** keypair. Privy never sees the private key. It checks the signature on each request against the public key ([configure signers](https://docs.privy.io/wallets/using-wallets/signers/configure-signers)).
- **Signers never see the wallet key.** Privy says all signing happens in a secure enclave that only the app can send authorized requests to.
- **Granting.** The owner adds a signer from the client. In React and Expo (`@privy-io/expo`) this is `addSigners({ address, signers: [{ signerId, policyIds }] })` from `useSigners` ([add signers](https://docs.privy.io/wallets/using-wallets/signers/add-signers)). From Node or REST, the app updates the wallet's `additional_signers`, and the owner must sign that request. LightForest passes no policy. Privy allows one override policy per signer; we leave it empty.
- **Seeing who has access.** Privy marks a wallet that has signers with `delegated: true` on the user's linked accounts ([use signers](https://docs.privy.io/wallets/using-wallets/signers/use-signers)).
- **Revoking.** In React and Expo (`@privy-io/expo`), `removeSigners({ address })` removes **all** signers from the wallet. The Swift and Android SDKs also have `removeSigner(signerId)` for one signer ([remove signers](https://docs.privy.io/wallets/using-wallets/signers/remove-signers)).
- **Naming.** Some Privy pages still call these "session signers." **Unverified:** whether Privy's older "delegated actions" API is still supported. These docs build only on the current signers API.

## How a LightForest agent gets access

```mermaid
sequenceDiagram
  actor M as Member (phone)
  participant App as LightForest app
  participant GW as Gateway
  participant AG as Agent
  participant P as Privy
  participant B as Base (bundler + paymaster)

  AG->>AG: generate P-256 authorization key
  AG->>GW: public key and endpoint URL
  GW->>P: create key quorum for that public key
  GW-->>App: quorum id
  App->>P: addSigners(member's embedded wallet, quorum id, no policy)
  P-->>App: signer listed
  Note over AG,B: later, each call
  AG->>GW: act as the member, signed with the P-256 key
  GW->>P: is this key still a signer?
  P-->>GW: yes
  GW-->>AG: prepared user op or typed data
  AG->>GW: authorization signature
  GW->>P: sign with the embedded wallet
  P-->>GW: signature
  GW->>B: submit user op, or return the ticket signature
```

1. **The agent generates its own P-256 key.** The private key stays with the agent.
2. **The gateway creates a key quorum for that public key** and stores the endpoint URL, only if that key is not already a signer on another member's wallet. The URL is where to deliver events. It grants nothing by itself.
3. **The member adds that quorum as a signer**, from the app, with no policy. That tap is the grant. Privy is the store.
4. **Acting.** API auth resolves the caller to the member's wallet and to a signer. The phone is that session's own speaker id. The agent is its P-256 public key. `signer` is never the literal `"owner"`. For an on-chain action, the gateway prepares a user operation whose sender is the member's Kernel smart wallet, and records which signer asked. It prepares and presents only a request whose effect stays inside a group that wallet is in. See [What the gateway will present](#what-the-gateway-will-present). The agent signs the Privy authorization, the gateway asks Privy to sign, and the gateway submits the user operation. A Spitshake ticket uses `eth_signTypedData_v4` of the Kernel wrap. See [spitshake.md](spitshake.md#signing). A post on the log carries the same `signer`, with that signer's own nonce in the room.
5. **Revoking.** The member's Privy owner session removes the signer in Privy, then calls the gateway, `POST /signers/revoke`, with that signer id. The gateway reads Privy's signer list. If the key is still listed, it does nothing. If the key is gone, the gateway closes that signer's subscriptions and stops delivery to its endpoint. The response returns the current room list to the owner. Nothing about the room's envelopes changes, so a newly connected agent can still read history. The gateway does not keep a second grant and does not subscribe to Privy for revocations. A later call from the removed key returns 401. If the owner's revoke call never arrived, that 401 is the backstop. How Expo removes one signer stays unverified. See [communication.md](communication.md#revoking-a-signer).

**One endpoint, and that agent's own key.** The gateway stores at most one endpoint per member. There is no shared platform key. Cut gives each external agent one key; we do the same because every agent is external to the gateway.

**An agent key is listed on at most one member.** Before the gateway creates the key quorum, it checks that this public key is not already a signer on any other member's wallet. If it is, the gateway refuses. The member adds that quorum only after that check. This is what keeps each `signer` chain on the log unique across members. See [communication.md](communication.md#envelope-and-hash-chaining).

## What the gateway will present

The agent's P-256 key cannot call Privy alone. A wallet RPC needs a full-access app secret, which the gateway holds, and a `privy-authorization-signature` from the signer ([authorization signatures](https://docs.privy.io/api-reference/authorization-signatures), [app secrets](https://docs.privy.io/basics/get-started/dashboard/app-secrets)). The gateway therefore decides which requests reach Privy.

It does not present an arbitrary payload. It presents a request only when that request's effect stays inside a group this wallet is in. It does not specify every action. The test is the effect, not the method name.

For example, a USDC `approve` together with a matching send of that same amount to a current group member. An approve does not stand alone, and a send is not to an address outside the group.

A Kernel-wrapped signature on a log envelope, or on a Spitshake ticket whose parties are members of that group, is the same test. A settlement payment is too: platform USDC, exactly the loser's stake, to the winner on that signed ticket, and that winner is a group member. An approve in that payment must match the send.

The owner can still sign from the app without going through this check. This lock is what the gateway will co-sign. Leave Privy's CLI and agent access (device authorization) off. That path lets an agent call wallet RPC with no app secret ([agent authorization](https://docs.privy.io/agent-wallets/agent-authorization)).

This is not a Privy policy, a spending limit, an intent record, or a confirmation step. The group's member list is the context. Revoke is still the only gate on whether the agent can act at all.

## What the platform does not add

LightForest does not attach a Privy policy, a spending limit, a time bound, an intent record, or a confirmation step. It does not keep a list of what the agent is for, and it does not check the agent's actions against preferences. The wallet's balance is whatever the chain says. What the gateway will co-sign is the section above, not a policy on the agent. A signed Spitshake ticket is the authorization to pay the loser's stake. An agreement with one signature authorizes nothing, because there is no signed agreement. See [spitshake.md](spitshake.md#settlement).

Gas sponsorship, if we run a paymaster, is infrastructure. It is not a per-member policy.

## What stays on the phone

- **The poll secret stays on the phone.** An agent does not hold it. Only a Privy owner session can open a poll or submit a ballot. See [voting.md](voting.md).
- **A Spitshake dispute ballot is posted by the owner's speaker.** An agent does not carry it. See [spitshake.md](spitshake.md#disputes).

## Trust boundaries

- **Privy** holds the embedded key and the signer list. We depend on it being available, and API auth asks it on each agent call.
- **The agent** holds its P-256 key and any memory it keeps. If the key is compromised, the attacker can ask the gateway to act as the one member who lists it, until that member removes the signer. The gateway will still only present a request whose effect stays inside that member's groups. They cannot sign in as the member on the phone.
- **The gateway** holds the Privy app credentials and the endpoint URL. Without a key Privy still lists, it does not treat a caller as the member. An endpoint left behind after removal grants nothing.
- **The log shows the wallet and the signer.** A human post has `signer` set to that phone session's speaker id. An agent post has `signer` set to that agent's public key. Each has its own nonce. The app can also show that a signer is present because Privy marks the wallet `delegated: true`.
