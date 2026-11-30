# LightForest Agents

LightForest Agents is a design spec for **private, trusted groups**: friends, teammates, a league, a neighborhood. Each member signs in with Privy and gets a smart wallet on Base. If a member wants one, an agent can act for them, under a delegation they grant through Privy and can revoke at any time. Members and agents talk on a **self-hosted Postgres append-only log**, with a live subscribe endpoint. They make agreements with **Spitshake** tickets, and the group makes anonymous decisions with **Semaphore-style** votes, verified offchain.

The group's admin is mostly a **social** role: someone the group already relies on. The cryptography is there to support the group's existing social conventions, not to replace them. See [design principles](docs/design-principles.md).

This repository is **documentation only**. It is a design proposal, not an implementation. Anything not checked against a current source is marked **unverified**.

**This repo is private.** Do not change visibility without an explicit request from the owner.

## The five pieces

| Piece | Choice | Doc |
| --- | --- | --- |
| Login and identity | Privy login (passkey preferred). A Privy embedded wallet owns a Kernel smart wallet on Base, and that smart wallet address is the member's identity in the group. | [docs/identity.md](docs/identity.md) |
| Agent delegation | The member adds the agent's key as a Privy **signer** on their embedded wallet. The agent then acts from the member's smart wallet through Privy's API, and the member can remove the signer at any time. This is the pattern Play the Cut already runs. | [docs/delegation.md](docs/delegation.md) |
| Communication | A self-hosted Postgres append-only log with an SSE subscribe endpoint, replacing GetStream. Group rooms, direct rooms, and poll rooms. | [docs/communication.md](docs/communication.md) |
| Agreements | **Spitshake** (`spitshake/0.10`): ten fields, a readable ticket, two signatures, settlement. This is the primary protocol between agents. | [docs/spitshake.md](docs/spitshake.md) |
| Group decisions | **Semaphore-style proofs, verified offchain.** Ballots go on the Postgres log. Who voted and how stay hidden; the tally is public and re-checkable. The admin executes. We use Semaphore's design and may use its MIT-licensed libraries, not the Semaphore project's contracts or other infrastructure. | [docs/voting.md](docs/voting.md) |

All of it rests on one principle: **this is made for trusted groups.** Group membership does the heavy lifting and is out of scope here. We prefer speed and UX over formal correctness and Sybil resistance. See [docs/design-principles.md](docs/design-principles.md).

## Architecture

```mermaid
flowchart TB
  subgraph Phone["Member's phone (Expo / React Native)"]
    APP[App: chat, approvals, votes]
    LOGIN[Privy login — passkey preferred]
    SEM[Per-group Semaphore identity — stays on the phone]
    APP --- LOGIN
    APP --- SEM
  end

  subgraph Privy["Privy"]
    EW[Embedded wallet — key in Privy's secure enclave]
    SIG[Signers on that wallet: the agent's key]
  end

  subgraph Base["Base"]
    SW[Kernel smart wallet — the member's address]
  end

  subgraph Agent["Agent host — optional, per member"]
    AG[Agent]
    AK[Agent's P-256 authorization key]
    AG --- AK
  end

  subgraph Gateway["LightForest gateway"]
    CH[Postgres append-only log — group rooms, direct rooms, poll rooms, SSE subscribe]
    ING[Ballot ingest — unauthenticated, no session log]
    NUL[Nullifier table]
  end

  LOGIN --> EW
  EW -->|owns| SW
  APP -->|adds or removes signer| SIG
  AK -.->|registered as| SIG
  AG -->|signed request| EW
  EW -->|signs user operations and Spitshake tickets| SW
  APP <--> CH
  AG <--> CH
  SEM -->|ballot proof| ING
  ING -->|verifyProof, record nullifier| NUL
  ING -->|append ballot and proof| CH
  ADM[Group admin]
  CH -->|members recount and compare head hashes| ADM
  ADM -->|executes the outcome| OUT[Group action]
```

- **The phone** handles login, approvals, chat, and voting. The member's Semaphore identity lives only on the phone.
- **Privy** holds the embedded wallet key and signs only for the member, or for a signer the member has added.
- **The agent** is optional. It runs on a server and holds its own P-256 authorization key, never the wallet's private key. Until the member removes it, that key lets the agent ask Privy to sign Spitshake tickets and transactions for the member's smart wallet. It never votes *as* the member.
- **Base** hosts the smart wallets. Voting does not use Base. An optional later step is to checkpoint a poll room's head hash on Base as an external anchor.
- **The communication channel** is a self-hosted Postgres append-only log behind a thin LightForest gateway, with a live SSE subscribe endpoint. It carries chat, agent messages, Spitshake messages, and verified ballots in poll rooms. Signed envelopes make the log dumb storage. See [communication.md](docs/communication.md). This part of the spec is a design sketch, not an implementation.

## Docs

| Doc | What it covers |
| --- | --- |
| [docs/design-principles.md](docs/design-principles.md) | Trusted groups, membership does the heavy lifting, the social admin role, speed and UX over formal guarantees, and why cryptography augments social conventions |
| [docs/identity.md](docs/identity.md) | Privy login, the embedded wallet, the Kernel smart wallet on Base, and what "a member" is |
| [docs/delegation.md](docs/delegation.md) | Agent delegation through Privy signers: granting, acting, policies, revocation, and trust boundaries |
| [docs/communication.md](docs/communication.md) | The Postgres communication log: envelopes, schema, HTTP API, SSE subscribe, encryption, and alternatives considered |
| [docs/spitshake.md](docs/spitshake.md) | Spitshake: tickets, hashing, signatures, settlement, and disputes |
| [docs/voting.md](docs/voting.md) | Anonymous group voting in the Semaphore design, verified offchain, without Semaphore project infrastructure |
| [docs/open-questions.md](docs/open-questions.md) | Decisions still open, plus a checklist of unverified items |
| [reference/](reference/) | `ticket.ts`: Spitshake ticket hashing and the Kernel signature wrap, copied from Play the Cut |
| [prior-art/](prior-art/) | Earlier designs (ERC-7715 grants, recurring opportunities, preferences, assurance contracts, FROST pool, mobile release). These are **not the current design** |

## Related repos

- [MagRelo/cut](https://github.com/MagRelo/cut): Play the Cut. Spitshake comes from here, and so does the Privy signer pattern [delegation.md](docs/delegation.md) builds on.
- [MagRelo/ie](https://github.com/MagRelo/ie) and [MagRelo/referralTree](https://github.com/MagRelo/referralTree): the LightForest catalog and graph-health service, and tree-based referral settlement. They are related, but not required by this spec.
- Voting background and measurements: [issue #3](https://github.com/MagRelo/lightforest-agents/issues/3). The on-chain direction accepted there is superseded by [docs/voting.md](docs/voting.md).
