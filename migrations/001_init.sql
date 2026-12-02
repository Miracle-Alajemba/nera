-- Nera P0 Durable Multi-Tenant Postgres Schema

CREATE TABLE IF NOT EXISTS auth_challenges (
  nonce TEXT PRIMARY KEY,
  owner_address TEXT NOT NULL,
  message TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_auth_challenges_owner
  ON auth_challenges (owner_address, expires_at);

CREATE TABLE IF NOT EXISTS auth_sessions (
  session_id TEXT PRIMARY KEY,
  owner_address TEXT NOT NULL,
  csrf_token TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_auth_sessions_owner
  ON auth_sessions (owner_address, expires_at);

CREATE TABLE IF NOT EXISTS business_sessions (
  owner_address TEXT PRIMARY KEY,
  session_json JSONB NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS business_identities (
  owner_address TEXT PRIMARY KEY,
  identity_json JSONB NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS firm_quotes (
  rfq_id TEXT PRIMARY KEY,
  owner_address TEXT NOT NULL,
  corridor_id TEXT NOT NULL,
  chain_id INTEGER NOT NULL,
  sell_token_address TEXT NOT NULL,
  buy_token_address TEXT NOT NULL,
  sell_amount_atomic TEXT NOT NULL,
  taker TEXT NOT NULL,
  spender TEXT NOT NULL,
  claim_token TEXT NULL,
  quote_json JSONB NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_firm_quotes_owner_exp
  ON firm_quotes (owner_address, expires_at);

CREATE TABLE IF NOT EXISTS payout_activities (
  id TEXT PRIMARY KEY,
  owner_address TEXT NOT NULL,
  idempotency_key TEXT NULL,
  rfq_id TEXT NULL,
  draft_id TEXT NULL,
  status TEXT NOT NULL,
  activity_json JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_payout_activities_owner_idem
  ON payout_activities (owner_address, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_payout_activities_owner_created
  ON payout_activities (owner_address, created_at DESC);

CREATE TABLE IF NOT EXISTS payout_locks (
  lock_key TEXT PRIMARY KEY,
  owner_address TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
