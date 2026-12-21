import { randomUUID } from "node:crypto";
import { BASELINE_TRADES, computeBaseline } from "@/app/lib/guard/baseline";
import { evaluateTrade, summariseDay } from "@/app/lib/guard/engine";
import { DEFAULT_RULES, splitRuleChange } from "@/app/lib/guard/rules";
import { tradingDay } from "@/app/lib/guard/tradingDay";
import {
  actionRank,
  type ActiveCooldown,
  type GuardAction,
  type GuardBaseline,
  type GuardDay,
  type GuardResponse,
  type GuardRules,
  type GuardSeverity,
  type GuardSignal,
  type GuardTrade,
  type TradeMoment,
} from "@/app/lib/guard/types";

// Everything here takes a runner instead of reaching for the database itself:
// pass `query` for a simple read, or the runner from `withTransaction` for the
// functions that say they need one. The tests pass a real in-memory Postgres.
export type Run = (text: string, params?: unknown[]) => Promise<unknown[]>;

const HOUR_MS = 60 * 60 * 1000;

export type AccountKind = "simulator";

export interface GuardAccount {
  id: string;
  startBalance: number;
}

export interface GuardEvent {
  id: string;
  createdAt: number;
  severity: Exclude<GuardSeverity, "none">;
  signals: GuardSignal[];
  action: GuardAction;
  rulesVersion: number;
}

export interface StoredRules {
  version: number;
  rules: GuardRules;
  effectiveAt: number;
}

// --- Rules -------------------------------------------------------------------

interface RulesRow {
  version: number;
  rules: GuardRules;
  effective_at: string | number;
}

const toStoredRules = (row: RulesRow): StoredRules => ({
  version: row.version,
  rules: row.rules,
  effectiveAt: Number(row.effective_at),
});

/** The rules in force right now, and any looser ones waiting for the next trading day. */
export async function loadRules(
  run: Run,
  userId: string,
  now: number
): Promise<{ current: StoredRules | null; pending: StoredRules | null }> {
  const rows = (await run(
    `(SELECT version, rules, effective_at FROM guard_rules
      WHERE user_id = $1 AND cancelled_at IS NULL AND effective_at <= $2 ORDER BY version DESC LIMIT 1)
     UNION ALL
     (SELECT version, rules, effective_at FROM guard_rules
      WHERE user_id = $1 AND cancelled_at IS NULL AND effective_at > $2 ORDER BY version DESC LIMIT 1)`,
    [userId, now]
  )) as RulesRow[];
  const stored = rows.map(toStoredRules);
  return {
    current: stored.find((r) => r.effectiveAt <= now) ?? null,
    pending: stored.find((r) => r.effectiveAt > now) ?? null,
  };
}

async function lockUser(run: Run, userId: string): Promise<void> {
  await run("SELECT id FROM users WHERE id = $1 FOR UPDATE", [userId]);
}

async function insertRules(run: Run, userId: string, rules: GuardRules, effectiveAt: number, now: number) {
  await run(
    `INSERT INTO guard_rules (user_id, version, rules, effective_at, created_at)
     SELECT $1, COALESCE(MAX(version), 0) + 1, $2::jsonb, $3, $4 FROM guard_rules WHERE user_id = $1`,
    [userId, JSON.stringify(rules), effectiveAt, now]
  );
}

async function cancelPending(run: Run, userId: string, now: number): Promise<void> {
  await run(
    "UPDATE guard_rules SET cancelled_at = $2 WHERE user_id = $1 AND cancelled_at IS NULL AND effective_at > $2",
    [userId, now]
  );
}

/**
 * Saves new rules. Stricter parts apply straight away; looser parts wait for
 * the next trading day. Needs a transaction.
 */
export async function saveRules(run: Run, userId: string, requested: GuardRules, now: number): Promise<void> {
  await lockUser(run, userId);
  const { current } = await loadRules(run, userId, now);
  if (!current) {
    await insertRules(run, userId, requested, now, now);
    return;
  }

  // The form always sends the full set, so this replaces anything still waiting.
  await cancelPending(run, userId, now);
  const change = splitRuleChange(current.rules, requested);
  if (change.stricter.length > 0) await insertRules(run, userId, change.applyNow, now, now);
  if (change.looser.length > 0) {
    // Measured with the rules in force now, so a new reset time can't bring it forward.
    const { end } = tradingDay(now, current.rules.resetTime, current.rules.timezone);
    await insertRules(run, userId, requested, end, now);
  }
}

