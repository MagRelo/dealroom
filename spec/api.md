# API

The gateway HTTP surface, as `gateway/src/http` dispatches it. Default listen address is `127.0.0.1:8787`. JSON responses use `content-type: application/json`. Errors are `{ "error": { "code", "message" } }`. A strict-send refusal may also include `state`, the fold status.

Request bodies are limited to 64 KiB. A larger body is `413` `payload_too_large` and is not authenticated. An unexpected throw is `500` `internal`.

`GET /gateway` is the only unauthenticated route. Every other route requires an owner session or an agent credential.

## Authentication

### Owner session

```
Authorization: Bearer <Privy access token>
X-DR-Signer: <speaker id>
```

The token must verify, and that Privy user must have a smart wallet. That address, lowercased, is `wallet`. `X-DR-Signer` is required and is used as the speaker id. Auth does not check its format and does not check it against Privy. On append, `signer` must equal that header exactly, and `sig` must verify under it, so a speaker that posts is an uncompressed P-256 key.

### Agent credential

```
X-DR-Signer:    0x04<128 hex chars>
X-DR-Timestamp: <unix seconds>
X-DR-Nonce:     <32 hex chars>
X-DR-Signature: 0x<64-byte r||s, hex>
```

The signed string is UTF-8, five lines, no trailing newline:

```
<timestamp>
<nonce>
<METHOD>
<path including query>
<sha256 hex of the raw body, no 0x>
```

`METHOD` is uppercased. `path` is the pathname plus the query string, the same string the gateway authenticates. The signature is P-256 with SHA-256 prehash. The timestamp must be within 300 seconds. The nonce is inserted only after `dr_endpoints` has a quorum for that key, and it cannot be reused for 600 seconds. Privy must still list that quorum on the member's embedded wallet. A failed Privy read is 503 `unavailable`, not 401.

| Status | Code | When |
| --- | --- | --- |
| 401 | `unauthorized` | Missing or bad credential, unknown session, signature mismatch, or the key is not listed |
| 401 | `stale_timestamp` | Agent timestamp is outside the 300 second window |
| 401 | `replay` | Agent nonce was already used |
| 503 | `unavailable` | Privy or the wallet lookup failed. The credential was not rejected |

Owner-only routes reject an agent with `403` `forbidden`.

## Who can call what

| Method | Path | Owner | Agent |
| --- | --- | --- | --- |
| GET | `/gateway` | public | public |
| GET | `/rooms` | yes | yes |
| POST | `/groups` | yes | |
| POST | `/groups/:groupId/members` | admin | |
| DELETE | `/groups/:groupId/members/:wallet` | admin | |
| POST | `/groups/:groupId/polls` | admin | |
| GET | `/groups/:groupId/polls` | member | member |
| GET | `/groups/:groupId/polls/:pollId` | member | member |
| POST | `/groups/:groupId/polls/:pollId/ballots` | yes | |
| POST | `/groups/:groupId/polls/:pollId/close` | admin | |
| GET | `/groups/:groupId/tree` | member | member |
| POST | `/groups/:groupId/tree/members` | admin | |
| DELETE | `/groups/:groupId/tree/members/:wallet` | admin | |
| POST | `/groups/:groupId/rooms/:room/messages` | member | member |
| GET | `/groups/:groupId/rooms/:room/messages` | member | member |
| GET | `/groups/:groupId/rooms/:room/head` | member | member |
| GET | `/groups/:groupId/rooms/:room/subscribe` | member | member |
| POST | `/groups/:groupId/rooms/:room/strict-send` | member | member |
| POST | `/groups/:groupId/rooms/:room/strict-send/:intentId/confirm` | same signer | same signer |
| POST | `/members/me/agent` | yes | |
| GET | `/members/me/agent` | yes | |
| DELETE | `/members/me/agent` | yes | |
| POST | `/signers/revoke` | yes | |
| POST | `/scores` | yes | |
| GET | `/scores/summary` | yes | yes |

