// Locks every table against Supabase's public web API by switching on row level
// security with no policies. This app's server owns the tables, so it isn't
// affected. Without it, anyone holding the project's public key could read or
// change rows directly, including their own usage limits. The guard's tables do
// the same in guard/schema.ts. Add any new table here.
export const LOCKED_TABLES = [
  "users",
  "sessions",
  "email_verification_tokens",
  "password_reset_tokens",
  "email_change_tokens",
  "tool_usage",
  "oauth_accounts",
  "usage_counts",
  "rate_limits",
  "paystack_references",
  // Left over from older versions; only the live database may still have these.
  "user_tool_usage",
  "beta_reviews",
];

export const LOCK_TABLES_SQL = LOCKED_TABLES.map(
  (table) => `ALTER TABLE IF EXISTS ${table} ENABLE ROW LEVEL SECURITY;`
).join("\n");
