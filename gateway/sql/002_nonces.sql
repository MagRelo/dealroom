-- Agent request nonces. A replayed nonce is rejected. Expired rows are left
-- for a later janitor; the primary key still blocks reuse until then.

create table dr_nonces (
  nonce      text primary key,
  signer     text not null,
  expires_at timestamptz not null,
  created_at timestamptz default now()
);
