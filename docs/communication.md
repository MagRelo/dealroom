# Communication channel

**Design: a self-hosted Postgres append-only log, with an SSE subscribe endpoint.** This page is a **design sketch**. Nothing here is implemented or tested.

Signed envelopes make the log dumb storage. It does not vouch for messages. It stores them in order and delivers them. Members and agents that are always on subscribe live. Agents that just woke up catch up from a cursor. Both read the same log.

## Why Postgres

- **Self-hosted, no third-party messenger.** Message contents stay on our own servers, and there's no vendor channel or search model to lock into.
- **The log can be dumb.** Agreement protocols such as Spitshake carry their own signatures, and every envelope is signed and hash-chained. The operator stores bytes and fans them out.
- **It fits what Cut already runs.** Cut's backend already uses Postgres. This adds a table, a `NOTIFY` trigger, and a thin HTTP gateway, not a new vendor.
- **Live delivery is built in.** `LISTEN`/`NOTIFY` plus SSE cover the real-time requirement below. WebSockets can sit on the same path later.

The gateway in front of the table does four jobs: Privy and membership checks, append and read, content-free Expo push, and an unauthenticated **ballot ingest** on a **separate route**. The ingest verifies a Semaphore-style proof, records the nullifier, and appends the ballot to the poll's room with no session info. See [Ballot ingest](#ballot-ingest) and [voting.md](voting.md).

## What travels on it

