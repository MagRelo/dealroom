-- Nonces are per signer, so one caller cannot burn another's nonce.
-- Disconnect clears the delivery URL and leaves the quorum, which is the grant.

alter table dr_nonces drop constraint dr_nonces_pkey;
alter table dr_nonces add primary key (signer, nonce);

alter table dr_endpoints alter column endpoint_url drop not null;
