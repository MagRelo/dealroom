-- One agent endpoint per member. The row is where to deliver events.
-- Privy's signer list is the grant. A URL left here grants nothing.
-- Disconnect deletes the row. The owner removes the signer from the Privy
-- quorum first, from the client; the gateway verifies against Privy and
-- reports honestly when it is still listed. A row whose signer Privy no
-- longer lists is stale and is cleared on sight.

create table dr_endpoints (
  wallet           text primary key,
  endpoint_url     text not null,
  agent_public_key text not null unique,
  quorum_id        text,
  created_at       timestamptz default now(),
  updated_at       timestamptz default now()
);