/** Drops a looser change that hasn't started yet. Needs a transaction. */
export async function cancelPendingRules(run: Run, userId: string, now: number): Promise<void> {
  await lockUser(run, userId);
  await cancelPending(run, userId, now);
}

// --- Accounts and trades -----------------------------------------------------

export async function getAccount(run: Run, userId: string, kind: AccountKind): Promise<GuardAccount | null> {
  const rows = (await run("SELECT id, start_balance FROM guard_accounts WHERE user_id = $1 AND kind = $2", [
    userId,
    kind,
  ])) as { id: string; start_balance: number }[];
  return rows[0] ? { id: rows[0].id, startBalance: rows[0].start_balance } : null;
}

export async function getOrCreateAccount(
  run: Run,
  userId: string,
  kind: AccountKind,
  startBalance: number,
  now: number
): Promise<GuardAccount> {
  await run(
    `INSERT INTO guard_accounts (id, user_id, kind, start_balance, created_at) VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (user_id, kind) DO NOTHING`,
    [randomUUID(), userId, kind, startBalance, now]
  );
  return (await getAccount(run, userId, kind))!;
}

/** Removes an account with its trades, events and any pause they caused. */
export async function deleteAccount(run: Run, userId: string, kind: AccountKind): Promise<void> {
  await run("DELETE FROM guard_accounts WHERE user_id = $1 AND kind = $2", [userId, kind]);
}

interface TradeRow {
  external_id: string;
  symbol: string;
  side: "buy" | "sell";
  lots: number;
  opened_at: string | number;
  closed_at: string | number | null;
  profit: number | null;
  risk_amount: number | null;
}

const TRADE_COLUMNS = "external_id, symbol, side, lots, opened_at, closed_at, profit, risk_amount";

const toTrade = (row: TradeRow): GuardTrade => ({
  id: row.external_id,
  symbol: row.symbol,
  side: row.side,
  lots: row.lots,
  openedAt: Number(row.opened_at),
  closedAt: row.closed_at === null ? null : Number(row.closed_at),
  profit: row.profit,
  riskAmount: row.risk_amount,
});

/** Saves a trade. Returns false if we already knew all of this. */
async function saveTrade(run: Run, accountId: string, t: GuardTrade): Promise<boolean> {
  const rows = await run(
    `INSERT INTO guard_trades (account_id, ${TRADE_COLUMNS}) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
     ON CONFLICT (account_id, external_id)
     DO UPDATE SET closed_at = EXCLUDED.closed_at, profit = EXCLUDED.profit
     WHERE guard_trades.closed_at IS NULL AND EXCLUDED.closed_at IS NOT NULL
     RETURNING external_id`,
    [accountId, t.id, t.symbol, t.side, t.lots, t.openedAt, t.closedAt, t.profit, t.riskAmount]
  );
  return rows.length > 0;
}

/** Adds past trades so the guard can learn what's normal, without reacting to them. */
export async function importHistory(run: Run, accountId: string, trades: GuardTrade[]): Promise<void> {
  for (const t of trades) await saveTrade(run, accountId, t);
}

/**
 * Today's trades, the last hour's, and enough older ones to know what's normal.
 * Older trades made while chasing losses are left out, so a run of bad days
 * can't teach the guard that they're ordinary.
 */
async function loadTrades(run: Run, accountId: string, day: GuardDay, since: number): Promise<GuardTrade[]> {
  const rows = (await run(
    `(SELECT ${TRADE_COLUMNS} FROM guard_trades
      WHERE account_id = $1 AND (closed_at IS NULL OR closed_at >= $2 OR opened_at > $3))
     UNION
     (SELECT ${TRADE_COLUMNS} FROM guard_trades t
      WHERE account_id = $1 AND closed_at < $2
        AND NOT EXISTS (
          SELECT 1 FROM guard_events e
          WHERE e.account_id = t.account_id AND e.trade_external_id = t.external_id AND e.severity = 'high'
        )
      ORDER BY closed_at DESC LIMIT ${BASELINE_TRADES})`,
    [accountId, day.start, since]
  )) as TradeRow[];
  return rows.map(toTrade).sort((a, b) => a.openedAt - b.openedAt);
}

