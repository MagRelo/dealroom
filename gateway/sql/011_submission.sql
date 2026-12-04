-- The signature is stored before the bundler sees the operation, so a retry
-- sends that same operation. One open or submitted intent per ticket, in any room.

alter table dr_send_intents add column user_op_signature text;

drop index dr_send_intents_open;

create unique index dr_send_intents_open
  on dr_send_intents (ticket_hash)
  where status in ('pending', 'submitting', 'submitted');
