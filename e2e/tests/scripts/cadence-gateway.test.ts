import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { test } from 'vitest';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import type { CadenceUsageSnapshot } from '../../../packages/contracts/src/api/cadenceUsage.ts';
import { flashRates, readUsage, reserveMicros } from '../../../scripts/cadence-meter.ts';

const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite') as {
  DatabaseSync: new (path: string) => {
    exec(sql: string): void;
    prepare(sql: string): { run(value: string): void };
    close(): void;
  };
};

test('Flash prices and cache counters', () => {
  assert.deepEqual(flashRates(new Date('2026-11-27T02:21:00Z')), { hit: 0.04, miss: 2, output: 8 });
  assert.deepEqual(flashRates(new Date('2026-11-27T11:00:00Z')), { hit: 0.02, miss: 1, output: 4 });
  assert.deepEqual(readUsage({
    usage: { prompt_tokens: 123, prompt_cache_hit_tokens: 100, completion_tokens: 19 },
  }), { inputMiss: 23, inputHit: 100, output: 19 });
  assert.equal(readUsage({ usage: { prompt_tokens: 5, prompt_cache_hit_tokens: 10, completion_tokens: 1 } }), undefined);
  assert.ok(reserveMicros({ messages: [{ role: 'user', content: '你好' }] }, 12000) > 96000);
});

