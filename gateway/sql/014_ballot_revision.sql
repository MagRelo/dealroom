-- A changed vote counts only when its revision is strictly higher, so a
-- replay of an older public proof does not replace the stored ballot.
alter table dr_nullifiers
  add column if not exists revision bigint not null default 0;
