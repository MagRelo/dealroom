-- The gateway schema. This file is the whole database. Edit it and recreate
-- the local volume; do not alter a database that already ran an older copy.
-- See gateway/src/schema.ts.

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'app_role') then
    create role app_role;
  end if;
end $$;

-- Log. seq is the delivery cursor. The per-signer chain is the unique index.
-- wallet is null on a gateway-written row.

create table dr_groups (
  group_id     text primary key,
  admin_wallet text not null,
  name         text,
  created_at   timestamptz default now()
);

create table dr_members (
  group_id   text not null references dr_groups (group_id),
  wallet     text not null,
  added_at   timestamptz default now(),
  primary key (group_id, wallet)
);

create table dr_messages (
  seq        bigserial primary key,
  group_id   text not null,
  room       text not null,
  wallet     text,
  signer     text not null,
  signer_seq bigint not null,
  prev_hash  bytea,
  hash       bytea not null,
  envelope   jsonb not null,
  created_at timestamptz default now(),
  constraint dr_messages_hash_unique unique (hash)
);

create unique index dr_messages_signer_chain
  on dr_messages (group_id, room, signer, signer_seq);
create index dr_messages_room_seq
  on dr_messages (group_id, room, seq);
create index dr_messages_ticket_lookup
  on dr_messages ((envelope->'body'->>'ticketHash'));

create function dr_notify() returns trigger as $$
begin
  perform pg_notify('dr', json_build_object(
    'g', new.group_id, 'r', new.room, 's', new.seq)::text);
  return new;
end $$ language plpgsql;

create trigger dr_notify after insert on dr_messages
  for each row execute function dr_notify();

-- Agent request nonces. One caller cannot burn another's nonce. The primary
-- key blocks reuse until the expired row is deleted.

create table dr_nonces (
  nonce      text not null,
  signer     text not null,
  expires_at timestamptz not null,
  created_at timestamptz default now(),
  primary key (signer, nonce)
);

-- One agent endpoint per member. The row is where to deliver events.
-- Privy's signer list is the grant. A URL left here grants nothing.
-- Disconnect deletes the row. The owner removes the signer from the Privy
-- quorum first, from the client; the gateway verifies against Privy and
-- reports honestly when it is still listed. A row whose signer Privy no
-- longer lists is stale and is cleared on sight.

create table dr_endpoints (
  wallet           text primary key,
  endpoint_url     text,
  agent_public_key text not null unique,
  quorum_id        text,
  created_at       timestamptz default now(),
  updated_at       timestamptz default now()
);

-- One strict-send intent. The signature is stored before the bundler sees the
-- operation, so a retry sends that same operation. One open or submitted
-- intent per ticket, in any room. An unconfirmed intent expires.

create table dr_send_intents (
  id                      text primary key,
  ticket_hash             text not null,
  group_id                text not null,
  room                    text not null,
  requester_wallet        text not null,
  requester_signer        text not null,
  status                  text not null default 'pending',
  user_op_hash            text,
  user_op                 jsonb,
  user_op_signature       text,
  tx_hash                 text,
  authorization_payload   bytea,
  authorization_expiry_ms bigint,
  created_at              timestamptz default now(),
  expires_at              timestamptz not null
);
create index dr_send_intents_ticket on dr_send_intents (ticket_hash, status);
create unique index dr_send_intents_open
  on dr_send_intents (ticket_hash)
  where status in ('pending', 'submitting', 'submitted');

-- Supervision scores. One row per tap. target_type/target_id cite what was
-- scored. label is derived, not stored: -1 bad, 0 neutral, 1 good.
-- external_ref stays empty until a vendor adapter stores its score id.

create table dr_scores (
  id           bigserial primary key,
  reviewer_id  text not null,
  score        smallint not null check (score in (-1, 0, 1)),
  signer       text,
  room         text,
  signer_seq   bigint,
  target_type  text not null check (target_type in ('summary', 'action')),
  target_id    text,
  words        text,
  external_ref text,
  created_at   timestamptz default now()
);
create index dr_scores_reviewer on dr_scores (reviewer_id, created_at);
create index dr_scores_target on dr_scores (target_type, target_id, created_at);

-- Voting. The tree is the ordered list of member identity commitments; the
-- gateway rebuilds the Semaphore group from it, so position is the tree index.
-- A nullifier row is the latest ballot for that member in that poll. A changed
-- vote counts only when its revision is strictly higher.

create table dr_tree_members (
  group_id   text not null references dr_groups (group_id),
  wallet     text not null,
  commitment text not null,
  position   int not null,
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  primary key (group_id, wallet),
  unique (group_id, position),
  unique (group_id, commitment)
);
create index dr_tree_members_group on dr_tree_members (group_id, position);

create table dr_polls (
  poll_id      text primary key,
  group_id     text not null references dr_groups (group_id),
  question     text not null,
  deadline     timestamptz not null,
  root         text not null,
  quorum       int not null,
  member_count int not null,
  status       text not null default 'open' check (status in ('open', 'closed')),
  created_at   timestamptz default now(),
  closed_at    timestamptz,
  result       jsonb
);
create index dr_polls_group on dr_polls (group_id, created_at);

create table dr_nullifiers (
  poll_id    text not null references dr_polls (poll_id),
  nullifier  text not null,
  vote       text not null check (vote in ('yes', 'no', 'abstain')),
  proof      jsonb not null,
  seq        bigint not null,
  revision   bigint not null default 0,
  updated_at timestamptz default now(),
  primary key (poll_id, nullifier)
);
create index dr_nullifiers_poll on dr_nullifiers (poll_id);

-- Privileges the gateway process uses when it connects as app_role.
-- dr_messages stays insert-only. Member removal is the one delete on
-- dr_members. Nonce cleanup deletes expired rows. Poll tables are not granted.

revoke update, delete on dr_groups from app_role;
revoke update, delete on dr_members from app_role;
revoke update, delete on dr_messages from app_role;
revoke update, delete on dr_scores from app_role;

grant select, insert on
  dr_groups, dr_members, dr_messages, dr_endpoints, dr_nonces, dr_scores, dr_send_intents
  to app_role;
grant update on dr_endpoints, dr_send_intents to app_role;
grant delete on dr_members, dr_nonces to app_role;
grant usage, select on sequence dr_messages_seq_seq to app_role;
grant usage, select on sequence dr_scores_id_seq to app_role;