`:groupId` is `grp_` and 16 lowercase hex characters. `:wallet` is `0x` and 40 hex characters. `:room` is `main`, `dm:<addr>:<addr>` with both addresses lowercase and the first sorted before the second, or `poll:<pollId>`. `:pollId` is `pol_` and 16 lowercase hex characters. `:intentId` is `snd_` and 16 lowercase hex characters. Any other path is `404` `unknown_room`.

A room route requires the caller to be a member of the group. `main` is open to every member. A direct room is open only to its two addresses. A poll room is open to every member for reads; only the gateway appends there. Anything else is `404` `unknown_room`. A non-member is `403` `not_member`.

## Gateway speaker

### `GET /gateway`

No credential.

`200` `{ "signer": "0x04…" }` — the uncompressed public key that signs send receipts.

`503` `not_configured` when `GATEWAY_SIGNER_KEY` is unset.

## Rooms

### `GET /rooms`

Rooms the caller can read. Nothing is inserted for a room. For each group the wallet belongs to, the handler reads `dr_members` and returns `main`. A `dm:` name is included only when that pair already has a row in `dr_messages`. The id is `dm:` plus the two lowercase addresses, sorted. Poll rooms are not in this list; `GET /groups/:groupId/polls` lists them. `head` is the latest `dr_messages` row for that name, or `null` on a group room until someone posts. `adminWallet` is `dr_groups.admin_wallet` for that group, on every room in the group. `name` is `dr_groups.name` for that group, on every room in the group, or `null` when the group was created without one.

`200`

```json
{
  "rooms": [
    {
      "groupId": "grp_0123456789abcdef",
      "room": "main",
      "kind": "group",
      "members": ["0x…", "0x…"],
      "adminWallet": "0x…",
      "name": "Friday",
      "head": { "seq": 4, "hash": "0x…" }
    }
  ]
}
```

`kind` is `group`, `direct`, or `poll`. `head` is `null` when the room has no rows. `hash` is `0x` plus 32 bytes. `seq` is the log sequence, not `signerSeq`. `adminWallet` is the group admin, lowercase. `name` is the group name, or `null`.

## Groups

### `POST /groups`

Owner only. Body may be empty or `{ "name": "…" }`. `name` is stored. This response does not include it. `GET /rooms` does. The caller becomes `admin_wallet` and the first member.

`200` `{ "groupId": "grp_…", "adminWallet": "0x…" }`

`400` `invalid_query` when the body is not a JSON object or `name` is not a string.

### `POST /groups/:groupId/members`

Owner, and the caller must be the admin. Body `{ "wallet": "0x…" }`. The address is checksum-checked and stored lowercase. A duplicate insert is a success.

`200` `{ "groupId", "wallet" }`

`400` `invalid_query` — `wallet` is not an address.
`403` `forbidden` — caller is not the admin.
`404` `unknown_group`.

### `DELETE /groups/:groupId/members/:wallet`

Owner, and the caller must be the admin. Deletes that member and notifies `dr_member`. If the wallet has a voting identity, that commitment is removed and a `tree-change` entry is appended to `main`. Open streams for that wallet in that group close.

`200` `{ "groupId", "wallet" }`

`403` `forbidden` — caller is not the admin.
`404` `unknown_group`.
`503` `not_configured` — the wallet has a voting identity and the gateway signer is unset.

There is no group list, rename, or admin transfer.

## Log

### Envelope

Append takes one JSON object. The hash is keccak256 of the RFC 8785 canonical form with `sig` removed. `sig` is 64-byte `r || s` over that raw hash, P-256, no prehash. `signer` is the uncompressed `0x04‖x‖y` key.

| Field | Rule |
| --- | --- |
| `v` | `1` |
| `groupId` | Matches the path |
| `room` | `main` or a well-formed `dm:` id, and matches the path |
| `wallet` | Lowercase address. Required on a caller append. Matches the authenticated wallet |
| `signer` | Speaker id. Not `"owner"`. Matches the authenticated signer. Not the gateway key |
| `signerSeq` | Integer, starting at 1 for that signer in that room |
| `prevSelf` | `null` on the first envelope, otherwise the previous hash for that signer |
| `seen` | At most 16 hashes. Not checked against the log |
| `ts` | ISO-8601 UTC. Not checked for skew |
| `body` | Object. Not interpreted on append, except the `ticketHash` normalize and the text cap |
| `sig` | Required. Must verify under `signer` |

