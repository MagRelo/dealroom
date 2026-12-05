-- Voting. The member tree, the polls, and the nullifiers. See docs/voting.md.
-- The tree is the ordered list of member identity commitments; the gateway
-- rebuilds the Semaphore group from it, so position is the tree index.
-- A nullifier row is the latest ballot for that member in that poll: a
-- changed vote updates the row instead of being rejected, and the tally
-- counts one vote per nullifier.

create table dr_tree_members (
  group_id   text not null references dr_groups (group_id),
  wallet     text not null,
  commitment text not null,
  position   int not null,
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  primary key (group_id, wallet),
  unique (group_id, position),
  unique (group_id, commitment)
);
create index dr_tree_members_group on dr_tree_members (group_id, position);

create table dr_polls (
  poll_id      text primary key,
  group_id     text not null references dr_groups (group_id),
  question     text not null,
  deadline     timestamptz not null,
  root         text not null,
  quorum       int not null,
  member_count int not null,
  status       text not null default 'open' check (status in ('open', 'closed')),
  created_at   timestamptz default now(),
  closed_at    timestamptz,
  result       jsonb
);
create index dr_polls_group on dr_polls (group_id, created_at);

create table dr_nullifiers (
  poll_id    text not null references dr_polls (poll_id),
  nullifier  text not null,
  vote       text not null check (vote in ('yes', 'no', 'abstain')),
  proof      jsonb not null,
  seq        bigint not null,
  updated_at timestamptz default now(),
  primary key (poll_id, nullifier)
);
create index dr_nullifiers_poll on dr_nullifiers (poll_id);
