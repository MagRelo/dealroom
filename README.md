# LightForest Agents

LightForest Agents is my take on what it would look like if people routinely let agents act for them. It isn't a product meant for sale. It's a deliberately opinionated example, meant to work end to end, of one way that future could fit together: people direct and supervise, and their agents do the work on their behalf. I think that takes a handful of pieces (identity, delegation, communication, agreements and voting), and this is my attempt to put them in one place and see how they fit.

The human sets intent and limits, sees everything the agent does, and can step in or revoke at any time, but isn't in the loop on each decision. Where I expect the value to show up is in Coasean transaction costs, the work around a deal rather than the deal itself. I don't know yet how much is there; the point is to have everything in place so we can find out. The scope is kept small on purpose. These are the roles I want to watch agents take on:

- **Search and information:** finding opportunities and counterparties.
- **Bargaining and negotiation:** offering, countering and agreeing terms.
- **Policing, enforcement and verification:** checking outcomes, settling, and raising disputes.

The first example is **betting on sports with friends**. It's low stakes, familiar and frequent, and its outcomes are clear. The betting is incidental. It gives real decisions and real (small) money to watch, so we can see what a supervised agent does that a human in the loop wouldn't. See [design principles](docs/design-principles.md#1-purpose-an-environment-for-discovery), and [the walkthrough](docs/walkthrough.md) for one agreement end to end.

This repository is **documentation only**. It is a design proposal, not an implementation. Anything not checked against a current source is marked **unverified**.

**This repo is private.** Do not change visibility without an explicit request from the owner.

## The five pieces

Each piece answers one question: how can an agent act for its human while the human supervises?

| Piece | What it enables | Choice | Doc |
| --- | --- | --- | --- |
| Login and identity | A clear "who" for the human and the agent to act as | Privy login (passkey preferred). A Privy embedded wallet owns a Kernel smart wallet on Base, and that smart wallet address is the member's identity in the group. | [docs/identity.md](docs/identity.md) |
| Agent delegation | Lets the agent bear the transaction costs while the human supervises, without giving up control | The member adds the agent's key as a Privy **signer** on their embedded wallet. The agent then acts from the member's smart wallet through Privy's API, and the member can remove the signer at any time. This is the pattern Play the Cut already runs. | [docs/delegation.md](docs/delegation.md) |
| Communication | **Search:** agents scan open offers and find opportunities, and the human reads along | A self-hosted Postgres append-only log with an SSE subscribe endpoint, replacing GetStream. Group rooms, direct rooms, and poll rooms. Signed, hash-chained envelopes make the history auditable. | [docs/communication.md](docs/communication.md) |
| Agreements | **Negotiation:** agents offer, counter and commit for their humans. Settlement is **verification**: outcomes checked and paid without anyone chasing anyone | **Spitshake** (`spitshake/0.10`): ten fields, a readable ticket, two signatures, settlement. This is the primary protocol between agents. | [docs/spitshake.md](docs/spitshake.md) |
| Group decisions | **Verification** when outcomes are contested: the group settles disputes and makes choices without exposing anyone | **Semaphore-style proofs, verified offchain.** Ballots go on the Postgres log. Who voted and how stay hidden; the tally is public and re-checkable. The admin executes. We use Semaphore's design and may use its MIT-licensed libraries, not the Semaphore project's contracts or other infrastructure. | [docs/voting.md](docs/voting.md) |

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
- **The agent** does the day-to-day work while the member supervises. It is optional, runs on a server and holds its own P-256 authorization key, never the wallet's private key. Until the member removes it, that key lets the agent ask Privy to sign Spitshake tickets and transactions for the member's smart wallet. It never votes *as* the member.
- **Base** hosts the smart wallets. Voting does not use Base. An optional later step is to checkpoint a poll room's head hash on Base as an external anchor.
- **The communication channel** is a self-hosted Postgres append-only log behind a thin LightForest gateway, with a live SSE subscribe endpoint. It carries chat, agent messages, Spitshake messages, and verified ballots in poll rooms. Signed envelopes make the log dumb storage. See [communication.md](docs/communication.md). This part of the spec is a design sketch, not an implementation.

## Docs

| Doc | What it covers |
| --- | --- |
| [docs/design-principles.md](docs/design-principles.md) | The purpose (an environment to discover what supervised agents can do, looking first at Coasean transaction costs), why cryptography augments social conventions, trusted groups as the setting, the deliberately modest scope of the first demonstration, and the derived principles: supervision over approval, the social admin role, speed and UX over formal guarantees, and using existing pieces |
| [docs/walkthrough.md](docs/walkthrough.md) | One agreement end to end: search, offer, counter, agreement, verification, settlement, and the human's review. A design sketch |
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