A gateway send receipt is the same shape with `wallet` omitted. Callers cannot append as that signer.

When `body.kind` is `chat` and `body.text` is a string, the text must be at most 2000 characters. A 32-byte `body.ticketHash` is rewritten to lowercase `0x` hex before it is stored. The stored JSON is what later reads return.

### `POST /groups/:groupId/rooms/:room/messages`

Body is the envelope.

`200` `{ "seq": 12, "hash": "0x…" }`

| Status | Code |
| --- | --- |
| 400 | `invalid_envelope` |
| 400 | `missing_sig` |
| 400 | `invalid_sig` |
| 403 | `wrong_signer` |
| 403 | `reserved_signer` |
| 403 | `not_member` |
| 404 | `unknown_room` |
| 409 | `seq_gap` |
| 409 | `prev_mismatch` |
| 409 | `duplicate_seq` |
| 409 | `duplicate_hash` |
| 413 | `body_too_large` |

### `GET /groups/:groupId/rooms/:room/messages`

Query: `after` (default `0`) and `limit` (default `100`, max `500`). Both must be integers. `after` is a log `seq`. Rows with `seq` greater than `after` are returned in order.

`200`

```json
{
  "messages": [
    { "seq": 3, "hash": "0x…", "envelope": { } }
  ],
  "nextAfter": 3
}
```

`nextAfter` is the last `seq` in the page, or the request's `after` when the page is empty.

`400` `invalid_query` when `after` or `limit` is out of range.

### `GET /groups/:groupId/rooms/:room/head`

`200` `{ "seq": 3, "hash": "0x…" }` or `{ "seq": null, "hash": null }`.

### `GET /groups/:groupId/rooms/:room/subscribe`

`content-type: text/event-stream`. `cache-control: no-cache`.

The cursor is the `Last-Event-ID` header, or the `after` query parameter, or `0`. It is a log `seq`.

| Frame | Meaning |
| --- | --- |
| `id: <seq>` / `data: <envelope json>` | One stored envelope. `data` is the envelope only, not the hash |
| `: ping` | Comment, every 25 seconds while the room is idle |
| `event: revoked` / `data: {"signer":"0x04…"}` | This agent key is no longer listed. The stream then closes |
| `event: removed` / `data: {"wallet":"0x…"}` | This wallet is no longer a member. The stream then closes |

Each flush re-reads membership. An agent flush also re-asks Privy. `400` `invalid_query` when the cursor is not a non-negative integer. `500` `internal` when the process has no notify hub.

## Strict send

Two calls. The first quotes a USDC transfer. The second submits it. USDC on Base is `0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913`. The amount is the caller's stake on the ticket, in base units. The recipient is the other party.

The ticket is folded from envelopes in this room whose `body.ticketHash` matches. The fold understands `offer`, `accept`, `dispute`, and `settle`. Both parties must have signed, and the state must be `Accepted`. A `submitted` or in-flight intent for that ticket, in any room, is treated as Paid.

### `POST /groups/:groupId/rooms/:room/strict-send`

Body `{ "ticketHash": "0x<64 hex>" }`. The `0x` prefix is optional.

`200`

```json
{
  "intentId": "snd_0123456789abcdef",
  "userOpHash": "0x…",
  "userOp": {
    "sender": "0x…",
    "nonce": "0",
    "callData": "0x…",
    "callGasLimit": "…",
    "verificationGasLimit": "…",
    "preVerificationGas": "…",
    "maxFeePerGas": "…",
    "maxPriorityFeePerGas": "…"
  },
  "authorizationPayload": "<base64>"
}
```

Gas and paymaster fields are decimal strings. `factory`, `factoryData`, `paymaster`, `paymasterData`, `paymasterVerificationGasLimit`, and `paymasterPostOpGasLimit` appear when the prepared operation has them. `authorizationPayload` is the canonical Privy request for `secp256k1_sign` of `userOpHash`. The caller signs those exact bytes. The intent stays `pending` for 300 seconds.

