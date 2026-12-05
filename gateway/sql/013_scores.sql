-- Supervision scores: vendor-neutral row shape + durable feedback words.
-- See docs/scores.md for why the row is generic, and docs/supervision.md
-- for the review it records. The gateway stores the score and the words;
-- GET /scores/summary reads the aggregates back, so the demonstration can
-- grade itself. No vendor, no new service: this table is the store.
--
-- target_type/target_id cite what was scored. A summary score carries the
-- summary id the caller supplies; a per-action score carries the cited
-- envelope as signer:room:signerSeq, the only pointer the log gives an
-- action. label is derived, not stored: -1 bad, 0 neutral, 1 good.
-- external_ref is empty until a future vendor adapter stores its score id
-- there; the row stays the source of truth either way.

alter table dr_scores rename column wallet to reviewer_id;
alter index dr_scores_wallet rename to dr_scores_reviewer;
alter table dr_scores add column target_type text check (target_type in ('summary', 'action'));
alter table dr_scores add column target_id text;
alter table dr_scores add column words text;
alter table dr_scores add column external_ref text;

update dr_scores
  set target_type = 'action',
      target_id = signer || ':' || room || ':' || signer_seq::text
  where signer is not null;
update dr_scores set target_type = 'summary' where signer is null;
alter table dr_scores alter column target_type set not null;

create index dr_scores_target on dr_scores (target_type, target_id, created_at);
