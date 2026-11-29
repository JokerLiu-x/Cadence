export const adminPage = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Cadence 运营后台</title>
<style>
:root{color-scheme:light;--bg:#eff3ef;--ink:#172420;--muted:#50655d;--line:#d9e3db;--green:#205a46;--surface:#fff;--soft:#e5f1e9}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.5 system-ui,"Microsoft YaHei",sans-serif}header{background:#122923;color:#f0f7f2;padding:26px 24px}header>div,main{max-width:1280px;margin:auto}header h1{margin:0;font-size:26px}header p{margin:4px 0 0;color:#bccfc2}main{padding:22px 24px 44px}.panel{background:var(--surface);border:1px solid var(--line);border-radius:14px;padding:18px;margin-bottom:16px;min-width:0}h2{font-size:17px;margin:0 0 12px}
form,.nav{display:flex;align-items:end;flex-wrap:wrap;gap:12px}label{display:grid;gap:4px;color:var(--muted)}input,select,button{font:inherit;border:1px solid #a8baad;border-radius:8px;min-height:39px;padding:6px 10px;background:#fff;color:var(--ink)}input{width:min(305px,77vw)}button{cursor:pointer}button.primary{border-color:var(--green);background:var(--green);color:white}button:disabled{opacity:.45;cursor:default}button.link{padding:0;min-height:0;border:0;color:var(--green);text-decoration:underline;text-underline-offset:3px;background:none;font-family:monospace}button:focus-visible,input:focus-visible,select:focus-visible{outline:2px solid #287c61;outline-offset:2px}
.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(166px,1fr));gap:12px;margin:0 0 16px}.card{background:var(--surface);border:1px solid var(--line);border-radius:12px;padding:14px}.card strong{font-size:24px;display:block;letter-spacing:-.02em;margin:2px 0}.card span,.hint,#period,#page{color:var(--muted);font-size:13px}.hint,#period{margin:10px 0 0}#notice{color:#9c4029;margin:0 0 10px}.split{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:16px}.scroll{overflow:auto}table{width:100%;border-collapse:collapse;font-size:13px}th,td{padding:8px 10px;text-align:left;white-space:nowrap;border-bottom:1px solid var(--line)}th{color:var(--muted);font-weight:600}tr:last-child td{border-bottom:0}td[title]{cursor:help}.nav{margin-top:12px;align-items:center}.bars{height:116px;display:flex;gap:3px;align-items:stretch;border-bottom:1px solid var(--line);margin:0 0 7px}.bar{--share:0%;flex:1;min-width:0;background:linear-gradient(to top,#287c61 var(--share),transparent var(--share));border-radius:4px 4px 0 0}.bar:hover{background-color:var(--soft)}[hidden]{display:none!important}@media(max-width:900px){.split{grid-template-columns:1fr}main,header{padding-left:14px;padding-right:14px}}
</style>
<script src="/admin/app.js" defer></script>
</head>
<body>
<header><div><h1>Cadence 运营后台</h1><p>模型用量、任务结果与供应商成本</p></div></header>
<main>
<p id="notice" hidden role="alert"></p>
<section class="panel" id="login">
  <form id="login-form"><label>管理员令牌<input id="token" required type="password" autocomplete="off"></label>
  <button class="primary">查看统计</button></form>
</section>
<div id="dashboard" hidden>
  <section class="panel">
    <form id="filters">
      <label>统计周期<select id="days"><option value="1">今天</option><option value="7" selected>近 7 天</option><option value="30">近 30 天</option><option value="90">近 90 天</option></select></label>
      <label>任务类型<select id="kind"><option value="">所有类型</option></select></label>
      <label>账户 ID<input id="account" placeholder="全部账户" pattern="[a-f0-9]{64}"></label>
      <button class="primary">刷新</button><button type="button" id="reset">清除筛选</button><button type="button" id="logout">退出</button>
    </form>
    <div id="period"></div>
  </section>
  <div class="cards" id="metrics"></div>
  <section class="panel"><h2>每日供应商成本</h2><div class="bars" id="daily" aria-hidden="true"></div><div class="hint" id="trend"></div></section>
  <div class="split">
    <section class="panel"><h2>按任务类型</h2><div class="scroll"><table id="types"></table></div></section>
    <section class="panel"><h2>按账户 · 成本前 25 名</h2><div class="scroll"><table id="accounts"></table></div></section>
  </div>
  <section class="panel"><h2>任务记录</h2><div class="scroll"><table id="tasks"></table></div>
    <div class="nav"><button id="prev">上一页</button><span id="page"></span><button id="next">下一页</button></div>
  </section>
