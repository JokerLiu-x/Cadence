
import { createHash, randomBytes } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { createRequire } from 'node:module';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { CadenceTaskUsage, CadenceTokenUsage, CadenceUsageSnapshot } from '../packages/contracts/src/api/cadenceUsage.ts';
import { allowedTextRequest, flashRates, record, reserveMicros, usageReader } from './cadence-meter.ts';

// The workspace still targets Node 20 type declarations. The gateway runs on Node 24.
type SqlParameter = string | number | bigint;
type Ledger = {
  exec(sql: string): void;
  prepare(sql: string): {
    get(...values: SqlParameter[]): Record<string, unknown> | undefined;
    all(...values: SqlParameter[]): Array<Record<string, unknown>>;
    run(...values: SqlParameter[]): { changes: number | bigint; lastInsertRowid: number | bigint };
  };
  close(): void;
};
const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite') as {
  DatabaseSync: new (path: string) => Ledger;
};

const env = process.env;
const ledger = env.CADENCE_LEDGER_PATH;
if (!ledger) throw new Error('CADENCE_LEDGER_PATH is required.');
const db = new DatabaseSync(ledger);
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000');
db.exec(
  'CREATE TABLE IF NOT EXISTS accounts (token_hash TEXT PRIMARY KEY, balance INTEGER NOT NULL CHECK(balance >= 0));' +
  'CREATE TABLE IF NOT EXISTS requests (id INTEGER PRIMARY KEY, account TEXT NOT NULL REFERENCES accounts(token_hash),' +
  ' state TEXT NOT NULL CHECK(state IN (\u0027reserved\u0027,\u0027charged\u0027,\u0027refunded\u0027)), created_at TEXT DEFAULT CURRENT_TIMESTAMP);',
);
db.exec(`
  CREATE TABLE IF NOT EXISTS account_wallets (
    account TEXT PRIMARY KEY REFERENCES accounts(token_hash), available_micros INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS account_budgets (
    account TEXT PRIMARY KEY REFERENCES accounts(token_hash), budget_micros INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS model_tasks (
    account TEXT NOT NULL REFERENCES accounts(token_hash),
    id TEXT NOT NULL, project_id TEXT, grant_hash TEXT NOT NULL UNIQUE,
    expires_at INTEGER NOT NULL, started_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    budget_micros INTEGER NOT NULL, limit_reason TEXT CHECK(limit_reason IN ('cost', 'calls')),
    PRIMARY KEY (account, id)
  );
  CREATE TABLE IF NOT EXISTS request_meter (
    request_id INTEGER PRIMARY KEY REFERENCES requests(id), account TEXT NOT NULL, task TEXT NOT NULL,
    reserve_micros INTEGER NOT NULL, cost_micros INTEGER, input_miss INTEGER, input_hit INTEGER, output INTEGER,
    FOREIGN KEY (account, task) REFERENCES model_tasks(account, id)
  );
  CREATE INDEX IF NOT EXISTS cadence_meter_task ON request_meter(account, task);
  CREATE INDEX IF NOT EXISTS cadence_tasks_recent ON model_tasks(account, started_at DESC);
  CREATE INDEX IF NOT EXISTS cadence_requests_account ON requests(account);
`);
const digest = (value: string) => createHash('sha256').update(value).digest('hex');
const lookup = db.prepare('SELECT 1 FROM accounts WHERE token_hash = ?');
const wallet = db.prepare('SELECT available_micros FROM account_wallets WHERE account = ?');
const openWallet = db.prepare('INSERT INTO account_wallets VALUES (?, ?) ON CONFLICT(account) DO NOTHING');
const fundWallet = db.prepare(`INSERT INTO account_wallets VALUES (?, ?)
  ON CONFLICT(account) DO UPDATE SET available_micros = available_micros + excluded.available_micros`);
const reserveWallet = db.prepare(`UPDATE account_wallets SET available_micros = available_micros - ?
  WHERE account = ? AND available_micros >= ?`);
