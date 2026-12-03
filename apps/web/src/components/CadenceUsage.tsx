import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import type { CadenceUsageSnapshot } from '@open-design/contracts';
import { useI18n } from '../i18n';
import { Icon } from './Icon';
import styles from './CadenceUsage.module.css';
import { CadenceCustomerAccount } from './CadenceCustomerAccount';

const en = {
  account: 'Cadence account', active: 'Preview account', inactive: 'Account not connected',
  signIn: 'Sign in or create an account',
  title: 'Usage & balance', detail: 'View usage details', remaining: 'Available balance',
  budget: 'Budget per new task', save: 'Save budget', saving: 'Saving…', saved: 'Budget saved',
  budgetNote: 'Cadence stops before the next model request would exceed the task budget.',
  loading: 'Loading usage…', error: 'Could not load Cadence usage.', retry: 'Try again',
  total: 'Total tokens', cost: 'Estimated model cost',
  hit: 'Cached input', miss: 'Uncached input', out: 'Output',
  activity: 'Token activity', daily: 'Daily', weekly: 'Weekly', cumulative: 'Cumulative',
  history: 'Task history', all: 'All projects', current: 'Current project',
  project: 'Project', unnamed: 'Design task', empty: 'New tasks will appear here.',
  searchTasks: 'Search projects in task history', clearSearch: 'Clear search',
  noMatches: 'No tasks match this search.', noProjectTasks: 'No tasks for this project yet.',
  costLimit: 'Budget reached', callLimit: 'Run limit reached',
  held: 'Pending cost',
  priceNote: 'Model charges use provider-reported token usage and published rates. Pending requests temporarily reduce the available balance.',
  invalid: 'Enter an amount within the allowed range.', close: 'Close', saveError: 'Budget could not be saved.',
};

const zh: typeof en = {
  account: 'Cadence 账户', active: '预览账户', inactive: '账户未连接',
  signIn: '登录或注册',
  title: '用量与余额', detail: '查看用量详情', remaining: '可用余额',
  budget: '新任务单次预算', save: '保存预算', saving: '正在保存…', saved: '预算已保存',
  budgetNote: '如果下一轮模型请求预计超出任务预算，Cadence 会停止任务。',
  loading: '正在读取用量…', error: '暂时无法读取 Cadence 用量。', retry: '重试',
  total: '累计 token', cost: '预估模型成本',
  hit: '缓存命中', miss: '缓存未命中', out: '输出',
  activity: 'Token 活动', daily: '每天', weekly: '每周', cumulative: '累计',
  history: '任务明细', all: '全部项目', current: '当前项目',
  project: '项目', unnamed: '设计任务', empty: '新任务的用量会显示在这里。',
  searchTasks: '在任务明细中搜索项目', clearSearch: '清除搜索',
  noMatches: '没有匹配的任务。', noProjectTasks: '该项目暂无用量记录。',
  costLimit: '已达费用预算', callLimit: '已达运行上限',
  held: '待确认费用',
  priceNote: '模型费用根据供应商回传的 token 和公开费率计算。待结算的费用会暂时占用可用余额。',
  invalid: '请输入允许范围内的金额。', close: '关闭', saveError: '保存预算失败。',
};

type Range = 'daily' | 'weekly' | 'cumulative';
const dayMs = 86_400_000;
const yuan = (micros: number) => '¥' + (micros / 1_000_000).toFixed(micros > 0 && micros < 100_000 ? 4 : 2);
const walletAmount = (micros: number) => micros > 0 && micros < 10_000
  ? '< ¥0.01'
  : '¥' + (micros / 1_000_000).toFixed(2);
const totalTokens = (u: CadenceUsageSnapshot['totals']) => u.inputHit + u.inputMiss + u.output;

function activityBars(usage: CadenceUsageSnapshot, range: Range) {
  const counts = new Map(usage.activity.map(({ date, tokens }) => [date, tokens]));
  const day = Math.floor((Date.now() + 8 * 60 * 60 * 1000) / dayMs);
  const monday = day - ((day + 3) % 7);
  const days = range === 'weekly' ? 7 : 1;
  const count = range === 'weekly' ? 12 : 14;
  const start = (range === 'weekly' ? monday : day) - (count - 1) * days;
  const dateAt = (d: number) => new Date(d * dayMs).toISOString().slice(0, 10);
  let cumulative = totalTokens(usage.totals) - usage.activity
    .filter(({ date }) => date >= dateAt(start))
    .reduce((sum, { tokens }) => sum + tokens, 0);
  return Array.from({ length: count }, (_, index) => {
    const offset = start + index * days;
    let tokens = 0;
    for (let i = 0; i < days; i += 1) tokens += counts.get(dateAt(offset + i)) ?? 0;
    cumulative += tokens;
    return { date: dateAt(offset), tokens: range === 'cumulative' ? cumulative : tokens };
  });
}

