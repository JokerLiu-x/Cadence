import { createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { createRequire } from 'node:module';
import { CustomerActionError } from './cadence-customers.ts';
import type { Ledger } from './cadence-gateway.ts';

const minute = 60_000;
const day = 24 * 60 * minute;
export const emailCodeMinutes = 10;
const directMailHosts = new Set([
  'smtpdm.aliyun.com',
  'smtpdm-ap-southeast-1.aliyuncs.com',
  'smtpdm-us-east-1.aliyuncs.com',
  'smtpdm-eu-central-1.aliyuncs.com',
]);

type Deliver = (email: string, code: string) => Promise<void>;

export function directMail(env: NodeJS.ProcessEnv): Deliver {
  const host = env.CADENCE_SMTP_HOST?.trim() ?? '';
  const address = env.CADENCE_SMTP_FROM?.trim() ?? '';
  const pass = env.CADENCE_SMTP_PASSWORD;
  if (!directMailHosts.has(host) || !/^[\w.+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(address) || !pass) {
    throw new Error('Set CADENCE_SMTP_HOST, CADENCE_SMTP_FROM and CADENCE_SMTP_PASSWORD for Aliyun DirectMail.');
  }
  const { createTransport } = createRequire(import.meta.url)('nodemailer') as {
    createTransport(options: {
      host: string; port: number; secure: boolean; auth: { user: string; pass: string };
    }): {
      sendMail(message: {
        from: { name: string; address: string }; to: string; subject: string; text: string; signal: AbortSignal;
      }): Promise<{ accepted: string[] }>;
    };
  };
  const transport = createTransport({ host, port: 465, secure: true, auth: { user: address, pass } });
  return async (email, code) => {
    const result = await transport.sendMail({
      from: { name: 'Cadence', address },
      to: email,
      subject: 'Cadence 邮箱验证码',
      text: `你的 Cadence 验证码是 ${code}，${emailCodeMinutes} 分钟内有效，仅可使用一次。请勿向他人透露验证码。\n如果这次登录不是你发起的，可以忽略这封邮件。`,
      signal: AbortSignal.timeout(10_000),
    });
    if (!result.accepted.length) throw new Error('DirectMail did not accept the message.');
  };
}

function qqEmail(value: unknown): string {
  const email = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (!/^[1-9]\d{4,11}@qq\.com$/.test(email)) {
    throw new CustomerActionError(400, '请输入数字 QQ 号对应的 qq.com 邮箱。');
  }
  return email;
}

export function createEmailCodes(
  db: Ledger, transaction: <T>(fn: () => T) => T, secret: string, deliver: Deliver,
) {
  if (!/^[A-Za-z0-9_-]{43}$/.test(secret)) throw new Error('Set a separate, random CADENCE_EMAIL_CODE_SECRET.');
  db.exec(`
    CREATE TABLE IF NOT EXISTS cadence_email_codes (
      id TEXT PRIMARY KEY, recipient TEXT NOT NULL, code_digest TEXT NOT NULL, sent_at INTEGER NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 5, ready INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS cadence_email_codes_time ON cadence_email_codes(sent_at);
    CREATE INDEX IF NOT EXISTS cadence_email_codes_recipient ON cadence_email_codes(recipient, sent_at DESC);
  `);
  const expire = db.prepare('DELETE FROM cadence_email_codes WHERE sent_at <= ?');
  const total = db.prepare('SELECT COUNT(*) AS count FROM cadence_email_codes');
  const recipientTotal = db.prepare('SELECT COUNT(*) AS count, MAX(sent_at) AS last FROM cadence_email_codes WHERE recipient = ?');
  const insert = db.prepare('INSERT INTO cadence_email_codes (id, recipient, code_digest, sent_at) VALUES (?, ?, ?, ?)');
  const enable = db.prepare('UPDATE cadence_email_codes SET ready = 1 WHERE id = ?');
  const reset = db.prepare('UPDATE cadence_email_codes SET ready = 0, code_digest = \'\' WHERE id = ?');
  const latest = db.prepare('SELECT id, code_digest, sent_at, attempts, ready FROM cadence_email_codes WHERE recipient = ? ORDER BY sent_at DESC LIMIT 1');
  const attempt = db.prepare('UPDATE cadence_email_codes SET attempts = attempts - 1 WHERE id = ?');
  const hmac = (value: string) => createHmac('sha256', secret).update(value).digest('hex');
  let sending = 0;

  async function send(input: Record<string, unknown>) {
    const email = qqEmail(input.email);
    const recipient = hmac('email:' + email);
    const id = randomBytes(24).toString('base64url');
    const code = String(randomInt(1_000_000)).padStart(6, '0');
    const now = Date.now();
    transaction(() => {
      expire.run(now - day);
      const prior = recipientTotal.get(recipient);
      if (sending >= 4 || Number(total.get()?.count) >= 100 || Number(prior?.count) >= 5
        || (typeof prior?.last === 'number' && prior.last > now - minute)) {
        throw new CustomerActionError(429, '发送过于频繁，请稍后再试。');
      }
      insert.run(id, recipient, hmac(`code:${id}:${code}`), now);
    });
    sending += 1;
    try {
      await deliver(email, code);
      enable.run(id);
      return { challenge: id, resendAfterSeconds: 60 };
    } catch {
      reset.run(id);
      throw new CustomerActionError(503, '暂时无法发送验证码，请稍后再试。');
    } finally {
      sending -= 1;
    }
  }

  function verify<T>(input: Record<string, unknown>, signIn: (email: string) => T): T {
    const email = qqEmail(input.email);
    const { challenge, emailCode } = input;
    if (typeof challenge !== 'string' || !/^[A-Za-z0-9_-]{32}$/.test(challenge)
      || typeof emailCode !== 'string' || !/^\d{6}$/.test(emailCode)) {
      throw new CustomerActionError(400, '请输入收到的 6 位验证码。');
    }
    const result = transaction(() => {
      const record = latest.get(hmac('email:' + email));
      if (record?.id !== challenge || record.ready !== 1 || Number(record.attempts) < 1
        || Number(record.sent_at) + emailCodeMinutes * minute <= Date.now()) return undefined;
      if (!timingSafeEqual(Buffer.from(String(record.code_digest), 'hex'), Buffer.from(hmac(`code:${challenge}:${emailCode}`), 'hex'))) {
        attempt.run(challenge);
        return undefined;
      }
      reset.run(challenge);
      return signIn(email);
    });
    if (result === undefined) throw new CustomerActionError(401, '验证码无效或已过期，请重新获取。');
    return result;
  }

  return { send, verify };
}