const settleWallet = db.prepare('UPDATE account_wallets SET available_micros = available_micros + ? WHERE account = ?');
const walletMessage = 'CADENCE_WALLET_BALANCE: The available account balance cannot cover the next model request.';
const log = db.prepare("INSERT INTO requests (account, state) VALUES (?, 'reserved')");
const settle = db.prepare("UPDATE requests SET state = ? WHERE id = ? AND state = 'reserved'");
const tokenPattern = /^[A-Za-z0-9_-]{43}$/;
const idPattern = /^[A-Za-z0-9_-]{1,128}$/;
const minBudgetMicros = 100_000;
const maxBudgetMicros = 2_000_000;
const defaultBudgetMicros = 500_000;
const maxCalls = 12;
const accountBudget = db.prepare('SELECT budget_micros FROM account_budgets WHERE account = ?');
const saveBudget = db.prepare(`INSERT INTO account_budgets VALUES (?, ?)
  ON CONFLICT(account) DO UPDATE SET budget_micros = excluded.budget_micros`);
const createTask = db.prepare(`INSERT INTO model_tasks (account, id, project_id, grant_hash, expires_at, budget_micros)
  VALUES (?, ?, NULLIF(?, ''), ?, ?, ?) ON CONFLICT(account, id) DO UPDATE SET
  grant_hash = excluded.grant_hash, expires_at = excluded.expires_at
  WHERE model_tasks.project_id IS excluded.project_id AND model_tasks.limit_reason IS NULL`);
const closeGrant = db.prepare('UPDATE model_tasks SET expires_at = 0 WHERE account = ? AND id = ? AND grant_hash = ?');
const findGrant = db.prepare('SELECT account, id, budget_micros, limit_reason FROM model_tasks WHERE grant_hash = ? AND expires_at > ?');
const markLimit = db.prepare('UPDATE model_tasks SET limit_reason = ? WHERE account = ? AND id = ?');
const addMeter = db.prepare('INSERT INTO request_meter (request_id, account, task, reserve_micros) VALUES (?, ?, ?, ?)');
const settleMeter = db.prepare(`UPDATE request_meter SET cost_micros = ?, input_miss = ?, input_hit = ?, output = ?
  WHERE request_id = ?`);
const meterCols = `
  COUNT(r.id) AS requests,
  COALESCE(SUM(CASE WHEN r.id IS NOT NULL THEN m.input_miss END), 0) AS inputMiss,
  COALESCE(SUM(CASE WHEN r.id IS NOT NULL THEN m.input_hit END), 0) AS inputHit,
  COALESCE(SUM(CASE WHEN r.id IS NOT NULL THEN m.output END), 0) AS output,
  COALESCE(SUM(CASE WHEN r.id IS NOT NULL THEN m.cost_micros END), 0) AS costMicros,
  COALESCE(SUM(CASE WHEN r.id IS NOT NULL AND m.cost_micros IS NULL THEN 1 ELSE 0 END), 0) AS unreported,
  COALESCE(SUM(CASE WHEN r.id IS NOT NULL AND m.cost_micros IS NULL THEN m.reserve_micros ELSE 0 END), 0) AS heldMicros`;
const meteredRequests = "JOIN requests r ON r.id = m.request_id AND r.state != 'refunded'";
const sumTask = db.prepare(`SELECT ${meterCols} FROM request_meter m ${meteredRequests} WHERE m.account = ? AND m.task = ?`);
const sumAccount = db.prepare(`SELECT ${meterCols} FROM request_meter m ${meteredRequests} WHERE m.account = ?`);
const recentTasks = db.prepare(`SELECT t.id, t.project_id AS projectId, t.budget_micros AS budgetMicros,
  t.limit_reason AS limitReason, strftime('%Y-%m-%dT%H:%M:%SZ', t.started_at) AS startedAt,
  strftime('%Y-%m-%dT%H:%M:%SZ', COALESCE(MAX(r.created_at), t.started_at)) AS lastUsedAt, ${meterCols}
  FROM (SELECT rowid AS task_order, * FROM model_tasks WHERE account = ? ORDER BY started_at DESC, rowid DESC LIMIT 100) t
  LEFT JOIN request_meter m ON m.account = t.account AND m.task = t.id
  LEFT JOIN requests r ON r.id = m.request_id AND r.state != 'refunded'
  GROUP BY t.account, t.id ORDER BY t.started_at DESC, t.task_order DESC`);
