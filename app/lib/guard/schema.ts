// The Behaviour Guard's tables. No imports, so db.ts and the tests can both use
// the exact same SQL. Everything here belongs to one user and goes with them
// when their account is deleted.
//
// Row level security is switched on with no policies on purpose. This app's
// server owns the tables, so it isn't affected, but Supabase's public web API
// (which this app never uses) then can't read or change any of them.
export const GUARD_TABLES_SQL = `
  -- One row per version. A row whose effective_at is in the future is a change
  -- waiting for the next trading day; cancelled_at means it never took effect.
  CREATE TABLE IF NOT EXISTS guard_rules (
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    version INTEGER NOT NULL,
    rules JSONB NOT NULL,
    effective_at BIGINT NOT NULL,
    cancelled_at BIGINT,
    created_at BIGINT NOT NULL,
    PRIMARY KEY (user_id, version)
  );

  CREATE TABLE IF NOT EXISTS guard_accounts (
    id UUID PRIMARY KEY,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind TEXT NOT NULL,
    start_balance DOUBLE PRECISION NOT NULL,
    created_at BIGINT NOT NULL,
    UNIQUE (user_id, kind)
  );

  -- external_id is the broker's own id, so the same trade arriving twice is
  -- only ever counted once.
  CREATE TABLE IF NOT EXISTS guard_trades (
    account_id UUID NOT NULL REFERENCES guard_accounts(id) ON DELETE CASCADE,
    external_id TEXT NOT NULL,
    symbol TEXT NOT NULL,
    side TEXT NOT NULL,
    lots DOUBLE PRECISION NOT NULL,
    opened_at BIGINT NOT NULL,
    closed_at BIGINT,
    profit DOUBLE PRECISION,
    risk_amount DOUBLE PRECISION,
    PRIMARY KEY (account_id, external_id)
  );
  CREATE INDEX IF NOT EXISTS guard_trades_closed_idx ON guard_trades(account_id, closed_at);

  CREATE TABLE IF NOT EXISTS guard_events (
    id UUID PRIMARY KEY,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    account_id UUID NOT NULL REFERENCES guard_accounts(id) ON DELETE CASCADE,
    trade_external_id TEXT NOT NULL,
    moment TEXT NOT NULL,
    severity TEXT NOT NULL,
    signals JSONB NOT NULL,
    action TEXT NOT NULL,
    rules_version INTEGER NOT NULL,
    baseline JSONB NOT NULL,
    created_at BIGINT NOT NULL,
    UNIQUE (account_id, trade_external_id, moment)
  );
  CREATE INDEX IF NOT EXISTS guard_events_user_idx ON guard_events(user_id, created_at);

  -- Each row already includes whatever was left of the pause before it, so the
  -- newest one is always the one that counts.
  CREATE TABLE IF NOT EXISTS guard_cooldowns (
    event_id UUID PRIMARY KEY REFERENCES guard_events(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    level TEXT NOT NULL,
    starts_at BIGINT NOT NULL,
    ends_at BIGINT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS guard_cooldowns_user_idx ON guard_cooldowns(user_id, ends_at);

  ALTER TABLE guard_rules ENABLE ROW LEVEL SECURITY;
  ALTER TABLE guard_accounts ENABLE ROW LEVEL SECURITY;
  ALTER TABLE guard_trades ENABLE ROW LEVEL SECURITY;
  ALTER TABLE guard_events ENABLE ROW LEVEL SECURITY;
  ALTER TABLE guard_cooldowns ENABLE ROW LEVEL SECURITY;
`;