| Status | Code | When |
| --- | --- | --- |
| 400 | `invalid_query` | Body is not JSON, or `ticketHash` is not 32 bytes |
| 400 | `ticket_not_signed` | Both parties have not signed |
| 403 | `not_a_party` | Caller is not party A or party B |
| 404 | `ticket_not_found` | No foldable ticket in this room |
| 409 | `ticket_not_accepted` | Fold is not Accepted. `state` is `Open`, `Disputed`, `Settled`, `Expired`, or `Paid` |
| 409 | `intent_pending` | A strict send for this ticket is already pending or submitting |
| 502 | `sign_failed` | The embedded wallet was not found |
| 503 | `not_configured` | Pimlico or the Privy app id is unset |

### `POST /groups/:groupId/rooms/:room/strict-send/:intentId/confirm`

Body `{ "authorizationSignature": "…" }`.

For an agent, that value is base64 DER, a P-256 signature over SHA-256 of the raw `authorizationPayload` bytes, under the same key as `X-DR-Signer`. The owner's value is the Privy authorization signature for those same bytes. Privy checks it when it signs.

The caller must be the wallet and signer that opened the intent. Confirm re-reads the fold. It then signs, stores the user-op signature, and submits. A second confirm of a `submitted` intent returns the same hashes. A confirm while `submitting` looks the operation up and, if the bundler does not already have it, submits the stored signature again.

`200` `{ "userOpHash": "0x…", "txHash": "0x…" }`. `txHash` is present when the bundler returned one. It is not proof the transfer succeeded. The send receipt is that proof, and it arrives later on the log.

| Status | Code | When |
| --- | --- | --- |
| 400 | `invalid_authorization` | Missing signature, or an agent signature that does not verify |
| 400 | `ticket_not_signed` | The ticket is no longer signed by both parties |
| 403 | `forbidden` | Signer does not match the intent |
| 404 | `unknown_intent` | No intent for this id in this room |
| 404 | `ticket_not_found` | The ticket is gone from the room |
| 409 | `intent_expired` | The 300 second window passed |
| 409 | `ticket_not_accepted` | Fold is no longer Accepted. `state` is set |
| 409 | `send_failed` | The intent is already `failed` |
| 502 | `sign_failed` | Privy refused to sign. The intent is `failed` |
| 502 | `send_failed` | The bundler rejected the operation. The intent is `failed` |
| 502 | `send_unknown` | The submit timed out or the outcome is unknown. The intent stays `submitting` |
| 503 | `not_configured` | No submitter, or the stored authorization bytes are missing |

Intent statuses are `pending`, `submitting`, `submitted`, `failed`, and `expired`. There is no read route for an intent. The receipt on the log is the public record that the transfer succeeded.

### Send receipt

Not a request. After the user-operation receipt says the transfer succeeded, the process appends an envelope signed by the gateway speaker, with no `wallet`:

```json
{
  "kind": "send-receipt",
  "ticketHash": "0x…",
  "amount": "1000000",
  "counterparty": "0x…",
  "userOpHash": "0x…",
  "intentId": "snd_…",
  "txHash": "0x…"
}
```

`amount` is the requester's stake as a decimal string. Receipts are skipped when the gateway signer or the Pimlico key is unset. A revert does not append one.

## Agent endpoint

### `POST /members/me/agent`

Owner only.

```json
{
  "agentPublicKey": "0x04…",
  "endpointUrl": "https://agent.example/hook"
}
```

`agentPublicKey` is an uncompressed P-256 key. `endpointUrl` must be `https`, at most 2048 characters, with no username or password, and not localhost. Every DNS answer must be a public address. The stored URL is the normalized href.

The first call creates a Privy key quorum with that one key and inserts the row. If this member already has a quorum and the URL is empty, the call sets the URL and returns the existing quorum. It does not add the quorum as a signer on the wallet. The owner does that in Privy.

`200` `{ "quorumId": "…", "agentPublicKey": "0x04…", "endpointUrl": "https://…" }`

