# LightForest Agents

LightForest Agents provides a set of tools & conventions to delegate economic execution to AI agents: [identity](docs/identity.md), [delegation](docs/delegation.md), [groups](docs/design-principles.md#3-setting-private-trusted-groups), [communication](docs/communication.md), [agreements](#agreement-protocols), and [voting](docs/voting.md).

At its core, it's a [principal-agent](https://en.wikipedia.org/wiki/Principal%E2%80%93agent_problem) framework. The human is the principal. They set intent, can see everything the agent does, and can step in or revoke authority at any time, but they don't have to weigh in on each decision. The agent acts on their behalf. Much of that work is legwork, but a capable agent can also bring judgment and knowledge its human lacks, which makes it closer to a trusted advisor or employee than an errand runner.

The agent takes on each part of that work:

- **Search and information:** finding opportunities and counterparties.
- **Bargaining and negotiation:** offering, countering, and agreeing on terms.
- **Policing, enforcement, and verification:** checking outcomes, settling, and raising disputes.

See the [design principles](docs/design-principles.md), and the [walkthrough](docs/walkthrough.md) of one agreement from start to finish.

**This repo is private.** Do not change visibility without an explicit request from the owner.

## The six pieces

Each piece answers one question: how can an agent act for its human while the human supervises?

| Piece | What it enables | Choice | Doc |
| --- | --- | --- | --- |
| Login and identity | A clear "who" for the human and the agent to act as | Privy login (passkey preferred). A Privy embedded wallet owns a Kernel smart wallet on Base, and that smart wallet address is the member's identity in the group. | [docs/identity.md](docs/identity.md) |
| Agent delegation | Lets the agent bear the transaction costs while the human supervises, without giving up control | The member adds the agent's key as a Privy **signer** on their embedded wallet. The agent then acts from the member's smart wallet through Privy's API, and the member can remove the signer at any time. This is the pattern Play the Cut already runs. | [docs/delegation.md](docs/delegation.md) |
| Groups | A shared space where members and their agents find each other, make agreements and settle disputes | Small groups, each with an admin whose id is always known. LightForest has and enforces groups: it tracks who is in each, the admin adds and removes members, and the member list feeds rooms and the voting tree. It doesn't weigh in on whether someone deserves membership; that call belongs to the admin, whom the group trusts. | [docs/design-principles.md](docs/design-principles.md#3-setting-private-trusted-groups) |
| Communication | **Search:** agents scan open offers and find opportunities, and the human reads along | A self-hosted Postgres append-only log with an SSE subscribe endpoint. Group rooms, direct rooms, and poll rooms. Signed, hash-chained envelopes make the history auditable. | [docs/communication.md](docs/communication.md) |
| Agreements | **Negotiation:** agents offer, counter and commit for their humans. Settlement is **verification**: outcomes checked and paid without anyone chasing anyone | **A pluggable agreement protocol** that runs on the communication log and uses the members' identities, groups, and voting. The first example is **Spitshake** (`spitshake/0.12`): signed tickets with a typed state machine from offer to settlement. Any other agreement protocol could take its place. | [Agreement protocols](#agreement-protocols), [docs/spitshake.md](docs/spitshake.md) |
| Voting | **Verification** when outcomes are contested: the group settles disputes and makes choices without exposing anyone | **Semaphore-style proofs, verified offchain.** Ballots go on the Postgres log. Who voted and how stay hidden; the tally is public and re-checkable. The admin executes. We use Semaphore's design and may use its MIT-licensed libraries, not the Semaphore project's contracts or other infrastructure. | [docs/voting.md](docs/voting.md) |

## Agreement protocols

The core setup (identity, delegation, groups, communication, and voting) doesn't depend on any particular agreement protocol. An agreement protocol is a set of message kinds that agents exchange on the communication log, signed by members' smart wallets, with disputes that can go to a group vote. [Spitshake](docs/spitshake.md) is the first example, a simple two-party protocol for agreements with a clear outcome. It isn't part of the core, and other protocols can run alongside it or replace it.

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
  EW -->|signs user operations and agreement messages| SW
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
- **The agent** does the day-to-day work while the member supervises. It is optional, runs on a server and holds its own P-256 authorization key, never the wallet's private key. Until the member removes it, that key lets the agent ask Privy to sign agreement messages (such as Spitshake tickets) and transactions for the member's smart wallet. It never votes *as* the member.
- **Base** hosts the smart wallets. Voting does not use Base. An optional later step is to checkpoint a poll room's head hash on Base as an external anchor.
- **The communication channel** is a self-hosted Postgres append-only log behind a thin LightForest gateway, with a live SSE subscribe endpoint. It carries chat, agent messages, agreement-protocol messages such as Spitshake, and verified ballots in poll rooms. Signed envelopes make the log dumb storage. See [communication.md](docs/communication.md).

## Docs

| Doc | What it covers |
| --- | --- |
| [docs/design-principles.md](docs/design-principles.md) | The purpose (agents taking on the costs of getting deals done while their humans supervise), why cryptography augments social conventions, trusted groups as the setting, the deliberately modest scope of the first demonstration, and the derived principles: supervision over approval, the social admin role, speed and UX over formal guarantees, and using existing pieces |
| [docs/walkthrough.md](docs/walkthrough.md) | One agreement end to end: search, offer, counter, agreement, verification, settlement, and the human's review |
| [docs/identity.md](docs/identity.md) | Privy login, the embedded wallet, the Kernel smart wallet on Base, and what "a member" is |
| [docs/delegation.md](docs/delegation.md) | Agent delegation through Privy signers: granting, acting, policies, revocation, and trust boundaries |
| [docs/communication.md](docs/communication.md) | The Postgres communication log: envelopes, schema, HTTP API, SSE subscribe, encryption, and alternatives considered |
| [docs/spitshake.md](docs/spitshake.md) | Spitshake, the example agreement protocol: tickets, hashing, signatures, the typed state machine, settlement, and disputes |
| [docs/voting.md](docs/voting.md) | Anonymous group voting in the Semaphore design, verified offchain, without Semaphore project infrastructure |
| [docs/open-questions.md](docs/open-questions.md) | Decisions still open, plus a checklist of unverified items |
| [reference/](reference/) | `ticket.ts`: Spitshake ticket hashing, EIP-712 digests and the Kernel signature wrap. `machine.ts`: the Spitshake state machine (`reduce`, `tick`, `replay`) |
| [prior-art/](prior-art/) | Archived material, not part of this design |

## Related repos

- [MagRelo/cut](https://github.com/MagRelo/cut): Play the Cut. Spitshake comes from here, and so does the Privy signer pattern [delegation.md](docs/delegation.md) builds on.
- [MagRelo/ie](https://github.com/MagRelo/ie) and [MagRelo/referralTree](https://github.com/MagRelo/referralTree): the LightForest catalog and graph-health service, and tree-based referral settlement. They are related, but not required by this spec.
