-- Supervision scores. One row per tap. The gateway stores the score and
-- does not read it back into an action.

create table dr_scores (
  id         bigserial primary key,
  wallet     text not null,
  score      smallint not null check (score in (-1, 0, 1)),
  signer     text,
  room       text,
  signer_seq bigint,
  created_at timestamptz default now()
);
create index dr_scores_wallet on dr_scores (wallet, created_at);
revoke update, delete on dr_scores from app_role;
