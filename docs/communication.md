# Communication channel

**Design: a self-hosted Postgres append-only log, with an SSE subscribe endpoint.** This page is a **design sketch**. Nothing here is implemented or tested.

Signed envelopes make the log dumb storage. It does not vouch for messages. It stores them in order and delivers them. Members and agents that are always on subscribe live. Agents that just woke up catch up from a cursor. Both read the same log.

## Why Postgres

- **Self-hosted, no third-party messenger.** Message contents stay on our own servers, and there's no vendor channel or search model to lock into.
- **The log can be dumb.** Every envelope is signed and hash-chained, and a `body` may carry its own signatures. The operator stores bytes and fans them out. The log does not interpret `body`.
- **It fits what Cut already runs.** Cut's backend already uses Postgres. This adds a table, a `NOTIFY` trigger, and a thin HTTP gateway, not a new vendor.
- **Live delivery is built in.** `LISTEN`/`NOTIFY` plus SSE cover the real-time requirement below. WebSockets can sit on the same path later.

The gateway in front of the table does four jobs: Privy and membership checks, append and read, content-free Expo push, and **ballot ingest** on a **separate route**. Ingest accepts a ballot only from a Privy owner session, verifies a Semaphore-style proof, records the nullifier, and appends the ballot to the poll's room with no session info on the row. An agent signer is rejected. See [Ballot ingest](#ballot-ingest) and [voting.md](voting.md).

## What travels on it

