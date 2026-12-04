# DealRoom — First-Slice Technical Build Spec (DRAFT)

**Status:** Draft, docs only. Written Dec 3, 2026 from
`MagRelo/dealroom` main (renamed Dec 3, 2026 from `MagRelo/lightforest-agents`).
**Source docs read live:** `spec/architecture.md`, `README.md`, `docs/communication.md`,
`docs/delegation.md`, `docs/identity.md`, `docs/supervision.md`, `docs/open-questions.md`,
`docs/walkthrough.md`, plus `docs/voting.md` and `docs/design-principles.md` for the
stale-name sweep only.

**Scope — the "Build first" slice only** (`docs/open-questions.md`, "To build with"):
the Postgres log, envelopes (including required `sig`), auth, append / read /
subscribe, Privy signer add and revoke, a phone plus one agent posting in a group room,
and the checker's strict send. After the transfer succeeds, the gateway appends one send receipt signed by its own key. The intent row remains the record of the send.

**Deferred — do not build in this slice:** private channels (key exchange TBD),
Semaphore polls (ballot ingest, nullifiers, poll rooms, prover), and the rest of the
agent interface. Where the design docs describe those, this spec notes the seam and
stops.

**Naming:** "DealRoom" throughout. The old name "LightForest" survives in the docs;
the stale references are listed at the end as a cleanup list, not fixed here.

**Conventions in this spec.** Anything marked **CHOICE** is a decision this spec
proposes where the design docs leave the point open. A CHOICE is not a settled fact:
it is the concrete option the build should take unless Matt overrules it. Anything
marked **VERIFY** must be confirmed live against Privy / the chain before the code
that depends on it is treated as done (see §10).

---

## 1. System map

Three packages, TypeScript, as in `spec/architecture.md`. One rule governs the
whole slice: the gateway is the only runtime that writes Postgres; the app and
any agent call the gateway as the member; all three import `protocol/`.

| Package | Owns in this slice | Does not own |
| --- | --- | --- |
| `protocol/` | Pure functions, no I/O: canonical envelope encoding, envelope hash, `sig` verify, per-signer chain verify, error codes | No agreement / negotiation / settlement rules. The settlement checker lives in the gateway, not here. No I/O, no DB, no HTTP. Ticket signatures still use the Kernel wrap. |
| `gateway/` | HTTP API, Postgres, groups, the log, the strict-send checker + fold, agent endpoint delivery, scores, Privy server calls (app secret lives here only) | No intent, preference, policy, limit, or allowlist. No second grant record. No agreement module beyond the one-off checker. |
| `app/` | Expo client: Privy session, Kernel address, rooms UI, grant/revoke screens, review/score UI, agent endpoint connect | No agent code path of its own. No poll prover (deferred). No copy of the app secret. |

**Runtime shape (first slice):** one gateway process (Node + Postgres), one Expo
development build. Single-process first: the `LISTEN` fan-out and the revoke
close live in one process, with the multi-process seam specified in §5.4 so it
does not have to be redesigned later. Postgres is the only store. No Redis, no
queue, no second log.

---

## 2. Data model — Postgres

### 2.1 Tables

The log table renames the design sketch's `lf_messages` to `dr_messages`
(**CHOICE** — rename only; columns and constraints follow the sketch).

```sql
-- The log. Append-only: app_role can INSERT and SELECT, never UPDATE or DELETE.
create table dr_messages (
  seq        bigserial primary key,
  group_id   text not null,
  room       text not null,
  wallet     text,                   -- member smart wallet; null on a gateway
                                     -- send receipt (poll writes stay deferred)
  signer     text not null,          -- this speaker's own id: phone session speaker id,
                                     -- agent P-256 public key hex, or gateway speaker id
  signer_seq bigint not null,        -- this signer's sequence number in this room, from 1
  prev_hash  bytea,                  -- hash of this signer's previous envelope in this
                                     -- room; null on the first envelope
  hash       bytea not null unique,  -- keccak256 of the canonical envelope (no sigs)
  envelope   jsonb not null,         -- the full signed envelope, incl. required sig
  created_at timestamptz default now() -- server receipt time; ordering is by seq, not this
);
create unique index dr_messages_signer_chain
  on dr_messages (group_id, room, signer, signer_seq);
create index dr_messages_room_seq
  on dr_messages (group_id, room, seq);
create index dr_messages_ticket_lookup
  on dr_messages ((envelope->'body'->>'ticketHash'));
-- The checker (§9) finds a ticket by its ticketHash; the expression index keeps
-- that lookup off a full room scan. Rows whose body has no ticketHash index as NULL.

revoke update, delete on dr_messages from app_role;

-- Groups and membership. The admin adds and removes members; the gateway enforces.
create table dr_groups (
  group_id   text primary key,       -- 'grp_' + 16 lowercase hex, server-generated (CHOICE)
  admin_wallet text not null,        -- the admin's smart wallet; creator is the admin
  name       text,
  created_at timestamptz default now()
);
create table dr_members (
  group_id   text not null references dr_groups(group_id),
  wallet     text not null,          -- member smart wallet (lowercase hex)
  added_at   timestamptz default now(),
  primary key (group_id, wallet)
);
revoke update, delete on dr_groups from app_role;
revoke update, delete on dr_members from app_role;
-- Slice 1 also grants app_role the writes the process actually performs
-- (gateway/sql/010_grants.sql): insert on the log, delete on dr_members,
-- update on intents and endpoints, delete of expired nonces. Message rows
-- stay insert-only.

-- One agent endpoint per member. This is the delivery record, not a grant:
-- Privy's signer list is the only grant. An endpoint URL left here grants nothing.
create table dr_endpoints (
  wallet           text primary key, -- member smart wallet
  endpoint_url     text,             -- null when the owner disconnects; the quorum row stays
  agent_public_key text not null unique, -- P-256 public key hex; unique across members
  quorum_id        text,             -- Privy key-quorum id for this key, if created
  created_at       timestamptz default now(),
  updated_at       timestamptz default now()
);
-- agent_public_key UNIQUE enforces "an agent key is listed on at most one member"
-- at the gateway, before the quorum is created.

-- Supervision scores. One row per score event. Per-action scores carry the
-- signer/room/signer_seq pointer; summary scores leave those three NULL.
create table dr_scores (
  id         bigserial primary key,
  wallet     text not null,          -- the member who scored (the owner)
  score      smallint not null check (score in (-1, 0, 1)),
  signer     text,                   -- scored action's signer (per-action form only)
  room       text,
  signer_seq bigint,
  created_at timestamptz default now()
);
create index dr_scores_wallet on dr_scores (wallet, created_at);
revoke update, delete on dr_scores from app_role;

-- Agent-request replay protection (§5.3). Nonces expire; a janitor deletes them.
create table dr_nonces (
  nonce      text primary key,       -- 32 lowercase hex, client-generated
  signer     text not null,
  expires_at timestamptz not null,
  created_at timestamptz default now()
);
-- Cleanup runs as the owner role, not app_role: delete expired rows daily.

-- Strict-send intents (§9.3). The two-step flow needs a pending record that
-- survives a gateway restart. Status: pending | submitting | submitted | failed | expired.
-- authorization_payload is the canonical Privy request the caller signs.
-- user_op_signature is stored when confirm claims submitting, before the bundler call.
-- There is no echo envelope.
create table dr_send_intents (
  id                       text primary key, -- 'snd_' + 16 lowercase hex (CHOICE)
  ticket_hash              text not null,
  group_id                 text not null,
  room                     text not null,
  requester_wallet         text not null,
  requester_signer         text not null,
  status                   text not null default 'pending',
  user_op_hash             text,
  user_op                  jsonb,
  user_op_signature        text,
  tx_hash                  text,             -- set when the user-op receipt succeeds; absent on bundler accept
  authorization_payload    bytea,
  authorization_expiry_ms  bigint,
  created_at               timestamptz default now(),
  expires_at               timestamptz not null
);
create index dr_send_intents_ticket on dr_send_intents (ticket_hash, status);
```

