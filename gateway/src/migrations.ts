/**
 * The ordered list of files in gateway/sql. migrate.ts applies them in this
 * order. test/unit/migrations.test.ts fails when a file in gateway/sql is
 * missing from this list, so a new migration cannot be skipped silently.
 */
export const MIGRATIONS = [
  "001_log.sql",
  "002_nonces.sql",
  "003_endpoints.sql",
  "004_send_intents.sql",
  "005_scores.sql",
  "006_user_op.sql",
  "007_authorization.sql",
  "008_send_guard.sql",
  "009_access.sql",
  "010_grants.sql",
  "011_submission.sql",
  "012_polls.sql",
  "013_scores.sql",
  "014_ballot_revision.sql",
] as const;