</div>
</main>
</body>
</html>`;

export const adminScript = `
'use strict';
const el = (id) => document.getElementById(id);
const number = new Intl.NumberFormat('zh-CN');
const currency = new Intl.NumberFormat('zh-CN', { style:'currency', currency:'CNY', minimumFractionDigits:2, maximumFractionDigits:6 });
const localDate = new Intl.DateTimeFormat('zh-CN', { timeZone:'Asia/Shanghai', dateStyle:'short', timeStyle:'short' });
const count = (value) => number.format(value || 0);
const money = (value) => currency.format((value || 0) / 1e6);
const seconds = (value) => value == null ? '—' : (value / 1000).toFixed(1) + ' 秒';
const kinds = { deck:'幻灯片', prototype:'原型', document:'文档', template:'模板', brand:'品牌', image:'图像',
  video:'视频', audio:'音频', 'live-artifact':'数据看板', 'web-clone':'网站复现', 'webgl-experience':'WebGL',
  'worker-visualizer':'Worker 可视化', marketing:'营销', hyperframes:'HyperFrames', 'motion-design':'动效', other:'其他', unknown:'未分类' };
const statuses = { succeeded:'成功', failed:'失败', canceled:'取消', unknown:'结果未知', running:'进行中', legacy:'历史记录' };
const kindSelect = el('kind');
for (const [key, label] of Object.entries(kinds)) kindSelect.add(new Option(label, key));
let token = '';
let page = 1;
let request;
function notice(text) {
  el('notice').textContent = text;
  el('notice').hidden = !text;
}
function node(tag, text) {
  const item = document.createElement(tag);
  if (text != null) item.textContent = text;
  return item;
}
function table(id, headings, rows) {
  const target = el(id);
  const header = node('thead');
  const headingsRow = node('tr');
  headings.forEach((value) => headingsRow.append(node('th', value)));
  header.append(headingsRow);
  const body = node('tbody');
  if (!rows.length) {
    const row = node('tr');
    const cell = node('td', '此筛选范围暂无数据');
    cell.colSpan = headings.length;
    row.append(cell);
    body.append(row);
  }
  for (const values of rows) {
    const row = node('tr');
    for (const value of values) {
      const cell = node('td');
      if (value instanceof Node) cell.append(value);
      else cell.textContent = value ?? '—';
      row.append(cell);
    }
    body.append(row);
  }
  target.replaceChildren(header, body);
}
function accountLink(account) {
  const button = node('button', account.slice(0, 10));
  button.type = 'button';
  button.className = 'link';
  button.title = account;
  button.addEventListener('click', () => {
    el('account').value = account;
    void load(1);
  });
  return button;
}
function taskId(id) {
  const label = node('span', id.slice(0, 10));
  label.title = id;
  return label;
}
function formatDay(utcMs) {
  return new Date(utcMs + 8 * 3600000).toISOString().slice(0, 10);
}
function draw(report) {
  const t = report.totals;
  const cards = [
    ['模型成本', money(t.costMicros), '供应商用量估算'],
    ['待结算预留', money(t.heldMicros), count(t.pending) + ' 条待结算，' + count(t.overdue) + ' 条超过 15 分钟'],
    ['活跃账户', count(t.activeAccounts), count(t.tasks) + ' 个任务 · 以任务启动时间统计'],
    ['任务结果', count(t.succeeded) + ' 成功', count(t.failed) + ' 失败 / ' + count(t.canceled) + ' 取消 / ' + count(t.running) + ' 进行中 / ' + count(t.legacyTasks + t.unknownOutcome) + ' 未知'],
    ['模型请求', count(t.requests), count(t.providerRejected) + ' 拒绝 / ' + count(t.transportErrors) + ' 传输失败 / ' + count(t.interruptedCalls) + ' 中断'],
    ['Tokens', count(t.inputMiss + t.inputHit + t.output), count(t.inputHit) + ' 缓存 / ' + count(t.inputMiss) + ' 未缓存 / ' + count(t.output) + ' 输出'],
    ['重试成本', money(t.retryCostMicros), count(t.retryRequests) + ' 次来自任务的后续尝试'],
    ['平均模型耗时', seconds(t.timedRequests ? t.durationMs / t.timedRequests : null), count(t.timedRequests) + ' 条已计时请求'],
    ['预算与余额拦截', count(t.costLimitTasks + t.callLimitTasks) + ' 个任务', count(t.walletBlocks) + ' 次额度不足拦截'],
    ['账本入账', money(report.walletCredits.creditedMicros), count(report.walletCredits.entries) + ' 笔手动入账 · 按时间和账户统计']
  ];
  if (report.legacyRequests.requests) {
    cards.push(['早期请求记录', count(report.legacyRequests.requests), '只有请求记录 · 无任务和用量明细']);
  }
  el('metrics').replaceChildren(...cards.map(([label, value, hint]) => {
    const card = node('div');
    card.className = 'card';
    card.append(node('span', label), node('strong', value), node('span', hint));
    return card;
  }));
  const start = Date.parse(report.period.start);
  const end = Date.parse(report.period.end) - 1;
  el('period').textContent = formatDay(start) + ' 至 ' + formatDay(end) + ' · 北京时间';
  const daily = new Map(report.daily.map((item) => [item.day, item.costMicros]));
  const max = Math.max(1, ...daily.values());
  el('daily').replaceChildren(...Array.from({ length: report.period.days }, (_, index) => {
    const day = formatDay(start + index * 86400000);
    const amount = daily.get(day) || 0;
    const bar = node('div');
    bar.className = 'bar';
    bar.title = day + ' · ' + money(amount);
    bar.style.setProperty('--share', (amount / max * 100) + '%');
    return bar;
  }));
  el('trend').textContent = formatDay(start) + ' — ' + formatDay(end) + ' · 按任务启动日期汇总';
  table('types', ['类型', '任务', '成功', '失败', '请求', '成本', '待结算'],
    report.byKind.map((row) => [kinds[row.kind], count(row.tasks), count(row.succeeded), count(row.failed),
      count(row.requests), money(row.costMicros), money(row.heldMicros)]));
  table('accounts', ['账户 ID', '任务', '请求', '成本', '待结算', '账本可用额'],
    report.accounts.map((row) => [accountLink(row.account), count(row.tasks), count(row.requests),
      money(row.costMicros), money(row.heldMicros), money(row.availableMicros)]));
  table('tasks', ['启动时间', '类型', '账户 ID', '任务 ID', '结果', '模型', '尝试', '请求', 'Tokens', '成本 / 预算', '待结算', '最近尝试耗时', '拦截 / 供应商拒绝'],
    report.tasks.map((row) => [localDate.format(new Date(row.startedAt)), kinds[row.kind], accountLink(row.account), taskId(row.id),
      statuses[row.status], row.models, row.attempts ? count(row.attempts) : '—', count(row.requests),
      count(row.inputMiss + row.inputHit + row.output), money(row.costMicros) + ' / ' + money(row.budgetMicros),
      money(row.heldMicros), seconds(row.attemptDurationMs),
      [row.limitReason === 'cost' ? '成本上限' : row.limitReason === 'calls' ? '请求上限' : '',
        row.walletBlocks ? '余额不足 ×' + count(row.walletBlocks) : '',
        row.rejectedStatus ? 'HTTP ' + row.rejectedStatus : ''].filter(Boolean).join(' · ') || '—']));
  el('page').textContent = '第 ' + page + ' 页';
  el('prev').disabled = page <= 1;
  el('next').disabled = !report.hasMore;
}
async function load(nextPage) {
  request?.abort();
  const attempt = new AbortController();
  request = attempt;
  const params = new URLSearchParams({ days:el('days').value, kind:el('kind').value, account:el('account').value.trim(), page:String(nextPage) });
  notice('');
  try {
    const response = await fetch('/admin/api/usage?' + params, {
      headers:{ Authorization:'Bearer ' + token }, cache:'no-store', signal:attempt.signal
    });
    if (attempt.signal.aborted) return;
    if (response.status === 401) {
      logout();
      notice('管理员令牌无效');
      return;
    }
    if (!response.ok) throw Error(response.status === 400 ? '筛选条件无效' : '暂时无法读取报表');
    const report = await response.json();
    if (attempt.signal.aborted) return;
    page = nextPage;
    draw(report);
    el('login').hidden = true;
    el('dashboard').hidden = false;
  } catch (error) {
    if (!attempt.signal.aborted) notice(error.message || '暂时无法读取报表');
  }
}
function logout() {
  request?.abort();
  token = '';
  page = 1;
  el('dashboard').hidden = true;
  el('login').hidden = false;
  notice('');
}
el('login-form').addEventListener('submit', (event) => {
  event.preventDefault();
  token = el('token').value.trim();
  el('token').value = '';
  void load(1);
});
el('filters').addEventListener('submit', (event) => { event.preventDefault(); void load(1); });
el('reset').addEventListener('click', () => { el('account').value = ''; el('kind').value = ''; void load(1); });
el('logout').addEventListener('click', logout);
el('prev').addEventListener('click', () => { if (page > 1) void load(page - 1); });
el('next').addEventListener('click', () => void load(page + 1));
`;
