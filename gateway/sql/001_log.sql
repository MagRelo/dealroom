-- Log tables the append path needs. Endpoints, scores, nonces, and send intents
-- are later. The notify trigger is created here; nothing listens yet.

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'app_role') then
    create role app_role;
  end if;
end $$;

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

revoke update, delete on dr_groups from app_role;
revoke update, delete on dr_members from app_role;
revoke update, delete on dr_messages from app_role;
