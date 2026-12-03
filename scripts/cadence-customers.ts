import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import type { Ledger } from './cadence-gateway.ts';

const sessionDurationMs = 30 * 24 * 60 * 60 * 1000;
const passwordSaltFallback = Buffer.alloc(16);
const usernamePattern = /^[a-z0-9][a-z0-9._-]{2,31}$/;
const orderPattern = /^[a-f0-9]{32}$/;
const idempotencyPattern = /^[a-zA-Z0-9_-]{16,64}$/;
const receiptPattern = /^[a-zA-Z0-9][a-zA-Z0-9_.:/-]{5,95}$/;
const voucherPattern = /^CAD-[A-Za-z0-9_-]{24}$/;
const topUpAmounts = [100, 1000, 3000, 5000, 10000, 20000];
const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');
const price = (cost: number, rate: number) => Math.ceil(cost * rate / 10_000);

export class CustomerActionError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export function createCustomerLedger(db: Ledger, transaction: <T>(fn: () => T) => T) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS cadence_customers (
      account TEXT PRIMARY KEY REFERENCES accounts(token_hash),
      username TEXT NOT NULL UNIQUE, password_salt TEXT NOT NULL, password_hash TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, last_login_at TEXT
    );
    CREATE TABLE IF NOT EXISTS cadence_customer_sessions (
      token_hash TEXT PRIMARY KEY, account TEXT NOT NULL REFERENCES cadence_customers(account),
      expires_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS cadence_customer_sessions_expiry ON cadence_customer_sessions(expires_at);
    CREATE TABLE IF NOT EXISTS cadence_customer_balances (
      account TEXT PRIMARY KEY REFERENCES cadence_customers(account),
      available_micros INTEGER NOT NULL CHECK(available_micros >= 0)
    );
    CREATE TABLE IF NOT EXISTS cadence_recharge_orders (
      id TEXT PRIMARY KEY, account TEXT NOT NULL REFERENCES cadence_customers(account),
      request_id TEXT NOT NULL, amount_fen INTEGER NOT NULL CHECK(amount_fen > 0),
      state TEXT NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','credited')),
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, credited_at TEXT,
      receipt TEXT UNIQUE, UNIQUE(account, request_id)
    );
    CREATE INDEX IF NOT EXISTS cadence_recharges_by_account ON cadence_recharge_orders(account, created_at DESC);
    CREATE INDEX IF NOT EXISTS cadence_recharges_by_time ON cadence_recharge_orders(created_at DESC);
    CREATE TABLE IF NOT EXISTS cadence_recharge_vouchers (
      code_hash TEXT PRIMARY KEY, amount_fen INTEGER NOT NULL CHECK (amount_fen > 0),
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      order_id TEXT UNIQUE REFERENCES cadence_recharge_orders(id)
    );
    CREATE TABLE IF NOT EXISTS cadence_customer_charges (
      request_id INTEGER PRIMARY KEY REFERENCES request_meter(request_id),
      account TEXT NOT NULL REFERENCES cadence_customers(account), task TEXT NOT NULL,
      rate_bps INTEGER NOT NULL, reserved_micros INTEGER NOT NULL,
      state TEXT NOT NULL DEFAULT 'held' CHECK(state IN ('held','settled','refunded')),
      charged_micros INTEGER
    );
    CREATE INDEX IF NOT EXISTS cadence_customer_charges_task ON cadence_customer_charges(account, task);
  `);

  const newAccount = db.prepare('INSERT INTO accounts(token_hash, balance) VALUES (?, 0)');
  const newCustomer = db.prepare('INSERT INTO cadence_customers(account, username, password_salt, password_hash) VALUES (?, ?, ?, ?)');
  const openBalance = db.prepare('INSERT INTO cadence_customer_balances VALUES (?, 0)');
  const customer = db.prepare('SELECT username FROM cadence_customers WHERE account = ?');
  const credentials = db.prepare('SELECT account, password_salt, password_hash FROM cadence_customers WHERE username = ?');
  const newSession = db.prepare('INSERT INTO cadence_customer_sessions VALUES (?, ?, ?)');
  const findSession = db.prepare('SELECT account FROM cadence_customer_sessions WHERE token_hash = ? AND expires_at > ?');
  const dropSession = db.prepare('DELETE FROM cadence_customer_sessions WHERE token_hash = ?');
  const pruneSessions = db.prepare('DELETE FROM cadence_customer_sessions WHERE expires_at <= ?');
  const loginTime = db.prepare('UPDATE cadence_customers SET last_login_at = CURRENT_TIMESTAMP WHERE account = ?');
  const balance = db.prepare('SELECT available_micros FROM cadence_customer_balances WHERE account = ?');
  const add = db.prepare('UPDATE cadence_customer_balances SET available_micros = available_micros + ? WHERE account = ?');
  const reserve = db.prepare('UPDATE cadence_customer_balances SET available_micros = available_micros - ? WHERE account = ? AND available_micros >= ?');

  const orderColumns = `id, amount_fen AS amountFen, state AS status,
    strftime('%Y-%m-%dT%H:%M:%SZ', created_at) AS createdAt,
    strftime('%Y-%m-%dT%H:%M:%SZ', credited_at) AS creditedAt`;
  const orders = db.prepare(`SELECT ${orderColumns} FROM cadence_recharge_orders WHERE account = ? ORDER BY created_at DESC, rowid DESC LIMIT 30`);
  const orderByRequest = db.prepare(`SELECT ${orderColumns} FROM cadence_recharge_orders WHERE account = ? AND request_id = ?`);
  const pendingCount = db.prepare("SELECT COUNT(*) AS count FROM cadence_recharge_orders WHERE account = ? AND state = 'pending' AND created_at > datetime('now', '-1 day')");
  const newOrder = db.prepare('INSERT INTO cadence_recharge_orders(id, account, request_id, amount_fen) VALUES (?, ?, ?, ?)');
  const operatorOrder = db.prepare('SELECT account, state, amount_fen, receipt FROM cadence_recharge_orders WHERE id = ?');
  const usedReceipt = db.prepare('SELECT id FROM cadence_recharge_orders WHERE receipt = ?');
  const markCredited = db.prepare("UPDATE cadence_recharge_orders SET state = 'credited', credited_at = CURRENT_TIMESTAMP, receipt = ? WHERE id = ? AND state = 'pending'");

  const newVoucher = db.prepare('INSERT INTO cadence_recharge_vouchers(code_hash, amount_fen) VALUES (?, ?)');
  const voucher = db.prepare('SELECT amount_fen, order_id FROM cadence_recharge_vouchers WHERE code_hash = ?');
  const claimVoucher = db.prepare('UPDATE cadence_recharge_vouchers SET order_id = ? WHERE code_hash = ? AND order_id IS NULL');

  const newCharge = db.prepare('INSERT INTO cadence_customer_charges(request_id, account, task, rate_bps, reserved_micros) VALUES (?, ?, ?, ?, ?)');
  const charge = db.prepare("SELECT reserved_micros, rate_bps, account FROM cadence_customer_charges WHERE request_id = ? AND state = 'held'");
  const finishCharge = db.prepare("UPDATE cadence_customer_charges SET state = ?, charged_micros = ? WHERE request_id = ? AND state = 'held'");
  const basicUsage = `COALESCE(SUM(charged_micros), 0) AS costMicros,
    COALESCE(SUM(reserved_micros) FILTER (WHERE state = 'held'), 0) AS heldMicros`;
  const accountUsage = db.prepare(`SELECT ${basicUsage} FROM cadence_customer_charges WHERE account = ?`);
  const taskUsage = db.prepare(`SELECT ${basicUsage} FROM cadence_customer_charges WHERE account = ? AND task = ?`);
  const latestUsage = db.prepare(`SELECT task, ${basicUsage} FROM cadence_customer_charges
    WHERE account = ?1 AND task IN (SELECT id FROM model_tasks WHERE account = ?1 ORDER BY started_at DESC, rowid DESC LIMIT 100)
    GROUP BY task`);

  let activeHashes = 0;
  const attempts = new Map<string, { remaining: number; until: number }>();
  function allowance(username: string) {
    const now = Date.now();
    for (const [name, entry] of attempts) {
      if (entry.until <= now) attempts.delete(name);
    }
    const prior = attempts.get(username);
    if (activeHashes >= 2 || prior?.remaining === 0 || (!prior && attempts.size >= 2000)) {
      throw new CustomerActionError(429, '请稍后再试。');
    }
    if (prior) prior.remaining -= 1;
    else attempts.set(username, { remaining: 5, until: now + 60_000 });
  }

  async function hashPassword(password: string, salt: Buffer) {
    activeHashes += 1;
    try {
      return await new Promise<Buffer>((resolve, reject) => {
        scrypt(password, salt, 32, { N: 32768, r: 8, p: 1, maxmem: 48 * 1024 * 1024 }, (error, hash) => {
          if (error) reject(error);
          else resolve(hash);
        });
      });
    } finally {
      activeHashes -= 1;
    }
  }

  function issueSession(account: string) {
    const token = randomBytes(32).toString('base64url');
    const now = Date.now();
    pruneSessions.run(now);
    newSession.run(sha256(token), account, now + sessionDurationMs);
    loginTime.run(account);
    return { token, account };
  }

  // Called only after email verification, inside the code redemption transaction.
  function signInVerifiedEmail(email: string) {
    const existing = credentials.get(email);
    if (existing) return issueSession(String(existing.account));
    const account = randomBytes(32).toString('hex');
    newAccount.run(account);
    // Email accounts have no usable password. Legacy usernames do not permit '@'.
    newCustomer.run(account, email, '', '');
    openBalance.run(account);
    return issueSession(account);
  }

  async function authenticate(input: Record<string, unknown>, register: boolean) {
    const username = typeof input.username === 'string' ? input.username.trim().toLowerCase() : '';
    const password = input.password;
    if (!usernamePattern.test(username) || typeof password !== 'string' || password.length < 10 || password.length > 128) {
      throw new CustomerActionError(400, '用户名需为 3–32 位英文字母、数字、点或连字符，密码需为 10–128 字符。');
    }
    allowance(username);
    const stored = credentials.get(username);
    const salt = register ? randomBytes(16) : stored ? Buffer.from(String(stored.password_salt), 'hex') : passwordSaltFallback;
    const calculated = await hashPassword(password, salt);
    if (!register && (!stored || !timingSafeEqual(calculated, Buffer.from(String(stored.password_hash), 'hex')))) {
      throw new CustomerActionError(401, '用户名或密码错误。');
    }
    const account = stored && !register ? String(stored.account) : randomBytes(32).toString('hex');
    const result = transaction(() => {
      if (register) {
        if (credentials.get(username)) throw new CustomerActionError(409, '该用户名已被使用。');
        newAccount.run(account);
        newCustomer.run(account, username, salt.toString('hex'), calculated.toString('hex'));
        openBalance.run(account);
      }
      return issueSession(account);
    });
    attempts.delete(username);
    return result;
  }

  function available(account: string): number {
    return Number(balance.get(account)?.available_micros ?? 0);
  }

  function profile(account: string, pricingEnabled: boolean, checkoutUrl: string | null) {
    return {
      account, username: String(customer.get(account)?.username ?? ''),
      balanceMicros: available(account), pricingEnabled, checkoutUrl, orders: orders.all(account),
    };
  }

  function createOrder(account: string, input: Record<string, unknown>) {
    const { amountFen, requestId } = input;
    if (typeof amountFen !== 'number' || !topUpAmounts.includes(amountFen)
      || typeof requestId !== 'string' || !idempotencyPattern.test(requestId)) {
      throw new CustomerActionError(400, '请选择可用的充值金额。');
    }
    return transaction(() => {
      const prior = orderByRequest.get(account, requestId);
      if (prior) {
        if (prior.amountFen !== amountFen) throw new CustomerActionError(409, '此订单请求已用于其他金额。');
        return prior;
      }
      if (Number(pendingCount.get(account)?.count) >= 10) {
        throw new CustomerActionError(429, '今天的待确认订单较多，请稍后再试。');
      }
      newOrder.run(randomBytes(16).toString('hex'), account, requestId, amountFen);
      return orderByRequest.get(account, requestId);
    });
  }

  function confirmRecharge(id: string, amountFen: number, receipt: string) {
    if (!orderPattern.test(id) || !Number.isSafeInteger(amountFen) || amountFen < 1 || !receiptPattern.test(receipt)) {
      throw new CustomerActionError(400, 'Provide a valid order ID, amount in fen and payment reference.');
    }
    return transaction(() => {
      const order = operatorOrder.get(id);
      if (!order) throw new CustomerActionError(404, 'Unknown recharge order.');
      const account = String(order.account);
      if (order.amount_fen !== amountFen) throw new CustomerActionError(409, 'Amount does not match the order.');
      if (order.state === 'credited') {
        if (order.receipt !== receipt) throw new CustomerActionError(409, 'Order already credited with a different reference.');
        return { orderId: id, credited: false, balanceMicros: available(account) };
      }
      if (usedReceipt.get(receipt)) throw new CustomerActionError(409, 'Payment reference already used.');
      if (!markCredited.run(receipt, id).changes || !add.run(amountFen * 10_000, account).changes) {
        throw new Error('Could not credit the customer balance.');
      }
      return { orderId: id, credited: true, balanceMicros: available(account) };
    });
  }

  function mintVouchers(amountFen: number, count: number) {
    if (!Number.isSafeInteger(amountFen) || amountFen < 1 || amountFen > 200_000
      || !Number.isSafeInteger(count) || count < 1 || count > 200) {
      throw new CustomerActionError(400, 'Provide a face amount from 1 to 200000 fen and a quantity from 1 to 200.');
    }
    return transaction(() => Array.from({ length: count }, () => {
      const code = 'CAD-' + randomBytes(18).toString('base64url');
      newVoucher.run(sha256(code), amountFen);
      return code;
    }));
  }

  function redeemVoucher(account: string, input: Record<string, unknown>) {
    const invalid = () => new CustomerActionError(400, '兑换码无效或已被使用。');
    const code = typeof input.code === 'string' ? input.code.trim() : '';
    if (!voucherPattern.test(code)) throw invalid();
    const hash = sha256(code);
    const requestId = 'voucher:' + hash;
    return transaction(() => {
      const card = voucher.get(hash);
      if (!card) throw invalid();
      if (typeof card.order_id === 'string') {
        const prior = orderByRequest.get(account, requestId);
        if (!prior) throw invalid();
        return { order: prior, credited: false };
      }
      const amount = Number(card.amount_fen);
      const id = randomBytes(16).toString('hex');
      newOrder.run(id, account, requestId, amount);
      if (!claimVoucher.run(id, hash).changes
        || !markCredited.run('voucher:' + id, id).changes
        || !add.run(amount * 10_000, account).changes) {
        throw new Error('Could not redeem the recharge voucher.');
      }
      return { order: orderByRequest.get(account, requestId), credited: true };
    });
  }

  function reserveCharge(account: string, amount: number) {
    return Boolean(reserve.run(amount, account, amount).changes);
  }

  // Runs inside the same transaction as supplier settlement.
  function settleCharge(requestId: number | bigint, costMicros: number | null, refunded: boolean) {
    const held = charge.get(requestId);
    if (!held || (!refunded && costMicros === null)) return;
    const reservation = Number(held.reserved_micros);
    const amount = refunded ? 0 : Math.min(reservation, price(costMicros ?? 0, Number(held.rate_bps)));
    if (finishCharge.run(refunded ? 'refunded' : 'settled', amount, requestId).changes) {
      add.run(reservation - amount, String(held.account));
    }
  }

  const totals = db.prepare(`
    SELECT COUNT(*) AS users, COUNT(*) FILTER (WHERE c.created_at >= ?1 AND c.created_at < ?2) AS newUsers,
      COALESCE(SUM(b.available_micros), 0) AS balanceMicros
    FROM cadence_customers c JOIN cadence_customer_balances b USING(account)
    WHERE (?3 = '' OR c.account = ?3)
  `);
  const orderTotals = db.prepare(`
    SELECT COUNT(*) FILTER (WHERE created_at >= ?1 AND created_at < ?2) AS newOrders,
      COUNT(*) FILTER (WHERE state = 'pending' AND created_at >= ?1 AND created_at < ?2) AS pendingOrders,
      COUNT(*) FILTER (WHERE credited_at >= ?1 AND credited_at < ?2) AS creditedOrders,
      COALESCE(SUM(amount_fen) FILTER (WHERE credited_at >= ?1 AND credited_at < ?2), 0) AS creditedFen
    FROM cadence_recharge_orders WHERE (?3 = '' OR account = ?3)
  `);
  const chargeTotals = db.prepare(`
    SELECT COALESCE(SUM(c.charged_micros), 0) AS retailUsageMicros
    FROM cadence_customer_charges c JOIN requests r ON r.id = c.request_id
    WHERE r.created_at >= ?1 AND r.created_at < ?2 AND (?3 = '' OR c.account = ?3)
  `);
  const recentCustomers = db.prepare(`
    SELECT c.account, c.username, strftime('%Y-%m-%dT%H:%M:%SZ',c.created_at) AS createdAt,
      strftime('%Y-%m-%dT%H:%M:%SZ',c.last_login_at) AS lastLoginAt, b.available_micros AS balanceMicros
    FROM cadence_customers c JOIN cadence_customer_balances b USING(account)
    WHERE (? = '' OR c.account = ?) ORDER BY c.created_at DESC, c.rowid DESC LIMIT 50
  `);
  const recentOrders = db.prepare(`
    SELECT o.id, c.account, c.username, o.amount_fen AS amountFen, o.state AS status,
      CASE WHEN v.order_id IS NULL THEN 'operator' ELSE 'shop-code' END AS channel,
      CASE WHEN v.order_id IS NULL THEN o.receipt ELSE NULL END AS reference,
      strftime('%Y-%m-%dT%H:%M:%SZ', o.created_at) AS createdAt,
      strftime('%Y-%m-%dT%H:%M:%SZ', o.credited_at) AS creditedAt
    FROM cadence_recharge_orders o JOIN cadence_customers c USING(account)
    LEFT JOIN cadence_recharge_vouchers v ON v.order_id = o.id
    WHERE o.created_at >= ?1 AND o.created_at < ?2 AND (?3 = '' OR o.account = ?3)
    ORDER BY o.created_at DESC, o.rowid DESC LIMIT 50
  `);

  function report(params: URLSearchParams, now = new Date()) {
    const range = params.get('days') ?? '7';
    const account = params.get('account') ?? '';
    if (!['1', '7', '30', '90'].includes(range) || (account && !/^[a-f0-9]{64}$/.test(account))) return;
    const timezoneOffset = 28_800_000;
    const dayMs = 86_400_000;
    const dayCount = Number(range);
    const nextDay = (Math.floor((now.getTime() + timezoneOffset) / dayMs) + 1) * dayMs - timezoneOffset;
    const start = new Date(nextDay - dayCount * dayMs).toISOString();
    const end = new Date(nextDay).toISOString();
    const sql = (value: string) => value.slice(0, 19).replace('T', ' ');
    const filters = { '?1': sql(start), '?2': sql(end), '?3': account };
    db.exec('BEGIN');
    try {
      return {
        generatedAt: now.toISOString(), period: { days: dayCount, start, end },
        totals: { ...totals.get(filters), ...orderTotals.get(filters), ...chargeTotals.get(filters) },
        customers: recentCustomers.all(account, account), orders: recentOrders.all(filters),
      };
    } finally {
      db.exec('COMMIT');
    }
  }

  return {
    authenticate, signInVerifiedEmail, available, profile, createOrder, confirmRecharge, mintVouchers, redeemVoucher, reserveCharge, settleCharge, report,
    sessionAccount: (tokenHash: string) => findSession.get(tokenHash, Date.now())?.account as string | undefined,
    revoke: (tokenHash: string) => dropSession.run(tokenHash),
    exists: (account: string) => Boolean(customer.get(account)),
    quote: price,
    recordCharge: newCharge,
    taskUsage, accountUsage, latestUsage,
  };
}
