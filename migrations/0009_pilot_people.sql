-- Phase 9: the pilot, invite only.
--
-- A pilot Worker (PILOT_MODE=1) serves real budgets for a few named people, so it cannot hand
-- every visitor a fresh session the way the public demo does. Each person gets one invite link.
-- Opening it binds that browser to their session; opening it on a second device binds that one
-- too, so the same budget follows them from phone to laptop.
--
-- The link's token is never stored, only its SHA-256, so reading this table does not let anyone
-- sign in as the people in it. A person is removed by deleting their row, which ends every
-- browser bound to them at its next request.
--
-- Apply remote:  npx wrangler d1 migrations apply bucket-pilot-db --remote --config wrangler.pilot.jsonc

CREATE TABLE IF NOT EXISTS pilot_people (
  session_id  TEXT PRIMARY KEY,
  token_hash  TEXT NOT NULL UNIQUE,
  name        TEXT NOT NULL,
  created_at  INTEGER NOT NULL
);
