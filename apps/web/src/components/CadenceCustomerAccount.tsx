import { useEffect, useRef, useState, type FormEvent } from 'react';
import styles from './CadenceUsage.module.css';

type Order = { id: string; amountFen: number; status: 'pending' | 'credited'; createdAt: string };
type Profile = { username: string; balanceMicros: number; pricingEnabled: boolean; checkoutUrl: string | null; localTest: boolean; orders: Order[] };

const accountPath = '/api/cadence/customer';

export function CadenceCustomerAccount({ zh, onChanged }: { zh: boolean; onChanged: () => void }) {
  const label = zh ? {
    title: '我的账户', login: '登录', register: '注册', username: '用户名', password: '密码', logout: '退出登录',
    accountFailure: '账户服务暂不可用。', available: '充值余额', pending: '待确认', credited: '已入账',
    checkout: '前往链动小铺', checkoutHint: '购买后，将店铺发放的 Cadence 兑换码填在这里。',
    redeem: '兑换', code: '充值兑换码', unchanged: '该兑换码已充入当前账户。', success: '兑换成功，余额已更新。',
    localTest: '本地联调 · 使用测试余额', priceOff: '付费生成暂未开通。', orders: '最近充值',
  } : {
    title: 'My account', login: 'Sign in', register: 'Register', username: 'Username', password: 'Password', logout: 'Sign out',
    accountFailure: 'Account service is unavailable.', available: 'Recharge balance', pending: 'Pending', credited: 'Credited',
    checkout: 'Open the shop', checkoutHint: 'Purchase a Cadence voucher and enter the delivered code here.',
    redeem: 'Redeem', code: 'Recharge code', unchanged: 'This code was already credited to this account.', success: 'Code redeemed. Balance updated.',
    localTest: 'Local test · Uses test funds', priceOff: 'Paid generation is unavailable.', orders: 'Recent recharges',
  };
  const [profile, setProfile] = useState<Profile | null>(null);
  const [enabled, setEnabled] = useState(false);
  const [register, setRegister] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [code, setCode] = useState('');
  const actionVersion = useRef(0);
  const actionPending = useRef(false);
  const formatter = new Intl.NumberFormat(zh ? 'zh-CN' : 'en', { style: 'currency', currency: 'CNY' });

  useEffect(() => {
    const controller = new AbortController();
    async function refresh() {
      if (actionPending.current) return;
      const version = actionVersion.current;
      try {
        const response = await fetch(accountPath, { cache: 'no-store', signal: controller.signal });
        if (!response.ok) return;
        const data = await response.json() as { enabled: boolean; profile?: Profile | null };
        if (!controller.signal.aborted && version === actionVersion.current) {
          setEnabled(data.enabled);
          setProfile(data.profile ?? null);
        }
      } catch {
        // The usage dialog remains usable when the optional customer service is offline.
      }
    }
    void refresh();
    const interval = window.setInterval(refresh, 5_000);
    return () => { controller.abort(); window.clearInterval(interval); };
  }, []);

  async function act(body: Record<string, unknown>) {
    if (actionPending.current) return;
    actionPending.current = true;
    actionVersion.current += 1;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const response = await fetch(accountPath, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
        signal: AbortSignal.timeout(10_000),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error?.message || label.accountFailure);
      setProfile(body.action === 'logout' ? null : data.profile as Profile);
      if (body.action === 'logout' || body.action === 'redeem') setCode('');
      if (body.action === 'redeem') setMessage(data.credited ? label.success : label.unchanged);
      onChanged();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : label.accountFailure);
    } finally { actionPending.current = false; setBusy(false); }
  }

  function submitAuth(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    const password = fields.get('password');
    form.reset();
    void act({ action: register ? 'register' : 'login', username: fields.get('username'), password });
  }

  function submitVoucher(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void act({ action: 'redeem', code });
  }

  if (!enabled) return null;
  return (
    <section className={styles.customer} aria-label={label.title}>
      <div className={styles.sectionHead}>
        <h3>{profile ? profile.username : label.title}</h3>
        {profile ? <button className={styles.secondaryButton} type="button" disabled={busy} onClick={() => void act({ action: 'logout' })}>{label.logout}</button> : null}
      </div>
      {profile ? (
        <>
          {profile.localTest ? <p className={styles.caption}>{label.localTest}</p> : null}
          <p>{label.available} <strong>{formatter.format(profile.balanceMicros / 1_000_000)}</strong></p>
          {!profile.pricingEnabled ? <p className={styles.caption}>{label.priceOff}</p> : null}
          {profile.checkoutUrl ? (
            <div className={styles.checkout}>
              <a className={styles.primary} href={profile.checkoutUrl} target="_blank" rel="noopener noreferrer">{label.checkout}</a>
              <p className={styles.caption}>{label.checkoutHint}</p>
            </div>
          ) : null}
          <form className={styles.customerRow} onSubmit={submitVoucher}>
            <input value={code} onChange={(event) => setCode(event.target.value)} aria-label={label.code}
              placeholder={label.code} required maxLength={64} autoComplete="off" spellCheck={false} />
            <button className={styles.secondaryButton} type="submit" disabled={busy || !code.trim()}>{label.redeem}</button>
          </form>
          {profile.orders.length ? <div className={styles.customerOrders} aria-label={label.orders}>
            {profile.orders.map((order) => <div key={order.id}>
              <code title={order.id}>{order.id.slice(0, 12)}…</code>
              <span>{formatter.format(order.amountFen / 100)}</span>
              <span>{order.status === 'credited' ? label.credited : label.pending}</span>
            </div>)}
          </div> : null}
        </>
      ) : (
        <form className={styles.customerForm} onSubmit={submitAuth}>
          <div className={styles.segment}>
            <button type="button" aria-pressed={!register} onClick={() => setRegister(false)}>{label.login}</button>
            <button type="button" aria-pressed={register} onClick={() => setRegister(true)}>{label.register}</button>
          </div>
          <label>{label.username}<input name="username" required minLength={3} maxLength={32} autoComplete="username" /></label>
          <label>{label.password}<input name="password" type="password" required minLength={10} maxLength={128} autoComplete={register ? 'new-password' : 'current-password'} /></label>
          <button className={styles.primary} type="submit" disabled={busy}>{register ? label.register : label.login}</button>
        </form>
      )}
      {error ? <p role="alert">{error}</p> : null}
      {message ? <p role="status">{message}</p> : null}
    </section>
  );
}