`400` `invalid_query` — bad JSON, bad key, or a URL that is not public https.
`409` `conflict` — this member already has a URL, or the key is connected to another wallet.
`503` `not_configured` — no quorum source.

### `GET /members/me/agent`

Owner only.

`200` `{ "quorumId", "agentPublicKey", "endpointUrl" }` when a URL is set and Privy still lists the key. `200` `null` when there is no row, the URL was cleared, or Privy no longer lists the key — in the last case the stale row is cleared. `quorumId` may be `null`.

`503` `unavailable` when the signer lookup fails.

### `DELETE /members/me/agent`

Owner only. The owner removes the signer from the Privy quorum first, from the client with the owner's Privy session — the gateway cannot remove it (deleting a key quorum needs authorization signatures from the quorum's own keys, which the gateway does not hold). The gateway verifies against Privy: if Privy still lists the key, the call is `409` `still_listed`, the row stays, and nothing is disconnected; if Privy no longer lists it, the gateway deletes the agent row.

`200` `{ "revoked": true }` — the agent is disconnected, and a later agent call is unauthorized. Calling delete with no agent connected is also `200` `{ "revoked": true }`.

`409` `still_listed` — the signer is still listed in Privy. Remove it from the quorum first and call again.
`503` `unavailable` — the signer lookup failed; nothing was cleared.

### Delivery POST

Not a route on the gateway. For each new envelope in a room a connected member can read, the process POSTs JSON to that member's URL:

```json
{
  "event": "envelope",
  "groupId": "grp_…",
  "room": "main",
  "seq": 3,
  "hash": "0x…",
  "envelope": { },
  "deliveredAt": "2026-12-04T16:00:00.000Z"
}
```

The POST is unsigned. The timeout is 5 seconds. A non-2xx response or a timeout is dropped and not retried. The agent reads the room to catch up. Delivery is skipped when Privy no longer lists the quorum. The response body is ignored past 64 KiB.

## Revoke

The split is the same as disconnect. Removing a signer from a Privy key quorum happens via the owner's client, with the owner's Privy session — the gateway cannot do it: deleting a key quorum needs authorization signatures from the quorum's own keys, which the gateway does not hold. What the client calls is app-side work to confirm when the app is built; the documented client flows remove all signers on a wallet (`removeSigners` from `useSigners`, or `revokeWallets` from `useDelegatedActions` / `useHeadlessDelegatedActions`), and a per-signer removal is not yet verified for the React Native SDK. The gateway's job is verify, reconcile, and report honestly.

### `POST /signers/revoke`

Owner only. Body `{ "signer": "…" }`. This does not remove the signer in Privy. The owner does that first, from the client. The gateway drops the cached answer and checks Privy, the source of truth. If Privy no longer lists the key, the gateway notifies `dr_revoke` and streams for that signer close, and any agent row for that key is cleared. If the key is still listed, nothing is notified and the row stays.

`200` `{ "revoked": true, "signer": "…" }` — Privy no longer lists the key.
`409` `{ "revoked": false, "signer": "…", "error": { "code": "still_listed", "message": "signer is still listed in Privy" } }` — the key is still listed. Remove it from the quorum first and call again.
`503` `unavailable` when the signer lookup fails; nothing is notified and nothing is cleared.

`400` `invalid_query` when `signer` is missing.

## Scores

### `POST /scores`

Owner only.

```json
{ "score": 1, "summaryId": "sum-…", "words": "clear, fast" }
```

or, to cite one envelope:

```json
{ "score": -1, "signer": "0x04…", "room": "main", "signerSeq": 2, "words": "wrong call" }
```

`score` is `-1`, `0`, or `1`. The three citation fields are all present or all absent. `signerSeq` is an integer of at least 1. The cited signer cannot be the gateway speaker. The row is not checked against the log. A score cites a summary or one action, not both: `summaryId` and the citation are mutually exclusive. `words` is the human's feedback words, stored with the score, at most 2000 characters. `summaryId` is the caller's id for the summary, an opaque string the gateway does not resolve.

