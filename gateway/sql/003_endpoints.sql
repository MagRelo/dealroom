-- One agent endpoint per member. The row is where to deliver events.
-- Privy's signer list is the grant. A URL left here grants nothing.
-- The owner clears the endpoint URL. The row stays, and that does not remove the Privy signer.

create table dr_endpoints (
  wallet           text primary key,
  endpoint_url     text not null,
  agent_public_key text not null unique,
  quorum_id        text,
  created_at       timestamptz default now(),
  updated_at       timestamptz default now()
);
