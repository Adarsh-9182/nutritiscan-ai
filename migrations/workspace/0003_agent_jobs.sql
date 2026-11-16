CREATE TABLE IF NOT EXISTS ns_agent_jobs (
  id uuid PRIMARY KEY,
  owner_hash text NOT NULL,
  payload text NOT NULL,
  state text NOT NULL CHECK (state IN ('queued','running','approval','completed','rejected','failed','cancelled')),
  version integer NOT NULL DEFAULT 0,
  lease_until timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT now() + interval '7 days'
);
CREATE INDEX IF NOT EXISTS ns_agent_jobs_owner ON ns_agent_jobs(owner_hash, created_at DESC);
CREATE INDEX IF NOT EXISTS ns_agent_jobs_expiry ON ns_agent_jobs(expires_at);
