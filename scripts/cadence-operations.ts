import type { Ledger } from './cadence-gateway.ts';

const taskKinds = new Set([
  'prototype', 'deck', 'template', 'other', 'brand', 'image', 'video', 'audio',
  'live-artifact', 'web-clone', 'document', 'webgl-experience', 'worker-visualizer',
  'marketing', 'hyperframes', 'motion-design',
]);
const outcomes = new Set(['succeeded', 'failed', 'canceled']);
const accountId = /^[a-f0-9]{64}$/;

export function isCadenceTaskKind(value: unknown): value is string {
  return typeof value === 'string' && taskKinds.has(value);
}

export function isCadenceTaskOutcome(value: unknown): value is string {
  return typeof value === 'string' && outcomes.has(value);
}

export type ProviderOutcome = 'delivered' | 'missing_usage' | 'rejected' | 'transport_error' | 'canceled';

export function createOperations(db: Ledger) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS cadence_task_ops (
      account TEXT NOT NULL, task TEXT NOT NULL, kind TEXT,
      attempts INTEGER NOT NULL CHECK(attempts >= 1), started_attempt_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      closed_at TEXT, outcome TEXT CHECK(outcome IN ('succeeded','failed','canceled')),
      wallet_blocks INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (account, task),
      FOREIGN KEY (account, task) REFERENCES model_tasks(account, id)
    );
    CREATE TABLE IF NOT EXISTS cadence_request_ops (
      request_id INTEGER PRIMARY KEY REFERENCES request_meter(request_id),
      attempt INTEGER NOT NULL, model TEXT NOT NULL, status_code INTEGER,
      outcome TEXT CHECK(outcome IN ('delivered','missing_usage','rejected','transport_error','canceled')),
      duration_ms INTEGER
    );
    CREATE TABLE IF NOT EXISTS cadence_wallet_events (
      id INTEGER PRIMARY KEY, account TEXT NOT NULL REFERENCES accounts(token_hash),
      operation TEXT NOT NULL CHECK(operation IN ('open-wallet','fund')),
      amount_micros INTEGER NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS cadence_ops_tasks_started ON model_tasks(started_at DESC, account, id);
    CREATE INDEX IF NOT EXISTS cadence_ops_wallet_time ON cadence_wallet_events(created_at);
    CREATE INDEX IF NOT EXISTS cadence_ops_request_time ON requests(created_at, account);
  `);

  const register = db.prepare(`
    INSERT INTO cadence_task_ops (account, task, kind, attempts) VALUES (?, ?, NULLIF(?, ''), 1)
    ON CONFLICT(account, task) DO UPDATE SET kind = COALESCE(cadence_task_ops.kind, excluded.kind),
      attempts = cadence_task_ops.attempts + 1, started_attempt_at = CURRENT_TIMESTAMP,
      closed_at = NULL, outcome = NULL
  `);
  const close = db.prepare(`
    INSERT INTO cadence_task_ops (account, task, attempts, closed_at, outcome)
    VALUES (?, ?, 1, CURRENT_TIMESTAMP, NULLIF(?, ''))
    ON CONFLICT(account, task) DO UPDATE SET closed_at = COALESCE(cadence_task_ops.closed_at, excluded.closed_at),
      outcome = COALESCE(cadence_task_ops.outcome, excluded.outcome)
  `);
  const admit = db.prepare(`
    INSERT INTO cadence_request_ops (request_id, attempt, model)
    VALUES (?, COALESCE((SELECT attempts FROM cadence_task_ops WHERE account = ? AND task = ?), 1), ?)
  `);
  const settle = db.prepare(`
    UPDATE cadence_request_ops SET outcome = ?, status_code = NULLIF(?, 0), duration_ms = ? WHERE request_id = ?
  `);
  const walletBlock = db.prepare(`
    UPDATE cadence_task_ops SET wallet_blocks = wallet_blocks + 1 WHERE account = ? AND task = ?
  `);
  const fund = db.prepare(`
    INSERT INTO cadence_wallet_events (account, operation, amount_micros) VALUES (?, ?, ?)
  `);

  // Cohort by task start; calls that continue after midnight stay with their task.
  // Aggregate requests once per selected task so the history retains zero-call tasks.
  const rollup = `
    WITH selected AS MATERIALIZED (
      SELECT t.account, t.id, t.started_at, t.budget_micros, t.limit_reason,
        COALESCE(o.kind, 'unknown') AS kind, o.attempts, o.outcome, o.closed_at, o.started_attempt_at,
        COALESCE(o.wallet_blocks, 0) AS wallet_blocks,
        CASE WHEN o.attempts IS NULL THEN 'legacy'
          WHEN o.outcome IS NOT NULL THEN o.outcome
          WHEN o.closed_at IS NULL AND t.expires_at > ?5 THEN 'running'
          ELSE 'unknown' END AS status
      FROM model_tasks t LEFT JOIN cadence_task_ops o ON o.account = t.account AND o.task = t.id
      WHERE t.started_at >= ?1 AND t.started_at < ?2
        AND (?3 = '' OR t.account = ?3) AND (?4 = '' OR COALESCE(o.kind, 'unknown') = ?4)
    ),
    activity AS MATERIALIZED (
      SELECT t.*, GROUP_CONCAT(DISTINCT q.model) AS models,
        MAX(q.status_code) FILTER (WHERE q.outcome = 'rejected') AS rejectedStatus,
        COUNT(m.request_id) AS requests, COUNT(m.cost_micros) AS reported,
        COUNT(m.request_id) FILTER (WHERE r.state != 'refunded' AND m.cost_micros IS NULL) AS pending,
        COUNT(m.request_id) FILTER (
          WHERE r.state != 'refunded' AND m.cost_micros IS NULL AND r.created_at <= datetime('now', '-15 minutes')
        ) AS overdue,
        COUNT(m.request_id) FILTER (WHERE r.state = 'refunded') AS providerRejected,
        COUNT(m.request_id) FILTER (WHERE q.outcome = 'transport_error') AS transportErrors,
        COUNT(m.request_id) FILTER (WHERE q.outcome = 'canceled') AS interruptedCalls,
        COUNT(m.request_id) FILTER (WHERE q.attempt > 1) AS retryRequests,
        COALESCE(SUM(m.cost_micros) FILTER (WHERE q.attempt > 1), 0) AS retryCostMicros,
        COUNT(q.duration_ms) AS timedRequests, COALESCE(SUM(q.duration_ms), 0) AS durationMs,
        COALESCE(SUM(m.input_miss), 0) AS inputMiss, COALESCE(SUM(m.input_hit), 0) AS inputHit,
        COALESCE(SUM(m.output), 0) AS output, COALESCE(SUM(m.cost_micros), 0) AS costMicros,
        COALESCE(SUM(m.reserve_micros) FILTER (WHERE r.state != 'refunded' AND m.cost_micros IS NULL), 0) AS heldMicros
      FROM selected t LEFT JOIN request_meter m ON m.account = t.account AND m.task = t.id
      LEFT JOIN requests r ON r.id = m.request_id
      LEFT JOIN cadence_request_ops q ON q.request_id = m.request_id
      GROUP BY t.account, t.id
    )`;
  const sumColumns = [
    'requests', 'reported', 'pending', 'overdue', 'providerRejected', 'transportErrors', 'interruptedCalls',
    'retryRequests', 'retryCostMicros', 'timedRequests', 'durationMs', 'inputMiss', 'inputHit', 'output',
    'costMicros', 'heldMicros',
  ];
  const sums = sumColumns.map((column) => `COALESCE(SUM(${column}), 0) AS ${column}`).join(', ');
  const aggregates = `COUNT(*) AS tasks, COUNT(DISTINCT account) AS activeAccounts, ${sums},
    COUNT(*) FILTER (WHERE status = 'succeeded') AS succeeded,
    COUNT(*) FILTER (WHERE status = 'failed') AS failed,
    COUNT(*) FILTER (WHERE status = 'canceled') AS canceled,
    COUNT(*) FILTER (WHERE status = 'unknown') AS unknownOutcome,
    COUNT(*) FILTER (WHERE status = 'running') AS running,
    COUNT(*) FILTER (WHERE status = 'legacy') AS legacyTasks,
    COUNT(*) FILTER (WHERE limit_reason = 'cost') AS costLimitTasks,
    COUNT(*) FILTER (WHERE limit_reason = 'calls') AS callLimitTasks,
    COALESCE(SUM(wallet_blocks), 0) AS walletBlocks`;

  const overview = db.prepare(`${rollup} SELECT ${aggregates} FROM activity`);
  const kinds = db.prepare(`${rollup} SELECT kind, ${aggregates} FROM activity GROUP BY kind ORDER BY costMicros DESC, kind`);
  const days = db.prepare(`${rollup} SELECT date(started_at, '+8 hours') AS day, ${aggregates}
    FROM activity GROUP BY day ORDER BY day`);
  const accounts = db.prepare(`${rollup}
    SELECT account, ${aggregates}, w.available_micros AS availableMicros
    FROM activity LEFT JOIN account_wallets w USING(account)
    GROUP BY account ORDER BY costMicros DESC, tasks DESC, account LIMIT 25`);
  const recent = db.prepare(`${rollup}
    SELECT id, account, kind, strftime('%Y-%m-%dT%H:%M:%SZ', started_at) AS startedAt,
      COALESCE(attempts, 0) AS attempts, outcome, status,
      CASE WHEN closed_at IS NOT NULL THEN (unixepoch(closed_at) - unixepoch(started_attempt_at)) * 1000 END AS attemptDurationMs,
      models, rejectedStatus,
      budget_micros AS budgetMicros, limit_reason AS limitReason, wallet_blocks AS walletBlocks,
      CASE WHEN c.account IS NOT NULL THEN COALESCE((
        SELECT SUM(p.charged_micros) FROM cadence_customer_charges p WHERE p.account = a.account AND p.task = a.id
      ), 0) END AS customerChargeMicros,
      ${sumColumns.join(', ')}
    FROM activity a LEFT JOIN cadence_customers c USING(account) WHERE (?6 = '' OR status = ?6)
    ORDER BY started_at DESC, account, id DESC LIMIT 51 OFFSET ?7`);
  const countByStatus = db.prepare(`${rollup} SELECT COUNT(*) AS tasks FROM selected WHERE status = ?6`);
  const legacyRequests = db.prepare(`
    SELECT COUNT(*) AS requests, COUNT(*) FILTER (WHERE r.state = 'refunded') AS refunded
    FROM requests r LEFT JOIN request_meter m ON m.request_id = r.id
    WHERE r.created_at >= ?1 AND r.created_at < ?2 AND (?3 = '' OR r.account = ?3)
      AND (?4 IN ('', 'unknown')) AND m.request_id IS NULL
  `);
  const walletEvents = db.prepare(`
    SELECT COUNT(*) AS entries, COALESCE(SUM(amount_micros), 0) AS creditedMicros
    FROM cadence_wallet_events WHERE created_at >= ?1 AND created_at < ?2 AND (?3 = '' OR account = ?3)
  `);

  function report(params: URLSearchParams, now = new Date()) {
    const range = params.get('days') ?? '7';
    const account = params.get('account') ?? '';
    const kind = params.get('kind') ?? '';
    const pageText = params.get('page') ?? '1';
    const status = params.get('status') ?? '';
    if (!['1', '7', '30', '90'].includes(range) || (account && !accountId.test(account))
      || (kind && kind !== 'unknown' && !isCadenceTaskKind(kind)) || !/^[1-9][0-9]{0,2}$/.test(pageText)
      || (status && !outcomes.has(status) && !['running', 'unknown', 'legacy'].includes(status))) return undefined;
    const dayCount = Number(range);
    const page = Number(pageText);
    const beijingOffset = 8 * 60 * 60 * 1000;
    const dayMs = 24 * 60 * 60 * 1000;
    const today = Math.floor((now.getTime() + beijingOffset) / dayMs) * dayMs - beijingOffset;
    const start = new Date(today - (dayCount - 1) * dayMs).toISOString();
    const end = new Date(today + dayMs).toISOString();
    const sqlDate = (iso: string) => iso.slice(0, 19).replace('T', ' ');
    const startSql = sqlDate(start);
    const endSql = sqlDate(end);
    // Node SQLite treats numbered placeholders as named parameters.
    const filters = { '?1': startSql, '?2': endSql, '?3': account, '?4': kind, '?5': now.getTime() };
    db.exec('BEGIN');
    try {
      const totals = overview.get(filters);
      const recordFilters = { ...filters, '?6': status };
      const rows = recent.all({ ...recordFilters, '?7': (page - 1) * 50 });
      const taskCount = status ? countByStatus.get(recordFilters)?.tasks : totals?.tasks;
      return {
        generatedAt: now.toISOString(), period: { days: dayCount, start, end },
        totals, byKind: kinds.all(filters), daily: days.all(filters),
        accounts: accounts.all(filters), tasks: rows.slice(0, 50), taskCount, taskStatus: status, page, hasMore: rows.length > 50,
        walletCredits: walletEvents.get({ '?1': startSql, '?2': endSql, '?3': account }),
        legacyRequests: legacyRequests.get({ '?1': startSql, '?2': endSql, '?3': account, '?4': kind }),
      };
    } finally {
      db.exec('COMMIT');
    }
  }

  return { register, close, admit, settle, walletBlock, fund, report };
}
