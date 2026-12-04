-- Privileges the gateway process uses when it connects as app_role.
-- dr_messages stays insert-only. Member removal is the one delete on dr_members.
-- Nonce cleanup deletes expired rows. Everything else is select, insert, or update.

grant select, insert on
  dr_groups, dr_members, dr_messages, dr_endpoints, dr_nonces, dr_scores, dr_send_intents
  to app_role;
grant update on dr_endpoints, dr_send_intents to app_role;
grant delete on dr_members, dr_nonces to app_role;
grant usage, select on sequence dr_messages_seq_seq to app_role;
grant usage, select on sequence dr_scores_id_seq to app_role;
