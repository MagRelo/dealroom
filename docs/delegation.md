# Agent delegation through Privy

A member can turn on an **agent** that acts for them in the group. It can make and accept Spitshake offers, pay a settled stake, send nudges and post status. The member grants that power by adding the agent's key as a **Privy signer** on their embedded wallet. The agent then gets Privy to sign for the member's Kernel smart wallet, and the member can remove the signer at any time.

Agents are optional. A member without one does all of this in the app.

This is a design proposal. Privy behavior was checked against [docs.privy.io](https://docs.privy.io) on 30 November 2026. The end-to-end pattern is the one Play the Cut runs ([`spec/agent/access.md`](https://github.com/MagRelo/cut/blob/main/spec/agent/access.md), [`spec/agent/agents.md`](https://github.com/MagRelo/cut/blob/main/spec/agent/agents.md)). Items marked **unverified** weren't confirmed in either.

This replaces the earlier ERC-7715 spending-grant design, now archived in [prior-art/permissions.md](../prior-art/permissions.md).

## What you're delegating

You're handing the agent the day-to-day **transaction-cost work**: search (finding opportunities you'd want), negotiation (offers, counters, terms) and verification (checking outcomes, settling, handling disputes). It works under your standing intent and limits. You supervise: you see what it did and can step in or revoke at any time. See [design-principles.md](design-principles.md#1-purpose-an-environment-for-discovery).

Delegation is the assumed model. The agent doesn't ask you ticket by ticket. Confirmation exists only as a last resort you request (see below).

## Privy's model, in brief

- **Owners and signers.** A wallet's owner has full control and can add **signers**, which can take actions within the scope of a policy ([delegating permissions](https://docs.privy.io/controls/common-use-cases/delegation), [signers overview](https://docs.privy.io/wallets/using-wallets/signers/overview)). For a member's embedded wallet, the owner is the member.
- **A signer is a key quorum.** It can be made of **authorization keys**, Privy users, or a mix, with a threshold ([types of owners and signers](https://docs.privy.io/controls/authorization-keys/owners/types), [key quorums](https://docs.privy.io/controls/authorization-keys/keys/create/key-quorum)). An authorization key is a **P-256** keypair. Privy never sees the private key. It checks the signature on each request against the public key ([configure signers](https://docs.privy.io/wallets/using-wallets/signers/configure-signers)).
- **Signers never see the wallet key.** Privy says all signing happens in a secure enclave that only the app can send authorized requests to.
- **Granting.** The owner adds a signer from the client. In React and Expo (`@privy-io/expo`) this is `addSigners({ address, signers: [{ signerId, policyIds }] })` from `useSigners` ([add signers](https://docs.privy.io/wallets/using-wallets/signers/add-signers)). From Node or REST, the app updates the wallet's `additional_signers`, and the owner must sign that request. Each signer can have **one override policy** for now, per the same page.
- **Seeing who has access.** Privy marks a wallet that has signers with `delegated: true` on the user's linked accounts ([use signers](https://docs.privy.io/wallets/using-wallets/signers/use-signers)).
- **Revoking.** In React and Expo (`@privy-io/expo`), `removeSigners({ address })` removes **all** signers from the wallet. The Swift and Android SDKs also have `removeSigner(signerId)` for one signer ([remove signers](https://docs.privy.io/wallets/using-wallets/signers/remove-signers)).
- **Naming.** Some Privy pages still call these "session signers." **Unverified:** whether Privy's older "delegated actions" API is still supported. These docs build only on the current signers API.

## How a LightForest agent gets access

```mermaid
sequenceDiagram
  actor M as Member (phone)
  participant App as LightForest app
  participant BE as LightForest backend
  participant AG as Agent
  participant P as Privy
  participant B as Base (bundler + paymaster)

  M->>App: turn on agent
  AG->>AG: generate P-256 authorization key
  AG->>BE: public key
  BE->>P: create key quorum for that public key
  BE-->>App: quorum id
  App->>P: addSigners(member's embedded wallet, quorum id)
  P-->>App: wallet now delegated
  Note over AG,B: later, acting for the member
  AG->>BE: request an action (pay a stake, sign a ticket)
  BE-->>AG: prepared user op or typed data, plus a Privy authorization payload
  AG->>AG: check the payload matches the action, then sign it with the P-256 key
  AG->>BE: authorization signature
  BE->>P: sign request with the agent's authorization signature
  P-->>BE: signature from the embedded wallet (owner of the Kernel account)
  BE->>B: submit user op (or return the Kernel-wrapped ticket signature)
```

That is Cut's flow, renamed:

1. **The agent generates its own P-256 key.** The private key stays with the agent. Cut's SDK does this with `generateDelegateKey()`.
2. **The backend creates a key quorum for the agent's public key.** Privy supports creating key quorums from the Dashboard or by API.
3. **The member adds that quorum as a signer** on their embedded wallet, from the app. That tap is the grant.
4. **Acting.** For an on-chain action, the backend builds a user operation whose sender is the member's Kernel smart wallet. It returns the user operation, the decoded calls, and a Privy `secp256k1_sign` authorization for the user-operation hash. The agent signs that authorization **only if the calls are the action it asked for**. The backend checks the signature, gets Privy to sign the hash with the embedded key, and submits the user operation through the bundler and paymaster. A Spitshake ticket works the same way, except the authorization is `eth_signTypedData_v4` of the Kernel wrap, and the result is the ticket signature. See [spitshake.md](spitshake.md#signing).
5. **Revoking.** The member removes the signer in the app. Following Cut, the backend first marks the agent `revoking`, and marks it `revoked` once the wallet no longer lists the signer. The agent can't revoke itself.

**One key per member's agent** (our recommendation). Each member's agent gets its own key and its own quorum, so revoking one member's agent doesn't touch anyone else's, and a leaked key only reaches one wallet. This is a judgment call. Cut gives each external agent one key.

## What we restrict, and what we don't

We carry forward the decision made in the earlier design: **trust the agent and keep restrictions to a minimum.** We don't invent per-contract allowlists, per-action caps, or "ask me every time" modes. The member's real limits are:

- **The balance they leave in the smart wallet.**
- **Revocation**, which is always one tap away.
- **Confirmation, only if the member asks for it.** A last resort, not the default: the member can ask the agent to confirm tickets with them, for everything, for a given counterparty, above an amount, and so on. Otherwise the agent acts under standing intent. Before the first ticket, the agent still shows the member Spitshake's protocol defaults once. Disputes follow the same model: the agent raises one on its own when an outcome contradicts the agreed terms. See [spitshake.md](spitshake.md#delegated-by-default).
- **Two guards that aren't approval steps.** The agent confirms the address with the member before paying a wallet that isn't on the group's member list, as a guard against sending money somewhere unexpected. And an agreement with only one signature pays nothing until the loser's member confirms the amount and destination, because there's no signed agreement for the agent to act under. See [spitshake.md](spitshake.md#settlement).

Privy policies are there if a group or member wants more. Privy's policy engine supports transfer limits, time-bound signers, recipient and contract allowlists, and calldata conditions. It denies by default, and Privy says the enclave enforces it ([policies](https://docs.privy.io/controls/policies/overview), [time-bound example](https://docs.privy.io/controls/policies/example-policies/timebound)). A **time-bound signer**, one that expires on a date unless renewed, is the most natural fit if we want any default at all. **Unverified:** how contract or amount conditions apply when the signer asks for a raw `secp256k1_sign` over a user-operation hash. The policy engine may not see the calls inside the hash. Today the check that the hash matches the intended calls happens in the agent and the backend, as in Cut.

Gas sponsorship is a separate allowlist on the paymaster, not a Privy signer policy. Cut sponsors one fixed list of calls for both agents and signed-in sessions.

## What the agent never does

- **It never votes as the member.** The Semaphore identity stays on the phone, and the agent can only remind the member and pass along a proof the phone already made. See [voting.md](voting.md).
- **It never decides a dispute vote.** The member decides; the agent only carries the ballot. Disputes are the group's social backstop, so the vote is the human's by design. See [spitshake.md](spitshake.md#disputes).
- **It never claims it acted when it didn't.** If something can't be done through the member's wallet, such as joining an external site, the agent reminds the member and links them there.
- **It never speaks for the member without asking.** This covers messages to humans: a message to humans waits until the member has asked the agent to say it. It doesn't cover protocol actions between agents, such as offers, counters and agreements; those follow Spitshake's own rules (see [spitshake.md](spitshake.md)).

## Trust boundaries

- **Privy** holds the embedded key and enforces owner and signer rules. We depend on it being available and correct.
- **The agent host** holds the P-256 key. If it's compromised, an attacker can act for each member whose signer is still in place, but only through the backend's Privy requests and only until revocation. They can't sign in as the member, and they can't reach funds the member never left in the wallet.
- **The LightForest backend** holds the Privy app credentials. Without an authorization signature from an active signer, it can't make Privy sign for a member. If the same operator runs both the backend and the agent host, that separation is organizational, not cryptographic. That is acceptable for a first-party agent in a trusted product, fits the [modest scope](design-principles.md#4-scope-a-deliberately-modest-first-demonstration) of this first demonstration, and we say so plainly.
- **Members can see it.** Whether an agent is on (`delegated: true`) and what it did, through receipts and the Spitshake record, should be visible in the app.

## Later: bring-your-own agents

The same flow works for a third-party agent that holds its own key, which is exactly Cut's model. A BYO agent needs to speak Spitshake, follow the same "never votes as the member" rule, and be one of the member's signers. Whether we require an on-chain agent identity, such as ERC-8004, before a member can add a BYO agent is an open question.