### 2.2 Hash-chain storage

The per-signer, per-room chain is stored, not computed on the fly:

- `signer_seq` is the chain position (1, 2, 3, … with no gaps, per signer per room).
- `prev_hash` is the previous envelope's `hash` (NULL on the first).
- `hash` is the envelope hash itself, `UNIQUE` across the table (a replayed
  envelope is rejected by this constraint).
- The unique index on `(group_id, room, signer, signer_seq)` is both the
  equivocation check (two envelopes, same signer, same seq) and the lookup
  the append path uses to find a signer's current head:
  `… where group_id=$1 and room=$2 and signer=$3 order by signer_seq desc limit 1`.
- The operator's `seq` (bigserial) is the delivery order and the catch-up
  cursor. It is not the source of meaning; the causal order comes from
  `prev_hash` / `seen` in the envelope.

**Concurrency.** Two appends from the same signer in the same room must not
both read the same head. The append transaction takes
`pg_advisory_xact_lock(hashtext(group_id || '/' || room || '/' || signer))`
before reading the head, serializing appends per signer per room. **VERIFY**
at build time that the lock key is stable across calls (hashtext is stable
within a database version; re-check on Postgres upgrades).

### 2.3 Notify

```sql
create function dr_notify() returns trigger as $$
begin
  perform pg_notify('dr', json_build_object(
    'g', new.group_id, 'r', new.room, 's', new.seq)::text);
  return new;
end $$ language plpgsql;
create trigger dr_notify after insert on dr_messages
  for each row execute function dr_notify();

-- Revoke fan-out (multi-process seam, §5.4). The gateway notifies this channel
-- when POST /signers/revoke removes a signer; every process closes that
-- signer's live streams.
-- pg_notify('dr_revoke', json_build_object('signer', $1)::text)
```

`LISTEN` / `NOTIFY` needs a dedicated connection, not a transaction pooler
(design doc, still open — this spec fixes it: one dedicated, non-pooled
connection per gateway process holds `LISTEN dr` and `LISTEN dr_revoke`).

### 2.4 What is NOT in this slice

- `lf_nullifiers` / any poll table (deferred with Semaphore polls).
- No room-key table (no room encryption; private channels deferred).
- No second grant/authorization table. Privy is the store. The only
  signer-related rows are `dr_endpoints` (delivery) and `dr_nonces` (replay).

---

## 3. Envelope

### 3.1 Fields

One envelope per post. `v` is the envelope version; slice 1 uses `v: 1`.

| Field | Type | Notes |
| --- | --- | --- |
| `v` | integer | `1`. Readers reject any other `v`. |
| `groupId` | string | `grp_…` id from `dr_groups`. |
| `room` | string | Group room `main`; direct room `dm:<a>:<b>` where `a, b` are the two member wallets, lowercase hex, sorted lexicographically (**CHOICE** — naming rule; the design doc fixes only that direct rooms are "named from the two smart wallet addresses in a canonical order"). |
| `wallet` | string | Member's Kernel smart wallet, lowercase hex. Present on a member envelope. Absent on a gateway send receipt. |
| `signer` | string | The speaker's own id, never a role name, never the literal `"owner"`. Phone: that session's speaker id. Agent: its P-256 public key hex. Gateway send receipt: the gateway's uncompressed P-256 public key. |
| `signerSeq` | integer | This signer's next sequence number in this room, from 1, no gaps. |
| `prevSelf` | string \| null | Hex of this signer's previous envelope hash in this room; `null` on the first. |
| `seen` | string[] | Latest envelope hashes this signer had seen in the room, 0x-prefixed lowercase hex, most recent first, capped at 16 entries (**CHOICE** — the design doc does not cap it; 16 bounds the field while keeping the causal DAG useful in small groups). May be empty on the first envelope. |
| `ts` | string | Signer-set wall-clock time, ISO-8601 UTC (e.g. `2026-12-03T14:00:00.000Z`). The gateway does not reject on clock skew; `created_at` is the server receipt time and `seq` is the ordering (**CHOICE**). |
| `body` | object | The payload, stored in the clear. The log does not interpret it. See §3.4. |
| `sig` | string | The speaker's P-256 signature over the envelope hash. **Required on every envelope.** Phone and agent use the same signature. The log rejects an envelope missing it. |

### 3.2 Canonical encoding and hash

