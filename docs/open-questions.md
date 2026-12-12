# Open questions for V1

Every decision still open, in one place. Each entry gives the question, why it matters, the options, and a suggested default, so any of them can be closed with a one-word answer. When one is decided, move it to [decisions](decisions.md) as a single line and update the doc it points to.

What is already settled is in [decisions](decisions.md). What is left to build, and the live checks still to run, are in [next steps](../spec/next-steps.md).

| # | Question | Suggested default |
| --- | --- | --- |
| 1 | [What the agent does in the first demonstration](#1-what-the-agent-does-in-the-first-demonstration) | One loop end to end: the Hero contest |
| 2 | [How a disputed ticket resolves](#2-how-a-disputed-ticket-resolves) | Settled by hand in V1; admin-signed resolution next |
| 3 | [Who can read the score aggregates](#3-who-can-read-the-score-aggregates) | Global while there is one group |
| 4 | [How feedback words reach the agent](#4-how-feedback-words-reach-the-agent) | The gateway delivers them on `POST /scores` |
| 5 | [Where the voting identity comes from](#5-where-the-voting-identity-comes-from) | A random identity in SecureStore |
| 6 | [Who closes a poll at its deadline](#6-who-closes-a-poll-at-its-deadline) | Any member, once the deadline has passed |
| 7 | [Checkpointing poll results on Base](#7-checkpointing-poll-results-on-base) | Not in V1 |
| 8 | [Hiding source IPs at ballot ingest](#8-hiding-source-ips-at-ballot-ingest) | Not in V1 |
| 9 | [Checking the Kernel validator on each wallet](#9-checking-the-kernel-validator-on-each-wallet) | Check once at setup (V-1) |
| 10 | [Phone push](#10-phone-push) | Not in V1 |
| 11 | [Private-channel key exchange](#11-private-channel-key-exchange) | Not in V1; P-256 ECDH when built |
| 12 | [License and third-party notices](#12-license-and-third-party-notices) | Proprietary, with a notices file |

## Product

### 1. What the agent does in the first demonstration

**Question.** Which concrete coordination work the agent takes on in the first run, and how much of the human's time review may take.

**Why it matters.** The gateway is ready to host it, and the scores only mean something against a defined job. [framing.md](framing.md) names the kind of work (reminding, encouraging, following up) and the test. This picks the instance.

**Options.** (a) One full loop around a single event. (b) An open brief: the agent looks for any opportunity in the group. (c) Agreements only: offers, acceptances, and settlement.

**Suggested default.** (a), the Hero contest. The agent proposes the poll to the admin, reminds members before the deadline, and if it passes, gathers entries and settles stakes with signed tickets. Count the coordinations completed, the summary scores, and the human's review time.

### 2. How a disputed ticket resolves

**Question.** What moves a `Disputed` ticket to payment.

**Why it matters.** The fold treats `Disputed` as final and the checker refuses to pay it. [spitshake.md](spitshake.md#disputes) describes an admin-tallied ballot and a signed `Resolution`, and the gateway now runs anonymous polls, but neither one feeds the checker.

**Options.** (a) V1 leaves it to the parties: they settle by hand or with Spitshake's out-of-channel `Settlement`. (b) The fold reads an admin-signed `Resolution`, and the checker pays what it says. (c) A DealRoom poll decides, and the admin posts the `Resolution` from the result.

**Suggested default.** (a) for V1, since disputes should be rare among friends at small stakes. Then (c) feeding (b), so there is one voting mechanism, not two.

### 3. Who can read the score aggregates

**Question.** Whether `GET /scores/summary` stays global or is scoped.

**Why it matters.** Today any authenticated caller, including an agent, reads aggregates over every score in the gateway, across groups. That is right for grading one demonstration and too broad once several groups share a gateway. Scores carry no group id.

**Options.** (a) Keep it global. (b) Scope it to the caller's groups, which needs a group id on each score. (c) Scope it to the caller's own reviews and their own agent.

**Suggested default.** (a) while the demonstration runs one group. Add the group id and (b) before a second group joins.

### 4. How feedback words reach the agent

**Question.** How the phone delivers the human's words to the agent.

**Why it matters.** [supervision.md](supervision.md) has the phone send them to the agent endpoint directly, but that call's shape and authentication are not specified. The gateway already stores the same words on `POST /scores`.

**Options.** (a) The phone POSTs to the endpoint itself. (b) The same, signed with the phone's speaker key. (c) `POST /scores` triggers one delivery to the member's endpoint, `event: "feedback"`, through the existing delivery path.

**Suggested default.** (c). One delivery path, the shape the agent already handles, and the words arrive even when the phone goes offline right after the tap. It is a small gateway change.

## Voting

### 5. Where the voting identity comes from

**Question.** Whether the per-group Semaphore identity is derived from a passkey PRF or generated and stored on the phone.

**Why it matters.** PRF survives a reinstall. A stored identity is lost with the device. Login is email, and passkey login is not in the current app, so PRF waits on that. Whether Privy's passkey login exposes PRF is unverified. See [identity.md](identity.md#the-voting-identity-stays-on-the-phone).

**Options.** (a) Passkey PRF. (b) A random identity in SecureStore. (c) (b) now, (a) when PRF is confirmed.

**Suggested default.** (c). The admin rotates a lost commitment, which the gateway already supports.

### 6. Who closes a poll at its deadline

**Question.** Who may record a poll's result once the deadline passes.

**Why it matters.** Only the admin can close a poll today. Ballots stop at the deadline, but the poll reads `open`, with no recorded result and no `poll-closed` entry, until the admin acts.

**Options.** (a) Admin only, as now. (b) Any member, after the deadline. (c) The gateway closes it automatically.

**Suggested default.** (b). The result follows from the stored ballots, so letting any member close removes a wait without adding trust. The admin still carries out the outcome.

### 7. Checkpointing poll results on Base

**Question.** Whether to anchor a poll room's final head hash on Base.

**Why it matters.** It makes a dropped ballot or a split view provable after the fact, at roughly $0.0005 per checkpoint, and it is DealRoom's first onchain write outside the strict send.

**Options.** (a) No. (b) Per poll. (c) A daily checkpoint across rooms.

**Suggested default.** (a) in V1. In a trusted group, comparing head hashes is enough. Revisit with (b) if groups ask for it.

### 8. Hiding source IPs at ballot ingest

**Question.** Whether ballot ingest should hide the voter's network address.

**Why it matters.** The gateway records nothing that links a ballot to a voter, but it sees the request as it arrives. See [voting.md](voting.md#the-gateway).

**Options.** (a) No. (b) Oblivious HTTP. (c) Tor.

**Suggested default.** (a) in V1. The operator is trusted socially, and the docs already say what it can see.

## Wallet and infrastructure

### 9. Checking the Kernel validator on each wallet

**Question.** Whether the gateway reads the validator on a member's deployed Kernel wallet before preparing a strict send.

**Why it matters.** The wrap assumes Kernel `0.3.1` with one ECDSA validator. A wallet set up differently would most likely fail validation at the bundler rather than pay the wrong party, but the gateway would not say why.

**Options.** (a) Check once when the Privy app is set up (V-1). (b) Check on each strict send. (c) Check on connect and cache it.

**Suggested default.** (a), plus a clear error if a send ever fails validation.

### 10. Phone push

**Question.** Whether V1 sends phone notifications.

**Why it matters.** Without push, a member sees new activity only with the app open, or when their agent reaches them through its own channel.

**Options.** (a) No push in V1. (b) Content-free Expo push for poll open and close only. (c) Content-free push for every message to members who are not connected.

**Suggested default.** (a). The agent does the reminding, which is the point of the demonstration. (b) is the first step after, as designed in [communication.md](communication.md#push).

### 11. Private-channel key exchange

**Question.** Which key agreement two members use when they open a private channel.

**Why it matters.** It fixes the invite and accept body format. Private channels are not in V1. See [communication.md](communication.md#optional-private-channels).

**Options.** (a) P-256 ECDH with ephemeral keys and HKDF-SHA256, matching the speaker keys. (b) X25519 and HKDF. (c) An existing scheme such as MLS for two parties.

**Suggested default.** Not in V1. When it is built, (a).

### 12. License and third-party notices

**Question.** What license the repo carries.

**Why it matters.** The repo has no LICENSE file, and the gateway ships Semaphore's MIT-licensed libraries, whose license asks that its notice travel with the code.

**Options.** (a) Proprietary, all rights reserved, with a third-party notices file. (b) An open-source license such as MIT or Apache-2.0.

**Suggested default.** (a) until there is a reason to open it. Add the notices file before anything is distributed.
