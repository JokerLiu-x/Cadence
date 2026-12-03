import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { Icon } from './Icon';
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
    email: 'QQ 邮箱', emailCode: '6 位验证码', sendCode: '发送验证码', resendCode: '重新发送',
    codeSent: '验证码已发送，请查看 QQ 邮箱。', emailSignIn: '验证并登录',
    emailHint: '使用 QQ 邮箱接收验证码，首次验证会自动创建账户。', legacySignIn: '使用旧账号密码登录', switchToEmail: '返回 QQ 邮箱登录',
    welcome: '登录 Cadence', createAccount: '创建 Cadence 账户', verifyTitle: '输入邮箱验证码', oldTitle: '登录已有账户',
    oldHint: '输入你原来使用的用户名和密码。', createHint: '设置用户名和密码以创建账户。',
    verifyHint: '请输入发送至此邮箱的 6 位验证码。', changeEmail: '更换邮箱', sending: '正在处理…', retry: '重试',
  } : {
    title: 'My account', login: 'Sign in', register: 'Register', username: 'Username', password: 'Password', logout: 'Sign out',
    accountFailure: 'Account service is unavailable.', available: 'Recharge balance', pending: 'Pending', credited: 'Credited',
    checkout: 'Open the shop', checkoutHint: 'Purchase a Cadence voucher and enter the delivered code here.',
    redeem: 'Redeem', code: 'Recharge code', unchanged: 'This code was already credited to this account.', success: 'Code redeemed. Balance updated.',
    localTest: 'Local test · Uses test funds', priceOff: 'Paid generation is unavailable.', orders: 'Recent recharges',
    email: 'QQ email', emailCode: '6-digit verification code', sendCode: 'Send code', resendCode: 'Resend code',
    codeSent: 'Code sent. Check your QQ inbox.', emailSignIn: 'Verify and sign in',
    emailHint: 'Use QQ email to receive a code. We create your account the first time you verify.', legacySignIn: 'Use my existing password', switchToEmail: 'Back to QQ email',
    welcome: 'Sign in to Cadence', createAccount: 'Create a Cadence account', verifyTitle: 'Check your inbox', oldTitle: 'Sign in with a password',
    oldHint: 'Enter the username and password you already use.', createHint: 'Choose a username and password for your account.',
    verifyHint: 'Enter the six-digit code sent to this email.', changeEmail: 'Change email', sending: 'Working…', retry: 'Try again',
  };
  const [profile, setProfile] = useState<Profile | null>(null);
  const [enabled, setEnabled] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const [refreshAttempt, setRefreshAttempt] = useState(0);
  const [register, setRegister] = useState(false);
  const [emailMode, setEmailMode] = useState(false);
  const [legacy, setLegacy] = useState(false);
  const [email, setEmail] = useState('');
  const [emailCode, setEmailCode] = useState('');
  const [challenge, setChallenge] = useState('');
  const [resendAt, setResendAt] = useState(0);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [code, setCode] = useState('');
  const actionVersion = useRef(0);
  const actionPending = useRef(false);
  const titleId = useId();
  const codeInput = useRef<HTMLInputElement>(null);
  const formatter = new Intl.NumberFormat(zh ? 'zh-CN' : 'en', { style: 'currency', currency: 'CNY' });

  useEffect(() => {
    const controller = new AbortController();
    async function refresh() {
      if (actionPending.current) return;
      const version = actionVersion.current;
      try {
        const response = await fetch(accountPath, { cache: 'no-store', signal: controller.signal });
        if (!response.ok) throw new Error();
        const data = await response.json() as { enabled: boolean; profile?: Profile | null; authMode?: 'email' | 'password' };
        if (!controller.signal.aborted && version === actionVersion.current) {
          setEnabled(data.enabled);
          setUnavailable(false);
          setProfile(data.profile ?? null);
          setEmailMode(data.authMode === 'email');
        }
      } catch {
        if (!controller.signal.aborted && version === actionVersion.current) setUnavailable(true);
      }
    }
    void refresh();
    const interval = window.setInterval(refresh, 5_000);
    return () => { controller.abort(); window.clearInterval(interval); };
  }, [refreshAttempt]);

  useEffect(() => {
    if (challenge && !legacy) codeInput.current?.focus();
  }, [challenge, legacy]);

  useEffect(() => {
    if (!resendAt) return;
    const interval = window.setInterval(() => {
      const seconds = Math.max(0, Math.ceil((resendAt - Date.now()) / 1_000));
      setSecondsLeft(seconds);
      if (!seconds) setResendAt(0);
    }, 1_000);
    return () => window.clearInterval(interval);
  }, [resendAt]);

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
        signal: AbortSignal.timeout(15_000),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok || !data) {
        setError(data?.error?.message || label.accountFailure);
        return;
      }
      if (body.action === 'send-email-code') {
        if (typeof data.challenge !== 'string' || typeof data.resendAfterSeconds !== 'number') throw new Error(label.accountFailure);
        setChallenge(data.challenge);
        setEmailCode('');
        setSecondsLeft(data.resendAfterSeconds);
        setResendAt(Date.now() + data.resendAfterSeconds * 1_000);
        setMessage(label.codeSent);
        return;
      }
      if (body.action === 'verify-email') {
        setChallenge('');
        setEmailCode('');
      }
      setProfile(body.action === 'logout' ? null : data.profile as Profile);
      if (body.action === 'logout' || body.action === 'redeem') setCode('');
      if (body.action === 'redeem') setMessage(data.credited ? label.success : label.unchanged);
      onChanged();
    } catch {
      setError(label.accountFailure);
    } finally { actionPending.current = false; setBusy(false); }
  }

  function submitAuth(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    void act({ action: register && !emailMode ? 'register' : 'login', username: fields.get('username'), password: fields.get('password') });
  }

  function submitEmail(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void act(challenge ? { action: 'verify-email', email, challenge, emailCode } : { action: 'send-email-code', email });
  }

  function switchAuthMode() {
    setLegacy((value) => !value);
    setRegister(false);
    setError('');
    setMessage('');
  }

  function submitVoucher(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void act({ action: 'redeem', code });
  }

  if (!enabled && unavailable) return (
    <div className={styles.accountFeedback} role="status">
      {label.accountFailure} <button className={styles.authLink} type="button" onClick={() => setRefreshAttempt((value) => value + 1)}>{label.retry}</button>
    </div>
  );
  if (!enabled) return null;

  if (!profile) {
    const emailFlow = emailMode && !legacy;
    const heading = emailFlow ? (challenge ? label.verifyTitle : label.welcome)
      : register ? label.createAccount : emailMode ? label.oldTitle : label.welcome;
    const description = emailFlow ? (challenge ? label.verifyHint : label.emailHint)
      : register ? label.createHint : label.oldHint;
    return (
      <section className={styles.auth} aria-labelledby={titleId}>
        <div className={styles.authArt} aria-hidden="true">
          <div className={styles.authArtBrand}><img src="/app-icon.png" alt="" width="44" height="44" />Cadence</div>
        </div>
        <div className={styles.authBody}>
          <div className={styles.authIntro}>
            <span className={styles.authGlyph} aria-hidden="true"><Icon name={emailFlow ? 'mail' : 'lock'} size={19} /></span>
            <h3 id={titleId}>{heading}</h3>
            <p>{description}</p>
          </div>
          {emailFlow ? (
            <form className={styles.authForm} onSubmit={submitEmail} aria-busy={busy}>
              {challenge ? <div className={styles.authEmailSummary}>
                <span>{email}</span>
                <button className={styles.authLink} type="button" disabled={busy} onClick={() => {
                  setChallenge(''); setEmailCode(''); setMessage(''); setError('');
                }}>{label.changeEmail}</button>
              </div> : <label>{label.email}<input name="email" type="email" value={email} disabled={busy}
                placeholder="123456789@qq.com" required maxLength={19} pattern="[1-9][0-9]{4,11}@[qQ][qQ]\.[cC][oO][mM]"
                autoComplete="email" spellCheck={false} onChange={(event) => {
                  setEmail(event.target.value); setError('');
                }} /></label>}
              {challenge ? <label>{label.emailCode}<input ref={codeInput} className={styles.authCode} name="emailCode"
                value={emailCode} placeholder="000000" disabled={busy} onChange={(event) => setEmailCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
                required inputMode="numeric" pattern="[0-9]{6}" maxLength={6} autoComplete="one-time-code" /></label> : null}
              {error ? <p className={styles.accountFeedback} role="alert">{error}</p> : null}
              {message ? <p className={styles.authStatus} role="status">{message}</p> : null}
              <button className={styles.authPrimary} type="submit" disabled={busy || (!challenge && secondsLeft > 0)}>
                {busy ? label.sending : challenge ? label.emailSignIn : secondsLeft ? `${label.sendCode} (${secondsLeft}s)` : label.sendCode}
                <Icon name="arrow-right" size={17} />
              </button>
              {challenge ? <button className={styles.authLink} type="button" disabled={busy || secondsLeft > 0}
                onClick={() => void act({ action: 'send-email-code', email })}>
                {secondsLeft ? `${label.resendCode} (${secondsLeft}s)` : label.resendCode}
              </button> : null}
            </form>
          ) : (
            <form className={styles.authForm} onSubmit={submitAuth} aria-busy={busy}>
              {!emailMode ? <div className={`${styles.segment} ${styles.authSwitch}`}>
                <button type="button" aria-pressed={!register} disabled={busy} onClick={() => { setRegister(false); setError(''); }}>{label.login}</button>
                <button type="button" aria-pressed={register} disabled={busy} onClick={() => { setRegister(true); setError(''); }}>{label.register}</button>
              </div> : null}
              <label>{label.username}<input name="username" required minLength={3} maxLength={32} autoComplete="username" disabled={busy} /></label>
              <label>{label.password}<input name="password" type="password" required minLength={10} maxLength={128}
                autoComplete={register ? 'new-password' : 'current-password'} disabled={busy} /></label>
              {error ? <p className={styles.accountFeedback} role="alert">{error}</p> : null}
              <button className={styles.authPrimary} type="submit" disabled={busy}>
                {busy ? label.sending : register ? label.register : label.login}<Icon name="arrow-right" size={17} />
              </button>
            </form>
          )}
          {emailMode ? <button className={`${styles.authLink} ${styles.authAlternate}`} type="button" disabled={busy} onClick={switchAuthMode}>
            {emailFlow ? label.legacySignIn : label.switchToEmail}
          </button> : null}
        </div>
      </section>
    );
  }
  return (
    <section className={styles.customer} aria-label={label.title}>
      <div className={styles.sectionHead}>
        <h3>{profile.username}</h3>
        <button className={styles.secondaryButton} type="button" disabled={busy} onClick={() => void act({ action: 'logout' })}>{label.logout}</button>
      </div>
      {profile.localTest ? <p className={styles.caption}>{label.localTest}</p> : null}
      <p className={styles.customerBalance}><span>{label.available}</span><strong>{formatter.format(profile.balanceMicros / 1_000_000)}</strong></p>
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
      {error ? <p className={styles.accountFeedback} role="alert">{error}</p> : null}
      {message ? <p role="status">{message}</p> : null}
    </section>
  );
}