const dailyActivity = db.prepare(`SELECT date(r.created_at, '+8 hours') AS date,
  SUM(m.input_miss + m.input_hit + m.output) AS tokens
  FROM request_meter m ${meteredRequests}
  WHERE m.account = ? AND r.created_at >= datetime('now', '-90 days') AND m.cost_micros IS NOT NULL
  GROUP BY date ORDER BY date`);

function transaction<T>(fn: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const value = fn();
    db.exec('COMMIT');
    return value;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

function budgetFor(account: string): number {
  return Number(accountBudget.get(account)?.budget_micros ?? defaultBudgetMicros);
}

function walletBalance(account: string): number {
  return Math.max(0, Number(wallet.get(account)?.available_micros ?? 0));
}

function snapshot(account: string): CadenceUsageSnapshot {
  return {
    balanceMicros: walletBalance(account),
    budgetMicros: budgetFor(account),
    minBudgetMicros,
    maxBudgetMicros,
    totals: sumAccount.get(account) as unknown as CadenceTokenUsage,
    activity: dailyActivity.all(account) as unknown as CadenceUsageSnapshot['activity'],
    tasks: recentTasks.all(account) as unknown as CadenceTaskUsage[],
  };
}

const [action = 'serve', id, yuan] = process.argv.slice(2);
if (action === 'issue') {
  const token = randomBytes(32).toString('base64url');
  const account = digest(token);
  db.prepare('INSERT INTO accounts VALUES (?, 0)').run(account);
  console.log(JSON.stringify({ account, token }));
  db.close();
} else if (action === 'open-wallet' || action === 'fund') {
  if (!id || !/^[a-f0-9]{64}$/.test(id) || !yuan || !/^\d{1,6}(?:\.\d{1,6})?$/.test(yuan)) {
    throw new Error('Usage: ' + action + ' <account ID> <amount in CNY>');
  }
  const [whole, fraction = ''] = yuan.split('.');
  const micros = Number(whole) * 1_000_000 + Number(fraction.padEnd(6, '0'));
  if (action === 'fund' && micros === 0) throw new Error('Funding amount must be positive.');
  if (!lookup.get(id)) throw new Error('Unknown account ID');
  const result = action === 'open-wallet' ? openWallet.run(id, micros) : fundWallet.run(id, micros);
  console.log(JSON.stringify({ applied: Boolean(result.changes), balanceMicros: walletBalance(id) }));
  db.close();
} else if (action === 'serve') {
  const upstreamKey = env.CADENCE_UPSTREAM_KEY;
  const model = env.CADENCE_UPSTREAM_MODEL;
  if (!env.CADENCE_UPSTREAM_URL || !upstreamKey || !model) throw new Error('Configure upstream URL, key, and model.');
  const origin = new URL(env.CADENCE_UPSTREAM_URL);
  if (origin.username || origin.password || origin.search || origin.hash ||
      (origin.protocol !== 'https:' && !(origin.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname)))) {
    throw new Error('Use HTTPS for the upstream, or HTTP for a loopback test endpoint.');
  }
  const upstream = origin.href.replace(/\/+$/, '') + '/chat/completions';
  const deepSeekFlash = origin.hostname === 'api.deepseek.com' && model === 'deepseek-flash';
  if (!deepSeekFlash && !['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname)) {
    throw new Error('Configure metered pricing for the upstream model before serving it.');
  }
  const maxOutputTokens = Number(env.CADENCE_MAX_OUTPUT_TOKENS ?? 4096);
  if (!Number.isSafeInteger(maxOutputTokens) || maxOutputTokens < 1 || maxOutputTokens > 32768) {
    throw new Error('CADENCE_MAX_OUTPUT_TOKENS must be an integer between 1 and 32768.');
  }
  const active = new Set<string>();
  const port = Number(env.CADENCE_GATEWAY_PORT ?? 7789);
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('Invalid gateway port.');

  function json(res: ServerResponse, status: number, value: unknown) {
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(value));
  }

  function reject(res: ServerResponse, status: number, message: string) {
    json(res, status, { error: { message } });
  }

  async function body(req: IncomingMessage): Promise<Record<string, unknown>> {
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > 1024 * 1024) throw new Error('Model request exceeds 1 MB');
      chunks.push(chunk);
    }
    const value = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Expected a JSON object');
    return value;
  }

  const server = createServer(async (req, res) => {
    const token = /^Bearer ([A-Za-z0-9_-]{43})$/i.exec(req.headers.authorization ?? '')?.[1];
    const tokenHash = token ? digest(token) : '';
    const modelRoute = req.url === '/v1/chat/completions';
    const task = tokenHash && (modelRoute || req.url === '/v1/models')
      ? findGrant.get(tokenHash, Date.now())
      : undefined;
    const account = typeof task?.account === 'string' ? task.account : tokenHash;
    if (!account || !lookup.get(account)) return reject(res, 401, 'Invalid Cadence account token.');
    if (req.method === 'GET' && req.url === '/v1/models') {
      return json(res, 200, { object: 'list', data: [{ id: 'design', object: 'model', owned_by: 'cadence' }] });
    }
    if (req.method === 'GET' && req.url === '/usage') return json(res, 200, snapshot(account));
    if (req.method === 'POST' && (req.url === '/usage/budget' || req.url === '/tasks' || req.url === '/tasks/close')) {
      try {
        const data = await body(req);
        if (req.url === '/usage/budget') {
          const budget = data.budgetMicros;
          if (typeof budget !== 'number' || !Number.isSafeInteger(budget) || budget < minBudgetMicros || budget > maxBudgetMicros) {
            return reject(res, 400, 'Invalid per-task model budget.');
          }
          saveBudget.run(account, budget);
          return json(res, 200, snapshot(account));
        }
        const { id, projectId, grant } = data;
        if (typeof id !== 'string' || !idPattern.test(id) || typeof grant !== 'string' || !tokenPattern.test(grant)) {
          return reject(res, 400, 'Invalid task registration.');
        }
        if (req.url === '/tasks/close') {
          closeGrant.run(account, id, digest(grant));
          return json(res, 200, { id });
        }
        if (projectId != null && (typeof projectId !== 'string' || !idPattern.test(projectId))) {
          return reject(res, 400, 'Invalid project identifier.');
        }
        if (walletBalance(account) === 0) return reject(res, 402, walletMessage);
        const created = transaction(() => createTask.run(
          account, id, typeof projectId === 'string' ? projectId : '', digest(grant),
          Date.now() + 4 * 60 * 60 * 1000, budgetFor(account),
        ));
        if (!created.changes) return reject(res, 409, 'Cadence task cannot be reopened.');
        return json(res, 200, { id });
      } catch {
        return reject(res, 400, 'Unreadable request or invalid Cadence task.');
      }
    }
    if (req.method !== 'POST' || !modelRoute) return reject(res, 404, 'Unknown route.');
    if (!task || typeof task.id !== 'string') return reject(res, 403, 'Cadence model calls require a task grant.');
    const taskId = task.id;
    if (task.limit_reason) return reject(res, 402, 'CADENCE_TASK_BUDGET: This task reached its budget.');
    if (walletBalance(account) === 0) return reject(res, 402, walletMessage);
    if (active.size >= 4 || active.has(account)) return reject(res, 429, 'A model request is already running.');
    active.add(account);
    let reserved: number | bigint | undefined;
    let reservedMicros = 0;
    let mayBeBillable = false;
    let usageStream: ReturnType<typeof usageReader> | undefined;
    let startedAt = new Date();
    const controller = new AbortController();
    res.once('close', () => controller.abort());
    try {
      let input: Record<string, unknown>;
      try {
        input = await body(req);
        if (input.model !== 'design' || !Array.isArray(input.messages) || input.messages.length === 0 ||
            input.messages.length > 256 || (input.n !== undefined && input.n !== 1) || !allowedTextRequest(input)) {
          return reject(res, 400, 'Use the design model with 1–256 text messages and one completion.');
        }
      } catch {
        return reject(res, 400, 'Unreadable or oversized request body.');
      }
      const request: Record<string, unknown> = { model, messages: input.messages, stream: input.stream === true };
      for (const key of ['tools', 'tool_choice', 'parallel_tool_calls', 'temperature', 'top_p']) {
        if (input[key] !== undefined) request[key] = input[key];
      }
      if (request.stream) request.stream_options = { include_usage: true };
      // Pi's generic OpenAI adapter does not replay DeepSeek's reasoning
      // field after tool calls. Use Flash's non-thinking mode for this adapter.
      if (deepSeekFlash) request.thinking = { type: 'disabled' };
      const cap = Number(input.max_completion_tokens ?? input.max_tokens ?? maxOutputTokens);
      const limitField = deepSeekFlash || env.CADENCE_UPSTREAM_TOKEN_FIELD === 'max_tokens'
        ? 'max_tokens'
        : 'max_completion_tokens';
      const outputLimit = Number.isInteger(cap) && cap > 0 ? Math.min(cap, maxOutputTokens) : maxOutputTokens;
      request[limitField] = outputLimit;
      if (controller.signal.aborted) return;
      const reserve = reserveMicros(request, outputLimit);
      const admission = transaction(() => {
        const grant = findGrant.get(tokenHash, Date.now());
        if (!grant) return 'expired';
        if (grant.limit_reason) return grant.limit_reason === 'calls' ? 'calls' : 'cost';
        const current = sumTask.get(account, taskId) as unknown as CadenceTokenUsage;
        const limit = current.requests >= maxCalls ? 'calls'
          : current.costMicros + current.heldMicros + reserve > Number(grant.budget_micros) ? 'cost' : null;
        if (limit) {
          markLimit.run(limit, account, taskId);
          return limit;
        }
        if (!reserveWallet.run(reserve, account, reserve).changes) return 'wallet';
        const requestId = log.run(account).lastInsertRowid;
        addMeter.run(requestId, account, taskId, reserve);
        return requestId;
      });
      if (admission === 'expired') return reject(res, 403, 'Cadence task authorization expired.');
      if (admission === 'wallet') return reject(res, 402, walletMessage);
      if (admission === 'calls' || admission === 'cost') {
        return reject(res, 402, admission === 'calls'
          ? 'CADENCE_TASK_BUDGET: This task reached its model call limit.'
          : 'CADENCE_TASK_BUDGET: The next model call would exceed the task budget.');
      }
      reserved = admission;
      reservedMicros = reserve;
      startedAt = new Date();
      mayBeBillable = true;
      const response = await fetch(upstream, {
        method: 'POST', redirect: 'error',
        headers: { Authorization: 'Bearer ' + upstreamKey, 'Content-Type': 'application/json' },
        body: JSON.stringify(request),
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(120_000)]),
      });
      if (!response.ok) {
        mayBeBillable = false;
        await response.body?.cancel();
        return reject(res, 502, 'The model provider did not accept the request.');
      }
      if (!response.body) return reject(res, 502, 'The model provider returned an empty response.');
      const type = request.stream ? 'text/event-stream' : 'application/json';
      res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' });
      const reader = usageReader(request.stream === true);
      usageStream = reader;
      const meter = new Transform({
        transform(chunk: Buffer, _encoding, callback) {
          reader.push(chunk);
          callback(null, chunk);
        },
      });
      await pipeline(Readable.fromWeb(response.body), meter, res);
    } catch {
      if (!res.headersSent && !res.destroyed) reject(res, 502, 'The model provider is unavailable.');
      else if (!res.destroyed) res.destroy();
    } finally {
      const reservation = reserved;
      try {
        if (reservation !== undefined) {
          const usage = usageStream?.finish();
          const rates = flashRates(startedAt);
          transaction(() => {
            if (!settle.run(mayBeBillable ? 'charged' : 'refunded', reservation).changes) return;
            if (!mayBeBillable) {
              settleWallet.run(reservedMicros, account);
            } else if (usage) {
              const cost = Math.ceil(usage.inputHit * rates.hit + usage.inputMiss * rates.miss + usage.output * rates.output);
              settleMeter.run(cost, usage.inputMiss, usage.inputHit, usage.output, reservation);
              settleWallet.run(reservedMicros - cost, account);
            }
          });
        }
      } catch {
        console.error('Cadence could not settle model usage; the reservation was retained.');
      } finally {
        active.delete(account);
      }
    }
  });
  server.requestTimeout = 30_000;
  server.headersTimeout = 15_000;
  server.listen(port, '127.0.0.1', () => {
    const address = server.address();
    if (address && typeof address !== 'string') console.log('Cadence model gateway listening on 127.0.0.1:' + address.port);
  });
} else {
  throw new Error('Use serve, issue, open-wallet or fund.');
}
