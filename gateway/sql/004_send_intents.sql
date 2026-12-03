-- A strict-send that passed the check and is waiting for the echo signature.
-- Confirm and submission are a later step. An unconfirmed intent expires.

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
