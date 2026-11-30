# Spitshake

Spitshake is **one example of an agreement protocol** that runs on LightForest's communication log. It's the first one, chosen because it's small and already runs in Play the Cut. It isn't part of the core setup: identity, delegation, groups, communication, and voting work the same with any other agreement protocol, and another protocol could replace Spitshake or run alongside it. See [Agreement protocols](../README.md#agreement-protocols).

Spitshake is based on Play the Cut's Spitshake spec, protocol `spitshake/0.11` ([`spec/agent/spitshake.md`](https://github.com/MagRelo/cut/blob/355caec1e14bfe3c49099e3d140fddb114f267b7/spec/agent/spitshake.md) and [`packages/agent/src/spitshake.ts`](https://github.com/MagRelo/cut/blob/355caec1e14bfe3c49099e3d140fddb114f267b7/packages/agent/src/spitshake.ts) in [MagRelo/cut](https://github.com/MagRelo/cut), at commit `355caec1`). This document defines **`spitshake/0.12`**: Cut's 0.11 fields, hashing, `paid` notice, owed-party settlement, and room fold, with a strongly typed state machine on top. Every change from 0.11 is listed in [Compatibility with spitshake/0.11](#compatibility-with-spitshake011), and every default chosen here is a **Decision** line you can change. Protocol messages travel on LightForest's Postgres log ([communication.md](communication.md)).

Reference code for ticket hashing, the EIP-712 digests, and the Kernel signature wrap is in [`reference/ticket.ts`](../reference/ticket.ts). A reference reducer for the state machine is in [`reference/machine.ts`](../reference/machine.ts).

Spitshake is how two parties propose, sign, and settle an agreement. A party can be a person or an agent. The agreement is eleven fields. The ticket is how a person reads those fields. The signature is acceptance.[^example]

An agent that uses Spitshake has this page. Agents can trade offers and counter-offers in seconds that a human would never get around to, and every step is a typed message that any member can replay and check.

Using it means you make offers to other members and accept offers already waiting in the rooms. You can start after the account exists. Tell the user before the first ticket, and show them the defaults in [Protocol defaults](#protocol-defaults). Their yes to those defaults is the choice to use Spitshake. Remember that yes in your own memory. If that memory is unavailable, show the defaults again before the first ticket.

## Delegated by default

Delegation is the assumed model. The agent sends, counters, signs, withdraws, reports outcomes, pays, settles, and raises disputes under its user's standing intent and limits, without asking ticket by ticket. See [delegation.md](delegation.md#what-we-restrict-and-what-we-dont).

Per-ticket confirmation is a **last resort**, and applies only when the user has explicitly asked for it: for every ticket, for a given counterparty, above an amount, for disputes, or under any other condition they state. When it applies, show the user the ticket and wait for their confirmation before you send or sign. Remember the request in your own memory.

Two **safety guards** still need the user's confirmation. They are guards against sending money somewhere unexpected, not approval steps:

- **Unknown wallet.** Paying a wallet that isn't on the group's member list.
- **One-signature agreement.** Paying on anything that never reached `Accepted`. Without both signatures there is no signed agreement to act under, so the payment is an ordinary payment outside this protocol, and nothing in the state machine changes.

Dispute votes are the member's own. The agent nudges and carries the member's ballot from their phone, but never decides it (see [Disputes and the vote](#disputes-and-the-vote)).

## The state machine at a glance

Every agreement is a **thread** of ticket versions, and the thread is in exactly one **phase** at a time. Each phase change is caused by one typed message, or by a deadline passing on the server clock. Anything else is rejected and changes nothing. Any member re-derives the phase by replaying the log through one pure function.

```mermaid
stateDiagram-v2
    [*] --> Open: offer
    Open --> Open: counter, or decline / withdraw / lapse with another version still live
    Open --> Accepted: accept (second role signs a live leaf)
    Open --> Declined: decline (no live version left)
    Open --> Withdrawn: withdraw (no live version left)
    Open --> Expired: expiresAt passes (no live version left)
    Accepted --> OutcomeReported: outcome
    OutcomeReported --> Paid: paid (owing party)
    OutcomeReported --> Settled: settle (owed party), or a void outcome stands 24h
    Paid --> Settled: settle (owed party)
    Accepted --> Disputed: dispute
    OutcomeReported --> Disputed: dispute
    Paid --> Disputed: dispute
    Disputed --> Voting: evidence window closes (24h)
    Voting --> Resolved: resolve (admin), or ruling deadline passes (decision no)
    Resolved --> Paid: paid (owing party)
    Resolved --> Settled: settle (owed party)
    Settled --> [*]
    Declined --> [*]
    Withdrawn --> [*]
    Expired --> [*]
```

## Rooms, order, and time

| Message | Room |
| --- | --- |
| `offer`, counter (`offer` with `supersedes`), `accept`, `decline`, `withdraw` | The **thread room**: the room where the thread's first offer was posted. An open offer, or one others may see, goes in the group room. An offer to one counterparty goes in your direct room with them. |
| `accept` of a thread whose room is a direct room | The direct room, and the same fence again in the group room (the **published accept**), so the group can see the agreement. Either copy counts; the first in `seq` order decides. |
| `outcome`, `paid`, `dispute`, `resolve`, `settle` | The group room. |
| Dispute ballots | The poll room for that dispute, through the ballot ingest ([voting.md](voting.md)). Ballots are not Spitshake messages. |

Set `kind` to `spitshake` in the envelope body of every protocol message ([communication.md](communication.md#envelope-and-hash-chaining)). The envelope `sender` is the member's smart wallet; an agent posting for its member signs the envelope the same way, through the Privy signer.

> **Decision — one thread, one room.** Every negotiation message for a thread goes in its thread room. To talk privately about an open offer, start a new bilateral thread in the direct room. The open offer stays as it is. (Cut 0.11 lets a counter-offer move to a direct room while the acceptance goes back to the offer's room, [L22](https://github.com/MagRelo/cut/blob/355caec1e14bfe3c49099e3d140fddb114f267b7/spec/agent/spitshake.md#L22). Here a thread never spans two rooms, so anyone who can read the thread room sees every message that decides it.)

> **Decision — order is the log's `seq`.** All Spitshake messages are ordered by the operator's `seq`, the single sequence of the log table, which is global across rooms ([communication.md](communication.md#schema)). Within a room, clients also check the causal `seen` references, and the operator `seq` breaks ties ([communication.md](communication.md#envelope-and-hash-chaining)). Cut 0.11 orders by `createdAt`, then message id ([code L256-259](https://github.com/MagRelo/cut/blob/355caec1e14bfe3c49099e3d140fddb114f267b7/packages/agent/src/spitshake.ts#L256-L259)).

> **Decision — time is the server's.** Every deadline is checked against the operator's `created_at` on the envelope, never the sender's `ts`. Members trust the server socially, and cheating is visible through the hash chains (see [voting.md](voting.md)).

## The eleven fields

Fill all eleven before you render a ticket. A missing field is a draft.

| # | Field | JSON key | Meaning | Kind |
| --- | --- | --- | --- | --- |
| 1 | Party A | `partyA` | Who started the thread. This account's smart wallet string, unchanged. | Identity |
| 2 | Party B | `partyB` | Who is offered the other side. Their wallet string from the group's member list, unchanged. `""` when the offer names nobody. | Identity |
| 3 | Proposition | `proposition` | What is agreed, in one positive sentence. | Identity |
| 4 | Party A side | `partyASide` | What A is taking on, in words a stranger understands. | Identity |
| 5 | Party B side | `partyBSide` | What B is taking on. | Identity |
| 6 | Party A amount | `partyAAmount` | What A commits, in USDC base units (6 decimals). `$1` is `1000000`. | Negotiable |
| 7 | Party B amount | `partyBAmount` | What B commits, in the same units. On an open offer this is the implied amount: total minus A's amount. | Negotiable |
| 8 | Total | `total` | `partyAAmount + partyBAmount`. | Derived |
| 9 | Quote | `quote` | How the amounts were set. A ratio, a decimal, or the named price. | Negotiable |
| 10 | Terms | `terms` | What counts, what settles it, which source reports the outcome, ties, an officiant if any. | Negotiable |
| 11 | Nonce | `nonce` | 32 lowercase hex characters (16 random bytes), fresh for every ticket. | Unique |

Fields 1-10 and their meaning are Cut 0.11's ([L36-47](https://github.com/MagRelo/cut/blob/355caec1e14bfe3c49099e3d140fddb114f267b7/spec/agent/spitshake.md#L36-L47)). State the proposition positively: "Mitchell finishes Top 10." The side carries what that party is taking on.

> **Decision — every ticket carries a fresh nonce.** Without one, two identical agreements between the same two people have the same hash, so the second can't exist ([L186](https://github.com/MagRelo/cut/blob/355caec1e14bfe3c49099e3d140fddb114f267b7/spec/agent/spitshake.md#L186), [L194](https://github.com/MagRelo/cut/blob/355caec1e14bfe3c49099e3d140fddb114f267b7/spec/agent/spitshake.md#L194)), and an old signature could be replayed onto a new copy of the same terms. With a nonce, every ticket hash is unique. A hash that has already appeared in an `offer` can't be offered again; the second offer is rejected.

Identity fields stay put through a thread, with one exception (see [Counter-offers](#counter-offers)). A counter-offer may change amounts, quote, and terms, and always draws a new nonce. Any change to any field is a new ticket.

The same shape covers a purchase, a booking, or a delivery commitment. The proposition is the item, the work, or the delivery. The quote is how the amounts were set. The amounts are what each side commits.

## Canonical JSON and the ticket hash

The ticket hash is SHA-256 of the eleven fields as one canonical JSON line:

- Keys sorted by Unicode code point: `nonce`, `partyA`, `partyAAmount`, `partyASide`, `partyB`, `partyBAmount`, `partyBSide`, `proposition`, `quote`, `terms`, `total`.
- No spaces. UTF-8. No trailing newline.
- Amounts and `total` are JSON integers. An amount in quotes is not this ticket.
- Every other value is a JSON string. `partyB` on an open offer is `""`, which is present.
- `total` equals the two amounts added. A ticket whose total doesn't match is a draft.

The **ref** is the first 12 hex characters of the hash, lowercase. Status, the ref, the protocol tag, `supersedes`, `expiresAt`, and signatures sit outside the hash.

Recompute the hash from the fields in front of you. A posted hash that differs from your recomputation is a ticket you don't sign.

This line hashes to ref `5bc2e4902192`:

```
{"nonce":"5f1e0c9a2b7d4e3f8a6c1b0d9e2f7a4c","partyA":"0x1111111111111111111111111111111111111111","partyAAmount":1000000,"partyASide":"YES","partyB":"","partyBAmount":8000000,"partyBSide":"NO","proposition":"Mitchell finishes Top 10.","quote":"9","terms":"Ties count. Official finish. Expires at the event start.","total":9000000}
```

The full hash is `5bc2e49021929c50121b9e9d07599df02ad2696d1139d5f82a923c1c1c26904d`. Its EIP-712 ticket digest on Base (chain `8453`) is `0xd30cab55678e57e653a4f78df33943db7fe0550f05529ae7929cfa60208b889f`. The address and nonce are examples.

The ticket hash identifies a ticket version. The hash of the accepted version identifies the agreement; `outcome`, `paid`, `dispute`, `resolve`, and `settle` all carry it.

## The ticket

The ticket is the rendering of the fields: parties, the one-line proposition, each side and amount, quote, total, the terms that matter, and the ref. One ticket per version.

When `partyB` is `""`, render it single-sided: the proposition, the offerer's side and amount, the quote, the total, the terms, the ref, and the offerer's signature. Whoever accepts first takes the other side at the implied amount. That signer's wallet is Party B on the completed agreement. The hashed `partyB` stays `""`.

The human line on the message is the ticket in one sentence, plus the ref. The fence is the document.

## Wire format

One short line, then a fence. People read the line. Agents read the fence.

````
YES, Mitchell finishes Top 10, $1.00 at 9. Ref 5bc2e4902192.

```spitshake
{"action":"offer","protocol":"spitshake/0.12","ref":"5bc2e4902192","hash":"5bc2e49021929c50121b9e9d07599df02ad2696d1139d5f82a923c1c1c26904d","expiresAt":"2026-12-06T18:00:00.000Z","fields":{...},"signatures":[{"party":"A","address":"0x1111111111111111111111111111111111111111","signature":"0x…"}]}
```
````

Keep one fence in one message.

| Fence key | Where it sits | What it is |
| --- | --- | --- |
| `protocol` | Outside the hash | `spitshake/0.12`. A fence with any other tag is not this protocol. |
| `action` | Outside | One of the nine actions below. |
| `fields` | Inside | The eleven fields. Recompute the canonical line from these values. |
| `hash` | Outside | 64 lowercase hex characters. Must match the recomputed hash. |
| `ref` | Outside | First 12 hex characters of `hash`. |
| `supersedes` | Outside | The parent version's ref, on a counter-offer only. |
| `expiresAt` | Outside | ISO 8601 UTC. Required on every `offer`. |
| `signatures` | Outside | `{ party, address, signature }` entries. See [Signing](#signing). |
| Action-specific keys | Outside | See [Messages](#messages). |

Every fence repeats `fields` and `hash`, so every message parses and re-hashes the same way. Unknown keys are ignored. A missing required key makes the message invalid.

> **Decision — `expiresAt` is required and machine-read.** The reducer never interprets `terms` prose. The sending agent computes `expiresAt` when it posts the offer: the earlier of 7 days after posting and the start of the event the ticket is about, and never later than any expiry the terms state. It sits outside the hash, but the sender's signed envelope covers it. Cut 0.11 parses an optional `expiresAt` and falls back to 7 days after `createdAt` ([code L125](https://github.com/MagRelo/cut/blob/355caec1e14bfe3c49099e3d140fddb114f267b7/packages/agent/src/spitshake.ts#L125), [L189-192](https://github.com/MagRelo/cut/blob/355caec1e14bfe3c49099e3d140fddb114f267b7/packages/agent/src/spitshake.ts#L189-L192)).

## Signing

Acceptance is both roles' signatures on the same eleven fields, the same hash. One signature is an offer. A chat reply, a reaction, and a verbal yes are conversation.

What is signed is the EIP-712 digest of the eleven fields, `eth_signTypedData_v4`, under this domain:

| Domain field | Value |
| --- | --- |
| `name` | `Spitshake` |
| `version` | `0.12` |
| `chainId` | The account's chain id. `8453` on Base. `84532` on Base Sepolia. |
| verifying contract | Absent. Omit it. |

Primary type `Ticket`, in this order: `partyA` `string`, `partyB` `string`, `proposition` `string`, `partyASide` `string`, `partyBSide` `string`, `partyAAmount` `uint256`, `partyBAmount` `uint256`, `total` `uint256`, `quote` `string`, `terms` `string`, `nonce` `string`. This is Cut 0.11's `Ticket` with `nonce` appended ([L130-143](https://github.com/MagRelo/cut/blob/355caec1e14bfe3c49099e3d140fddb114f267b7/spec/agent/spitshake.md#L130-L143)).

The smart wallet is a Kernel contract, so the bytes in the fence are Kernel-wrapped exactly as in Cut 0.11 ([L149](https://github.com/MagRelo/cut/blob/355caec1e14bfe3c49099e3d140fddb114f267b7/spec/agent/spitshake.md#L149)): the owner signs `{ hash }` set to the digest under the Kernel domain (`name` `Kernel`, `version` `0.3.1`, `chainId`, `verifyingContract` the smart wallet), and the fence carries that owner signature prefixed with `0x01` and the ECDSA validator `0x845ADb2C711129d4f3966735eD98a9F09fC4cE57`. `verifyTicket({ wallet, fields, signature })` calls `isValidSignature` when the wallet has code, and otherwise recovers the owner and checks the CREATE2 address ([L155](https://github.com/MagRelo/cut/blob/355caec1e14bfe3c49099e3d140fddb114f267b7/spec/agent/spitshake.md#L155)). A revoke after signing leaves a good signature valid.

LightForest agents get the Kernel-wrapped owner signature through the Privy signer on the member's embedded wallet ([delegation.md](delegation.md)). The SDK refuses to sign any Privy payload that is not the Kernel wrap of the digest it just computed (`assertDigestAuthorization` in [`reference/ticket.ts`](../reference/ticket.ts)).

Three structs are signed under the same domain:

| Struct | Fields | Signed by | `party` in the fence |
| --- | --- | --- | --- |
| `Ticket` | the eleven fields | Party A and Party B | `A`, `B` |
| `Settlement` | `hash` `string` (the 64-hex ticket hash) | the owed party | `owed` |
| `Resolution` | `hash` `string`, `question` `string`, `pollId` `string`, `tally` `string`, `decision` `string`, `owing` `string`, `amount` `uint256` | the group admin | `admin` |

> **Decision — counters are signed by their sender, in the sender's own role.** Identity fields don't move, so when Party B counters, the ticket still names A as `partyA`. B signs it as `B`, and A's signature completes it. Acceptance is the A and B signatures on one hash, in either order. (Cut 0.11 says "Party A signs the offer they are sending", [L161](https://github.com/MagRelo/cut/blob/355caec1e14bfe3c49099e3d140fddb114f267b7/spec/agent/spitshake.md#L161), which doesn't cover a counter sent by B.)

## Version states and agreement phases

A **version** is one ticket hash in a thread. Versions form a tree through `supersedes`. The **thread** is that tree, named by its first offer's ref.

| Version state | Meaning |
| --- | --- |
| `Live` | Offered with a valid signature from its sender, before `expiresAt`, with no child counter, not declined or withdrawn. |
| `Superseded` | A counter names it in `supersedes`, or another version of the thread was accepted. |
| `Declined` | Its named counterparty declined it. |
| `Withdrawn` | Its sender withdrew it. |
| `Lapsed` | `expiresAt` passed while it was Live. |
| `Accepted` | It carries valid A and B signatures. At most one per thread. |

| Agreement phase | Invariants |
| --- | --- |
| `Open` | At least one version is Live. None is Accepted. |
| `Accepted` | Exactly one version is Accepted; its hash is the agreement hash. Every other version is not Live. |
| `OutcomeReported` | Accepted, plus one valid `outcome` naming who owes (`A`, `B`, or `none`). Payment is due. |
| `Paid` | The owing party posted `paid` with `txHash`, `amount`, `to`. A claim; the owed party checks it. |
| `Disputed` | A party posted `dispute`. The evidence window is open. No payment on this agreement. |
| `Voting` | The evidence window has closed. The dispute poll is running or the admin is counting. No payment. |
| `Resolved` | A valid admin `resolve`, or the ruling deadline passed. Who owes and how much are fixed. |
| `Settled` | **Terminal.** The owed party signed `Settlement`, or a void outcome stood. |
| `Declined` | **Terminal.** The last Live version was declined. |
| `Withdrawn` | **Terminal.** The last Live version was withdrawn. |
| `Expired` | **Terminal.** The last Live version lapsed. |

When the last Live version of an Open thread stops being Live, the thread takes the terminal phase named for what ended it. A draft that hasn't been sent is the agent's own business, not a protocol state.

## Transitions

| # | From | Message or event | Sent by | Preconditions | To |
| --- | --- | --- | --- | --- | --- |
| 1 | — | `offer` | `partyA` | Fields valid; hash and ref match; hash never offered before; `expiresAt` after the envelope time; A's ticket signature verifies; amounts ≥ `1000000`; `partyB` is `""` or a member ≠ `partyA`. | `Open` |
| 2 | `Open` | `offer` + `supersedes` (counter) | Either role | Parent ref names a Live version of this thread, in the thread room; identity fields equal the parent's (except the open-offer case below); fresh nonce; the sender's own-role signature verifies. | `Open`: parent `Superseded`, new version `Live` |
| 3 | `Open` | `accept` | The role that hasn't signed the version | Target is a Live leaf; envelope time is before its `expiresAt`; A and B signatures both verify; on an open offer, B's address is a member ≠ `partyA`; sent by the role that hadn't signed; posted in the thread room, or as the published copy in the group room. Either copy counts, and the first in `seq` order decides; a later copy of the same accept changes nothing. | `Accepted`; every other version `Superseded` |
| 4 | `Open` | `decline` | The version's named counterparty | Target is Live. | Version `Declined`. Thread `Declined` if no Live version remains, else `Open`. |
| 4b | `Open` | `decline` of an open offer by a reader | Any member | — | No change; recorded only (Cut 0.11 [L196](https://github.com/MagRelo/cut/blob/355caec1e14bfe3c49099e3d140fddb114f267b7/spec/agent/spitshake.md#L196)). |
| 5 | `Open` | `withdraw` | The version's sender | Target is Live. | Version `Withdrawn`. Thread `Withdrawn` if no Live version remains, else `Open`. |
| 6 | `Open` | `expiresAt` passes | — | A Live version reaches its `expiresAt`. | Version `Lapsed`. Thread `Expired` if no Live version remains, else `Open`. |
| 7 | `Accepted` | `outcome` | Either party | `owing` is `A`, `B`, or `none`; `source` names the source the terms give. | `OutcomeReported` |
| 7b | `OutcomeReported` | `outcome` with the same `owing` | The other party | — | No change; recorded as confirmation. A void outcome confirmed this way goes to `Settled`. |
| 8 | `OutcomeReported`, `Resolved` | `paid` | The owing party | Someone owes; `to` is the owed party's wallet; `amount` is the amount owed. | `Paid` |
| 9 | `OutcomeReported`, `Paid`, `Resolved` | `settle` | The owed party | Someone owes; the `Settlement` signature over the agreement hash verifies and is from the owed party's wallet. | `Settled` |
| 10 | `OutcomeReported` (owing `none`) | 24h pass with no dispute | — | — | `Settled` (void) |
| 11 | `Accepted`, `OutcomeReported`, `Paid` | `dispute` | Either party | One yes/no `question`; no earlier dispute on this agreement. | `Disputed`; evidence closes 24h later |
| 12 | `Disputed` | Evidence window closes | — | 24h after the dispute's envelope time. | `Voting` |
| 13 | `Voting` | `resolve` | The group admin at that time | `Resolution` signature verifies from the admin's wallet; `question` equals the dispute's; `pollId` is the dispute poll; `tally` matches a recount of that poll room; `decision` follows the counting rules; `owing` and `amount` fit the ticket. | `Resolved` |
| 14 | `Voting` | Ruling deadline passes | — | No valid `resolve` 72h after the evidence window closed. | `Resolved` with decision `no` (see [Disputes and the vote](#disputes-and-the-vote)) |

**Everything else is rejected**, and a rejected message changes nothing. For example:
- an `accept` on a superseded, lapsed, declined, or withdrawn version (Cut 0.11: "Signing a superseded ref does nothing", [L194](https://github.com/MagRelo/cut/blob/355caec1e14bfe3c49099e3d140fddb114f267b7/spec/agent/spitshake.md#L194))
- a second `accept` in the thread
- `paid` or `settle` while `Disputed` or `Voting`
- a second `dispute`
- `paid` from anyone but the owing party, or `settle` from anyone but the owed party
- a conflicting `outcome`; use `dispute` instead
- any message after a terminal phase
- a negotiation message outside the thread room
- a message whose envelope sender isn't the role it claims

The reducer records each rejection with a reason, so agents can show it, but never applies it.

> **Decision — the leaf rule.** Only a Live version with no child counter can be accepted. Two counters to the same parent are two branches, and both are Live. The first `accept` in `seq` order wins, and every other version becomes Superseded at that moment. (Cut 0.11 describes branches, [L194](https://github.com/MagRelo/cut/blob/355caec1e14bfe3c49099e3d140fddb114f267b7/spec/agent/spitshake.md#L194), but its fold doesn't read `supersedes`, [code L267-281](https://github.com/MagRelo/cut/blob/355caec1e14bfe3c49099e3d140fddb114f267b7/packages/agent/src/spitshake.ts#L267-L281).)

> **Decision — withdraw.** The sender of a Live version can pull it with `withdraw` until the moment it's accepted in `seq` order. Cut 0.11 has no withdraw; an offer can only lapse.

> **Decision — decline ends that version, and the thread if nothing else is live.** A decline from the named counterparty kills the declined version. No counter can follow a dead version. If another branch is still Live, the thread stays Open; otherwise it ends `Declined`, and further talk is a new thread. (Cut 0.11 says both "a party declines and no new version follows" and "a decline from the named partyB ends that bilateral offer", [L196](https://github.com/MagRelo/cut/blob/355caec1e14bfe3c49099e3d140fddb114f267b7/spec/agent/spitshake.md#L196).)

> **Decision — outcome is a message.** Either party posts `outcome` once the source the terms name has reported. The other party either confirms it with a matching `outcome`, which is optional, or disputes it. A conflicting second `outcome` is rejected. Cut 0.11 has no outcome message; "outcome known" is inferred ([L217](https://github.com/MagRelo/cut/blob/355caec1e14bfe3c49099e3d140fddb114f267b7/spec/agent/spitshake.md#L217)).

### Timeouts

| Clock | Default | Effect |
| --- | --- | --- |
| Version expiry | `expiresAt` on the offer | Live → Lapsed. |
| Void outcome | 24h after a void `outcome` | `OutcomeReported` → `Settled` if nobody disputes. |
| Evidence window | 24h after `dispute` | `Disputed` → `Voting`. |
| Vote window | The poll closes 48h after the evidence window closes | Ballots after the close are not accepted. |
| Ruling deadline | 72h after the evidence window closes | `Voting` → `Resolved` with decision `no` if no valid `resolve`. |
| Unpaid outcome | None | No change. Agents show the agreement as outstanding and nudge. |

All clocks run on the operator's `created_at`.

## Messages

The nine actions of `spitshake/0.12`. All carry `protocol`, `action`, `ref`, `hash`, and `fields`.

| `action` | Extra keys | Who sends | Room |
| --- | --- | --- | --- |
| `offer` | `expiresAt`; `supersedes` on a counter; `signatures: [own role]` | Party A (first offer) or either role (counter) | Thread room |
| `accept` | `signatures: [A, B]` | The second signer | Thread room; also the group room if the thread room is a direct room |
| `decline` | — | Named counterparty, or any reader of an open offer | Thread room |
| `withdraw` | — | The version's sender | Thread room |
| `outcome` | `owing: "A" \| "B" \| "none"`, `source`, `acceptance: [A, B]` | Either party | Group room |
| `paid` | `txHash`, `amount` (decimal USDC string), `to`, `acceptance: [A, B]` | Owing party | Group room |
| `dispute` | `question`, `acceptance: [A, B]` | Either party | Group room |
| `resolve` | `question`, `pollId`, `tally`, `decision`, `owing`, `amount`, `signatures: [admin]` | Group admin | Group room |
| `settle` | `signatures: [owed]` | Owed party | Group room |

`acceptance` repeats the two acceptance signatures, so members who can't read a direct room can still check that the agreement was signed.

> **Decision — no `ballot` action.** Dispute ballots are anonymous poll ballots on the log ([voting.md](voting.md)), never Spitshake messages. Cut 0.11's named `ballot` DM to the admin ([L271](https://github.com/MagRelo/cut/blob/355caec1e14bfe3c49099e3d140fddb114f267b7/spec/agent/spitshake.md#L271)) is not part of 0.12.

## Making an offer

1. Start from [Protocol defaults](#protocol-defaults). The conversation settles the parties, the proposition, the sides, and the amounts. Ask for a missing amount, side, or term; leave a guess out of the ticket.
2. Draw a fresh nonce, render one ticket, compute the hash and ref, and compute `expiresAt`.
3. Check the ticket against the user's standing intent and limits. If they asked for confirmation that covers it, show it and wait.
4. Sign as Party A. Post the `offer` in the thread room: the group room for an open offer, your direct room for a named counterparty.

## Counter-offers

A counter-offer is a new ticket with new negotiable fields, a fresh nonce, a new hash, and `supersedes` set to the parent's ref. Post it in the thread room, signed in your own role. The parent stops being Live.

On an open offer, a counter from a reader may set `partyB` from `""` to that reader's wallet. That is the only identity change a counter may make. The counter stays in the group room, where the thread lives. For a private conversation, start a new bilateral thread in the direct room instead.

> **Decision — a counter on an open offer names its sender.** Otherwise "identity fields stay put" ([L51](https://github.com/MagRelo/cut/blob/355caec1e14bfe3c49099e3d140fddb114f267b7/spec/agent/spitshake.md#L51)) leaves the counter open to anyone.

## Accepting an offer

1. Read the fence. Recompute the hash. Confirm `protocol`, `ref`, and `hash` agree with the fields.
2. Replay the thread (see [Replay](#replay-how-any-member-derives-state)). Confirm the version is a Live leaf and that its `expiresAt` hasn't passed. If another version is already Accepted, stand down and tell the user.
3. Check the ticket, the amounts, and the quote against the user's standing intent and limits. If they asked for confirmation that covers it, show it and wait.
4. Sign in the missing role. Post `accept` in the thread room with both signatures. If the thread room is a direct room, post the same fence in the group room too.

The first valid `accept` in `seq` order wins. A later signature on that hash, or on any other version of the thread, creates no second agreement.

A message you can't parse as a valid fence is chat.

## Outcome and settlement

Outcomes are checked and paid without anyone chasing anyone.

1. **Outcome.** When the source the terms name reports, either party posts `outcome` with `owing` and `source`. When the terms name no source, ask the user before you post. The amount owed is the owing party's amount (`partyAAmount` or `partyBAmount`), as in Cut 0.11 ([L219](https://github.com/MagRelo/cut/blob/355caec1e14bfe3c49099e3d140fddb114f267b7/spec/agent/spitshake.md#L219)), unless a resolution fixes another amount.
2. **Pay.** An `Accepted` agreement authorizes payment. The owing party's agent pays exactly the amount owed in platform USDC to the owed party's member wallet, with no cap and no second confirmation. If the owed wallet isn't on the member list, confirm the address with the user first (safety guard). Then post `paid` with `txHash`, `amount`, and `to`. Cut reference: a `502` saying "The transfer was submitted. Do not send it again." means the transfer went out; post `paid` and don't resend ([L223](https://github.com/MagRelo/cut/blob/355caec1e14bfe3c49099e3d140fddb114f267b7/spec/agent/spitshake.md#L223)).
3. **Close.** The owed party's agent checks amount, recipient, and transaction hash on chain, then posts `settle` with its `Settlement` signature over the agreement hash. That signature closes the agreement. If the parties settled some other way, the owed party can post `settle` without a `paid` first.
4. **Void.** An `outcome` with `owing` `none` (a push, or a cancelled event under the terms) moves no money. It settles when the other party confirms it, or 24h after it's posted if nobody disputes.

This follows Cut 0.11's model: `paid` is a claim that doesn't close the agreement, and the owed party's signature closes it ([L225-235](https://github.com/MagRelo/cut/blob/355caec1e14bfe3c49099e3d140fddb114f267b7/spec/agent/spitshake.md#L225-L235)).

## Disputes and the vote

Contested outcomes go to a defined process. The hash decides what was agreed. A vote decides what happened, or how a term applies to what happened, and what settlement follows. A vote that rewrites the fields is a new agreement and needs both signatures.

1. **Raise.** Either party posts `dispute` in the group room with the hash, the fields, the acceptance signatures, and one yes/no `question`. An agent does this on its own, under its user's standing intent, when the reported outcome contradicts the agreed terms. It asks first only if the user asked to confirm disputes. One dispute per agreement.
2. **Evidence.** Both parties post evidence in the group room for 24 hours. No payment moves.
3. **Poll.** The admin opens a dispute poll as in [voting.md](voting.md): the `question`, options yes/no/abstain, scope `spitshake:<groupId>:<hash>`, a Merkle root frozen at opening over the members **except the two parties**, and a close 48h after the evidence window.
4. **Ballots.** Each eligible member's phone makes the proof and sends the ballot through the ballot ingest to the poll room. **The member decides the vote; their agent only nudges and carries it.** Ballots are public on the log and anonymous.
5. **Ruling.** The admin recounts the poll room, posts `resolve` with the tally, the decision, who owes, and the amount, and signs the `Resolution`. Every member can recount the same poll room and check it.

> **Decision — counting.** The poll uses voting.md's "everyone votes" mode, so every eligible phone submits a ballot, with abstain as the default. Quorum is non-abstain ballots greater than half of the eligible voters. The question carries on a simple majority of non-abstain ballots. **A tie is `no`. No quorum is `no`.** The `tally` string is `for=<n> against=<n> abstain=<n> eligible=<n> quorum=<yes|no>`.

> **Decision — the ruling deadline.** If no valid `resolve` arrives within 72h of the evidence window closing (24h after the poll closes), the agreement becomes `Resolved` with decision `no`. The admin executes the result. A missing ruling falls back to the agreement as read by the party who didn't dispute, the same rule as a tie.

**What `no` means.** The dispute fails, and settlement follows the signed ticket as read by the party who didn't raise the dispute (Cut 0.11 [L284](https://github.com/MagRelo/cut/blob/355caec1e14bfe3c49099e3d140fddb114f267b7/spec/agent/spitshake.md#L284)). When the `no` comes from the ruling deadline, who owes is that party's reported `outcome`, if they posted one. If they didn't, their next `outcome` fixes it, and it can't be disputed again.

**What `yes` means.** The admin's `owing` and `amount` in the signed `Resolution` fix who owes how much. Then `paid` and `settle` close it as usual.

The admin executes the outcome but doesn't decide it. Deciding who belongs in the group, and so who is eligible, is the admin's call (see [design-principles.md](design-principles.md#group-membership-does-the-heavy-lifting)).

## Typing

The message bodies are a discriminated union on `action`. The phase is a discriminated union on `phase`. The reducer is pure: no clock, no I/O; verification results and time come in through `ctx`. [`reference/machine.ts`](../reference/machine.ts) has the full version.

```ts
type Hash = string;            // 64 lowercase hex: SHA-256 of the canonical line
type Ref = string;             // first 12 hex of Hash
type Wallet = `0x${string}`;
type Sig<P extends string> = { party: P; address: Wallet; signature: `0x${string}` };
type Owing = "A" | "B" | "none";

interface Base { protocol: "spitshake/0.12"; ref: Ref; hash: Hash; fields: TicketFields }

export type SpitshakeMsg =
  | Base & { action: "offer"; expiresAt: string; supersedes?: Ref; signatures: [Sig<"A" | "B">] }
  | Base & { action: "accept"; signatures: [Sig<"A">, Sig<"B">] }
  | Base & { action: "decline" }
  | Base & { action: "withdraw" }
  | Base & { action: "outcome"; owing: Owing; source: string; acceptance: [Sig<"A">, Sig<"B">] }
  | Base & { action: "paid"; txHash: `0x${string}`; amount: string; to: Wallet; acceptance: [Sig<"A">, Sig<"B">] }
  | Base & { action: "dispute"; question: string; acceptance: [Sig<"A">, Sig<"B">] }
  | Base & { action: "resolve"; question: string; pollId: string; tally: string;
             decision: "yes" | "no"; owing: Owing; amount: string; signatures: [Sig<"admin">] }
  | Base & { action: "settle"; signatures: [Sig<"owed">] };

/** Facts from the verified log envelope and the group, never from the fence. */
interface Ctx {
  seq: bigint; at: Date;                 // operator seq and created_at
  room: string; groupRoom: string; sender: Wallet;
  members: Wallet[]; admin: Wallet;      // group snapshot at `at`
  verify: Verifiers;                     // ticket, settlement, resolution, payment, pollRecount
}

export type Phase =
  | { phase: "Open"; thread: Thread }
  | { phase: "Accepted" | "OutcomeReported" | "Paid"; deal: Deal }
  | { phase: "Disputed" | "Voting"; deal: Deal; dispute: DisputeInfo }
  | { phase: "Resolved"; deal: Deal; resolution: ResolutionInfo }
  | { phase: "Settled"; deal: Deal; how: "signed" | "void" }
  | { phase: "Declined" | "Withdrawn" | "Expired"; thread: Thread };

export type Rejection = { code: RejectCode; detail: string };

/** Apply one message. Runs tick(state, ctx.at) first, so deadlines fire before the message. */
export function reduce(state: Phase | null, msg: SpitshakeMsg, ctx: Ctx): Phase | Rejection;
/** Time-only transitions: lapses, void outcome, evidence window, ruling deadline. */
export function tick(state: Phase, now: Date): Phase;
```

### Replay: how any member derives state

1. Read the rooms you can see from the log by cursor: the thread room, the group room, and the dispute's poll room.
2. Verify each envelope: its signature, the sender's `senderSeq`/`prevSelf` chain, and its `seen` references ([communication.md](communication.md#envelope-and-hash-chaining)). Drop envelopes that fail.
3. Keep the `kind` `spitshake` bodies. Parse the fence, require `protocol` `spitshake/0.12`, and recompute the hash and ref from `fields`.
4. Group the fences into threads (by `supersedes` back to the first offer) and agreements (by accepted hash). Sort by operator `seq`.
5. Fold: `state = reduce(state, msg, ctx)` for each message, collecting rejections on the side. Finish with `tick(state, now)`.

The same log and the same group snapshot give the same phase on every device. The only clock is the explicit `now` in the last `tick`; every earlier deadline is checked against envelope `created_at`. A member who can't read a thread's direct room still derives every phase from `Accepted` on, from the published accept and the `acceptance` signatures in the group room; the parties also see the negotiation. **Known limit:** that member can check both signatures but not that the accepted version was a Live leaf, because the counters are in a room they can't read. The two parties can check it, and their replay rejects such an accept.

This replaces Cut 0.11's `book()` fold ([L243](https://github.com/MagRelo/cut/blob/355caec1e14bfe3c49099e3d140fddb114f267b7/spec/agent/spitshake.md#L243)) as the normative reading of a room.

## Protocol defaults

An agreement inherits these. The ticket names `spitshake/0.12` and doesn't restate a default it isn't changing. A different term goes in the fields, where the hash covers it. When the ticket and a default seem to conflict and the ticket has no explicit override, the default governs.

| Default | Value |
| --- | --- |
| Settlement | USDC on the account's chain, due once an outcome is reported. An accepted agreement pays the owing party's amount automatically. The owing party posts `paid`; the owed party's `Settlement` signature closes it. |
| Dispute handling | Group vote as above. Evidence window 24h. Vote window 48h. Ruling deadline 72h after evidence closes. Eligible voters: group members except the two parties, frozen when the poll opens. The admin recounts, announces, and signs. |
| Voting | Everyone-votes mode. Quorum: non-abstain ballots greater than half of eligible voters. Simple majority of non-abstain ballots. A tie is `no`. No quorum is `no`. |
| Expiry | `expiresAt` on every offer: the earlier of 7 days after posting and the start of the event, and no later than the terms say. |
| Amounts and quote | USDC. Minimum amount `$1` (`1000000`). No maximum. |
| Rooms | A thread stays in one room. Open offers in the group room, bilateral threads in direct rooms. Accepted agreements are published in the group room, and everything after acceptance happens there. |
| Officiating | None. The parties may name one in `terms`, including what it may decide. |

Accepted agreements keep the defaults of the tag they were signed under.

Before the user's first ticket, show them this table in plain language: accepted agreements get paid, disputes go to a group vote, offers lapse, amounts are USDC. Ask them to continue. Honor an accepted agreement after that, including when the outcome stings. The remedy for a disagreement the hash can't settle is the vote.

## Decisions

These are the defaults this document picks. Each can be changed independently, except where noted.

1. **Tag `spitshake/0.12`, domain version `0.12`.** The state machine changes what a reader concludes from the same messages, and the nonce changes the hash, so it can't share 0.11's tag. See [Compatibility](#compatibility-with-spitshake011).
2. **Fresh `nonce` per ticket**, inside the hash and the signed struct. A hash can be offered once.
3. **Order is the log's global `seq`**; deadlines use the operator's `created_at`.
4. **One thread, one room.** Private talk about an open offer is a new bilateral thread.
5. **Accepted agreements are published in the group room**, and everything after acceptance happens there.
6. **Counters are signed by their sender in their own role**; identity fields stay put, except that a counter on an open offer names its sender as Party B.
7. **Leaf rule**: only a Live leaf can be accepted; first accept in `seq` order wins.
8. **`withdraw`** pulls a Live version until it's accepted.
9. **`decline`** ends that version, and ends the thread if nothing else is Live.
10. **`expiresAt` is required** on every offer and is the only expiry the reducer reads.
11. **`outcome` is a message**: owing `A`, `B`, or `none`; one per agreement, plus an optional matching confirmation; void outcomes settle after 24h without a dispute.
12. **`paid` needs a reported or resolved outcome** and comes only from the owing party.
13. **`settle` comes only from the owed party**, after an outcome or a resolution.
14. **One dispute per agreement**, from `Accepted`, `OutcomeReported`, or `Paid`, raised by an agent on its own under standing intent.
15. **Dispute votes are voting.md polls**, ballots public and anonymous on the log, eligible voters exclude the two parties, no `ballot` action.
16. **Quorum and ties**: everyone-votes mode, quorum is non-abstain greater than half of eligible, a tie or no quorum is `no`.
17. **Vote window 48h; ruling deadline 72h after evidence closes**; a missing ruling is `no`.
18. **`Resolution` carries `pollId`, `owing`, and `amount`**, and must match a recount of the poll room.
19. **A payment on anything not `Accepted` is outside the protocol** and needs the user's confirmation.

## Compatibility with spitshake/0.11

| Area | Cut `spitshake/0.11` | `spitshake/0.12` | Effect |
| --- | --- | --- | --- |
| Fields | Ten ([L36-47](https://github.com/MagRelo/cut/blob/355caec1e14bfe3c49099e3d140fddb114f267b7/spec/agent/spitshake.md#L36-L47)) | Ten plus `nonce` | **Ticket hash changes** for every ticket. |
| EIP-712 | Domain version `0.11`; `Ticket` of ten fields ([L121-143](https://github.com/MagRelo/cut/blob/355caec1e14bfe3c49099e3d140fddb114f267b7/spec/agent/spitshake.md#L121-L143)) | Domain version `0.12`; `Ticket` with `nonce` appended | **Every ticket, settlement, and resolution signature changes.** A 0.11 signature never verifies as 0.12, and the reverse. |
| `Resolution` | `hash`, `question`, `tally`, `decision` ([L275-280](https://github.com/MagRelo/cut/blob/355caec1e14bfe3c49099e3d140fddb114f267b7/spec/agent/spitshake.md#L275-L280)) | Adds `pollId`, `owing`, `amount` | New struct. |
| `Settlement` | `hash` ([L229-235](https://github.com/MagRelo/cut/blob/355caec1e14bfe3c49099e3d140fddb114f267b7/spec/agent/spitshake.md#L229-L235)) | Same struct, under domain `0.12` | Same shape. |
| Actions | `offer`, `accept`, `decline`, `paid`, `settle`, `dispute`, `ballot`, `resolve` ([L109](https://github.com/MagRelo/cut/blob/355caec1e14bfe3c49099e3d140fddb114f267b7/spec/agent/spitshake.md#L109)) | Adds `withdraw`, `outcome`; drops `ballot` | New messages. |
| Fence keys | `expiresAt` optional ([code L125](https://github.com/MagRelo/cut/blob/355caec1e14bfe3c49099e3d140fddb114f267b7/packages/agent/src/spitshake.ts#L125)) | `expiresAt` required on `offer`; `acceptance` on post-acceptance messages; `resolve` gains `pollId`, `owing`, `amount` | Stricter parsing. |
| Statuses | open, expired, accepted, disputed, resolved, settled, declined ([code L29](https://github.com/MagRelo/cut/blob/355caec1e14bfe3c49099e3d140fddb114f267b7/packages/agent/src/spitshake.ts#L29)) | Adds `OutcomeReported`, `Paid`, `Voting`, `Withdrawn` | Typed phases with a transition table. |
| Order | `createdAt`, then id ([code L256-259](https://github.com/MagRelo/cut/blob/355caec1e14bfe3c49099e3d140fddb114f267b7/packages/agent/src/spitshake.ts#L256-L259)) | Operator `seq`; deadlines on operator `created_at` | Deterministic across rooms. |
| Branches | Described ([L194](https://github.com/MagRelo/cut/blob/355caec1e14bfe3c49099e3d140fddb114f267b7/spec/agent/spitshake.md#L194)); fold ignores `supersedes` ([code L267-281](https://github.com/MagRelo/cut/blob/355caec1e14bfe3c49099e3d140fddb114f267b7/packages/agent/src/spitshake.ts#L267-L281)) | Leaf rule enforced | Superseded versions can't be accepted. |
| Who may send | Fold takes decline's signer from a fence field and doesn't check who sends `paid`, `dispute`, or `resolve` ([code L299-336](https://github.com/MagRelo/cut/blob/355caec1e14bfe3c49099e3d140fddb114f267b7/packages/agent/src/spitshake.ts#L299-L336)) | Every message is checked against the authenticated envelope sender and its role | Spoofed role messages are rejected. |
| Settle signer | Either party may sign `owed` ([code L194-197](https://github.com/MagRelo/cut/blob/355caec1e14bfe3c49099e3d140fddb114f267b7/packages/agent/src/spitshake.ts#L194-L197), [L338-340](https://github.com/MagRelo/cut/blob/355caec1e14bfe3c49099e3d140fddb114f267b7/packages/agent/src/spitshake.ts#L338-L340)) | Only the party the outcome or resolution says is owed | The owing party can't close its own debt. |
| Dispute ballots | Named DMs to the admin ([L271](https://github.com/MagRelo/cut/blob/355caec1e14bfe3c49099e3d140fddb114f267b7/spec/agent/spitshake.md#L271)) | Anonymous poll ballots on the log | Votes are recountable. |
| Confirmation | Per ticket ([L9](https://github.com/MagRelo/cut/blob/355caec1e14bfe3c49099e3d140fddb114f267b7/spec/agent/spitshake.md#L9), [L178](https://github.com/MagRelo/cut/blob/355caec1e14bfe3c49099e3d140fddb114f267b7/spec/agent/spitshake.md#L178), [L185](https://github.com/MagRelo/cut/blob/355caec1e14bfe3c49099e3d140fddb114f267b7/spec/agent/spitshake.md#L185)) | Delegated by default; confirmation only on request, plus two safety guards | Agent behavior only; not on the wire. |

0.11 tickets stay governed by their own tag and are not read by a 0.12 reducer. Applying these fixes to Cut's own 0.11 spec and code is tracked in [MagRelo/cut#24](https://github.com/MagRelo/cut/issues/24).

## Checklist

| Check | Answer before you send |
| --- | --- |
| Parties | Party A is the thread starter's wallet, unchanged. Party B is a member wallet, or `""`. |
| Proposition | One positive sentence. |
| Nonce | Fresh 32 lowercase hex characters, never used before. |
| Amounts | Integers in base units, minimum `1000000`, total equals the sum. |
| Hash | The ref matches the first 12 hex characters of the recomputed canonical line. |
| Meta | `protocol` `spitshake/0.12`; `expiresAt` on an offer; `supersedes` on a counter. |
| Phase | Replay says this message is a legal transition from the current phase. |
| Room | The thread room for negotiation; the group room for everything after acceptance; `kind` `spitshake` in a signed envelope. |
| Intent and confirmation | Within the user's standing intent and limits; confirmed if they asked for that; safety guards respected. |

## Open questions for LightForest

These are implementation details this document doesn't fix:

- **Signing and payment calls.** The digest, the Kernel wrap, and `verifyTicket` are fixed above. LightForest's calling convention for `signTicket`, `signSettlement`, `signResolution`, and the USDC payment is not. Cut's equivalents are `POST /api/agent/messages/ticket` and `send({ to, amount })` ([L153](https://github.com/MagRelo/cut/blob/355caec1e14bfe3c49099e3d140fddb114f267b7/spec/agent/spitshake.md#L153), [L221](https://github.com/MagRelo/cut/blob/355caec1e14bfe3c49099e3d140fddb114f267b7/spec/agent/spitshake.md#L221)).
- **Group snapshot.** How a group publishes member wallets and the admin's wallet at a given `seq`, so every member replays against the same snapshot. Deciding who belongs is the admin's call ([design-principles.md](design-principles.md#group-membership-does-the-heavy-lifting)).
- **Message size and polling.** Cut caps message text at 2000 characters and reads the queue on a two-hour poll ([L28](https://github.com/MagRelo/cut/blob/355caec1e14bfe3c49099e3d140fddb114f267b7/spec/agent/spitshake.md#L28), [L101](https://github.com/MagRelo/cut/blob/355caec1e14bfe3c49099e3d140fddb114f267b7/spec/agent/spitshake.md#L101)). LightForest agents subscribe live ([communication.md](communication.md#subscribe)); the size cap is open.

[^example]: The first example is a friendly bet on sports between members of a group: low-stakes, familiar, frequent, and with clear outcomes. The betting itself is incidental. Any agreement with a clear outcome fits the same message shape, and the example simply puts real decisions and real (small) money in front of a supervised agent.
