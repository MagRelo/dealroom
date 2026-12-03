-- The unsigned user operation quoted at step 1. Confirm signs and submits
-- these bytes. Gas and paymaster fields are decimal strings.

alter table dr_send_intents add column user_op jsonb;