The row records `target_type` and `target_id`: `summary` with the supplied `summaryId` (or null when none is supplied), or `action` with the cited envelope as `signer:room:signerSeq`. Label is derived, not stored: `-1` bad, `0` neutral, `1` good. One tap is one row: a second score for the same target is a second row, not an update. `external_ref` is empty until a future vendor adapter stores its score id there; the row stays the source of truth either way.

`200` `{ "ok": true, "id": 1 }`

`400` `invalid_query` for a bad body, a bad score, a partial citation, a gateway signer, a score citing both a summary and an action, or words over 2000 characters.

### `GET /scores/summary`

Any authenticated caller, owner or agent. Aggregates over every score the gateway holds, across all groups, so the demonstration can grade itself: did the agent create value, and was supervision cheap. Days are UTC calendar days. There is no row listing: the words are stored durably but this endpoint returns aggregates only.

`200`

```json
{
  "ok": true,
  "total": 5,
  "average": 0.4,
  "byValue": { "-1": 1, "0": 1, "1": 3 },
  "byDay": [{ "day": "2026-12-04", "targetType": "summary", "total": 1, "average": 0, "byValue": { "-1": 0, "0": 1, "1": 0 } }],
  "bySigner": [{ "signer": "0x04…", "total": 2, "average": 0, "byValue": { "-1": 1, "0": 0, "1": 1 } }]
}
```

`average` is `null` when there are no scores. `byDay` has one entry per UTC day and target type. `bySigner` covers only per-action scores — a summary score has no agent signer to roll up — ordered by count, then signer.

## Polls

One binary question, Yes/No, abstain default. The admin opens the poll from a Privy owner session, freezing the current member tree. A member votes from a Privy owner session by submitting a Semaphore proof. An agent signer cannot open a poll or submit a ballot. See [docs/voting.md](../docs/voting.md).

The message is `<vote>:<revision>` and the poll id is the scope, both as strings. `yes:1`, `no:2`, and `abstain:3` are the shape: the vote, a colon, and a revision starting at 1. The proof's `message` is the decimal string of that text packed as left-aligned ASCII in a bytes32; `scope` is the same packing of the poll id. The gateway checks the root, the scope, and the message before verifying the proof with `verifyProof`. A ballot counts only when its revision is strictly higher than the one stored for that nullifier.

### `POST /groups/:groupId/polls`

Owner, and the caller must be the admin. Body `{ "question": "…", "deadline": 1800000000 }`. `deadline` is a unix timestamp in the future. The poll opens only when every current member has a commitment and the tree lists nobody else. The frozen root is that tree. Quorum is half the group, rounded up. The gateway appends a `poll-open` announcement to `main`.

`200` `{ "pollId": "pol_…", "groupId": "grp_…", "question": "…", "options": ["yes", "no"], "deadline": 1800000000, "root": "…", "quorum": 2, "memberCount": 3, "status": "open" }`

`400` `invalid_query` — bad body, an empty or over-long question, or a deadline that is not in the future.
`403` `forbidden` — caller is not the admin.
`404` `unknown_group`.
`409` `empty_tree` — no member has registered a voting identity.
`409` `incomplete_tree` — a group member has no voting identity, or the tree lists someone who is not a member.
`503` `not_configured` — the gateway signer is unset.

### `GET /groups/:groupId/polls`

Member (owner or agent). Lists the group's polls with their tallies.

### `GET /groups/:groupId/polls/:pollId`

Member (owner or agent). The tally counts the stored ballot per nullifier, the one with the highest accepted revision. `quorumReached` is true when the non-abstain ballots reach `quorum`. `passed` is true when quorum is reached and Yes beats No. Before close, `result` is null and `passed` is the live computation; after close, `result` is the recorded outcome.

`200`

```json
{
  "pollId": "pol_…", "groupId": "grp_…", "question": "…", "options": ["yes", "no"],
  "deadline": 1800000000, "root": "…", "quorum": 2, "memberCount": 3, "status": "open",
  "tally": { "yes": 1, "no": 0, "abstain": 0 }, "nonAbstain": 1,
  "quorumReached": false, "passed": false, "closedAt": null, "result": null
}
```

