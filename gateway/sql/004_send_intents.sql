-- Original strict-send intent. The echo columns are leftovers. Later
-- migrations make them optional (007) and store the user-op signature
-- before submit (011). An unconfirmed intent expires.

create table dr_send_intents (
  id               text primary key,
  ticket_hash      text not null,
  group_id         text not null,
  room             text not null,
  requester_wallet text not null,
  requester_signer text not null,
  echo_envelope    jsonb not null,
  echo_hash        bytea not null,
  status           text not null default 'pending',
  user_op_hash     text,
  tx_hash          text,
  echo_seq         bigint,
  created_at       timestamptz default now(),
  expires_at       timestamptz not null
);
create index dr_send_intents_ticket on dr_send_intents (ticket_hash, status);