export function CadenceUsage({ variant = 'account', projectId }: {
  variant?: 'account' | 'composer';
  projectId?: string;
}) {
  const { locale } = useI18n();
  const t = locale.startsWith('zh') ? zh : en;
  const number = new Intl.NumberFormat(locale);
  const time = new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  const [menu, setMenu] = useState<{ left: number; bottom: number } | null>(null);
  const [details, setDetails] = useState(false);
  const [status, setStatus] = useState<'loading' | 'active' | 'inactive' | 'error'>('loading');
  const [usage, setUsage] = useState<CadenceUsageSnapshot | null>(null);
  const [range, setRange] = useState<Range>('daily');
  const [projectOnly, setProjectOnly] = useState(Boolean(projectId));
  const [budgetDraft, setBudgetDraft] = useState<string | null>(null);
  const [saveMessage, setSaveMessage] = useState<'saved' | 'invalid' | 'saveError' | null>(null);
  const [taskSearch, setTaskSearch] = useState('');
  const [saving, setSaving] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const busySaving = useRef(false);
  const budgetRevision = useRef(0);
  const trigger = useRef<HTMLButtonElement>(null);
  const popover = useRef<HTMLDivElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const taskSearchInput = useRef<HTMLInputElement>(null);
  const label = useId();
  const visible = menu !== null || details;

  useEffect(() => {
    const controller = new AbortController();
    let timer: number | undefined;
    async function load() {
      const revision = budgetRevision.current;
      const current = () => !controller.signal.aborted && !busySaving.current && budgetRevision.current === revision;
      try {
        if (busySaving.current) return;
        const response = await fetch('/api/cadence/usage', {
          cache: 'no-store',
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]),
        });
        if (!current()) return;
        if (response.status === 401) {
          setStatus('inactive');
          setUsage(null);
        } else {
          if (!response.ok) throw new Error('Cadence usage request failed');
          const next = await response.json() as CadenceUsageSnapshot;
          if (current()) {
            setStatus('active');
            setUsage(next);
          }
        }
      } catch {
        if (current()) setStatus('error');
      } finally {
        if (!controller.signal.aborted && visible) timer = window.setTimeout(load, 3000);
      }
    }
    void load();
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [visible, refresh]);

  useEffect(() => {
    if (!menu) return;
    function outside(event: MouseEvent) {
      const target = event.target as Node;
      if (!trigger.current?.contains(target) && !popover.current?.contains(target)) setMenu(null);
    }
    function key(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setMenu(null);
        trigger.current?.focus();
      }
    }
    function resize() { setMenu(null); }
    document.addEventListener('mousedown', outside);
    document.addEventListener('keydown', key);
    window.addEventListener('resize', resize);
    return () => {
      document.removeEventListener('mousedown', outside);
      document.removeEventListener('keydown', key);
      window.removeEventListener('resize', resize);
    };
  }, [menu]);

  useEffect(() => {
    if (details && dialog.current && !dialog.current.open) dialog.current.showModal();
  }, [details]);

  function openDetails() {
    setBudgetDraft(null);
    setSaveMessage(null);
    setTaskSearch('');
    setMenu(null);
    setDetails(true);
  }

  function closeDetails() {
    setDetails(false);
    trigger.current?.focus();
  }

  async function saveBudget(event: FormEvent) {
    event.preventDefault();
    if (!usage || busySaving.current) return;
    const value = budgetDraft?.trim() ? Math.round(Number(budgetDraft) * 1_000_000) : NaN;
    if (!Number.isSafeInteger(value) || value < usage.minBudgetMicros || value > usage.maxBudgetMicros) {
      setSaveMessage('invalid');
      return;
    }
    if (value === usage.budgetMicros) return;
    busySaving.current = true;
    budgetRevision.current += 1;
    setSaving(true);
    setSaveMessage(null);
    try {
      const response = await fetch('/api/cadence/usage', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ budgetMicros: value }),
        signal: AbortSignal.timeout(8000),
      });
      if (!response.ok) throw new Error('Cadence budget could not be saved');
      const updated = await response.json() as CadenceUsageSnapshot;
      setUsage(updated);
      setBudgetDraft(null);
      setSaveMessage('saved');
    } catch {
      setSaveMessage('saveError');
    } finally {
      busySaving.current = false;
      setSaving(false);
    }
  }

  function toggle() {
    if (variant === 'composer' || status === 'inactive') return openDetails();
    if (menu) return setMenu(null);
    const rect = trigger.current?.getBoundingClientRect();
    if (rect) setMenu({ left: Math.max(12, Math.min(rect.left, innerWidth - 288)), bottom: innerHeight - rect.top + 9 });
  }

  const query = taskSearch.trim().toLocaleLowerCase(locale);
  const matchingTasks = usage?.tasks.filter((task) =>
    (!projectOnly || task.projectId === projectId) &&
    (!query || (task.projectName || t.unnamed).toLocaleLowerCase(locale).includes(query)),
  );
  const budgetChanged = Boolean(budgetDraft?.trim()) && Math.round(Number(budgetDraft) * 1_000_000) !== usage?.budgetMicros;
  const bars = usage ? activityBars(usage, range) : [];
  const maxBar = Math.max(1, ...bars.map((bar) => bar.tokens));
  const state = status === 'inactive' ? t.inactive : status === 'error' ? t.error : t.loading;
  const retail = usage?.billing === 'retail';
  const costLabel = retail ? (locale.startsWith('zh') ? '已计费金额' : 'Billed amount') : t.cost;
  const avatar = <span className={styles.avatar} aria-hidden><img src="/app-icon.png" alt="" width="26" height="26" /></span>;

  return (
    <>
      <button
        ref={trigger}
        type="button"
        onClick={toggle}
        className={variant === 'composer' ? styles.composer : styles.account}
        aria-label={variant === 'composer' ? t.title : t.account}
        aria-expanded={visible}
        aria-haspopup="dialog"
        data-testid={variant === 'composer' ? 'cadence-usage-composer' : 'cadence-account-trigger'}
      >
        {variant === 'account' ? (
          <>{avatar}<span className={styles.accountCopy}><strong>{t.account}</strong>
            <small>{usage ? `${t.remaining} ${walletAmount(usage.balanceMicros)}` : status === 'inactive' ? t.signIn : state}</small>
          </span><Icon name="chevron-up" size={14} /></>
        ) : <><Icon name="bar-chart-box" size={14} /><span>{t.title}</span></>}
      </button>
      {menu ? createPortal(
        <div ref={popover} className={styles.popover} style={menu} role="dialog" aria-label={t.account}>
          <header>{avatar}<div><strong>{t.account}</strong><small>{usage ? (retail ? t.account : t.active) : state}</small></div></header>
          {usage ? <dl>
            <div><dt>{t.remaining}</dt><dd>{walletAmount(usage.balanceMicros)}</dd></div>
            <div><dt>{t.budget}</dt><dd>{yuan(usage.budgetMicros)}</dd></div>
          </dl> : null}
          <button className={styles.menuAction} type="button" onClick={openDetails}>
            {t.detail}<Icon name="chevron-right" size={15} />
          </button>
        </div>, document.body,
      ) : null}
      {details ? createPortal(
        <dialog ref={dialog} className={styles.dialog} aria-labelledby={label} onClose={closeDetails}>
          <header className={styles.header}>
            <h2 id={label}>{status === 'inactive' ? t.signIn : t.title}</h2>
            <button type="button" className={styles.iconButton} aria-label={t.close} onClick={() => dialog.current?.close()}>
              <Icon name="close" size={20} />
            </button>
          </header>
          {status === 'error' || status === 'loading' ? (
            <div className={styles.notice} role="status">
              {state}
              {status === 'error' ? <button type="button" onClick={() => setRefresh((value) => value + 1)}>{t.retry}</button> : null}
            </div>
          ) : null}
          <div className={styles.scroll}>
            <CadenceCustomerAccount zh={locale.startsWith('zh')} onChanged={() => setRefresh((value) => value + 1)} />
            {usage ? <>
              <dl className={styles.overview}>
                <div><dt>{t.remaining}</dt><dd>{walletAmount(usage.balanceMicros)}</dd></div>
                <div><dt>{costLabel}</dt><dd>{yuan(usage.totals.costMicros)}</dd></div>
                <div><dt>{t.total}</dt><dd>{number.format(totalTokens(usage.totals))}</dd></div>
              </dl>
              <form className={styles.budget} onSubmit={saveBudget} aria-busy={saving}>
                <div><label htmlFor={label + '-budget'}>{t.budget}</label><p>{t.budgetNote}</p></div>
                <div className={styles.budgetAction}>
                  <label className={styles.amount}>¥ <input
                    id={label + '-budget'}
                    type="number"
                    min={usage.minBudgetMicros / 1_000_000}
                    max={usage.maxBudgetMicros / 1_000_000}
                    step="0.01"
                    value={budgetDraft ?? (usage.budgetMicros / 1_000_000).toFixed(2)}
                    onChange={(event) => { setBudgetDraft(event.target.value); setSaveMessage(null); }}
                    disabled={saving || status !== 'active'}
                  /></label>
                  <button className={styles.primary} type="submit" disabled={saving || !budgetChanged || status !== 'active'}>
                    {saving ? t.saving : t.save}
                  </button>
                </div>
                {saveMessage ? <p className={styles.saveStatus} data-tone={saveMessage === 'saved' ? 'success' : 'error'} role="status">
                  <Icon name={saveMessage === 'saved' ? 'check' : 'info'} size={14} />{t[saveMessage]}
                </p> : null}
              </form>
              <section className={styles.activity} aria-label={t.activity}>
                <div className={styles.sectionHead}><h3>{t.activity}</h3>
                  <div className={styles.segment}>
                    {(['daily', 'weekly', 'cumulative'] as const).map((value) => (
                      <button key={value} type="button" aria-pressed={range === value} onClick={() => setRange(value)}>{t[value]}</button>
                    ))}
                  </div>
                </div>
                <div className={styles.chart} role="img" aria-label={`${t.activity} · ${t[range]}`}>
                  {bars.map(({ date, tokens }, index) => (
                    <div key={index} className={styles.bar} title={`${date} · ${number.format(tokens)} token`}>
                      <span data-empty={tokens === 0} style={{ height: `${Math.max(4, 100 * tokens / maxBar)}%` }} />
                    </div>
                  ))}
                </div>
                <div className={styles.axis}><span>{bars[0]?.date.slice(5)}</span><span>{bars.at(-1)?.date.slice(5)}</span></div>
              </section>
              <section className={styles.history}>
                <div className={styles.sectionHead}><h3>{t.history}</h3>
                  {projectId ? (
                    <div className={styles.segment}>
                      <button type="button" aria-pressed={projectOnly} onClick={() => setProjectOnly(true)}>{t.current}</button>
                      <button type="button" aria-pressed={!projectOnly} onClick={() => setProjectOnly(false)}>{t.all}</button>
                    </div>
                  ) : null}
                </div>
                {usage.tasks.length > 0 ? <div className={styles.taskSearch}>
                  <Icon name="search" size={16} />
                  <input ref={taskSearchInput} type="search" aria-label={t.searchTasks} placeholder={t.searchTasks} value={taskSearch}
                    onChange={(event) => setTaskSearch(event.target.value)} />
                  {taskSearch ? <button type="button" className={styles.iconButton} aria-label={t.clearSearch} onClick={() => {
                    setTaskSearch('');
                    taskSearchInput.current?.focus();
                  }}>
                    <Icon name="close" size={15} />
                  </button> : null}
                </div> : null}
                {matchingTasks?.length ? (
                  <div className={styles.tableWrap}>
                    <table>
                      <thead><tr><th>{t.project}</th><th>{t.hit}</th><th>{t.miss}</th><th>{t.out}</th><th>{costLabel}</th></tr></thead>
                      <tbody>{matchingTasks.map((task) => (
                        <tr key={task.id}>
                          <td><strong>{task.projectName || t.unnamed}</strong><small>{time.format(new Date(task.startedAt))}</small>
                            {task.limitReason ? <span className={styles.limit}>{task.limitReason === 'cost' ? t.costLimit : t.callLimit}</span> : null}
                          </td>
                          <td>{number.format(task.inputHit)}</td>
                          <td>{number.format(task.inputMiss)}</td>
                          <td>{number.format(task.output)}</td>
                          <td><strong title={`¥${(task.costMicros / 1_000_000).toFixed(6)}`}>{yuan(task.costMicros)}</strong>
                            <small>/ {yuan(task.budgetMicros)}</small>
                            {task.unreported ? <small>{t.held} · {yuan(task.heldMicros)}</small> : null}
                          </td>
                        </tr>
                      ))}</tbody>
                    </table>
                  </div>
                ) : <p className={styles.empty} role="status">{query ? t.noMatches : projectOnly ? t.noProjectTasks : t.empty}</p>}
                {!retail ? <p className={styles.caption}>{t.priceNote}</p> : null}
              </section>
            </> : null}
          </div>
        </dialog>, document.body,
      ) : null}
    </>
  );
}
