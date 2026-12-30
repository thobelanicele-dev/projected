import { Pool, type QueryResultRow } from "pg";
import { hashToken } from "@/app/lib/auth/tokens";
import { AI_OFF_COLUMN_SQL, USAGE_TABLE_SQL } from "@/app/lib/usageSchema";
import { RATE_LIMITS_TABLE_SQL } from "@/app/lib/rateLimitSchema";
import { GUARD_TABLES_SQL } from "@/app/lib/guard/schema";
import { LOCK_TABLES_SQL } from "@/app/lib/tableLocks";
import { isLocalDatabase } from "@/app/lib/localDatabase";
import { PAYMENT_REFERENCES_TABLE_SQL } from "@/app/lib/billingSchema";

const globalForDb = globalThis as unknown as {
  __pgPool?: Pool;
  __pgMigration?: Promise<void>;
};

function createPool(): Pool {
  if (!process.env.DATABASE_URL) {
    throw new Error(
      "DATABASE_URL is not set. Add your Supabase Postgres connection string to .env.local " +
        "(Project Settings → Database → Connection string, Transaction pooler mode)."
    );
  }

  // Supabase's pooler generally presents a publicly-trusted certificate, so
  // strict verification (the safer default) usually works, but flipping
  // this blind against a live production database, with no way to test it
  // here first, risks breaking every DB call at once if it doesn't. Set
  // DATABASE_SSL_STRICT=true once you've confirmed it connects cleanly.
  const strictSsl = process.env.DATABASE_SSL_STRICT === "true";

  // A database on this same machine (the local test database, see `npm run dev:db`)
  // doesn't speak SSL, and nothing leaves the computer, so skip it there.
  const isLocal = isLocalDatabase(process.env.DATABASE_URL);

  const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: isLocal ? false : strictSsl ? true : { rejectUnauthorized: false },
    // The local test database shares one session between all its connections, so
    // two queries at once can get mixed up. One connection makes them take turns.
    ...(isLocal && { max: 1 }),
  });
  // Without this, losing an idle connection counts as a crash. The pool replaces it by itself.
  pool.on("error", (error) => console.error("Database connection lost", error.message));
  return pool;
}

function getPool(): Pool {
  if (!globalForDb.__pgPool) {
    globalForDb.__pgPool = createPool();
  }
  return globalForDb.__pgPool;
}

async function migrate(): Promise<void> {
  const pool = getPool();

  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id UUID PRIMARY KEY,
      email TEXT UNIQUE NOT NULL,
      username TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      email_verified BOOLEAN NOT NULL DEFAULT FALSE,
      created_at BIGINT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      user_id UUID NOT NULL REFERENCES users(id),
      expires_at BIGINT NOT NULL,
      created_at BIGINT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS email_verification_tokens (
      token_hash TEXT PRIMARY KEY,
      user_id UUID NOT NULL REFERENCES users(id),
      expires_at BIGINT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS password_reset_tokens (
      token_hash TEXT PRIMARY KEY,
      user_id UUID NOT NULL REFERENCES users(id),
      expires_at BIGINT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS email_change_tokens (
      token_hash TEXT PRIMARY KEY,
      user_id UUID NOT NULL REFERENCES users(id),
      new_email TEXT NOT NULL,
      expires_at BIGINT NOT NULL
    );

    -- Anonymous, aggregate-only: which tool, which day, how many opens. No
    -- user id, no IP, nothing that identifies who, deliberately, since this
    -- exists only to answer "is this tool being used at all", not to profile
    -- anyone. See app/lib/usage.ts.
    CREATE TABLE IF NOT EXISTS tool_usage (
      tool TEXT NOT NULL,
      day DATE NOT NULL,
      count INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (tool, day)
    );

    ALTER TABLE users ADD COLUMN IF NOT EXISTS plan TEXT;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS subscription_status TEXT;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS paystack_customer_code TEXT;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS paystack_subscription_code TEXT;

    -- OAuth-only accounts (Google, and later Apple) have no password.
    ALTER TABLE users ADD COLUMN IF NOT EXISTS plan_ends_at BIGINT;

    ALTER TABLE users ALTER COLUMN password_hash DROP NOT NULL;

    ALTER TABLE sessions ADD COLUMN IF NOT EXISTS token_hash TEXT;
    CREATE UNIQUE INDEX IF NOT EXISTS sessions_token_hash_idx ON sessions(token_hash);

    -- One row per linked external-provider identity. A junction table (not
    -- columns on users) so a second provider (e.g. Apple) can be added later
    -- with no further migration, and so one account could eventually link
    -- more than one provider. provider_account_id is the provider's stable
    -- subject id (never the email, which can change on the provider's side).
    CREATE TABLE IF NOT EXISTS oauth_accounts (
      provider TEXT NOT NULL,
      provider_account_id TEXT NOT NULL,
      user_id UUID NOT NULL REFERENCES users(id),
      email TEXT NOT NULL,
      created_at BIGINT NOT NULL,
      PRIMARY KEY (provider, provider_account_id)
    );
    CREATE INDEX IF NOT EXISTS oauth_accounts_user_id_idx ON oauth_accounts(user_id);

    ${USAGE_TABLE_SQL}

    ${AI_OFF_COLUMN_SQL}

    ${RATE_LIMITS_TABLE_SQL}

    ${PAYMENT_REFERENCES_TABLE_SQL}

    ${GUARD_TABLES_SQL}

    -- Set while an email change still needs approval from the current address
    -- (accounts with no password). Cleared when the old address approves.
    ALTER TABLE email_change_tokens ADD COLUMN IF NOT EXISTS approval_token_hash TEXT;

    ${LOCK_TABLES_SQL}
  `);

  // One-time backfill: sessions used to store the raw session token directly
  // as their id (readable in plain text by anyone with DB access). Existing
  // rows still have that raw token in `id`; hash it into the new column so
  // lookups can move to the hash without invalidating anyone's login. New
  // sessions (see auth/session.ts) never populate `id` with the raw token.
  const unbackfilled = await pool.query<{ id: string }>(
    "SELECT id FROM sessions WHERE token_hash IS NULL"
  );
  for (const row of unbackfilled.rows) {
    await pool.query("UPDATE sessions SET token_hash = $1 WHERE id = $2", [
      hashToken(row.id),
      row.id,
    ]);
  }
}

function ensureMigrated(): Promise<void> {
  if (!globalForDb.__pgMigration) {
    globalForDb.__pgMigration = migrate();
  }
  return globalForDb.__pgMigration;
}

/** Runs a parameterized query against the auth database, migrating on first use. */
export async function query<T extends QueryResultRow = QueryResultRow>(
  text: string,
  params: unknown[] = []
): Promise<T[]> {
  await ensureMigrated();
  const result = await getPool().query<T>(text, params);
  return result.rows;
}

/**
 * Runs several statements as one all-or-nothing unit: if any step throws,
 * none of them are kept. The function gets a runner to use instead of `query`.
 */
export async function withTransaction<T>(
  work: (run: (text: string, params?: unknown[]) => Promise<unknown[]>) => Promise<T>
): Promise<T> {
  await ensureMigrated();
  const client = await getPool().connect();
  try {
    await client.query("BEGIN");
    const result = await work(async (text, params = []) => (await client.query(text, params)).rows);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}
