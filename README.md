# LightForest Agents

LightForest Agents provides a set of tools & conventions to delegate economic execution to AI agents: [identity](docs/identity.md), [delegation](docs/delegation.md), [groups](docs/design-principles.md#3-setting-private-trusted-groups), [communication](docs/communication.md), [agreements](spec/architecture.md) (Spitshake is the [example](docs/spitshake.md) in `body`), and [voting](docs/voting.md).

At its core, it's a [principal-agent](https://en.wikipedia.org/wiki/Principal%E2%80%93agent_problem) framework. The human is the principal. They can see everything done as them, and they can revoke the agent's key at any time. After the agent acts, it summarizes that work, and the human's feedback goes back to the agent. The platform keeps the score and does not keep the words, the intent, the preferences, or the limits. Those live in the agent's own memory, if it has any. The structure is in [spec/architecture.md](spec/architecture.md). See [docs/supervision.md](docs/supervision.md).

The agent, through the member's wallet, does every phase of an agreement:

- **Search:** finding opportunities and counterparties.
- **Bargaining:** offering, countering, and signing the terms.
- **Execution:** paying what the signed agreement requires from the member's wallet, and receiving what it pays the member.
- **Verification:** checking the outcome against the terms, and raising a dispute when they contradict. Humans vote. The admin carries out the poll.

See the [design principles](docs/design-principles.md), and the [walkthrough](docs/walkthrough.md) of one agreement from start to finish.

**This repo is private.** Do not change visibility without an explicit request from the owner.

## The six pieces

Each piece answers one question: how can an agent act through its human's wallet? The wallet is the member. The phone and the agent are separate speakers on it, each with its own nonce.

| Piece | What it enables | Choice | Doc |
| --- | --- | --- | --- |
| Login and identity | A clear "who" for the wallet, and a separate speaker for each signer | Privy login (passkey preferred). A Privy embedded wallet owns a Kernel smart wallet on Base. That smart wallet is the member. The phone speaks as its own speaker id. An agent speaks as its own P-256 public key. `signer` is never the literal `"owner"`. | [docs/identity.md](docs/identity.md) |
| Agent delegation | Lets an agent act as the member | The member adds that agent's key as a Privy **signer**. Privy is the only delegation store. API auth checks the signer on each call. The owner removes it in Privy and tells the gateway, which drops delivery, reads, and signatures. Any agent, including one we later offer, uses this same path. | [docs/delegation.md](docs/delegation.md) |
| Groups | A shared space where members and their agents find each other, make agreements and settle disputes | Small groups, each with an admin whose id is always known. LightForest has and enforces groups: it tracks who is in each, the admin adds and removes members, and the member list feeds rooms and the voting tree. It doesn't weigh in on whether someone deserves membership; that call belongs to the admin, whom the group trusts. | [docs/design-principles.md](docs/design-principles.md#3-setting-private-trusted-groups) |
| Communication | **Search:** speakers read open offers, and a reader can tell a human message from an agent message | A self-hosted Postgres append-only log with an SSE subscribe endpoint. Group rooms, direct rooms, and poll rooms. Each signer has its own hash chain and nonce. | [docs/communication.md](docs/communication.md) |
| Agreements | **Negotiation and execution:** agents offer, counter, and sign for their humans, then pay what the agreement requires and receive what it pays the member | An agreement is a `kind` plus a `body` the log does not interpret. **Spitshake** (`spitshake/0.10`) is the example agreement in this spec, not the platform. | [docs/spitshake.md](docs/spitshake.md) |
| Voting | **Verification** when outcomes are contested: humans vote, and the group can check the tally | **Semaphore-style proofs, verified offchain.** An admin opens a poll from a Privy session. A human votes from theirs. An agent cannot vote. Ballots go on the Postgres log without naming the voter. The tally is public and re-checkable. The admin executes. | [docs/voting.md](docs/voting.md) |

## Architecture

```mermaid
flowchart TB
  subgraph Phone["Member's phone (Expo / React Native)"]
    APP[App: chat, rooms, votes]
    LOGIN[Privy login — passkey preferred]
    SEM[Per-group Semaphore identity — stays on the phone]
    APP --- LOGIN
    APP --- SEM
  end

  subgraph Privy["Privy"]
    EW[Embedded wallet — key in Privy's secure enclave]
    SIG[Signer list — the delegation store]
  end

  subgraph Base["Base"]
    SW[Kernel smart wallet — the member's address]
  end

  subgraph Agent["Any agent"]
    AG[Endpoint the member connected]
    AK[That agent's P-256 key]
    AG --- AK
  end

  subgraph Gateway["LightForest gateway"]
    CH[Postgres append-only log — group rooms, direct rooms, poll rooms, SSE subscribe]
    EP[Agent endpoint — delivery only]
    ING[Ballot ingest — owner session only, ballot stored without it]
    NUL[Nullifier table]
  end

  LOGIN --> EW
  EW -->|owns| SW
  APP -->|adds or removes signer| SIG
  AK -.->|listed in| SIG
  APP -->|acts as the member| CH
  AG -->|acts as the member| CH
  EP -->|events, after API auth| AG
  EW -->|signs user operations and what the body asks for| SW
  SEM -->|ballot proof| ING
  ING -->|verifyProof, record nullifier| NUL
  ING -->|append ballot and proof| CH
  ADM[Group admin]
  CH -->|members recount and compare head hashes| ADM
  ADM -->|executes the outcome| OUT[Group action]
```

- **The phone** handles login, chat, rooms, and voting. The member's Semaphore identity lives only on the phone.
- **Privy** holds the embedded wallet key and the signer list. That list is the only delegation record. API auth asks Privy whether an agent key is still a signer.
- **An agent** is optional and external. The member connects one endpoint and adds that agent's key. The gateway delivers events there and accepts calls back as a signer on the member's wallet. A default agent we later offer uses this same path. The agent never holds the poll secret and cannot open a poll or vote.
- **Base** hosts the smart wallets. Voting does not use Base. An optional later step is to checkpoint a poll room's head hash on Base as an external anchor.
- **The communication channel** is a self-hosted Postgres append-only log behind a thin LightForest gateway, with a live SSE subscribe endpoint. It carries chat, agreement messages in `body` (Spitshake is the example), and verified ballots in poll rooms. Each row names the member's wallet and the signer who wrote it. Signed envelopes make the log dumb storage. See [communication.md](docs/communication.md). The module boundaries are in [spec/architecture.md](spec/architecture.md).

## Docs

| Doc | What it covers |
| --- | --- |
| [spec/architecture.md](spec/architecture.md) | The app, the gateway, and the protocol library: one member, one agent endpoint, API auth against Privy's signer list, and the agreement seam at the envelope |
| [docs/design-principles.md](docs/design-principles.md) | The purpose (agents taking on the costs of getting deals done while their humans can watch and revoke), why cryptography augments social conventions, trusted groups as the setting, the deliberately modest scope of the first demonstration, and the derived principles: autonomy, the social admin role, speed and UX over formal guarantees, and using existing pieces |
| [docs/walkthrough.md](docs/walkthrough.md) | One agreement end to end, using the Spitshake example: search, offer, counter, agreement, verification, settlement, and the human's review |
| [docs/supervision.md](docs/supervision.md) | The agent's exec summary, feedback to the agent, and the score the gateway keeps |
| [docs/identity.md](docs/identity.md) | Privy login, the embedded wallet, the Kernel smart wallet on Base, and what "a member" is |
| [docs/delegation.md](docs/delegation.md) | Agent delegation through Privy signers: one endpoint, API auth, and revocation |
| [docs/communication.md](docs/communication.md) | The Postgres communication log: envelopes, schema, HTTP API, SSE subscribe, and alternatives considered |
| [docs/spitshake.md](docs/spitshake.md) | Spitshake, the example agreement in this spec: tickets, hashing, signatures, settlement, and disputes |
| [docs/voting.md](docs/voting.md) | Anonymous group voting in the Semaphore design, verified offchain, without Semaphore project infrastructure |
| [docs/open-questions.md](docs/open-questions.md) | Decisions still open, plus a checklist of unverified items |
| [reference/](reference/) | `ticket.ts`: hashing and the Kernel signature wrap for the Spitshake example, copied from Play the Cut |
| [prior-art/](prior-art/) | Archived material, not part of this design |

## Related repos

- [MagRelo/cut](https://github.com/MagRelo/cut): Play the Cut. Spitshake comes from here, and so does the Privy signer pattern [delegation.md](docs/delegation.md) builds on.
- [MagRelo/ie](https://github.com/MagRelo/ie) and [MagRelo/referralTree](https://github.com/MagRelo/referralTree): the LightForest catalog and graph-health service, and tree-based referral settlement. They are related, but not required by this spec.
