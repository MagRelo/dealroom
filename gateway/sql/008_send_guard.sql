-- One open strict send per ticket. A failed or expired intent does not count.
-- The checker treats submitted as Paid. submitting means the outcome is unknown.

create unique index dr_send_intents_open
  on dr_send_intents (group_id, room, ticket_hash)
  where status in ('pending', 'submitting', 'submitted');
