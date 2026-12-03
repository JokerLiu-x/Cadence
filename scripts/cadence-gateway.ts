
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { createRequire } from 'node:module';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream as NodeReadableStream } from 'node:stream/web';
import type { CadenceTaskUsage, CadenceTokenUsage, CadenceUsageSnapshot } from '../packages/contracts/src/api/cadenceUsage.ts';
import { adminPage, adminScript } from './cadence-admin-page.ts';
import { createCustomerLedger, CustomerActionError } from './cadence-customers.ts';
import { createEmailCodes, directMail } from './cadence-email.ts';
import { createOperations, isCadenceTaskKind, isCadenceTaskOutcome, type ProviderOutcome } from './cadence-operations.ts';
import { allowedTextRequest, flashRates, record, reserveMicros, usageReader } from './cadence-meter.ts';

// The workspace still targets Node 20 type declarations. The gateway runs on Node 24.
type SqlParameter = string | number | bigint;
type NamedParameters = Record<string, SqlParameter>;
export type Ledger = {
  exec(sql: string): void;
  prepare(sql: string): {
    get(...values: Array<SqlParameter | NamedParameters>): Record<string, unknown> | undefined;
    all(...values: Array<SqlParameter | NamedParameters>): Array<Record<string, unknown>>;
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
const customers = createCustomerLedger(db, transaction);
const operations = createOperations(db);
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
const supplierTrialAccounts = new Set((env.CADENCE_SUPPLIER_TRIAL_ACCOUNTS ?? '').split(',').map((value) => value.trim()).filter(Boolean));
if ([...supplierTrialAccounts].some((account) => !/^[a-f0-9]{64}$/.test(account))) {
  throw new Error('Invalid CADENCE_SUPPLIER_TRIAL_ACCOUNTS.');
}
const maxCalls = 12;
const accountBudget = db.prepare('SELECT budget_micros FROM account_budgets WHERE account = ?');
const saveBudget = db.prepare(`INSERT INTO account_budgets VALUES (?, ?)
  ON CONFLICT(account) DO UPDATE SET budget_micros = excluded.budget_micros`);
const createTask = db.prepare(`INSERT INTO model_tasks (account, id, project_id, grant_hash, expires_at, budget_micros)
  VALUES (?, ?, NULLIF(?, ''), ?, ?, ?) ON CONFLICT(account, id) DO UPDATE SET
  grant_hash = excluded.grant_hash, expires_at = excluded.expires_at
  WHERE model_tasks.project_id IS excluded.project_id AND model_tasks.limit_reason IS NULL`);
const storedGrant = db.prepare('SELECT grant_hash, expires_at FROM model_tasks WHERE account = ? AND id = ?');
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
const taskBudgetUsage = db.prepare(`SELECT COUNT(*) AS requests, COALESCE(SUM(m.cost_micros), 0) AS costMicros,
  COALESCE(SUM(m.reserve_micros) FILTER (WHERE r.state != 'refunded' AND m.cost_micros IS NULL), 0) AS heldMicros
  FROM request_meter m JOIN requests r ON r.id = m.request_id WHERE m.account = ? AND m.task = ?`);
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
  const retail = customers.exists(account) && !supplierTrialAccounts.has(account);
  const totals = sumAccount.get(account) as unknown as CadenceTokenUsage;
  const tasks = recentTasks.all(account) as unknown as CadenceTaskUsage[];
  if (retail) {
    const charges = customers.accountUsage.get(account);
    totals.costMicros = Number(charges?.costMicros ?? 0);
    totals.heldMicros = Number(charges?.heldMicros ?? 0);
    const byTask = new Map(customers.latestUsage.all({ '?1': account }).map((row) => [row.task, row]));
    for (const task of tasks) {
      task.costMicros = Number(byTask.get(task.id)?.costMicros ?? 0);
      task.heldMicros = Number(byTask.get(task.id)?.heldMicros ?? 0);
    }
  }
  return {
    billing: retail ? 'retail' : 'supplier',
    balanceMicros: retail ? customers.available(account) : walletBalance(account),
    budgetMicros: budgetFor(account),
    minBudgetMicros,
    maxBudgetMicros,
    totals,
    activity: dailyActivity.all(account) as unknown as CadenceUsageSnapshot['activity'],
    tasks,
  };
}

const [action = 'serve', id, yuan, reference] = process.argv.slice(2);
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
  if (!lookup.get(id) || (customers.exists(id) && !supplierTrialAccounts.has(id))) {
    throw new Error('Unknown supplier-preview account ID');
  }
  const update = transaction(() => {
    const result = action === 'open-wallet' ? openWallet.run(id, micros) : fundWallet.run(id, micros);
    if (result.changes) operations.fund.run(id, action, micros);
    return { applied: Boolean(result.changes), balanceMicros: walletBalance(id) };
  });
  console.log(JSON.stringify(update));
  db.close();
} else if (action === 'mint-vouchers') {
  if (!id || !/^\d+$/.test(id) || (yuan !== undefined && !/^\d+$/.test(yuan)) || reference) {
    throw new Error('Usage: mint-vouchers <amount in fen> [count]');
  }
  console.log(customers.mintVouchers(Number(id), Number(yuan ?? 1)).join('\n'));
  db.close();
} else if (action === 'confirm-recharge') {
  if (!id || !yuan || !/^\d+$/.test(yuan) || !reference) {
    throw new Error('Usage: confirm-recharge <order ID> <amount in fen> <verified payment reference>');
  }
  console.log(JSON.stringify(customers.confirmRecharge(id, Number(yuan), reference)));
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
  const adminToken = env.CADENCE_ADMIN_TOKEN?.trim();
  if (adminToken && (!tokenPattern.test(adminToken) || lookup.get(digest(adminToken)))) {
    throw new Error('CADENCE_ADMIN_TOKEN must be a separate 43-character base64url secret.');
  }
  const adminDigest = adminToken ? Buffer.from(digest(adminToken), 'hex') : null;
  const customerEnabled = env.CADENCE_CUSTOMERS_ENABLED === '1';
  const authMode = env.CADENCE_CUSTOMER_AUTH ?? 'password';
  if (authMode !== 'password' && authMode !== 'email') throw new Error('Invalid CADENCE_CUSTOMER_AUTH.');
  const emailCodes = customerEnabled && authMode === 'email'
    ? createEmailCodes(db, transaction, env.CADENCE_EMAIL_CODE_SECRET ?? '', directMail(env))
    : null;
  const rawCheckoutUrl = env.CADENCE_CHECKOUT_URL?.trim();
  const shopUrl = rawCheckoutUrl ? URL.parse(rawCheckoutUrl) : null;
  if (rawCheckoutUrl && (!shopUrl || shopUrl.protocol !== 'https:' || shopUrl.port
    || shopUrl.username || shopUrl.password || shopUrl.search || shopUrl.hash
    || !['wzyp.cn', 'www.wzyp.cn', 'pay.ldxp.cn', 'www.ldxp.cn'].includes(shopUrl.hostname)
    || !/^\/shop\/[A-Za-z0-9_-]+\/?$/.test(shopUrl.pathname))) {
    throw new Error('CADENCE_CHECKOUT_URL must be the public HTTPS storefront URL.');
  }
  const rawRetailRate = env.CADENCE_RETAIL_RATE_BPS?.trim();
  const retailRate = rawRetailRate ? Number(rawRetailRate) : 0;
  if (rawRetailRate && (!/^\d+$/.test(rawRetailRate) || !Number.isSafeInteger(retailRate) || retailRate <= 10_000 || retailRate > 100_000)) {
    throw new Error('CADENCE_RETAIL_RATE_BPS must exceed 10000 and be at most 100000.');
  }
  const localTest = env.CADENCE_LOCAL_TEST === '1' && ['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname);
  const checkoutUrl = !localTest && retailRate > 0 ? shopUrl?.href ?? null : null;
  const customerProfile = (account: string) => ({
    ...customers.profile(account, retailRate > 0, checkoutUrl), localTest, authMode,
  });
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

  async function body(req: IncomingMessage, maxBytes = 1024 * 1024): Promise<Record<string, unknown>> {
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > maxBytes) throw new Error('Request body is too large.');
      chunks.push(chunk);
    }
    const value = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Expected a JSON object');
    return value;
  }

  const server = createServer(async (req, res) => {
    const token = /^Bearer ([A-Za-z0-9_-]{43})$/i.exec(req.headers.authorization ?? '')?.[1];
    const tokenHash = token ? digest(token) : '';
    const url = URL.parse(req.url ?? '', 'http://127.0.0.1');
    if (url?.pathname === '/admin' || url?.pathname.startsWith('/admin/')) {
      if (!adminDigest || req.method !== 'GET') return reject(res, 404, 'Unknown route.');
      const path = url.pathname;
      if (path === '/admin/arcade-v1.jpg') {
        try {
          const picture = await readFile(new URL('./cadence-admin-arcade.jpg', import.meta.url));
          res.writeHead(200, {
            'Content-Type': 'image/jpeg',
            'Cache-Control': 'public, max-age=86400',
            'X-Content-Type-Options': 'nosniff',
          });
          return res.end(picture);
        } catch {
          return reject(res, 404, 'Admin artwork is unavailable.');
        }
      }
      if (path === '/admin' || path === '/admin/app.js') {
        const page = path === '/admin';
        res.writeHead(200, {
          'Content-Type': page ? 'text/html; charset=utf-8' : 'text/javascript; charset=utf-8',
          'Cache-Control': 'no-store',
          'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; connect-src 'self'; img-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
          'X-Content-Type-Options': 'nosniff',
          'Referrer-Policy': 'no-referrer',
        });
        return res.end(page ? adminPage : adminScript);
      }
      if (path !== '/admin/api/usage' && path !== '/admin/api/customers') return reject(res, 404, 'Unknown route.');
      if (!tokenHash || !timingSafeEqual(adminDigest, Buffer.from(tokenHash, 'hex'))) {
        return reject(res, 401, 'Invalid Cadence admin token.');
      }
      try {
        const report = path === '/admin/api/customers' ? customers.report(url.searchParams) : operations.report(url.searchParams);
        return report ? json(res, 200, report) : reject(res, 400, 'Invalid report filters.');
      } catch {
        return reject(res, 500, 'The operations report is temporarily unavailable.');
      }
    }
    if (url?.pathname.startsWith('/customer/')) {
      if (!customerEnabled) return reject(res, 404, '客户注册暂未开放。');
      const path = url.pathname;
      try {
        if (req.method === 'POST' && path === '/customer/email-code') {
          if (!emailCodes) return reject(res, 404, '邮箱验证码暂未开放。');
          if (!req.headers['content-type']?.startsWith('application/json')) return reject(res, 415, 'Expected JSON.');
          return json(res, 202, await emailCodes.send(await body(req, 4096)));
        }
        if (req.method === 'POST' && (path === '/customer/register' || path === '/customer/login')) {
          if (!req.headers['content-type']?.startsWith('application/json')) return reject(res, 415, 'Expected JSON.');
          const register = path === '/customer/register';
          if (emailCodes && register) return reject(res, 403, '请验证 QQ 邮箱后注册。');
          const input = await body(req, 4096);
          const result = emailCodes && 'email' in input
            ? emailCodes.verify(input, customers.signInVerifiedEmail)
            : await customers.authenticate(input, register);
          return json(res, register ? 201 : 200, {
            ...customerProfile(result.account), token: result.token,
          });
        }
        const customer = tokenHash && customers.sessionAccount(tokenHash);
        if (!customer) {
          if (req.method === 'GET' && path === '/customer/profile') {
            return json(res, 401, { authMode, error: { message: '请先登录 Cadence。' } });
          }
          return reject(res, 401, '请先登录 Cadence。');
        }
        if (req.method === 'GET' && path === '/customer/profile') return json(res, 200, customerProfile(customer));
        if (req.method === 'POST' && path === '/customer/logout') {
          customers.revoke(tokenHash);
          return json(res, 200, { signedOut: true });
        }
        if (req.method === 'POST' && path === '/customer/redeem') {
          if (!req.headers['content-type']?.startsWith('application/json')) return reject(res, 415, 'Expected JSON.');
          const result = customers.redeemVoucher(customer, await body(req, 4096));
          return json(res, 200, { ...result, profile: customerProfile(customer) });
        }
        if (req.method === 'POST' && path === '/customer/orders') {
          if (!req.headers['content-type']?.startsWith('application/json')) return reject(res, 415, 'Expected JSON.');
          const order = customers.createOrder(customer, await body(req, 4096));
          return json(res, 201, order);
        }
        return reject(res, 404, 'Unknown route.');
      } catch (error) {
        if (error instanceof CustomerActionError) return reject(res, error.status, error.message);
        return reject(res, 400, '客户请求无法处理。');
      }
    }
    const modelRoute = req.url === '/v1/chat/completions';
    const task = tokenHash && (modelRoute || req.url === '/v1/models')
      ? findGrant.get(tokenHash, Date.now())
      : undefined;
    const account = typeof task?.account === 'string' ? task.account
      : (customerEnabled && tokenHash ? customers.sessionAccount(tokenHash) : undefined) ?? tokenHash;
    if (!account || !lookup.get(account)) return reject(res, 401, 'Invalid Cadence account token.');
    const customerAccount = customers.exists(account);
    if (customerAccount && (!customerEnabled || (!task && account === tokenHash))) return reject(res, 401, 'Invalid Cadence session.');
    const supplierTrial = supplierTrialAccounts.has(account);
    const retail = customerAccount && !supplierTrial;
    const modelEnabled = supplierTrialAccounts.size === 0 || supplierTrial;
    const available = () => retail ? customers.available(account) : walletBalance(account);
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
        const { id, projectId, grant, kind, outcome } = data;
        if (typeof id !== 'string' || !idPattern.test(id) || typeof grant !== 'string' || !tokenPattern.test(grant)) {
          return reject(res, 400, 'Invalid task registration.');
        }
        if (req.url === '/tasks/close') {
          if (outcome !== undefined && !isCadenceTaskOutcome(outcome)) return reject(res, 400, 'Invalid task outcome.');
          transaction(() => {
            if (closeGrant.run(account, id, digest(grant)).changes) operations.close.run(account, id, outcome ?? '');
          });
          return json(res, 200, { id });
        }
        if (projectId != null && (typeof projectId !== 'string' || !idPattern.test(projectId))) {
          return reject(res, 400, 'Invalid project identifier.');
        }
        if (kind !== undefined && !isCadenceTaskKind(kind)) return reject(res, 400, 'Invalid task kind.');
        if (!modelEnabled) return reject(res, 403, 'Real model generation is limited to invited Cadence test accounts.');
        if (retail && !retailRate) return reject(res, 503, 'Cadence retail pricing has not been configured.');
        if (available() === 0) return reject(res, 402, walletMessage);
        const created = transaction(() => {
          const grantHash = digest(grant);
          const previous = storedGrant.get(account, id);
          // A repeated registration must not count as another attempt or reopen a closed grant.
          if (previous?.grant_hash === grantHash && Number(previous.expires_at) <= Date.now()) return false;
          const result = createTask.run(
            account, id, typeof projectId === 'string' ? projectId : '', grantHash,
            Date.now() + 4 * 60 * 60 * 1000, budgetFor(account),
          );
          if (result.changes && previous?.grant_hash !== grantHash) operations.register.run(account, id, kind ?? '');
          return Boolean(result.changes);
        });
        if (!created) return reject(res, 409, 'Cadence task cannot be reopened.');
        return json(res, 200, { id });
      } catch {
        return reject(res, 400, 'Unreadable request or invalid Cadence task.');
      }
    }
    if (req.method !== 'POST' || !modelRoute) return reject(res, 404, 'Unknown route.');
    if (!modelEnabled) return reject(res, 403, 'Real model generation is limited to invited Cadence test accounts.');
    if (!task || typeof task.id !== 'string') return reject(res, 403, 'Cadence model calls require a task grant.');
    const taskId = task.id;
    if (task.limit_reason) return reject(res, 402, 'CADENCE_TASK_BUDGET: This task reached its budget.');
    if (retail && !retailRate) return reject(res, 503, 'Cadence retail pricing has not been configured.');
    if (available() === 0) {
      operations.walletBlock.run(account, taskId);
      return reject(res, 402, walletMessage);
    }
    if (active.size >= 4 || active.has(account)) return reject(res, 429, 'A model request is already running.');
    active.add(account);
    let reserved: number | bigint | undefined;
    let reservedMicros = 0;
    let mayBeBillable = false;
    let usageStream: ReturnType<typeof usageReader> | undefined;
    let startedAt = new Date();
    let providerStatus = 0;
    let providerOutcome: ProviderOutcome = 'transport_error';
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
      const chargeReserve = retail ? customers.quote(reserve, retailRate) : reserve;
      const admission = transaction(() => {
        const grant = findGrant.get(tokenHash, Date.now());
        if (!grant) return 'expired';
        if (grant.limit_reason) return grant.limit_reason === 'calls' ? 'calls' : 'cost';
        const current = taskBudgetUsage.get(account, taskId) as Pick<CadenceTokenUsage, 'requests' | 'costMicros' | 'heldMicros'>;
        const spending = retail ? customers.taskUsage.get(account, taskId) : current;
        const limit = current.requests >= maxCalls ? 'calls'
          : Number(spending?.costMicros ?? 0) + Number(spending?.heldMicros ?? 0) + chargeReserve > Number(grant.budget_micros) ? 'cost' : null;
        if (limit) {
          markLimit.run(limit, account, taskId);
          return limit;
        }
        if (!(retail ? customers.reserveCharge(account, chargeReserve) : reserveWallet.run(reserve, account, reserve).changes)) {
          operations.walletBlock.run(account, taskId);
          return 'wallet';
        }
        const requestId = log.run(account).lastInsertRowid;
        addMeter.run(requestId, account, taskId, reserve);
        if (retail) customers.recordCharge.run(requestId, account, taskId, retailRate, chargeReserve);
        operations.admit.run(requestId, account, taskId, model);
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
      providerStatus = response.status;
      if (!response.ok) {
        mayBeBillable = false;
        providerOutcome = 'rejected';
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
      await pipeline(Readable.fromWeb(response.body as NodeReadableStream<Uint8Array>), meter, res);
      providerOutcome = 'delivered';
    } catch {
      if (mayBeBillable && controller.signal.aborted) providerOutcome = 'canceled';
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
            const recorded = providerOutcome === 'delivered' && !usage ? 'missing_usage' : providerOutcome;
            operations.settle.run(recorded, providerStatus, Math.max(0, Date.now() - startedAt.getTime()), reservation);
            if (!mayBeBillable) {
              if (retail) customers.settleCharge(reservation, null, true);
              else settleWallet.run(reservedMicros, account);
            } else if (usage) {
              const cost = Math.ceil(usage.inputHit * rates.hit + usage.inputMiss * rates.miss + usage.output * rates.output);
              settleMeter.run(cost, usage.inputMiss, usage.inputHit, usage.output, reservation);
              if (retail) customers.settleCharge(reservation, cost, false);
              else settleWallet.run(reservedMicros - cost, account);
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
  throw new Error('Use serve, issue, open-wallet, fund, confirm-recharge or mint-vouchers.');
}