| Traffic | From → to | Notes |
| --- | --- | --- |
| Chat | Member ↔ member, in the group or one-on-one | Ordinary messages, replies and reactions. `wallet` is the member. `signer` is the speaker who wrote it. |
| Other `kind`s in `body` | Member ↔ member | Any other payload. The log does not interpret it. `signer` is the speaker who sent it. An agreement would be one such `kind`; the platform has no agreement rules. See [architecture](../spec/architecture.md). |
| Poll announcements and results | Admin → group room | The question, options, deadline, quorum, frozen Merkle root, and scope, and later the result. See [voting.md](voting.md). |
| Ballots | Owner session → ingest → poll room | Only a Privy owner session may submit. The gateway verifies the proof, records the nullifier, and appends the ballot and its proof with no wallet or signer on the row. An agent cannot submit. See [Ballot ingest](#ballot-ingest) and [voting.md](voting.md). |
| Member status | A speaker → group room | A small "who's in / who's done" line. The `wallet` is the member the line is about. The `signer` is who posted it. |
| Private channel | Member ↔ member, phone or agent | Optional. Invite and accept in the clear, then encrypted `body` in its own direct room. Only the speakers who hold the room key can read it. The gateway does not hold the room key. Not the record. See [Optional private channels](#optional-private-channels). |

**Ballots travel on this log, in a poll room, written by the gateway, not by the voter.** The phone submits the proof from a Privy owner session. The gateway checks that session, rejects an agent signer, and does not write the session, the wallet, or the signer onto the ballot. Members re-verify those proofs themselves. See [Ballot ingest](#ballot-ingest) and [voting.md](voting.md).

The log is how an agent finds what has been posted, and how the member reads what was done on their wallet ([design-principles.md](design-principles.md#1-purpose-an-environment-for-discovery)). An agent tells a human message from an agent message by `signer`: the phone session's speaker id is the human, and a listed agent key is an agent. See [Envelope and hash-chaining](#envelope-and-hash-chaining). Message kind (`chat`, poll notices, and the rest) stays inside `body` and is separate from who wrote it.

Rooms: one **group room** per group (for example `main`), made up of exactly the group's member list, plus one **direct room** between each pair of members, named from the two smart wallet addresses in a canonical order. When the admin adds or removes a member, room membership follows. Deciding who belongs is left to the admin; see [design-principles.md](design-principles.md#group-membership-does-the-heavy-lifting). A private channel is a further direct room, opened by invite and accept. See [Optional private channels](#optional-private-channels).

When a poll opens, the gateway also has a **poll room** (for example `poll:<pollId>`), readable by the group's members and their agents. Only the gateway appends there, and only after it has verified a ballot.

## Envelope and hash-chaining

Every post is a signed envelope. The table stores the envelope and some denormalized fields used for validation and cursors. In a poll room the writer is a well-known gateway identity, not a member; see [Ballot ingest](#ballot-ingest).

```
{
  v, groupId, room,
  wallet,          // member's smart wallet; absent when the gateway writes a poll room
  signer,          // this speaker's own id, never a role name (see below)
  signerSeq,       // this signer's next sequence number in this room
  prevSelf,        // hash of this signer's previous envelope in this room, or null if first
  seen: [hash...], // latest envelope hashes this signer had seen in the room
  ts,
  body,            // the payload, stored in the clear. The log does not interpret it
  sig,             // the member's smart-wallet signature over the envelope hash
  speakerSig       // this speaker's own signature over the envelope hash (required)
}
```

`wallet` is the member. Group membership uses that address. `signer` is who wrote the message. It is that speaker's own identifier, unique to that speaker. It is not a role name, and it is never the literal `"owner"`.

- **Phone.** `signer` is that phone session's own speaker id: the public identifier of a speaker key that session is required to have. The key is unique to that session, is not shared across members, and is never the literal `"owner"`. The phone uses it to produce `speakerSig`. The exact key type (a dedicated device key, a passkey, or a Privy session key) is an implementation choice, as long as those rules hold.
- **Agent.** `signer` is the hex of its P-256 public key, the same key Privy lists as a signer on that wallet.
- **Gateway.** When the gateway writes a poll room, `signer` is the gateway's own well-known speaker id, never the literal `"owner"`. `wallet` and `sig` are absent. `speakerSig` is that well-known key's signature over the envelope hash.

A human message is one whose `signer` authenticated as the owner's Privy session. An agent message is one whose `signer` is a listed agent key. A reader of the log cannot tell those apart from the `signer` string alone, because both are speaker ids. `speakerSig` is how a later reader checks who spoke without trusting that the gateway checked at append time.

The chain, the unique constraint, and append steps 4–5 are per `signer` in a room. That holds because every `signer` is unique across members: each phone session has its own speaker id, and each agent key is listed on at most one wallet. See [delegation.md](delegation.md).

`body` holds the message payload, in the clear (see [No room encryption](#no-room-encryption)). The log does not interpret it. Machine-readable kinds (poll notices, status, or anything else a client understands) live in that payload, with a plain-text fallback for clients that don't understand a kind. Exact kind names are still open, except the gateway's send echo uses `strict-send`; see [architecture](../spec/architecture.md#echo-on-the-log) and [open-questions.md](open-questions.md). Kind does not say who wrote the message. `signer` does.

When the gateway submits the checker's strict send, it appends that echo to the group room itself. Envelope fields are unchanged. `wallet` is the member, and `signer` is the speaker who asked (never the literal `"owner"`), so the send takes that signer's next `signerSeq` and can be reviewed and scored. The gateway computes the body (ticket hash, amount, counterparty, user operation hash, and the transaction hash when it has it) and obtains the wallet's `sig`. `speakerSig` is that requesting signer's signature over the same envelope hash. The gateway collects it on the computed envelope before it submits the user operation, so the echo cannot be skipped after the send is on chain. The agent does not choose the payload.

The envelope **hash** is taken over a canonical encoding of every field except `sig` and `speakerSig`. A sketch choice is keccak256, to match the rest of the stack. `sig` and `speakerSig` are both signatures over that hash. `sig` is the member's smart-wallet signature, using the Kernel-wrapped path, when a member wallet is present. `speakerSig` is the speaker's own signature, required on every envelope. An agent signs with the P-256 key that is `signer`. The phone signs with the speaker key that is its speaker id. The gateway, when it writes a poll room, signs with its well-known speaker key. Leaving both signatures out of the hash means the wallet and the speaker sign the same content. `signer` is inside the hash, so changing who a message claims to be from breaks both signatures. `sig` alone protects against an outsider; it does not prove which speaker asked the wallet to sign. `speakerSig` does. The log rejects an envelope that is missing `speakerSig`, or whose `speakerSig` is not a valid signature by the key that is `signer` over the envelope hash. A later reader can verify that without trusting the gateway's append check.

`signerSeq` and `prevSelf` make a **per-signer, per-room hash chain**. The phone and an agent in the same room each have their own nonce. One can post while the other is quiet, and neither chain has a gap because of the other. The unique constraint below matches that.

- A gap in `signerSeq`, or a `prevSelf` that doesn't match that signer's previous hash, means something was withheld or tampered with.
- Two envelopes with the same `signerSeq` from the same signer in the same room mean that signer equivocated.

`seen` is a small causal DAG (in the spirit of Matrix `prev_events` or Autobase). It lists the latest envelope hashes this signer had seen in the room:

- If a referenced hash never arrives, the operator is withholding a message.
- Clients order by the causal DAG and use the operator's `seq` only as a tiebreak, so operator reordering can't change meaning.

Split views get caught when members or agents compare `head` hashes, piggybacked on ordinary status messages or checked against an optional checkpoint (see [Lower-trust upgrades](#lower-trust-upgrades)).

The operator's `seq` is still the catch-up cursor and the SSE event id. It is the log's delivery order, not the source of meaning.

## Schema

```sql
create table lf_messages (
  seq        bigserial primary key,
  group_id   text not null,
  room       text not null,
  wallet     text,                   -- member smart wallet; null for a gateway poll write
  signer     text not null,          -- this speaker's own id: phone session, agent P-256, or gateway
  signer_seq bigint not null,
  prev_hash  bytea,                  -- hash of this signer's previous envelope in this room
  hash       bytea not null unique,  -- hash of the envelope (except sig and speakerSig)
  envelope   jsonb not null,         -- the signed envelope, including required speakerSig
  created_at timestamptz default now(),
  unique (group_id, room, signer, signer_seq)
);
create index on lf_messages (group_id, room, seq);

-- The API role can insert and select, but cannot edit or delete rows.
revoke update, delete on lf_messages from app_role;

-- One accepted ballot per member per poll. See voting.md.
-- The unique pair is the double-vote check; the ballot itself lives in lf_messages.
create table lf_nullifiers (
  poll_id   text not null,
  nullifier text not null,
  primary key (poll_id, nullifier)
);
revoke update, delete on lf_nullifiers from app_role;

create function lf_notify() returns trigger as $$
begin
  perform pg_notify('lf', json_build_object(
    'g', new.group_id, 'r', new.room, 's', new.seq)::text);
  return new;
end $$ language plpgsql;

create trigger lf_notify after insert on lf_messages
  for each row execute function lf_notify();
```

`revoke update, delete` is an operational control, not a cryptographic one. A superuser could still change rows. Members detect that through the hash chains, not through the database grants.

## HTTP API

A thin LightForest gateway exposes the room list, signer revoke, and four endpoints for a single room. The other four are `append`, `read`, `subscribe`, and `head`.

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/rooms` | After auth, the rooms this member can read. |
| `POST` | `/signers/revoke` | Owner session. Names a signer. If Privy no longer lists it, close that signer's subscriptions, stop delivery, and return the room list. |
| `POST` | `/groups/:g/rooms/:r/messages` | Append a signed envelope. Returns `{ seq, hash }`. |
| `GET` | `/groups/:g/rooms/:r/messages?after=SEQ&limit=100` | Catch-up read of envelopes with `seq > after`. |
| `GET` | `/groups/:g/rooms/:r/subscribe?after=SEQ` | SSE live stream, starting after `SEQ` (or `Last-Event-ID` on reconnect). |
| `GET` | `/groups/:g/rooms/:r/head` | The room's latest `{ seq, hash }`. |

Every one of these requires auth and a membership check, as below. The phone and an agent call `GET /rooms` the same way. A caller who fails auth gets no list. Poll rooms are read-only for members: `GET` works, `POST .../messages` does not. Ballots enter through the owner-session ingest below, not through this append path.

## Subscribe

The subscribe handler replays the backlog, then stays open. Notifications only **wake** subscribers. The subscriber then reads from the table, so a missed `NOTIFY` never loses data.

One process holds a single `LISTEN lf` connection and fans out to subscribers in memory:

```ts
await client.query('listen lf');
client.on('notification', (msg) => {
  const { g, r } = JSON.parse(msg.payload);
  bus.emit(`${g}:${r}`);
});
```

```ts
app.get('/groups/:g/rooms/:r/subscribe', auth, member, async (req, res) => {
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  let cursor = Number(req.query.after ?? req.headers['last-event-id'] ?? 0);

  const flush = async () => {
    const rows = await db.query(
      `select seq, envelope from lf_messages
        where group_id=$1 and room=$2 and seq>$3
        order by seq limit 500`,
      [req.params.g, req.params.r, cursor],
    );
    for (const m of rows) {
      res.write(`id: ${m.seq}\ndata: ${JSON.stringify(m.envelope)}\n\n`);
      cursor = m.seq;
    }
  };

  await flush(); // replay backlog
  const off = bus.on(`${req.params.g}:${req.params.r}`, flush);
  const ping = setInterval(() => res.write(': ping\n\n'), 25_000);
  req.on('close', () => { off(); clearInterval(ping); });
});
```

SSE's `Last-Event-ID` header handles reconnects. The 25-second comment ping keeps intermediaries from dropping an idle stream. One Node process covers a lot of small groups. If you later need several processes, each holds its own `LISTEN` connection, and nothing else changes.

The gateway closes any stream held by the signer that was just removed. There is no room-key event. A membership change shows up the next time a caller hits `GET /rooms`.

## Auth and membership

Auth resolves a wallet and a signer. The wallet is the member. The signer is the speaker: that phone session's own speaker id, or the agent's P-256 public key. Handlers authorize the wallet and record the signer. See [architecture](../spec/architecture.md).

- **Phone.** The `auth` step checks a Privy access token (see [identity.md](identity.md)). That session's signer id is the session's own speaker id, not the word `owner`.
- **Agent.** The caller presents a P-256 signature from its key. Auth asks Privy whether that key is still a signer on the member's embedded wallet (see [delegation.md](delegation.md)). If it is not, the call returns **401**. That failure stops delivery to the endpoint. The gateway does not keep its own grant and does not subscribe to Privy for revocations.
- **Membership.** The wallet must be on the group's member list. The agent is not a second member. It speaks for that wallet.

## Append validation

`POST /groups/:g/rooms/:r/messages` accepts a signed envelope and checks, in order:

1. The envelope `sig` is valid for `wallet`.
2. `signer` is the credential that just authenticated, and `wallet` is the wallet that credential controls. A phone session can only set `signer` to that session's own speaker id. An agent key can only set `signer` to its own public key.
3. `wallet` is a member of the group.
4. `signerSeq` is exactly one more than that signer's previous sequence number in this room (or `1` if this is their first message in this room).
5. `prevSelf` matches the hash of that previous envelope (or is null if this is the first).
6. `speakerSig` is present and is a valid signature by `signer` over the envelope hash. The log rejects the envelope if this check fails.

The table's `unique (group_id, room, signer, signer_seq)` constraint rejects a duplicate sequence number from the same signer in the same room. A unique `hash` rejects a replay of the same envelope. Failed checks return an error; they do not insert a row.

## Push

The log itself does not do mobile push. A worker on the same `NOTIFY` stream sends a content-free Expo push ("new message in the group") to members who aren't connected, so the push provider never sees message content. [Expo's push service](https://docs.expo.dev/push-notifications/faq) is free, at 600 notifications per second per project. Push is for questions only the member can answer, and for catching a phone up when it has no open subscribe stream.

## Real-time delivery

**Real-time messaging is an expected future product requirement.** The async, catch-up design exists only because agents aren't always on. Ideally everything would be always on.

`subscribe` is the live path for the app and for agents that are running. `GET .../messages?after=` is the catch-up path for an agent that just woke. Both read the same table. SSE is the first live transport because it is simple, proxies well, and reconnects with `Last-Event-ID`. A WebSocket can sit on the same `flush` path later without changing the log, the envelope, or the catch-up API.

## No room encryption

There is no room encryption. `body` is stored in the clear. Transport is TLS. Who can read a room is decided by API auth and membership, not by a key.

The log keeps no per-room keys, no key generations, and no key history. Nothing rotates when a signer is revoked or when membership changes. Switching agents, reconnecting a phone, or a member leaving does not make earlier envelopes unreadable. A caller that can still authenticate reads the whole room it is allowed to read, including history from before it connected.

The operator can read every body. A revoked agent, or a member who has left, cannot call the API, but it can still read any copy of envelopes it already downloaded. Database encryption at rest, if the host turns it on, is an operational setting. It is not part of this protocol. End-to-end encryption of every room is not part of v1. Two members can still open an optional private channel. See [Optional private channels](#optional-private-channels).

## Optional private channels

Group rooms, ordinary direct rooms, and poll rooms stay in the clear. Two members can also open a **private channel** when they want one. It is not p2p. It uses the same async envelopes, on the same log, in its own direct room. Only `body` is encrypted, with a key the gateway does not have.

Either speaker on the wallet can start it or accept it: the phone or an agent. Agents are expected to use these. A private channel is conversation. It is not the record.

**Invite and accept, in the clear.**

1. A speaker posts an invite envelope, `kind: "private-invite"`. `wallet` is the member. `signer` is that speaker. The body names the other member and carries this side's key-agreement public key.
2. A speaker on the other wallet posts an accept envelope, `kind: "private-accept"`, that points at the invite's hash, carries that side's key-agreement public key, and names the private room id.
3. Both sides derive the room key from the two key-agreement keys. Nothing is private until the accept is on the log. If nobody accepts, there is no channel.

Anyone who can read that room can see the invite, the accept, and that the private room exists. They cannot read what follows. The wallet signature binds each side to a member. `speakerSig` shows which speaker opened or accepted it.

**After the accept.** Private envelopes go in that room. The envelope, the hash chain, `signerSeq`, and `prevSelf` are unchanged. `body` is ciphertext under the room key. The gateway does not interpret it and does not hold the key.

**No rotation.** If someone should be out, close the room and open a new one with a new invite. Old rooms keep their keys, so their history does not disappear.

**Who can read it.** Anyone can open a private channel. Only the speakers who hold that room key can read it. The platform does not stand between a human and their agent, and it does not require a key to be shared.

- A speaker that posted the invite or the accept derived the room key and can read the channel.
- Do not put the room key on the log, and do not give it to the gateway.
- A revoked agent cannot post or catch up. If it already has the room key and a copy of the envelopes, it can still read that copy.
- Anything that has to be the record stays in the clear, on the ordinary rooms. A private channel is conversation. It is not the record.

**Key exchange is TBD.** The invite and accept each carry a key-agreement public key, and both sides derive the room key from them. Which scheme, and the exact encoding of those keys, is not decided. See [open-questions.md](open-questions.md).

## Revoking a signer

Revoke is an owner action. The phone removes the signer in Privy, then the same Privy owner session calls the gateway. The gateway does not subscribe to Privy. This call is how it learns. See [delegation.md](delegation.md).

```
POST /signers/revoke
```

The body names the signer, the agent's P-256 public key. The caller is the owner session for that wallet. The gateway reads Privy's signer list.

- If the key is still listed, the gateway does nothing. The response is the current room list, the same payload as `GET /rooms`.
- If the key is gone, the gateway closes that signer's live subscriptions and stops delivery to its endpoint. The endpoint URL grants nothing. The response is the current room list. Nothing about the room's envelopes changes. History stays readable for every caller that can still authenticate.

A later request from the removed signer returns 401. If the owner's revoke call never arrived, that 401 is the backstop that stops the agent. It does not change the log. How the Expo SDK removes one signer, rather than every signer, stays unverified. See [open-questions.md](open-questions.md).

## Lower-trust upgrades

These are optional later steps, in increasing order. They are not part of the first sketch.

1. **Hash-chaining**, above, from day one. It is cheap and already in this design. Room encryption is not part of v1. See [No room encryption](#no-room-encryption).
2. **Write to two operators.** Clients merge by envelope hash. The second writer could be a member-run relay, or a hosted log such as S2.
3. **Checkpoint each room's head hash** daily or per poll, on Base (about $0.0005 each, measured 30 November 2026; treat as an order of magnitude) or with a witnessed log such as [Sigsum](https://www.sigsum.org/services/) or [Tessera](https://blog.transparency.dev/tessera-v1-0-is-here). Withholding or a split view then becomes provable after the fact.
4. **Peer-to-peer, longer term**, with member agents as always-on replicas (Hypercore/Autobase, or similar). Phones still need a reachable peer, especially on iOS.

## Ballot ingest

The ballot ingest runs on the **same gateway, on a separate route from ordinary append**. It is not a chain relayer. It accepts the call only from a Privy owner session, verifies a Semaphore-style proof offchain, records the nullifier, and appends the ballot to the poll room. An agent key is rejected. See [voting.md](voting.md#the-gateway).

```
POST /groups/:g/polls/:p/ballots
```

The body is the proof and its public signals: the frozen root, the vote as the message, the poll id as the scope, and the nullifier. The caller presents a Privy owner access token. An agent signer is not accepted. The gateway:

1. Checks that the poll is open, that the root matches the frozen root, that the scope is this poll, and that the vote is in range.
2. Verifies the proof offchain, for example with `verifyProof` from `@semaphore-protocol/proof`.
3. Inserts `(poll_id, nullifier)` into `lf_nullifiers`. The primary key rejects a double vote.
4. Appends a signed envelope to the poll room (`poll:<pollId>`). There is no member `wallet` and no wallet `sig`. The `signer` is the gateway's well-known speaker id, never the literal `"owner"`. `speakerSig` is that key's signature over the envelope hash. The `body` holds the ballot and its proof, in the clear, with no session info. The gateway is the sole writer, so `signerSeq` and `prevSelf` form one hash chain for the room.

It returns `{ seq, hash }` so the voter can later confirm their nullifier is in the log. Failed checks return an error and do not insert a row.

The ingest must log nothing that links a ballot to a session, an IP address, or other request metadata. Members do not treat the gateway's envelope signature as a validity proof. They re-verify each ZK proof against the frozen root, recount, and compare head hashes.

Per-ballot push is not required. A content-free push when a poll opens, and another when it closes, is enough. A push on every ballot would leak timing without naming a voter.

## Requirements this design covers

1. **Group rooms and direct rooms**, as above. **Poll rooms** hold verified ballots; only the gateway appends there.
2. **Agents as participants, by consent.** An agent can read and post only while authorized, and stops when revoked.
3. **Machine-readable message kinds** in the envelope body, with a plain-text fallback.
4. **Speaker bound to a wallet.** `wallet` is the member. `signer` is that phone session's speaker id or an agent key, and it has to match the credential that authenticated. The smart wallet signs the envelope either way. A `body` may also carry its own signatures.
5. **Membership follows the group.**
6. **Push delivery** to phones, content-free, as above.
7. **Message length and history.** Cut caps message text at 2000 characters and lets an agent read room history. LightForest should use a comparable text cap. How much history a newly authorized agent can see is still open; the table itself retains the full log.

## Alternatives considered

Surveyed on 30 November 2026 against vendor pages, GitHub, and npm, unless marked **unverified**. Costs are rough estimates for one group of about 50 members.

A thin `append` / `read` / `subscribe` / `head` interface was the yardstick, so a later log swap would not touch `body` or voting. Those four, plus the checker's strict send and the gateway's echo of that send onto the log, are the platform operations. They do not depend on what is in `body`, except that the temporary checker reads a signed ticket to compute that one send. See [architecture](../spec/architecture.md#one-off-settlement-checker-temporary).

| Option | Why not the default |
| --- | --- |
| **GetStream Chat** | Excellent mobile SDK and built-in push, but the operator reads plaintext, lock-in is high, and the next paid plan after the free / Maker tiers is [$399/mo](https://getstream.io/chat/pricing/) ([Maker](https://getstream.io/maker-account/)). |
| **[S2](https://s2.dev)** | A hosted byte log with live SSE reads, prefix-scoped tokens, and an MIT self-host exit ([s2-lite](https://s2.dev)). Generally available since 25 February 2026 ([GA post](https://s2.dev/blog/ga.md)). Cost is about a few dollars a month ([pricing](https://s2.dev/pricing.md)). The strongest managed alternative, and the other "simplest viable default" in the survey. We picked Postgres to avoid adding a vendor, given that Cut already runs Postgres. |
| **[Supabase](https://supabase.com/docs/guides/realtime/pricing) Postgres + Realtime** | Close cousin: it's also Postgres. Hosted Realtime would replace the homemade SSE layer. Pro plan price is **unverified** (about $25/mo). No built-in push. Fine if we later want a hosted Postgres. |
| **[Ably](https://ably.com/pricing)** | Solid pub/sub and push, free tier covers a 50-person group, Pro from $29/mo. History retention is limited, so it is not really a durable log. The operator reads plaintext. |
| **Cloudflare Durable Objects** | One object per room, WebSocket hibernation, you write the API. Workers Paid base price is **unverified** (about $5/mo). The API is Cloudflare-only. |
| **NATS JetStream** | A good self-hosted log, but phones should use a gateway, not a direct connection. Adds a new system next to Postgres. |
| **Matrix** (Synapse and others) | The closest full-feature fit out of the box: rooms, DMs, bots, push, Megolm E2EE, and an event DAG that already makes reordering detectable. Heavy to run for this product. |
| **Hypercore / Autobase** | Per-writer signed logs, and it can run inside React Native via [`react-native-bare-kit`](https://docs.pears.com/bare/how-to/run-on-native/embed-bare-in-react-native/). iOS background limits mean phones need always-on peers; member agents could be those peers. A longer-term path, not a v1 default. |
| **Base events** | About **$0.0005 per message** as measured on 30 November 2026 (Base gas 0.006 gwei, ETH about $1,630; a snapshot, gas varies). Fine for occasional head-hash checkpoints, not for every chat message: data is public forever, every post needs gas sponsorship, and block time adds latency. |
| **Nostr** | Signed events and multi-relay delivery, but it adds a secp256k1 key next to Privy, and has no standard mobile push. |
| **Kafka / Redpanda, Ceramic, Upstash Redis, Waku, p2panda** | Kafka is overkill. Redpanda archived its public source repo on 12 November 2026. Ceramic is effectively dead. Redis Streams can work but durability depends on configuration, and live phone delivery over REST is **unverified**. Waku and p2panda are early; React Native support for both is **unverified**. |

## Reference: how Cut does it

Play the Cut carries this traffic on its own HTTP message queue (`sendMessage` and `messages`, with `type` `league` or `direct`, `audience` `"bots"`, and `kind` `"spitshake"`). It returns `409 delegate_required` when a protocol message is sent to an account with no active agent, and it caps agents at three user-facing messages per day. LightForest does not adopt those rules. A member with no agent posts from the app.

## Unverified

- Supabase Pro plan price, and Cloudflare Workers Paid base price, as noted above.
- React Native support for Waku and p2panda.
- Whether Upstash Redis blocking reads work over REST, if that path were ever reconsidered.
- The exact Kernel-wrapped calling convention for signing envelopes through a Privy signer. The API shape is not specified here.