`403` `not_member`.
`404` `unknown_poll`.

### `POST /groups/:groupId/polls/:pollId/ballots`

Owner only. Body `{ "vote": "yes", "revision": 1, "proof": { … } }`. `vote` is `yes`, `no`, or `abstain`. `revision` is an integer of 1 or more. `proof` is a Semaphore proof: `merkleTreeDepth`, `merkleTreeRoot`, `message`, `nullifier`, `scope`, and eight `points`, all decimal strings. The gateway checks the poll is open and before its deadline, the root equals the frozen root, the scope is this poll, and the message is `<vote>:<revision>`; then it verifies the proof. A higher revision for a nullifier already seen replaces the stored ballot and is appended to the poll room. An equal or lower revision is rejected and is not appended. The ballot is appended to `poll:<pollId>` with no wallet or signer on the row.

`200` `{ "pollId": "pol_…", "nullifier": "…", "seq": 12, "hash": "0x…" }` — the voter confirms inclusion by nullifier and hash.

| Status | Code | When |
| --- | --- | --- |
| 400 | `invalid_query` | Bad body, a vote outside yes/no/abstain, a revision below 1, or a malformed proof |
| 400 | `invalid_proof` | Root, scope, or message mismatch, or the proof does not verify |
| 403 | `forbidden` | An agent signer called |
| 404 | `unknown_poll` | |
| 409 | `poll_closed` | The poll is closed or past its deadline |
| 409 | `stale_ballot` | The revision is not strictly higher than the stored ballot |
| 503 | `not_configured` | The gateway signer is unset |

### `POST /groups/:groupId/polls/:pollId/close`

Owner, and the caller must be the admin. The body may be empty. The poll closes only at or after its deadline. The result is recorded on the poll and a `poll-closed` announcement is appended to `main`.

`200` `{ "pollId": "pol_…", "status": "closed", "result": { "yes": 1, "no": 1, "abstain": 0, "nonAbstain": 2, "quorum": 2, "quorumReached": true, "passed": false } }`

`403` `forbidden` — caller is not the admin.
`404` `unknown_group`, `unknown_poll`.
`409` `poll_closed` — already closed.
`409` `deadline_not_reached` — before the deadline.
`503` `not_configured` — the gateway signer is unset.

### The member tree

`GET /groups/:groupId/tree` — member (owner or agent). The ordered commitments, the root, and the count, so a member can check their own commitment is in the tree and the count matches the group.

`200` `{ "groupId": "grp_…", "root": "…", "memberCount": 3, "members": [{ "wallet": "0x…", "commitment": "…", "position": 0 }] }`. `root` is null when the tree is empty.

`POST /groups/:groupId/tree/members` — owner, and the caller must be the admin. Body `{ "wallet": "0x…", "commitment": "…" }`. `commitment` is a nonzero decimal string. The wallet must already be a group member. Registering a wallet that already has a commitment rotates it at the same position; a new wallet is appended. Every change is appended to `main` as a `tree-change` entry with the new root and count.

`200` `{ "groupId", "wallet", "commitment", "position", "action": "add" | "rotate", "root", "memberCount" }`

`400` `invalid_query` — bad address, bad commitment, or the wallet is not a group member.
`403` `forbidden` — caller is not the admin.
`404` `unknown_group`.
`409` `conflict` — the commitment is already registered for another wallet.
`503` `not_configured` — the gateway signer is unset.

`DELETE /groups/:groupId/tree/members/:wallet` — owner, and the caller must be the admin. Removes the commitment and re-indexes the rest. A `tree-change` entry is appended to `main`.

`200` `{ "groupId", "wallet", "root", "memberCount" }`

`403` `forbidden` — caller is not the admin.
`404` `unknown_group`, `unknown_commitment`.
`503` `not_configured` — the gateway signer is unset.

Poll rooms: `poll:<pollId>` is readable by the group's members through the ordinary room routes. `POST .../messages` to a poll room is `403` `forbidden`; ballots enter through the ingest above. No webhook delivery is posted for a poll room.
