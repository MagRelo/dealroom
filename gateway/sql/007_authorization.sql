-- The strict send no longer stores an echo. The caller authorizes the
-- Privy secp256k1_sign request, and the gateway keeps those bytes.

alter table dr_send_intents alter column echo_envelope drop not null;
alter table dr_send_intents alter column echo_hash drop not null;
alter table dr_send_intents add column authorization_payload bytea;
alter table dr_send_intents add column authorization_expiry_ms bigint;