async function balanceAt(run: Run, account: GuardAccount, at: number): Promise<number> {
  const rows = (await run(
    "SELECT COALESCE(SUM(profit), 0) AS total FROM guard_trades WHERE account_id = $1 AND closed_at < $2",
    [account.id, at]
  )) as { total: number }[];
  return account.startBalance + Number(rows[0].total);
}

// --- Pauses and events -------------------------------------------------------

export interface CurrentBreak extends ActiveCooldown {
  /** What brought it on. */
  signals: GuardSignal[];
}

/** The pause this person is in right now, or null. */
export async function getActiveCooldown(run: Run, userId: string, now: number): Promise<CurrentBreak | null> {
  const rows = (await run(
    `SELECT c.level, c.starts_at, c.ends_at, e.signals FROM guard_cooldowns c
     JOIN guard_events e ON e.id = c.event_id
     WHERE c.user_id = $1 AND c.ends_at > $2 ORDER BY c.starts_at`,
    [userId, now]
  )) as { level: GuardResponse; starts_at: string | number; ends_at: string | number; signals: GuardSignal[] }[];
  if (rows.length === 0) return null;
  // Later trades can add to a break. The first one at the firmest level is what brought it on.
  const strongest = rows.reduce((a, b) => (actionRank(b.level) > actionRank(a.level) ? b : a));
  return {
    level: strongest.level,
    startsAt: Number(strongest.starts_at),
    endsAt: Math.max(...rows.map((r) => Number(r.ends_at))),
    signals: strongest.signals,
  };
}

export async function listEvents(run: Run, userId: string, limit: number): Promise<GuardEvent[]> {
  const rows = (await run(
    `SELECT id, created_at, severity, signals, action, rules_version FROM guard_events
     WHERE user_id = $1 ORDER BY created_at DESC LIMIT $2`,
    [userId, limit]
  )) as {
    id: string;
    created_at: string | number;
    severity: GuardEvent["severity"];
    signals: GuardSignal[];
    action: GuardAction;
    rules_version: number;
  }[];
  return rows.map((r) => ({
    id: r.id,
    createdAt: Number(r.created_at),
    severity: r.severity,
    signals: r.signals,
    action: r.action,
    rulesVersion: r.rules_version,
  }));
}

export interface ProcessedTrade {
  event: GuardEvent;
  cooldownEndsAt: number | null;
  /** True when this is firmer than anything else today, which is when it's worth an email. */
  moreSerious: boolean;
}

/**
 * Handles one trade opening or closing: saves it, asks the engine what it means,
 * and records the result. The same function serves the simulator and, later,
 * live accounts. Needs a transaction, so a trade is never saved half-judged.
 * Returns null when there's nothing to react to.
 */
