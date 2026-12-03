// Database migrations, applied in order. Kept as JS strings so the deployed
// function bundle always contains them. Never edit a shipped migration: add one.

export const MIGRATIONS = [
  {
    version: 1,
    name: "init",
    sql: `
CREATE TABLE IF NOT EXISTS users (
  name            text PRIMARY KEY,          -- lower-cased ListenBrainz user name
  display_name    text NOT NULL,
  wanted_from     bigint NOT NULL,           -- oldest second any client asked for (UTC month start)
  covered_from    bigint,                    -- every listen from here ...
  synced_to       bigint,                    -- ... to here is cached
  final_through   text,                      -- months from covered_from to this one are final
  history_from    bigint,                    -- oldest listen ListenBrainz reports
  last_head_at    bigint,                    -- last time new listens were fetched
  lb_count        bigint,                    -- ListenBrainz listen count at the last check
  count_offset    bigint,                    -- lb_count minus cached listens when last verified
  pending_offset  bigint,                    -- a mismatch seen once, waiting for confirmation
  dirty           boolean NOT NULL DEFAULT false,
  head_job        jsonb,
  head_buf        bytea,
  tail_job        jsonb,
  tail_buf        bytea,
  lease_until     bigint,                    -- ms
  lease_owner     text,
  last_seen       bigint NOT NULL,
  created_at      bigint NOT NULL
);

CREATE TABLE IF NOT EXISTS listen_chunks (
  name          text NOT NULL REFERENCES users(name) ON DELETE CASCADE,
  month         text NOT NULL,               -- UTC month, YYYY-MM
  listen_count  integer NOT NULL,
  hash          text NOT NULL,
  data          bytea NOT NULL,              -- gzip JSON array of listen tuples
  fetched_at    bigint NOT NULL,
  PRIMARY KEY (name, month)
);

CREATE TABLE IF NOT EXISTS rollups (
  name         text NOT NULL REFERENCES users(name) ON DELETE CASCADE,
  tz           text NOT NULL,
  period       text NOT NULL,
  start        text NOT NULL,
  version      integer NOT NULL,
  first_month  text NOT NULL,
  last_month   text NOT NULL,
  data         jsonb NOT NULL,
  created_at   bigint NOT NULL,
  PRIMARY KEY (name, tz, period, start, version)
);

CREATE INDEX IF NOT EXISTS rollups_months ON rollups (name, first_month, last_month);
CREATE INDEX IF NOT EXISTS users_last_seen ON users (last_seen);

CREATE TABLE IF NOT EXISTS lb_rate (
  id       integer PRIMARY KEY,
  next_at  timestamptz NOT NULL
);
INSERT INTO lb_rate (id, next_at) VALUES (1, now()) ON CONFLICT (id) DO NOTHING;
`,
  },
];