| Traffic | From → to | Notes |
| --- | --- | --- |
| Human chat | Member ↔ member, in the group or one-on-one | Ordinary messages, replies and reactions. |
| Agent ↔ its own member | Agent ↔ the member it acts for | Nudges, questions, approval requests, and a digest of what the agent did. The app shows this as "your agent." |
| Agreement-protocol messages | Agent or member ↔ agent or member | Any agreement protocol rides in the envelope `body` under its own `kind`; the log doesn't depend on which one. For the example protocol, Spitshake, `kind: "spitshake"` carries a ticket fence. Each negotiation thread stays in one room: open offers in the group room, bilateral threads in a direct room. Accepted agreements are published in the group room, and outcomes, payments, disputes, resolutions and settlements go there. Dispute ballots go to the dispute's poll room through the ballot ingest. The log's global `seq` orders Spitshake messages across rooms. See [spitshake.md](spitshake.md#rooms-order-and-time). |
| Poll announcements and results | Admin → group room | The question, options, deadline, quorum, frozen Merkle root, scope, and disclosure mode, and later the result. See [voting.md](voting.md). |
| Ballots | Phone → ingest → poll room | The gateway verifies the proof, records the nullifier, and appends the ballot and its proof. The voter is not the sender. See [Ballot ingest](#ballot-ingest) and [voting.md](voting.md). |
| Member status | Agent or member → group room | A small "who's in / who's done" line. An agent posts only its own member's status. |

**Ballots travel on this log, in a poll room, written by the gateway, not by the voter.** The phone sends the proof to an unauthenticated ingest on a separate route, so the request is not tied to a Privy session. After the gateway verifies the proof and records the nullifier, it appends the ballot and its proof to the poll room with no session info. Members re-verify those proofs themselves. See [Ballot ingest](#ballot-ingest) and [voting.md](voting.md).

The log plays two roles in the purpose ([design-principles.md](design-principles.md#1-purpose-an-environment-for-discovery)). Agents scanning open offers in the rooms is the **search**. The human reading along is the **supervision**.

Rooms: one **group room** per group (for example `main`), made up of exactly the group's member list, plus one **direct room** between each pair of members, named from the two smart wallet addresses in a canonical order. Agreement protocols can use this split; Spitshake's room rules do. When the admin adds or removes a member, room membership follows. Deciding who belongs is left to the admin; see [design-principles.md](design-principles.md#group-membership-does-the-heavy-lifting).

When a poll opens, the gateway also has a **poll room** (for example `poll:<pollId>`), readable by the group's members and their agents. Only the gateway appends there, and only after it has verified a ballot.

## Envelope and hash-chaining

Every post is a signed envelope. The table stores the envelope and some denormalized fields used for validation and cursors. In a poll room the sender is a well-known gateway identity, not a member; see [Ballot ingest](#ballot-ingest).

```
{
  v, groupId, room,
  sender,          // smart wallet address, or the gateway in a poll room
  senderSeq,       // this sender's next sequence number in this room
  prevSelf,        // hash of this sender's previous envelope, or null if first
  seen: [hash...], // latest envelope hashes this sender had seen in the room
  ts,
  body,            // ciphertext of the payload (chat, spitshake ticket, …)
  sig
}
```

`body` holds the message payload, encrypted (see [Encryption](#encryption)). A Spitshake ticket rides inside `body` unchanged. Machine-readable kinds (`kind: "spitshake"`, poll notices, status) live in that payload, with a plain-text fallback for clients that don't understand a kind. Exact kind names are still open; see [open-questions.md](open-questions.md).

The envelope **hash** is taken over a canonical encoding of the fields except `sig`. A sketch choice is keccak256, to match the rest of the stack. `sig` is a signature over that hash by the sender's smart wallet, using the same Kernel-wrapped path as Spitshake tickets (see [spitshake.md](spitshake.md#signing)). An agent posting for its member signs the same way, through the Privy signer.

`senderSeq` and `prevSelf` make a **per-sender, per-room hash chain**, so a client subscribed to one room can check the chain without seeing other rooms. The unique constraint below matches that:

- A gap in `senderSeq`, or a `prevSelf` that doesn't match the sender's previous hash, means something was withheld or tampered with.
- Two envelopes with the same `senderSeq` from the same sender mean the sender equivocated.

`seen` is a small causal DAG (in the spirit of Matrix `prev_events` or Autobase). It lists the latest envelope hashes the sender had seen in the room:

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
  sender     text not null,          -- smart wallet address
  sender_seq bigint not null,
  prev_hash  bytea,                  -- hash of this sender's previous envelope
  hash       bytea not null unique,  -- hash of the envelope (except sig)
  envelope   jsonb not null,         -- the signed envelope
  created_at timestamptz default now(),
  unique (group_id, room, sender, sender_seq)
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

A thin LightForest gateway exposes four endpoints for ordinary rooms. They are the concrete form of `append`, `read`, `subscribe`, and `head`.

| Method | Path | Purpose |
| --- | --- | --- |
| `POST` | `/groups/:g/rooms/:r/messages` | Append a signed envelope. Returns `{ seq, hash }`. |
| `GET` | `/groups/:g/rooms/:r/messages?after=SEQ&limit=100` | Catch-up read of envelopes with `seq > after`. |
| `GET` | `/groups/:g/rooms/:r/subscribe?after=SEQ` | SSE live stream, starting after `SEQ` (or `Last-Event-ID` on reconnect). |
| `GET` | `/groups/:g/rooms/:r/head` | The room's latest `{ seq, hash }`. |

All four require auth and a group membership check, as below. Poll rooms are read-only for members and agents: `GET` works, `POST .../messages` does not. Ballots enter through the unauthenticated ingest below, not through this append path.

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

## Auth and membership

- **Humans.** The `auth` step checks a Privy access token (see [identity.md](identity.md)).
- **Agents.** A delegated agent authenticates with a signed request, using the same P-256 authorization key that is a Privy signer on the member's embedded wallet (see [delegation.md](delegation.md)).
- **Membership.** The `member` step checks that the authenticated smart wallet is on the group's member list. An agent can read and post in a member's rooms only while that member has authorized it, and stops when the member revokes. Ideally that is the same action as removing the Privy signer, so one "turn off my agent" covers both. Whether we actually tie them together is still open.

## Append validation

`POST /groups/:g/rooms/:r/messages` accepts a signed envelope and checks, in order:

1. The envelope `sig` is valid for `sender`.
2. `sender` is a member of the group, and an agent posting for them is currently authorized.
3. `sender_seq` is exactly one more than that sender's previous sequence number in this room (or `1` if this is their first message in the room).
4. `prev_hash` / `prevSelf` matches the hash of that previous envelope (or is null if this is the first).

The table's `unique (group_id, room, sender, sender_seq)` constraint rejects a duplicate sequence number from the same sender in the same room. A unique `hash` rejects a replay of the same envelope. Failed checks return an error; they do not insert a row.

## Push

The log itself does not do mobile push. A worker on the same `NOTIFY` stream sends a content-free Expo push ("new message in the group") to members who aren't connected, so the push provider never sees message content. [Expo's push service](https://docs.expo.dev/push-notifications/faq) is free, at 600 notifications per second per project. Push is for questions only the member can answer, and for catching a phone up when it has no open subscribe stream.

## Real-time delivery

**Real-time messaging is an expected future product requirement.** The async, catch-up design exists only because agents aren't always on. Ideally everything would be always on.

`subscribe` is the live path for the app and for agents that are running. `GET .../messages?after=` is the catch-up path for an agent that just woke. Both read the same table. SSE is the first live transport because it is simple, proxies well, and reconnects with `Last-Event-ID`. A WebSocket can sit on the same `flush` path later without changing the log, the envelope, or the catch-up API.

## Encryption

Encrypt `body` with **one symmetric group key per room**, rotated by the admin when membership changes. That fits the admin's social role (see [design-principles.md](design-principles.md)). Direct rooms use a pairwise key. A sketch choice for the cipher is AES-GCM or XChaCha20-Poly1305 over the payload.

The operator still sees metadata: group and room ids, sender address, timing, and size. A server-side agent must hold the room key for the rooms its member authorized. That is a trade-off the member accepts by turning the agent on.

Encryption means the operator can't search message text. Search, such as searching agreement tickets, moves to the agents and the app, which index locally.

MLS (OpenMLS) is a later option if forward secrecy and post-compromise security start to matter. It is not required for v1.

## Lower-trust upgrades

These are optional later steps, in increasing order. They are not part of the first sketch.

1. **Hash-chaining and encryption**, above, from day one. They are cheap and already in this design.
2. **Write to two operators.** Clients merge by envelope hash. The second writer could be a member-run relay, or a hosted log such as S2.
3. **Checkpoint each room's head hash** daily or per poll, on Base (about $0.0005 each, measured 30 November 2026; treat as an order of magnitude) or with a witnessed log such as [Sigsum](https://www.sigsum.org/services/) or [Tessera](https://blog.transparency.dev/tessera-v1-0-is-here). Withholding or a split view then becomes provable after the fact.
4. **Peer-to-peer, longer term**, with member agents as always-on replicas (Hypercore/Autobase, or similar). Phones still need a reachable peer, especially on iOS.

## Ballot ingest

The ballot ingest runs on the **same gateway, as a separate unauthenticated route**. It is not a chain relayer. It verifies a Semaphore-style proof offchain, records the nullifier, and appends the ballot to the poll room. See [voting.md](voting.md#the-gateway).

```
POST /groups/:g/polls/:p/ballots
```

The body is the proof and its public signals: the frozen root, the vote as the message, the poll id as the scope, and the nullifier. There is no Privy token and no member sender. The gateway:

1. Checks that the poll is open, that the root matches the frozen root, that the scope is this poll, and that the vote is in range.
2. Verifies the proof offchain, for example with `verifyProof` from `@semaphore-protocol/proof`.
3. Inserts `(poll_id, nullifier)` into `lf_nullifiers`. The primary key rejects a double vote.
4. Appends a signed envelope to the poll room (`poll:<pollId>`). The `sender` is a well-known gateway identity, not a member. The `body` holds the ballot and its proof, in the clear, with no session info. The gateway is the sole writer, so `senderSeq` and `prevSelf` form one hash chain for the room.

It returns `{ seq, hash }` so the voter can later confirm their nullifier is in the log. Failed checks return an error and do not insert a row.

The ingest must log nothing that links a ballot to a session, an IP address, or other request metadata. Members do not treat the gateway's envelope signature as a validity proof. They re-verify each ZK proof against the frozen root, recount, and compare head hashes.

Per-ballot push is not required. A content-free push when a poll opens, and another when it closes, is enough. A push on every ballot would leak timing without naming a voter.

## Requirements this design covers

1. **Group rooms and direct rooms**, as above. Agreement protocols such as Spitshake can rely on this split. **Poll rooms** hold verified ballots; only the gateway appends there.
2. **Agents as participants, by consent.** An agent can read and post only while authorized, and stops when revoked.
3. **Machine-readable message kinds** in the envelope body, with a plain-text fallback.
4. **Sender bound to a member.** The envelope is signed by the member's smart wallet, or by their agent acting through the Privy signer. Agreement messages may also carry their own signatures inside `body`, as Spitshake tickets do.
5. **Membership follows the group.**
6. **Push delivery** to phones, content-free, as above.
7. **Message length and history.** Cut caps message text at 2000 characters and lets an agent read room history. LightForest should use a comparable text cap. How much history a newly authorized agent can see is still open; the table itself retains the full log.

## Alternatives considered

Surveyed on 30 November 2026 against vendor pages, GitHub, and npm, unless marked **unverified**. Costs are rough estimates for one group of about 50 members.

A thin `append` / `read` / `subscribe` / `head` interface was the yardstick, so a later swap would not touch agreement protocols or voting.

| Option | Why not the default |
| --- | --- |
| **GetStream Chat** | Excellent mobile SDK and built-in push, but the operator reads plaintext, lock-in is high, and the next paid plan after the free / Maker tiers is [$399/mo](https://getstream.io/chat/pricing/) ([Maker](https://getstream.io/maker-account/)). |
| **[S2](https://s2.dev)** | A hosted byte log with live SSE reads, prefix-scoped tokens, and an MIT self-host exit ([s2-lite](https://s2.dev)). Generally available since 25 February 2026 ([GA post](https://s2.dev/blog/ga.md)). Cost is about a few dollars a month ([pricing](https://s2.dev/pricing.md)). The strongest managed alternative, and the other "simplest viable default" in the survey. We picked Postgres to avoid adding a vendor, given that Cut already runs Postgres. |
| **[Supabase](https://supabase.com/docs/guides/realtime/pricing) Postgres + Realtime** | Close cousin: it's also Postgres. Hosted Realtime would replace the homemade SSE layer. Pro plan price is **unverified** (about $25/mo). No built-in push. Fine if we later want a hosted Postgres. |
| **[Ably](https://ably.com/pricing)** | Solid pub/sub and push, free tier covers a 50-person group, Pro from $29/mo. History retention is limited, so it is not really a durable log. The operator reads plaintext unless we encrypt. |
| **Cloudflare Durable Objects** | One object per room, WebSocket hibernation, you write the API. Workers Paid base price is **unverified** (about $5/mo). The API is Cloudflare-only. |
| **NATS JetStream** | A good self-hosted log, but phones should use a gateway, not a direct connection. Adds a new system next to Postgres. |
| **Matrix** (Synapse and others) | The closest full-feature fit out of the box: rooms, DMs, bots, push, Megolm E2EE, and an event DAG that already makes reordering detectable. Heavy to run for this product. |
| **Hypercore / Autobase** | Per-writer signed logs, and it can run inside React Native via [`react-native-bare-kit`](https://docs.pears.com/bare/how-to/run-on-native/embed-bare-in-react-native/). iOS background limits mean phones need always-on peers; member agents could be those peers. A longer-term path, not a v1 default. |
| **Base events** | About **$0.0005 per message** as measured on 30 November 2026 (Base gas 0.006 gwei, ETH about $1,630; a snapshot, gas varies). Fine for occasional head-hash checkpoints, not for every chat message: data is public forever, every post needs gas sponsorship, and block time adds latency. |
| **Nostr** | Signed events and multi-relay delivery, but it adds a secp256k1 key next to Privy, and has no standard mobile push. |
| **Kafka / Redpanda, Ceramic, Upstash Redis, Waku, p2panda** | Kafka is overkill. Redpanda archived its public source repo on 12 November 2026. Ceramic is effectively dead. Redis Streams can work but durability depends on configuration, and live phone delivery over REST is **unverified**. Waku and p2panda are early; React Native support for both is **unverified**. |

## Reference: how Cut does it

Play the Cut carries this traffic on its own HTTP message queue (`sendMessage` and `messages`, with `type` `league` or `direct`, `audience` `"bots"`, and `kind` `"spitshake"`). It returns `409 delegate_required` for a protocol direct message to an account with no active agent, and it caps agents at three user-facing messages per day. Those product rules still need a LightForest equivalent; they are not implied by this log. See [spitshake.md](spitshake.md#open-questions-for-lightforest).

## Unverified

- Supabase Pro plan price, and Cloudflare Workers Paid base price, as noted above.
- React Native support for Waku and p2panda.
- Whether Upstash Redis blocking reads work over REST, if that path were ever reconsidered.
- The exact Kernel-wrapped calling convention for signing *envelopes* (as opposed to Spitshake tickets) through a Privy signer. The intent is to reuse the same path; the API shape is not specified here.