- **Canonical form: RFC 8785 (JSON Canonicalization Scheme).** Take the
  envelope object with `sig` removed, serialize with JCS
  (keys sorted lexicographically, no whitespace, UTF-8, numbers per JCS),
  and hash with **keccak256** (the design sketch's choice, kept).
- **`hash` = `keccak256(JCS(envelope minus sig))`**, rendered as
  0x-prefixed lowercase hex in JSON and stored as `bytea` in `dr_messages.hash`.
- The envelope JSON itself carries **no `hash` field**; any reader recomputes
  it. `prevSelf` and `seen` entries are the same 0x-hex rendering.
- **Numbers:** `signerSeq` and `v` are JSON integers. JCS handles them; do
  not send them as strings.
- **Null vs absent:** `prevSelf: null` on a first envelope. A member envelope
  includes `wallet`. A gateway send receipt omits it. A missing required
  field is a malformed envelope, not a null.

### 3.3 Signatures

- **`sig` (required).** One signature on every envelope, for the phone and
  the agent. P-256 ECDSA over the envelope hash (the raw 32-byte digest,
  not a prefixed message). Format: raw 64-byte `r || s`, 0x-prefixed
  lowercase hex. The verification key is `signer` itself:
  - Agent: `signer` is the P-256 public key hex (uncompressed `0x04‖x‖y`);
    verify with it directly.
  - Phone: `signer` is the session's speaker id, which is the hex of the
    session speaker key. **CHOICE — phone speaker key:** a dedicated P-256
    key generated in the app at first login, stored in Expo SecureStore,
    one per app install; the speaker id is its uncompressed public key hex.
    The design doc leaves the key type open (dedicated device key, passkey,
    or Privy session key); this spec picks the dedicated device key because
    it needs no Privy interaction per message and survives a Privy session
    refresh. A fresh install generates a fresh speaker key, which starts a
    fresh chain — that is correct behaviour, not a bug: a new speaker id is
    a new speaker.
  - Gateway: `signer` is the gateway's uncompressed P-256 public key, verified
    the same way as a phone or an agent. `GET /gateway` returns `{ signer }`.
    Slice 1 uses that key to sign a send receipt (§9.4). A client post with
    that signer is `reserved_signer`. Poll rooms stay deferred.
- **The smart wallet does not sign the envelope.** A Kernel signature over
  an envelope hash would be an ERC-1271 signature of that hash. An agent
  cannot produce one unless the gateway asks Privy to sign a digest, and a
  client-chosen digest is the arbitrary signing this slice rules out. Wallet
  binding is the append-time check: the owner session for the phone, the
  Privy signer list for the agent. `wallet` is the wallet that check
  resolved. Ticket offer, accept, and settle signatures stay Kernel-wrapped;
  those are party signatures on the ticket, not the envelope signature.
- **`signer` is inside the hash.** Changing who a message claims to be from
  breaks `sig`.

### 3.4 `body` kinds (slice 1)

The log does not interpret `body`, but clients need shared kind names.
Kind names are **CHOICE**. `strict-send` is not one of them: the send is an
intent, and a client-posted body of that kind is not a payment. `send-receipt`
is written only by the gateway, after the user-op receipt says the transfer
succeeded.

| `kind` | Body shape | Fallback |
| --- | --- | --- |
| `chat` | `{ kind: "chat", text: string, replyTo?: <hash> }` | `text` itself |
| `status` | `{ kind: "status", text: string }` — a "who's in / who's done" line. `wallet` is the member the line is about; `signer` is who posted it. | `text` itself |
| `send-receipt` | `{ kind: "send-receipt", ticketHash, amount, counterparty, userOpHash, intentId, txHash }` — gateway only. Amount and counterparty are the requester's stake and the other party. The fold does not treat this kind as payment. | the kind name |

**Text cap (CHOICE):** `body.text` is capped at 2000 characters, adopting
Cut's cap (design doc: "LightForest should use a comparable text cap").
Over-cap appends are rejected with `body_too_large` (413). The cap applies
to `chat` and `status` text. Other kinds are not length-checked in slice 1.

### 3.5 Verification — reader side (`protocol/`)

`protocol.verifyEnvelope(envelope)` — pure, no I/O, in this order:

1. Shape: `v === 1`, all required fields present with the right types,
   `signer !== "owner"`, `room` well-formed, `body` an object.
2. Recompute the hash (JCS + keccak256 over the envelope minus `sig`). If
   the caller supplies an expected hash (from `prevSelf`, `seen`, or the
   DB), it must match.
3. `sig` present, 64-byte raw P-256 signature, verifies against `signer`
   over the hash. Fail → envelope is not from that speaker.
4. Chain: `signerSeq` is exactly one more than the previous envelope from
   that signer in that room (or 1 if first); `prevSelf` equals that previous
   envelope's hash (or null if first). A gap means something was withheld;
   a duplicate `signerSeq` from the same signer means equivocation.

`sig` proves the speaker. It does not prove the smart wallet. The gateway's
append path also checks that the authenticated wallet matches `wallet` (§4).
A later reader trusts that recorded wallet, or re-checks the speaker against
a wallet binding they already hold. The gateway rejects on any failed check.

---

## 4. Append validation and rejection rules

`POST /groups/:g/rooms/:r/messages` runs these checks **in order**, inside
one transaction, after the advisory lock of §2.2. The first failure stops
the append; no row is inserted.

| # | Check | Failure code | HTTP |
| --- | --- | --- | --- |
| 0 | Envelope parses; `v === 1`; required fields present and typed; `body` is an object; `ts` parses as ISO-8601. Shape allows a missing `wallet`. A member append still requires one | `invalid_envelope` | 400 |
| 0b | `signer` is not the gateway public key. Only the gateway's own append writes that signer | `reserved_signer` | 403 |
| 1 | `sig` is present and is a valid P-256 signature by `signer` over the envelope hash | `missing_sig` / `invalid_sig` | 400 |
| 2 | `signer` is the credential that just authenticated, and `wallet` is the wallet that credential controls. A phone session may only set `signer` to its own speaker id; an agent key only to its own public key | `wrong_signer` | 403 |
| 3 | `wallet` is a member of the group, and the room is one that wallet can write (group room: member; direct room: wallet is one of the two) | `not_member` / `unknown_room` | 403 / 404 |
| 4 | `signerSeq` is exactly one more than that signer's previous sequence number in this room (or 1 if first) | `seq_gap` | 409 |
| 5 | `prevSelf` matches the hash of that previous envelope (or is null if first) | `prev_mismatch` | 409 |
| 6 | `body.text` ≤ 2000 chars when the kind carries text (§3.4) | `body_too_large` | 413 |

The table's constraints are the backstop: `UNIQUE (group_id, room, signer,
signer_seq)` rejects a duplicate sequence number (`duplicate_seq`, 409) and
`UNIQUE (hash)` rejects a replayed envelope (`duplicate_hash`, 409). A
constraint hit after the checks pass means a concurrent append won the race;
the caller re-reads the head and retries with the next `signerSeq`.

**Error body (all endpoints):**

```json
{ "error": { "code": "seq_gap", "message": "signerSeq 7, expected 6" } }
```

`message` is human-readable and may vary; `code` is the contract. Auth
failures are `unauthorized` (401, bad/missing credential or key no longer
listed) and `forbidden` (403, credential valid but not allowed to do this).

---

## 5. Gateway HTTP API

Base: `https://<gateway>/`. JSON everywhere unless noted (SSE is
`text/event-stream`). Every call requires auth (§5.3) and a membership check
(the wallet must be on the group's member list), except `GET /gateway`, which
publishes the gateway speaker id and takes no credential. Poll rooms do not
exist in slice 1; there is no read-only room type yet.

### 5.1 Endpoints

| Method | Path | Purpose | Returns |
| --- | --- | --- | --- |
| `GET` | `/gateway` | The gateway speaker id. No auth. `503 not_configured` when `GATEWAY_SIGNER_KEY` is unset | `{ signer }` |
| `GET` | `/rooms` | Rooms this member can read, after auth | `{ rooms: [{ groupId, room, kind: "group" \| "direct", members: [wallet…], head: { seq, hash } }] }` — `head` in the list is a **CHOICE** (cheap, saves a round trip per room) |
| `POST` | `/groups` | Owner session creates a group; creator becomes admin | `{ groupId, adminWallet }` |
| `POST` | `/groups/:g/members` | Admin adds a member `{ wallet }` | `{ groupId, wallet }` |
| `DELETE` | `/groups/:g/members/:wallet` | Admin removes a member | `{ groupId, wallet }` — room access follows immediately; history stays |
| `POST` | `/groups/:g/rooms/:r/messages` | Append a signed envelope (§4) | `{ seq, hash }` |
| `GET` | `/groups/:g/rooms/:r/messages?after=SEQ&limit=100` | Catch-up read, `seq > after`, ascending | `{ messages: [{ seq, hash, envelope }], nextAfter: <seq> }` — `limit` defaults to 100, max 500 (**CHOICE**) |
| `GET` | `/groups/:g/rooms/:r/subscribe?after=SEQ` | SSE live stream (§5.4) | SSE events, see below |
| `GET` | `/groups/:g/rooms/:r/head` | The room's latest `{ seq, hash }` | `{ seq, hash }` |
| `POST` | `/members/me/agent` | Owner session: create a key quorum for an agent public key and store its endpoint URL (§7.3) | `{ quorumId, agentPublicKey, endpointUrl }` |
| `GET` | `/members/me/agent` | Owner session: read the connected agent record | `{ agentPublicKey, endpointUrl, quorumId } \| null` |
| `DELETE` | `/members/me/agent` | Owner session: drop the endpoint record. Does not touch Privy — revoke is separate (§7.5) | `{ ok: true }` |
| `POST` | `/signers/revoke` | Owner session: `{ signer }`. Re-reads Privy; if the key is gone, closes that signer's subscriptions and stops delivery (§7.5) | The current room list, same payload as `GET /rooms` |
| `POST` | `/groups/:g/rooms/:r/strict-send` | Request the checker's strict send (§9) | Step 1: `{ intentId, userOpHash, userOp, authorizationPayload }`; step 2: `{ userOpHash }`, plus `txHash` once the receipt check has stored it; or a refusal (§9.2) |
| `POST` | `/scores` | Owner session records a score (§7.4) | `{ ok: true, id }` |

Groups are minimal by design: the admin is the creator; there is no
admin-transfer in slice 1 (that is the known admin-succession gap, out of
scope). Member add/remove is by wallet address only; the gateway does not
decide who deserves membership.

### 5.2 SSE subscribe

```
GET /groups/:g/rooms/:r/subscribe?after=SEQ
```

- Replay the backlog first (`seq > after`, ascending, 500 per flush, as in
  the design sketch), then hold the stream open.
- Events: `id: <seq>\ndata: <envelope JSON>\n\n`. The `data` is the full
  envelope object (same shape as the read endpoint returns).
- `Last-Event-ID` on reconnect is honored the same as `?after=`.
- A `: ping` comment every 25 seconds keeps intermediaries from dropping an
  idle stream.
- Notifications only **wake** subscribers; the subscriber re-reads from the
  table, so a missed `NOTIFY` never loses data.
- **Re-check on flush (CHOICE, closing the design doc's open item):** on
  every flush the gateway re-checks group membership. A removed member's
  stream closes with `event: removed\ndata: {"wallet": "…"}`. Removing a
  member also notifies `dr_member`, and every process closes that wallet's
  streams for the group. For agent subscribers, the flush also re-checks
  Privy. If the key is no longer listed, the stream closes with
  `event: revoked\ndata: {"signer": "…"}`.

### 5.3 Auth per call

Two credentials, resolved the same way on every endpoint: a wallet (the
member) and a signer (the speaker). Handlers authorize the wallet and record
the signer. There is no role and no policy.

**Owner session (phone).** `Authorization: Bearer <Privy access token>`
and `X-DR-Signer: <speaker public key>`. The gateway validates the token
with Privy (server-side) and derives the wallet (the member's Kernel smart
wallet). The speaker id is not in the access token. The phone passes it as
`X-DR-Signer`, and each envelope's `sig` proves that key. The speaker id is
never the literal `"owner"`. A new speaker id starts a new chain (§3.3).

**Agent.** The caller presents a P-256 signature from its key. **CHOICE —
request-signing scheme** (the design doc leaves "how an agent call is signed
and replay-protected" open; this spec freezes one):

```
X-DR-Signer:    <agent P-256 public key hex, == signer>
X-DR-Timestamp: <unix seconds>
X-DR-Nonce:     <32 lowercase hex, client-generated>
X-DR-Signature: <P-256 signature, raw r||s hex>
```

The signature is over the UTF-8 string:

```
<timestamp>\n<nonce>\n<METHOD>\n<path>\n<sha256hex(request body or empty string)>
```

The gateway verifies, in order: the signature is a valid P-256 signature
by `X-DR-Signer` over that string; `|now - timestamp| ≤ 300` seconds
(`stale_timestamp`, 401); the nonce is not already in `dr_nonces` for that
signer (`replay`, 401), then the nonce is inserted with a 600-second
expiry; and Privy still lists that key as a signer on the member's wallet
(`unauthorized`, 401). The wallet is the wallet that key is listed on —
the gateway asks Privy, it does not trust a client-supplied wallet.

**Agent calls that are refused outright:** anything that would change the
delegation — create a key quorum, store/replace the endpoint URL, add or
remove a signer, change the wallet owner, export the wallet. Those endpoints
accept owner sessions only (403 `forbidden` for an agent signer). The
gateway also never presents such a Privy request on an agent's behalf.

### 5.4 Delivery to the agent endpoint (webhook)

**CHOICE — payload schema** (the design docs do not freeze one; this spec
proposes one and it is the only part of the interface an agent must parse):

```
POST <endpointUrl>
Content-Type: application/json

{
  "event": "envelope",
  "groupId": "grp_…",
  "room": "main",
  "seq": 123,
  "hash": "0x…",
  "envelope": { …full envelope object… },
  "deliveredAt": "2026-12-03T14:00:00.000Z"
}
```

One POST per envelope, in `seq` order per room. **Deliveries are unsigned
and not retried** (per the design doc). Timeout 5 seconds; a failed or
timed-out delivery is logged and dropped — the agent catches up with
`GET …/messages?after=` on its next run. No retry queue in slice 1.

**Multi-process seam (CHOICE, closing the design doc's open item):** each
gateway process holds its own `LISTEN dr` connection and fans out to its own
subscribers. A revoke must close a signer's streams on *every* process:
`POST /signers/revoke` issues `pg_notify('dr_revoke', {"signer": …})` after
confirming the key is gone, and every process closes streams for that signer
on receipt. A missed notify is covered by the per-flush re-check in §5.2.

---

## 6. Privy integration points

| Concern | What the build does |
| --- | --- |
| **Login** | `@privy-io/expo`, passkey first (`loginWithPasskey({ relyingParty })`), email fallback. Expo **development build** with the New Architecture; does not run in Expo Go. The app needs a domain serving Apple App Site Association + Digital Asset Links (**VERIFY V-4**). Sign-in asks for nothing else: no funding, no agent, no contacts at login. |
| **Wallets** | Privy embedded wallet (EOA, TEE-backed) owns a Kernel smart wallet on Base. The smart wallet address is the member id everywhere (`wallet`, groups, log). The embedded address is an implementation detail and never appears on the log. |
| **Kernel version** | The Kernel wrap assumes Kernel `0.3.1` with ECDSA validator `0x845ADb2C711129d4f3966735eD98a9F09fC4cE57` (Cut's configuration). **VERIFY V-1:** confirm a new Privy app provisions that version + validator; if it does not, the build stops and the assumption is re-decided, not worked around. Runtime guard: on first login the gateway reads the deployed wallet's validator and refuses to proceed (clear error, no silent fallback) if it differs. |
| **Signer list reads** | The gateway reads Privy's list on every agent call (auth, §5.3), on every SSE flush for agent subscribers (§5.2), and on `POST /signers/revoke`. The call is a Privy server-side read of the wallet (SDK or REST) inspecting `additional_signers` / the `delegated` flag. **VERIFY V-5:** confirm the exact call and response shape against current Privy docs/SDK at build time; the design docs do not pin it. Cache: none in slice 1 — every check hits Privy. (A cache is a later optimization, not a correctness shortcut.) |
| **Key quorum creation** | `POST /members/me/agent` (owner session only): the gateway checks `dr_endpoints.agent_public_key` for a clash, then creates a 1-of-1 Privy key quorum whose only member is the agent's P-256 public key, and stores the endpoint URL. The app's key is not a member. The owner then adds that quorum as a signer from the app with no policy (`addSigners({ address, signers: [{ signerId, policyIds: [] }] })`). That tap is the grant. Removing that signer is the revoke. |
| **Strict-send signing** | §9.3. The gateway computes the user op and the exact Privy `secp256k1_sign` request for its hash. The caller signs those bytes. The gateway forwards that signature with the app secret as API auth, asks Privy to sign with the embedded wallet, and submits to the bundler. The gateway holds no authorization key and never passes `authorization_private_keys`. It never prepares any other user op, digest, or typed data for a listed signer. |
| **Bundler / paymaster** | Configure the gateway's own bundler + paymaster on Base. Privy's Pimlico public-bundler fallback is rate-limited and not for production. **VERIFY V-6:** submit a strict-send user op end-to-end on a test wallet and confirm inclusion. |
| **App-secret custody** | The Privy app secret lives only at the gateway, in environment / secret manager, never in the app, never in an agent, never in the repo. It authenticates the API call. It is not an authorization key and it is not in any quorum. There is no `PRIVY_AUTHORIZATION_KEY`. Privy CLI and agent access (device authorization) stay **off** — that path lets an agent call wallet RPC with no app secret. With those off, a listed signer has no on-chain action except through the gateway. A leaked secret alone cannot sign. |
| **What the gateway never does** | Never holds an authorization key, and never passes `authorization_private_keys` or a user JWT into a wallet RPC. Never presents a Privy request that would change `owner`, `owner_id`, `additional_signers`, or `policy_ids`, create/change a key quorum, add/remove a signer, export the wallet, or delete it — for an agent signer. Never attaches a policy to a signer (empty policy, always). |

---

## 7. Expo app — minimal flows

The app is a development build (Privy needs it). No Expo Go. Screens are
minimal; the demo judges the agent, not the UI.

### 7.1 Login

1. Passkey login first (`loginWithPasskey({ relyingParty })`); email
   one-time code as fallback/linked account.
2. On first login the app generates the session speaker key (§3.3, dedicated
   P-256 key in SecureStore) and derives the member's Kernel smart wallet
   address. That address is the member id; show it on the profile screen.
3. The runtime guard of §6 (Kernel version/validator) runs here: if the
   wallet's validator is not the expected one, the app shows a clear error
   and stops — no silent fallback.

### 7.2 Rooms

- `GET /rooms` after login. One group room per group (`main`) in slice 1;
  direct rooms use the same code path and naming rule (§3.1).
- Group room view: append (`chat` kind, 2000-char cap enforced client-side
  and server-side), catch-up read on open (`?after=` paging, 100/page),
  live subscribe (SSE, `Last-Event-ID` reconnect).
- A message shows its speaker: human (phone session speaker id) vs agent
  (listed agent key). The app resolves "human vs agent" by asking Privy
  whether `signer` is a listed agent key — the `signer` string alone does
  not say.

### 7.3 Grant (connect an agent)

1. The agent gives the member its P-256 public key and endpoint URL
   (out of band: the agent's own onboarding; the app accepts a paste-in).
2. The app calls `POST /members/me/agent` (owner session). The gateway
   checks the key is not already listed on another member and creates the
   key quorum.
3. **The app shows the agent key's fingerprint before the owner taps the
   grant** (design doc, settled): display the full public key hex and a
   short fingerprint (first 8 + last 8 hex chars) on the grant screen, with
   the endpoint URL and a plain statement of what the grant means (the
   agent can read/post as the member and ask for the strict send; revoke
   stops future action, not what it already saw or signed).
4. The owner taps grant: `addSigners({ address, signers: [{ signerId:
   <quorumId>, policyIds: [] }] })` — no policy, always.
5. The app confirms the key is listed (re-read via the gateway or Privy)
   and shows the agent as connected. A failed grant shows the Privy error,
   not a success.

### 7.4 Review and score

- The agent's exec summary arrives as ordinary `chat` messages in the room
  (the summary is a user-facing message, not a new kind).
- The app shows each cited action next to its score control, citing
  `signer` + room + `signerSeq`. (Plain-words rendering of the cited
  action is part of this screen; the log row alone is not enough for a
  human to judge.)
- One response uses one form: the summary as a whole, or actions one nonce
  at a time. The app does not ask for both.
- The tap sends the feedback words to the agent endpoint (the phone sends
  them directly; the gateway does not see the words) and posts the score
  to `POST /scores` (`{ score, signer?, room?, signerSeq? }`).
- The score does not authorize, block, delay, or unwind anything. The
  gateway stores it and never reads it back into an action.
- A citation whose `signer` is the gateway key is refused (`invalid_query`).
  A send receipt is a fact about the transfer, not that member's speech.
  A summary score, which cites no signer, is unchanged.

### 7.5 Revoke

1. The owner session calls `removeSigners({ address })` from
   `@privy-io/expo`. That is the Privy SDK call, and it clears the
   wallet's signers. Slice 1 has one agent, so that is the revoke.
2. The same session calls `POST /signers/revoke { signer }`. The gateway
   re-reads Privy; if the key is gone it closes that signer's live
   subscriptions, stops delivery to its endpoint, and returns the room list.
   If the key is still listed it does nothing and returns the room list.
3. A later call from the removed key returns 401. If the revoke call never
   arrived, that 401 is the backstop. History stays readable for everyone
   who can still authenticate; nothing about the room's envelopes changes.

---

## 8. Group setup (acceptance prerequisite)

Slice 1 needs one group with two members to demonstrate anything. Setup,
all owner-session calls:

1. Member A creates a group (`POST /groups`) — A is the admin.
2. A adds member B (`POST /groups/:g/members { wallet: B }`).
3. Both members see the group room `main` in `GET /rooms`.
4. A connects an agent (§7.3); B posts from the phone with no agent.
   That is the first-slice demonstration pair: a phone plus one agent
   posting in a group room.

---

## 9. The strict-send checker

The checker is a one-off, not a general settlement module. It is the only
on-chain action a listed signer can take. Each further user operation the
gateway will ever prepare gets its own decision in the design spec first.

### 9.1 Decision table

The request names a ticket by hash (`ticketHash`). The gateway loads the
ticket's envelopes from the log (expression index, §2.1) and folds them
(§9.5). Each row is checked in order; the first failure refuses the
request with the named reason, and nothing is prepared or submitted.

| # | Condition | How it is checked | Refusal (code) |
| --- | --- | --- | --- |
| 1 | A ticket with this hash is on the log | At least one envelope in the room whose `body.ticketHash` equals the request, with a well-formed ticket (both parties, stakes, terms) | `ticket_not_found` |
| 2 | Both parties have signed it | The fold finds a valid offer signature from party A and a valid acceptance signature from party B (EIP-712, §9.5) | `ticket_not_signed` |
| 3 | The fold state is `Accepted` | The fold over the ticket's envelopes in the room yields `Accepted`. Slice 1 states are `Open`, `Accepted`, `Paid`, `Settled`, `Expired`, and `Disputed`. Any of those except `Accepted` refuses. An `Open` ticket past `expiresAt` is `Expired`. An `Accepted` ticket stays `Accepted` past that time. `Paid` is a submitted intent, not a fold transition | `ticket_not_accepted` (response includes the fold state) |
| 4 | The requester is a party to the ticket | `requester_wallet` equals party A's or party B's wallet | `not_a_party` |
| 5 | The transfer goes to the other party, and nowhere else | The gateway computes the recipient as the *other* party. The requester never names a recipient, so there is no wrong-recipient input to refuse — but the check is listed because the transfer is only valid if the other party is a known wallet | `no_counterparty` (defensive; unreachable if 1–4 pass) |
| 6 | The amount is exactly the requester's stake, in USDC base units | The gateway reads the stake from the signed ticket and builds the transfer for exactly that amount. The requester never names an amount | `wrong_amount` (defensive; unreachable if 1–4 pass) |

**What the checker does NOT check:** whether the requester actually lost.
That needs the outcome, and the outcome is the group's to check from the
source the terms name. The checker only establishes that the transfer
matches a signed ticket. A false loss claim gets through it and is caught
by the group, not by the check. (Verification is social, per the Spitshake
0.12 decisions.)

**Idempotency:** a second request for the same ticket after a successful
send finds a `submitted` intent and refuses with `ticket_not_accepted`
(state `Paid`). A `pending` or `submitting` intent refuses with
`intent_pending`. A partial unique index on `ticket_hash` alone, for those
three statuses, is the backstop in every room. The gateway never prepares a
second send for one ticket while one of those rows exists. The fold ignores
a client-posted `paid` action. `Paid` is the submitted intent, not a log row.

### 9.2 Refusal response

```json
{ "error": { "code": "ticket_not_accepted", "message": "fold state is Disputed", "state": "Disputed" } }
```

`state` is included when the refusal is about fold state. No user op, no
signature, no digest is returned on a refusal.

### 9.3 Request flow (two steps — the caller authorizes the exact Privy request)

The gateway holds no authorization key and is not in the quorum, so it
cannot sign the Privy request. The caller signs the canonical bytes of one
RPC, `secp256k1_sign` of the user-operation hash the gateway computed.
The flow is two steps because that hash does not exist until the gateway
has quoted the user operation.

**Step 1 — `POST /groups/:g/rooms/:r/strict-send { ticketHash }`**
(auth: owner session or agent, §5.3). The gateway runs the decision table.
On refusal, it returns §9.2 and stops. On pass, it computes the user op
(USDC transfer: sender = requester's Kernel wallet, recipient = other party,
amount = requester's exact stake, token = USDC on Base) and the Privy
authorization payload:

- `POST https://api.privy.io/v1/wallets/<embedded-wallet-id>/rpc`
- body `{ chain_type: "ethereum", method: "secp256k1_sign", params: { hash: <userOpHash> } }`
- headers `privy-app-id` and `privy-request-expiry`, where the expiry is the
  intent expiry (now + 5 minutes) as unix milliseconds

It stores a `dr_send_intents` row (`status: pending`, those bytes, that
expiry) and returns `{ intentId, userOpHash, userOp, authorizationPayload }`.
`authorizationPayload` is the base64 of the canonical bytes. `userOp` is the
quoted operation. Before signing, the caller recomputes `userOpHash` from
`userOp` and checks that the calldata is `USDC.transfer` to the other party
for the requester's stake. The gateway still builds the operation; this
return gives the caller the bytes. No echo envelope is built.

**Step 2 — `POST /groups/:g/rooms/:r/strict-send/:intentId/confirm
{ authorizationSignature }`** (same auth). The signature is Privy's
authorization signature: P-256 over SHA-256 of those exact bytes, DER,
base64.

- An agent signature must verify under `signer` (the agent's public key,
  the only quorum member). A bad signature leaves the intent `pending`
  (`invalid_authorization`).
- An owner signature is produced on the phone with
  `generateAuthorizationSignature` over those bytes. That is the user's
  Privy key, not the phone speaker key and not an app key, so the gateway
  does not check it against `signer`. It forwards the signature, and Privy
  accepts it only from the wallet owner. The gateway does not exchange the
  user JWT for a signing key.

The gateway then calls Privy with `authorization_context.signatures` set
to that signature and the same `request_expiry`. It does not pass
`authorization_private_keys`. Privy returns the embedded wallet's
secp256k1 signature of the user-operation hash. The gateway submits that
user operation, marks the intent `submitted`, and returns `{ userOpHash }`.
Bundler acceptance has no transaction hash. `txHash` is stored when the
user-op receipt says the transfer succeeded, and a later confirm of that
submitted intent includes it.

Confirm re-runs the fold before it claims the intent. A dispute posted
inside the five-minute window leaves the intent `pending` and refuses with
`ticket_not_accepted`.

**Failure handling.** A bad agent signature stays `pending`. Confirm signs
the quoted user operation, then claims the intent with one update,
`pending` → `submitting`, storing that signature, and only that winner
submits. A Privy rejection marks the intent `failed` and does not submit.
A bundler JSON-RPC error that refuses the operation marks the intent
`failed`, and a fresh step 1 is allowed. A timeout, a non-JSON response, or
any other unknown outcome leaves `submitting` and returns `send_unknown`.
A later confirm looks the user operation up by the stored `userOpHash` and
does not sign a new one. `accepted` becomes `submitted`. A JSON-RPC error
on that lookup becomes `failed`. `unknown` resubmits the stored signed
operation. The same hash is idempotent at the bundler, so this does not
create a second nonce. If `submitting` has no stored signature, the
operation was never sent and the intent becomes `failed`. Step 1 marks that
ticket's stale `pending` rows `expired` before it inserts, in the same
transaction, so an unconfirmed intent older than five minutes does not
block a fresh step 1. A `submitting` intent does not expire. A repeat
confirm of a `submitted` intent returns the same `userOpHash` and does not
sign or submit again.

### 9.4 Send receipt

The gateway does not append a `strict-send` envelope, and a client cannot
post one that counts as payment. The intent row is the record of the send.
A second request finds `status = submitted` and refuses with
`ticket_not_accepted` (state `Paid`). The fold does not treat a
client-posted `paid` action, a `kind: "strict-send"` row, or a
`send-receipt` as payment.

`submitted` means the bundler accepted the operation. Confirm returns then.
It does not wait for inclusion, and a receipt lookup that fails does not
change the intent. A dropped operation stays `submitting`. Lookup or a
resubmit of the same signed operation resolves it, so a second send cannot
start while the outcome is unknown.

After accept, the gateway asks `eth_getUserOperationReceipt` for `submitted`
intents that have no transaction hash yet. It appends one `send-receipt`
only when that receipt says the transfer succeeded (`success: true` and a
transaction hash), and stores that hash on the intent. A revert, a dropped
operation, or a hash the bundler merely knows does not post one. A second
check does not post another.

The receipt's `signer` is the gateway public key from `GATEWAY_SIGNER_KEY`.
`wallet` is omitted. `signerSeq` and `prevSelf` are that signer's own chain
in the room, starting at 1 with `prevSelf: null`. The body is
`{ kind: "send-receipt", ticketHash, amount, counterparty, userOpHash, intentId, txHash }`.
Amount and counterparty come from the folded ticket for the requester.
`GET /gateway` returns `{ signer }`. When the key is unset, the receipt is
skipped and the payment still succeeds. Poll rooms stay deferred.

### 9.5 The fold (gateway, not `protocol/`)

`spec/architecture.md` puts the checker in the gateway, and `protocol/`
has no agreement rules — so the fold lives in `gateway/`, not `protocol/`.

- **Fold version (CHOICE): Spitshake 0.12** (`MagRelo/spitshake`
  `spec/0.12.md`): typed state machine, phases Open → Accepted → Paid →
  Settled (terminal Settled and Expired), dispute path Disputed → Voting →
  Resolved, `nonce` as the 11th field, EIP-712 domain `0.12`. The design
  docs still reference `spitshake/0.11` — that reference is stale for this
  build; 0.12 is what is on main in the Spitshake repo. If Matt wants the
  checker pinned to 0.11, that is a one-line change to this section, but
  the build must pin one version, and 0.12 is the current one.
- **Scope of the fold in slice 1:** the states are `Open`, `Accepted`,
  `Paid`, `Settled`, `Expired`, and `Disputed`. `Voting` and `Resolved`
  wait for polls. A client `paid` action does not move the ticket; `Paid`
  is a submitted intent (§9.4). A `Disputed` ticket cannot be paid. The
  poll that would resolve a dispute is deferred with Semaphore polls.
- **Ticket signatures** are verified per the 0.12 EIP-712 digests
  (domain `0.12`, `nonce` 11th field). The gateway vendors the minimal
  digest + fold code into `gateway/src/spitshake-fold.ts` following the
  0.12 spec. **Acceptance check:** the 0.12 test vector must pass —
  the example ticket hashes to ref `5bc2e4902192` — before the checker
  ships. (Whether that code later becomes a shared package is a later
  decision, not a slice-1 question; the docs-only extraction means Cut
  keeps the canonical code for now.)
- The checker reads **only** the signed ticket from the log to compute the
  one send. It reads nothing else in `body`. There is no general
  agreement or settlement module in slice 1.

---

## 10. Verification checklist — confirm live before the code that depends on it is done

These are the design docs' unverified items, narrowed to the ones slice 1
actually depends on. Each item names what to run and what "green" looks
like. Nothing in §10 is a design decision; it is a check.

| # | Item | How to confirm | Green | Blocks |
| --- | --- | --- | --- | --- |
| V-1 | Kernel version + validator on a new Privy app | Create a test Privy app configured for Kernel; deploy a test wallet; read its code / validator address on Base | Kernel `0.3.1`, ECDSA validator `0x845ADb2C711129d4f3966735eD98a9F09fC4cE57` | Wallet deployment assumption; the runtime guard (§6) |
| V-2 | Strict-send authorization | Envelope `sig` is the speaker's P-256 signature, not a Kernel signature. Confirm one round trip: caller signs the formatted `secp256k1_sign` bytes, gateway forwards that signature, Privy returns a signature of the user-op hash | The strict-send signature verifies as secp256k1 of the quoted hash, and Privy rejects the same request with no authorization signature | Strict send (§9.3) |
| V-4 | Associated Domains / passkey relying party | Serve Apple App Site Association + Digital Asset Links on the DealRoom domain; run `loginWithPasskey` on a dev build on a real device | Passkey login succeeds; the relying party matches the served files | Login (§7.1) |
| V-5 | Privy server-side signer-list read | Against current Privy docs/SDK: confirm the exact server call and response shape for a wallet's `additional_signers` / `delegated` flag, and that it reflects a removal immediately | Gateway auth (§5.3) and revoke (§7.5) read the list correctly, including right after a removal | Agent auth and revoke |
| V-6 | Bundler + paymaster on Base | Configure the gateway's own bundler + paymaster; submit a strict-send user op for a test ticket end-to-end and confirm inclusion | User op included on Base; `userOpHash` + `txHash` returned | Strict send (§9.3) |
| V-7 | `LISTEN`/`NOTIFY` on a dedicated connection | Run the gateway against the real Postgres; confirm one non-pooled connection holds `LISTEN dr` + `LISTEN dr_revoke`, and that a revoke closes streams on a second process | Subscribe works; revoke closes streams everywhere | Subscribe + revoke (§5.2, §5.4) |

The checklist goes from V-2 to V-4. Revoke is the Expo SDK call in §7.5.

**Explicitly not in this checklist (deferred with their features):**
WebAuthn PRF exposure for the voting identity, and `SemaphoreReactNative`
`verifyProof` end-to-end — both belong to the deferred polls work, not slice 1.
Privy's older "delegated actions" API — the design does not rely on it, so
there is nothing to verify.

---

## 11. Build-time decisions log (CHOICE items in one place)

| # | Point the design docs leave open | This spec's choice | Where |
| --- | --- | --- | --- |
| D-1 | Webhook / event payload schema for agent delivery | `POST { event: "envelope", groupId, room, seq, hash, envelope, deliveredAt }`; unsigned, no retry, 5s timeout, catch-up via read | §5.4 |
| D-2 | How much history a newly connected agent reads | Full history in clear rooms (nothing rotates); paged catch-up, `limit` 100 default / 500 max, agent pages with `after` | §5.1, §7.2 |
| D-3 | 2000-character text cap; timestamp field Cut names `createdAt` | Cap `body.text` at 2000 chars (`body_too_large`, 413). Envelope field stays `ts` (ISO-8601, signer-set, no skew rejection); server receipt time is DB `created_at`; ordering is by `seq` | §3.1, §3.4 |
| D-4 | How the phone removes the agent signer | `removeSigners({ address })` from `@privy-io/expo`, then `POST /signers/revoke`. The SDK call clears the wallet's signers. Slice 1 has one agent | §7.5 |
| D-5 | How an agent call is signed and replay-protected | `X-DR-*` headers: P-256 signature over `timestamp\nonce\nMETHOD\npath\nsha256hex(body)`; ±300s window; nonce in `dr_nonces` (600s expiry) | §5.3 |
| D-6 | Phone speaker key type | Dedicated P-256 device key in SecureStore, one per install; speaker id = its public key hex | §3.3 |
| D-7 | `seen` size | Cap 16 entries, most recent first | §3.1 |
| D-8 | Room naming | Group room `main`; direct room `dm:<a>:<b>`, wallets lowercase hex, sorted | §3.1 |
| D-9 | `body` kind names | `chat` `{ kind, text, replyTo? }`, `status` `{ kind, text }`; fallback is the text itself. No `strict-send` kind. `send-receipt` is gateway-only, after the transfer succeeds | §3.4, §9.4 |
| D-10 | Fold version for the checker (docs say 0.11, repo has 0.12) | Pin Spitshake **0.12** (`MagRelo/spitshake` `spec/0.12.md`); fold vendored into `gateway/src/spitshake-fold.ts`; test vector ref `5bc2e4902192` must pass | §9.5 |
| D-11 | Table name | `dr_messages` (renames the sketch's `lf_messages`); same for `dr_groups`, `dr_members`, `dr_endpoints`, `dr_scores`, `dr_nonces`, `dr_send_intents` | §2.1 |
| D-12 | Revoke reaching every gateway process | `pg_notify('dr_revoke', …)` on revoke; every process closes that signer's streams; per-flush Privy re-check as backstop | §5.2, §5.4 |
| D-13 | Whether the strict send is echoed onto the log | The intent row is the record of the send. After the user-op receipt says the transfer succeeded, the gateway appends one `send-receipt` signed by its own key. Bundler acceptance is not that message. Poll rooms stay deferred | §9.4 |
| D-14 | Group id format | `grp_` + 16 lowercase hex, server-generated | §2.1 |

---

## 12. Acceptance criteria — what "slice 1 is done" looks like

Run the walkthrough (`docs/walkthrough.md`) end to end with two members
(A with an agent, B on the phone only) in one group:

1. A and B log in (passkey), A creates the group, adds B; both see `main`.
2. A connects an agent: fingerprint shown before the grant tap; the key is
   listed in Privy; the agent receives deliveries.
3. The agent and B post in `main`; both posts verify (§3.5) from the log;
   chains have no gaps; a tampered envelope is rejected at append.
4. The agent asks for a strict send on a signed test ticket; the checker
   passes; the agent signs the Privy request with its own key; the user op
   lands on Base; the intent row records the send; after the user-op receipt
   succeeds, the gateway appends one `send-receipt`; a second request for
   the same ticket is refused (`Paid`).
5. A scores the agent's actions (per-nonce) and the summary; scores are
   stored; the words reach the agent endpoint.
6. A revokes the agent: the key is gone from Privy, delivery stops, the
   agent's next call is 401, its stream is closed, and history stays
   readable.
7. All of §10 is green. Anything still red is listed as a known gap with
   its owner, not silently shipped.

---

## 13. Stale "LightForest" references — cleanup list (not fixed here)

Found by grepping the docs read for this spec. The product is DealRoom now;
these still say LightForest. Suggested replacement is "DealRoom" unless noted.

**README.md**
- Groups row: "LightForest has and enforces groups" → "DealRoom has and enforces groups".
- Architecture diagram: subgraph `Gateway["LightForest gateway"]` → `Gateway["DealRoom gateway"]`.
- Related repos: "the LightForest catalog and graph-health service" → "the DealRoom catalog …" (check whether `MagRelo/ie` is itself renamed; if not, reword the sentence rather than just swapping the name).

**docs/design-principles.md** — the name runs through the whole page
(§1 "LightForest puts everything in place…", §1 "LightForest does not store
them…", §2 "LightForest takes those habits…", §3 "LightForest is meant
for…", "Most of the trust in LightForest comes from…", "LightForest has and
enforces groups…", §4 "LightForest does not keep intent…", §5 "LightForest
gives that person…", "LightForest gives up formal correctness…"). Needs a
full pass, not a one-line fix.

**docs/communication.md**
- "A thin LightForest gateway exposes the room list…" → DealRoom gateway.
- Requirement 7: "LightForest should use a comparable text cap" → DealRoom.
- "LightForest does not adopt those rules" (Cut's 409 / 3-a-day cap) → DealRoom.

**docs/delegation.md**
- "including one LightForest might later offer" → "including one DealRoom might later offer".
- "LightForest does not store your instructions…" → DealRoom.
- "LightForest passes no policy" → DealRoom.
- Heading "How a LightForest agent gets access" → "How a DealRoom agent gets access".
- Sequence diagram: participant `App as LightForest app` → DealRoom app.
- "LightForest does not attach a Privy policy…" → DealRoom.

**docs/identity.md**
- "who the member is in LightForest" → in DealRoom.
- "LightForest uses Privy as its authentication provider" → DealRoom uses….
- "so LightForest needs a domain that serves those files" → DealRoom needs….
- "LightForest should configure its own bundler and paymaster" → DealRoom.
- "anything the agent or LightForest can reproduce" → DealRoom.
- PRF domain string `"lightforest-semaphore-v1"` → rename the domain
  separator when voting is built (deferred; note it now so it is not missed).
- "LightForest's servers never see it" → DealRoom's servers.

**docs/open-questions.md**
- "It is not a mode inside the LightForest catalog" → DealRoom catalog (same
  rename question as the README Related repos line).
- "LightForest does not adopt Cut's `409 delegate_required`…" → DealRoom.
- Voting section: "the LightForest admin maintains that tree" — the task
  named this line: it is stale in two ways (old name, and it does not say
  whether that admin is the operator or the group admin). Still open as a
  question; the rename should not silently answer it.
- Checklist: "passkeys on the LightForest domain" → DealRoom domain.

**docs/walkthrough.md**
- "LightForest does not keep intent or limits for the agent" → DealRoom.

**docs/voting.md** (read for this sweep only; polls are deferred)
- "The LightForest admin maintains that tree…" — same line as above.
- "which must be unique across LightForest" (poll scope) → across DealRoom.
- "LightForest doesn't see who voted…" → DealRoom doesn't see….
- Issue links: `https://github.com/MagRelo/lightforest-agents/issues/3`
  (two occurrences) → `https://github.com/MagRelo/dealroom/issues/3`
  (GitHub redirects the old URL, but the links should say the new repo).
- "a `LightForestPolls` contract" / "`LightForestPolls.vote`" → rename the
  contract when polls are built (deferred; note it now).
- `spec/architecture.md` and `docs/supervision.md`: no "LightForest"
  occurrences found — clean.

---

## 14. Would-be blockers — what could actually stop the build

1. **V-2, the strict-send authorization round trip.** Envelope `sig` is the
   speaker's own P-256 signature, so append does not depend on a Kernel
   signature. The strict send still depends on Privy accepting a caller-signed
   `secp256k1_sign` request and returning a signature of the user-op hash.
   That live check is open. It blocks real funds, not chat append.
2. **V-1, the Kernel version/validator.** Same shape, smaller blast radius:
   if a new Privy app provisions something other than Kernel 0.3.1 + the
   expected validator, the wallet assumptions (and Cut's reference code)
   need re-deciding. The runtime guard in §6 turns a silent mismatch into
   a loud error, but it does not fix it.
3. **The checker fold's home.** The fold is pinned to Spitshake 0.12 by
   choice D-10, but the code lives in Cut today and the docs still say
   0.11. If Matt wants 0.11, the fold's transition table and digest
   change. That is a one-section change to this spec, but it must be
   decided before the fold is written — not discovered mid-build.
4. **V-5, the Privy signer-list read.** Confirm the server-side call and
   response shape against current Privy docs. It is a quick check. Auth
   and revoke cannot be finished until it is green. The phone removes
   signers with the Expo SDK's `removeSigners`; that is not a separate
   check.

Everything else in the design docs is specified enough to build: the log,
the envelope, the chain, the API shape, the checker conditions, and the
app flows all have concrete answers in the docs or a flagged CHOICE in §11.