test('records streaming and ordinary usage, rejects over-budget calls, and isolates accounts', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'cadence-gateway-test-'));
  const ledgerPath = join(directory, 'ledger.sqlite');
  const ledger = new DatabaseSync(ledgerPath);
  ledger.exec(`
    CREATE TABLE accounts (token_hash TEXT PRIMARY KEY, balance INTEGER NOT NULL CHECK(balance >= 0));
    CREATE TABLE requests (id INTEGER PRIMARY KEY, account TEXT NOT NULL REFERENCES accounts(token_hash),
      state TEXT NOT NULL CHECK(state IN ('reserved','charged','refunded')), created_at TEXT DEFAULT CURRENT_TIMESTAMP);
  `);
  ledger.close();
  const usage = { prompt_tokens: 1000, prompt_cache_hit_tokens: 900, completion_tokens: 50 };
  let upstreamCalls = 0;
  const provider = createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const input = JSON.parse(Buffer.concat(chunks).toString());
    upstreamCalls += 1;
    const control = input.messages[0].content;
    if (control === 'reject') {
      res.writeHead(429).end();
      return;
    }
    if (input.stream) {
      assert.equal(input.stream_options.include_usage, true);
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      res.write('data: {"choices":[],"usa');
      await delay(25);
      res.end('ge":' + JSON.stringify(usage) + '}\r\n\r\ndata: [DONE]\r\n\r\n');
      return;
    }
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(
      control === 'unreported' ? '{}' : JSON.stringify({ usage }),
    );
  });
  provider.listen(0, '127.0.0.1');
  await once(provider, 'listening');
  const port = (provider.address() as { port: number }).port;
  const script = fileURLToPath(new URL('../../../scripts/cadence-gateway.ts', import.meta.url));
  const childEnv = {
    ...process.env,
    CADENCE_LEDGER_PATH: ledgerPath,
    CADENCE_GATEWAY_PORT: '0',
    CADENCE_UPSTREAM_URL: 'http://127.0.0.1:' + port,
    CADENCE_UPSTREAM_MODEL: 'test',
    CADENCE_UPSTREAM_KEY: 'test',
    CADENCE_MAX_OUTPUT_TOKENS: '12288',
  };
  const admin = (...args: string[]) => JSON.parse(execFileSync(process.execPath, [script, ...args], { env: childEnv, encoding: 'utf8' }));
  const account = admin('issue');
  const second = admin('issue');
  const existing = new DatabaseSync(ledgerPath);
  existing.prepare('UPDATE accounts SET balance = 54 WHERE token_hash = ?').run(account.account);
  existing.prepare("INSERT INTO requests (account, state) VALUES (?, 'charged')").run(account.account);
  existing.close();

  const gateway = spawn(process.execPath, [script, 'serve'], { env: childEnv, stdio: ['ignore', 'pipe', 'pipe'] });
  try {
    const [chunk] = await Promise.race([
      once(gateway.stdout, 'data'),
      once(gateway, 'exit').then(() => { throw new Error('Gateway exited before starting'); }),
    ]);
    const base = 'http://127.0.0.1:' + /127\.0\.0\.1:(\d+)/.exec(String(chunk))?.[1];

    const api = (path: string, token = account.token, body?: unknown) => fetch(base + path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const snapshot = async (token = account.token): Promise<CadenceUsageSnapshot> => {
      const response = await api('/usage', token);
      assert.equal(response.status, 200);
      return await response.json() as CadenceUsageSnapshot;
    };
    async function task(id: string, token = account.token) {
      const grant = randomBytes(32).toString('base64url');
      const response = await api('/tasks', token, { id, projectId: 'project-one', grant });
      assert.equal(response.status, 200);
      return grant;
    }
    async function model(token: string, content = 'prompt', stream = false, maxTokens = 50) {
      const response = await api('/v1/chat/completions', token, {
        model: 'design', messages: [{ role: 'user', content }], stream, max_tokens: maxTokens,
      });
      return { status: response.status, text: await response.text() };
    }

    assert.equal((await snapshot()).balanceMicros, 0);
    assert.equal((await snapshot()).totals.requests, 0);
    assert.equal((await api('/tasks', account.token, {
      id: 'unfunded', grant: randomBytes(32).toString('base64url'),
    })).status, 402);
    assert.deepEqual(admin('open-wallet', account.account, '2.00'), { applied: true, balanceMicros: 2_000_000 });
    assert.deepEqual(admin('fund', second.account, '0.010000'), { applied: true, balanceMicros: 10_000 });
    assert.equal((await model(account.token)).status, 403);
    const grant = await task('task-one');
    const sameIdOtherAccount = await task('task-one', second.token);
    const beforeWalletDenial = upstreamCalls;
    const deniedByWallet = await model(sameIdOtherAccount, 'a'.repeat(40_000));
    assert.equal(deniedByWallet.status, 402);
    assert.match(deniedByWallet.text, /CADENCE_WALLET_BALANCE/);
    assert.equal(upstreamCalls, beforeWalletDenial);
    assert.equal((await snapshot(second.token)).balanceMicros, 10_000);
    assert.equal((await api('/usage', grant)).status, 401);
    assert.equal((await model(grant, 'stream', true)).status, 200);
    assert.equal((await model(grant)).status, 200);
    assert.equal((await model(grant, 'reject')).status, 502);
    const after = await snapshot();
    assert.deepEqual(
      [after.totals.requests, after.totals.inputHit, after.totals.inputMiss, after.totals.output],
      [2, 1800, 200, 100],
    );
    assert.ok(after.totals.costMicros > 0);
    assert.equal(after.balanceMicros, 2_000_000 - after.totals.costMicros);
    assert.deepEqual(admin('open-wallet', account.account, '9.00'), {
      applied: false, balanceMicros: after.balanceMicros,
    });
    assert.equal(after.activity[0]?.tokens, 2100);
    assert.equal((await snapshot(second.token)).totals.requests, 0);
    assert.equal((await model(sameIdOtherAccount)).status, 200);
    assert.equal((await snapshot(second.token)).totals.requests, 1);
    assert.equal((await api('/tasks/close', account.token, { id: 'task-one', grant })).status, 200);
    assert.equal((await model(grant)).status, 401);

    const budget = await api('/usage/budget', account.token, { budgetMicros: 100_000 });
    assert.equal(budget.status, 200);
    const limited = await task('cost-limited');
    assert.equal((await model(limited, 'unreported', false, 12288)).status, 200);
    const callsBeforeBlock = upstreamCalls;
    const denied = await model(limited, 'follow-up', false, 12288);
    assert.equal(denied.status, 402);
    assert.match(denied.text, /CADENCE_TASK_BUDGET/);
    assert.equal(upstreamCalls, callsBeforeBlock);
    const limitedUsage = (await snapshot()).tasks.find((entry) => entry.id === 'cost-limited');
    assert.ok(limitedUsage);
    assert.equal(limitedUsage.unreported, 1);
    assert.ok(limitedUsage.heldMicros > 90_000);
    assert.equal(limitedUsage.limitReason, 'cost');
    assert.equal(limitedUsage.budgetMicros, 100_000);

    assert.equal((await api('/usage/budget', account.token, { budgetMicros: 600_000 })).status, 200);
    const rounds = await task('rounds-limited');
    for (let call = 0; call < 12; call += 1) assert.equal((await model(rounds)).status, 200);
    assert.equal((await model(rounds)).status, 402);
    const final = await snapshot();
    assert.equal(final.tasks.find((entry) => entry.id === 'rounds-limited')?.limitReason, 'calls');
    assert.equal(final.tasks.find((entry) => entry.id === 'cost-limited')?.budgetMicros, 100_000);
    assert.equal(final.balanceMicros, 2_000_000 - final.totals.costMicros - final.totals.heldMicros);
  } finally {
    const closed = once(gateway, 'close');
    gateway.kill();
    await closed;
    provider.closeAllConnections();
    await new Promise<void>((resolve) => provider.close(() => resolve()));
    rmSync(directory, { recursive: true, force: true });
  }
}, 15_000);