export async function processTrade(
  run: Run,
  input: { userId: string; accountId: string; trade: GuardTrade; moment: TradeMoment; now: number }
): Promise<ProcessedTrade | null> {
  const { userId, accountId, trade, moment, now } = input;

  // One trade at a time per person, so two arriving together see each other.
  await lockUser(run, userId);
  const accounts = (await run("SELECT id, start_balance FROM guard_accounts WHERE id = $1 AND user_id = $2", [
    accountId,
    userId,
  ])) as { id: string; start_balance: number }[];
  if (!accounts[0]) throw new Error("Trading account not found.");
  const account: GuardAccount = { id: accounts[0].id, startBalance: accounts[0].start_balance };

  if (!(await saveTrade(run, accountId, trade))) return null;

  const { current } = await loadRules(run, userId, now);
  if (!current) return null;
  const { rules, version } = current;

  const at = moment === "open" ? trade.openedAt : (trade.closedAt ?? now);
  const day = tradingDay(at, rules.resetTime, rules.timezone);
  const trades = await loadTrades(run, accountId, day, trade.openedAt - HOUR_MS);
  const startBalance = await balanceAt(run, account, day.start);
  const baseline = computeBaseline(trades, rules, day.start, startBalance);
  const earlier = (await run("SELECT action, moment FROM guard_events WHERE user_id = $1 AND created_at >= $2", [
    userId,
    day.start,
  ])) as { action: GuardAction; moment: TradeMoment }[];
  const decision = evaluateTrade({
    trades,
    trade,
    moment,
    baseline,
    rules,
    day,
    startBalance,
    activeCooldown: await getActiveCooldown(run, userId, now),
    earlierWarnings: earlier.filter((e) => e.moment === "open").length,
    now,
  });
  if (decision.severity === "none") return null;

  const firmestSoFar = Math.max(0, ...earlier.map((e) => actionRank(e.action)));

  const event: GuardEvent = {
    id: randomUUID(),
    createdAt: now,
    severity: decision.severity,
    signals: decision.signals,
    action: decision.action,
    rulesVersion: version,
  };
  await run(
    `INSERT INTO guard_events
       (id, user_id, account_id, trade_external_id, moment, severity, signals, action, rules_version, baseline, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9, $10::jsonb, $11)`,
    [
      event.id,
      userId,
      accountId,
      trade.id,
      moment,
      event.severity,
      JSON.stringify(event.signals),
      event.action,
      version,
      JSON.stringify(baseline),
      now,
    ]
  );
  if (decision.cooldownEndsAt !== null && decision.cooldownEndsAt > now) {
    await run(
      "INSERT INTO guard_cooldowns (event_id, user_id, level, starts_at, ends_at) VALUES ($1, $2, $3, $4, $5)",
      [event.id, userId, decision.action, now, decision.cooldownEndsAt]
    );
  }

  return {
    event,
    cooldownEndsAt: decision.cooldownEndsAt,
    moreSerious: actionRank(event.action) > firmestSoFar,
  };
}

// --- What the screens show ---------------------------------------------------

export interface GuardStatus {
  /** The server's clock, so countdowns are right even when the device's clock isn't. */
  serverNow: number;
  rules: GuardRules | null;
  pending: { rules: GuardRules; effectiveAt: number } | null;
  cooldown: CurrentBreak | null;
  latestEvent: GuardEvent | null;
  today: { lossesInARow: number; lossPct: number; closedTrades: number; atRisk: boolean } | null;
  baseline: GuardBaseline | null;
}

export async function getGuardStatus(run: Run, userId: string, now: number): Promise<GuardStatus> {
  const [{ current, pending }, cooldown, events, account] = await Promise.all([
    loadRules(run, userId, now),
    getActiveCooldown(run, userId, now),
    listEvents(run, userId, 1),
    getAccount(run, userId, "simulator"),
  ]);

  let today: GuardStatus["today"] = null;
  let baseline: GuardBaseline | null = null;
  if (account) {
    const rules = current?.rules ?? DEFAULT_RULES;
    const day = tradingDay(now, rules.resetTime, rules.timezone);
    const [trades, startBalance] = await Promise.all([
      loadTrades(run, account.id, day, day.start),
      balanceAt(run, account, day.start),
    ]);
    const { lossesInARow, lossPct, closedTrades, atRisk } = summariseDay(trades, rules, day, startBalance);
    today = { lossesInARow, lossPct, closedTrades, atRisk };
    baseline = computeBaseline(trades, rules, day.start, startBalance);
  }

  return {
    serverNow: now,
    rules: current?.rules ?? null,
    pending: pending ? { rules: pending.rules, effectiveAt: pending.effectiveAt } : null,
    cooldown,
    latestEvent: events[0] ?? null,
    today,
    baseline,
  };
}

/** Today's trades, newest first, for the simulator. */
export async function listTodaysTrades(run: Run, userId: string, now: number): Promise<GuardTrade[]> {
  const account = await getAccount(run, userId, "simulator");
  if (!account) return [];
  const { current } = await loadRules(run, userId, now);
  const rules = current?.rules ?? DEFAULT_RULES;
  const day = tradingDay(now, rules.resetTime, rules.timezone);
  const trades = await loadTrades(run, account.id, day, day.start);
  return trades.filter((t) => t.openedAt >= day.start).reverse();
}
