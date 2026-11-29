import { adminStyles } from './cadence-admin-styles.ts';

export const adminPage = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Cadence 运营后台</title>
<style>${adminStyles}</style>
<script src="/admin/app.js" defer></script>
</head>
<body>
<section class="login-shell" id="login">
  <aside class="login-art">
    <img class="illustration" src="/admin/arcade-v1.jpg" alt="" fetchpriority="high">
    <div class="login-copy"><strong>Cadence</strong><p>模型用量、任务结果与供应商成本</p></div>
  </aside>
  <main class="login-content">
    <section class="login-card" aria-labelledby="login-title">
      <h1 id="login-title">运营后台</h1>
      <p>使用管理员令牌查看用量报表。</p>
      <div class="notice" id="login-notice" role="alert" hidden></div>
      <form id="login-form">
        <label>管理员令牌<input id="token" required type="password" autocomplete="off" spellcheck="false" placeholder="粘贴管理员令牌"></label>
        <button class="button primary" id="login-submit">查看统计 <span aria-hidden="true">↗</span></button>
      </form>
    </section>
  </main>
</section>
<div class="shell" id="dashboard" hidden>
  <aside class="sidebar">
    <div class="brand"><span class="mark" aria-hidden="true"></span><span class="brand-label">Cadence</span></div>
    <nav id="workspace-nav" aria-label="后台导航">
      <a href="#overview" title="用量概览" aria-current="location"><span class="nav-mark nav-overview" aria-hidden="true"></span><span class="nav-label">用量概览</span></a>
      <a href="#breakdown" title="成本分布"><span class="nav-mark nav-breakdown" aria-hidden="true"></span><span class="nav-label">成本分布</span></a>
      <a href="#records" title="任务记录"><span class="nav-mark nav-records" aria-hidden="true"></span><span class="nav-label">任务记录</span></a>
      <a href="#customers" title="用户与充值"><span class="nav-mark nav-records" aria-hidden="true"></span><span class="nav-label">用户与充值</span></a>
    </nav>
    <p class="rail-footer">金额采用供应商成本口径</p>
  </aside>
  <div class="workspace">
    <header class="topbar">
      <div class="topbar-start">
        <button class="button icon-button" id="toggle-sidebar" type="button" aria-label="收起侧栏" title="收起侧栏" aria-controls="workspace-nav" aria-expanded="true"><span class="nav-mark nav-toggle" aria-hidden="true"></span></button>
        <div class="path">运营后台 <span aria-hidden="true">/</span> <strong id="location">用量概览</strong></div>
      </div>
      <div class="session"><span id="updated"></span><button class="button quiet" type="button" id="logout">退出</button></div>
    </header>
    <main class="content">
      <div class="heading">
        <div class="heading-title">
          <h1 id="view-title" tabindex="-1">模型用量总览</h1>
          <p id="view-description"></p>
        </div>
        <p id="period"></p>
      </div>
        <div class="notice" id="notice" role="alert" hidden></div>
        <form class="filters" id="filters" aria-label="报表筛选">
          <label>统计周期<select id="days"><option value="1">今天</option><option value="7" selected>近 7 天</option><option value="30">近 30 天</option><option value="90">近 90 天</option></select></label>
          <label id="kind-field">任务类型<select id="kind"><option value="">所有类型</option></select></label>
          <label class="account-field">账户 ID<input id="account" placeholder="全部账户" pattern="[a-f0-9]{64}" spellcheck="false"></label>
          <button class="button primary" id="apply"><span class="refresh-indicator" aria-hidden="true"></span><span id="refresh-label">刷新</span></button>
          <button class="button quiet" type="button" id="clear-filters">清除筛选</button>
        </form>
      <section class="view" id="overview" aria-labelledby="view-title">
        <div class="report-stage">
          <section class="panel trend-panel" aria-labelledby="trend-title">
            <div class="panel-header">
              <div><h2 id="trend-title">用量趋势</h2><p>按任务启动日期汇总</p></div>
              <div class="segmented" aria-label="趋势指标">
                <button type="button" data-chart="cost" aria-pressed="true">成本</button>
                <button type="button" data-chart="tokens" aria-pressed="false">Tokens</button>
              </div>
            </div>
            <output class="chart-output" id="chart-output"></output>
            <div class="chart">
              <div class="scale" id="scale" aria-hidden="true"></div>
              <div class="plot" id="plot">
                <canvas id="trend-canvas" aria-hidden="true"></canvas>
                <div class="points" id="daily" role="group" aria-label="每日数据"></div>
                <div class="chart-tooltip" id="chart-tooltip" aria-hidden="true"><span id="chart-tooltip-day"></span><strong id="chart-tooltip-value"></strong></div>
                <div class="chart-empty" id="chart-empty" hidden><span>所选周期没有用量明细</span></div>
              </div>
              <div class="axis" id="axis" aria-hidden="true"></div>
            </div>
          </section>
          <section class="panel ledger-panel" aria-labelledby="ledger-title">
            <div class="panel-header"><h2 id="ledger-title">用量与成本</h2></div>
            <div class="cards" id="metrics"></div>
          </section>
        </div>
        <div class="grid overview-grid">
          <section class="panel outcomes-panel" aria-labelledby="outcomes-title">
            <div class="panel-header"><div><h2 id="outcomes-title">任务结果</h2></div></div>
            <div class="outcomes-content">
              <div class="outcome-ring" id="outcome-ring">
                <strong id="outcomes-total"></strong><span>任务总数</span>
              </div>
              <div class="outcome-list" id="outcome-list"></div>
            </div>
          </section>
          <section class="panel diagnostics-panel" aria-labelledby="diagnostics-title">
            <div class="panel-header"><h2 id="diagnostics-title">运营明细</h2></div>
            <dl class="mini" id="diagnostics"></dl>
          </section>
        </div>
      </section>
      <section class="view" id="breakdown" aria-labelledby="view-title" hidden>
        <dl class="cost-summary" id="cost-summary"></dl>
        <div class="grid cost-grid">
          <section class="panel allocation-panel" aria-labelledby="allocation-title">
            <div class="panel-header"><div><h2 id="allocation-title">费用去向</h2><p>按任务类型显示已计量成本最高的六类</p></div></div>
            <div id="allocation"></div>
          </section>
          <section class="panel" aria-labelledby="accounts-title">
            <div class="panel-header"><div><h2 id="accounts-title">账户成本排行</h2><p>成本前 25 名 · 点击账户筛选</p></div></div>
            <div class="scroll"><table id="accounts" aria-labelledby="accounts-title"></table></div>
          </section>
        </div>
        <section class="panel" aria-labelledby="types-title">
          <div class="panel-header"><div><h2 id="types-title">分类账</h2><p>已计量、重试和待结算金额</p></div></div>
          <div class="scroll"><table id="types" aria-labelledby="types-title"></table></div>
        </section>
      </section>
      <section class="view" id="records" aria-labelledby="view-title" hidden>
        <div class="record-filters" id="task-states" role="group" aria-label="任务结果筛选"></div>
        <div class="legacy" id="legacy" hidden></div>
        <section class="panel record-panel" aria-labelledby="records-title">
          <div class="panel-header"><div><h2 id="records-title">执行日志</h2><p id="records-count"></p></div></div>
          <div class="scroll"><table id="tasks" aria-labelledby="records-title"></table></div>
          <div class="pagination">
            <button class="button quiet" type="button" id="prev">上一页</button><span id="page"></span><button class="button quiet" type="button" id="next">下一页</button>
          </div>
        </section>
      </section>
      <section class="view" id="customers" aria-labelledby="view-title" hidden>
        <dl class="cost-summary" id="customer-summary"></dl>
        <section class="panel customer-table" aria-labelledby="customers-title">
          <div class="panel-header"><div><h2 id="customers-title">最近注册</h2><p>最近 50 个账户，点账户 ID 继续筛选。</p></div></div>
          <div class="scroll"><table id="customer-list" aria-labelledby="customers-title"></table></div>
        </section>
        <section class="panel" aria-labelledby="recharges-title">
          <div class="panel-header"><div><h2 id="recharges-title">充值订单</h2><p>所选周期内最近 50 笔创建记录。</p></div></div>
          <div class="scroll"><table id="recharge-list" aria-labelledby="recharges-title"></table></div>
        </section>
      </section>
    </main>
  </div>
</div>
<dialog id="detail" aria-labelledby="detail-title">
  <div class="panel-header"><div><h2 id="detail-title">任务明细</h2><p id="detail-subtitle"></p></div>
  <button class="button quiet" type="button" id="close-detail" autofocus>关闭</button></div>
  <dl class="detail-list" id="detail-items"></dl>
</dialog>
</body>
</html>`;

export const adminScript = `
'use strict';
const el = (id) => document.getElementById(id);
const number = new Intl.NumberFormat('zh-CN');
const compact = new Intl.NumberFormat('zh-CN', { notation: 'compact', maximumFractionDigits: 1 });
const percent = new Intl.NumberFormat('zh-CN', { style: 'percent', maximumFractionDigits: 1 });
const currency = new Intl.NumberFormat('zh-CN', { style: 'currency', currency: 'CNY', minimumFractionDigits: 2, maximumFractionDigits: 6 });
const beijing = { timeZone: 'Asia/Shanghai' };
const localDate = new Intl.DateTimeFormat('zh-CN', { ...beijing, dateStyle: 'short', timeStyle: 'short' });
const localTime = new Intl.DateTimeFormat('zh-CN', { ...beijing, timeStyle: 'short' });
const count = (value) => number.format(value || 0);
const money = (value) => currency.format((value || 0) / 1e6);
const seconds = (value) => value == null ? '—' : (value / 1000).toFixed(1) + ' 秒';
const tokens = (row) => row.inputMiss + row.inputHit + row.output;
const kinds = {
  deck: '幻灯片', prototype: '原型', document: '文档', template: '模板', brand: '品牌',
  image: '图像', video: '视频', audio: '音频', 'live-artifact': '数据看板', 'web-clone': '网站复现',
  'webgl-experience': 'WebGL', 'worker-visualizer': 'Worker 可视化', marketing: '营销',
  hyperframes: 'HyperFrames', 'motion-design': '动效', other: '其他', unknown: '未分类',
};
const taskStates = {
  succeeded: ['成功', 'success'], failed: ['失败', 'failed'], canceled: ['取消', 'canceled'],
  unknown: ['结果未知', 'unknown'], running: ['进行中', 'running'], legacy: ['历史记录', 'unknown'],
};
const chartButtons = Array.from(document.querySelectorAll('[data-chart]'));
const navLinks = Array.from(document.querySelectorAll('.sidebar nav a'));
const views = {
  overview: ['模型用量总览', '用量概览', '跟踪模型用量、成本走势与任务完成情况。'],
  breakdown: ['成本分布', '成本分布', '查看费用由哪些任务和账户产生。'],
  records: ['任务记录', '任务记录', '按结果筛选任务，并查看预算、用量和执行明细。'],
  customers: ['用户与充值', '用户与充值', '查看客户注册、充值订单和客户账户的计费数据。'],
};
const sidebarPreference = 'cadence-admin-sidebar-collapsed';
function setSidebar(collapsed) {
  el('dashboard').toggleAttribute('data-collapsed', collapsed);
  const button = el('toggle-sidebar');
  const label = collapsed ? '展开侧栏' : '收起侧栏';
  button.setAttribute('aria-expanded', String(!collapsed));
  button.setAttribute('aria-label', label);
  button.title = label;
}
try {
  setSidebar(localStorage.getItem(sidebarPreference) === 'true');
} catch {
  setSidebar(false);
}
el('toggle-sidebar').addEventListener('click', () => {
  const collapsed = !el('dashboard').hasAttribute('data-collapsed');
  setSidebar(collapsed);
  try { localStorage.setItem(sidebarPreference, String(collapsed)); } catch { /* Display stays usable without storage. */ }
});
for (const [key, label] of Object.entries(kinds)) el('kind').add(new Option(label, key));
let token = '';
let page = 1;
let request;
let currentReport;
let currentView;
let taskStatus = '';
let chartMode = 'cost';
let repaintChart = () => {};
let chartFrame = 0;
const motion = matchMedia('(prefers-reduced-motion: reduce)');
new ResizeObserver(() => repaintChart()).observe(el('plot'));
const loginArt = document.querySelector('.login-art');
loginArt.addEventListener('pointermove', (event) => {
  if (motion.matches || event.pointerType !== 'mouse') return;
  const frame = loginArt.getBoundingClientRect();
  loginArt.style.setProperty('--art-x', ((event.clientX - frame.left) / frame.width - .5) * 14 + 'px');
  loginArt.style.setProperty('--art-y', ((event.clientY - frame.top) / frame.height - .5) * 10 + 'px');
});
loginArt.addEventListener('pointerleave', () => {
  loginArt.style.removeProperty('--art-x');
  loginArt.style.removeProperty('--art-y');
});

function notice(text) {
  const noticeId = el('login').hidden ? 'notice' : 'login-notice';
  for (const id of ['notice', 'login-notice']) {
    const item = el(id);
    item.textContent = id === noticeId ? text : '';
    item.hidden = !item.textContent;
  }
}

function node(tag, text, className) {
  const item = document.createElement(tag);
  if (text != null) item.textContent = text;
  if (className) item.className = className;
  return item;
}

function appendValue(parent, value) {
  if (value instanceof Node) parent.append(value);
  else parent.textContent = value ?? '—';
}

function table(id, headings, rows, numeric = []) {
  const header = node('thead');
  const headingsRow = node('tr');
  headings.forEach((value, index) => {
    const cell = node('th', value, numeric.includes(index) ? 'is-number' : undefined);
    cell.scope = 'col';
    headingsRow.append(cell);
  });
  header.append(headingsRow);
  const body = node('tbody');
  if (!rows.length) {
    const row = node('tr');
    const cell = node('td', '此筛选范围暂无数据', 'empty-cell');
    cell.colSpan = headings.length;
    row.append(cell);
    body.append(row);
  }
  for (const values of rows) {
    const row = node('tr');
    values.forEach((value, index) => {
      const cell = node('td', null, numeric.includes(index) ? 'is-number' : undefined);
      appendValue(cell, value);
      row.append(cell);
    });
    body.append(row);
  }
  el(id).replaceChildren(header, body);
}

function accountLink(account, short = true) {
  const button = node('button', short ? account.slice(0, 10) + '…' : account, 'text-button mono');
  button.type = 'button';
  button.title = account;
  button.addEventListener('click', () => {
    if (el('detail').open) el('detail').close();
    el('account').value = account;
    el('filters').scrollIntoView({ block: 'nearest' });
    void load(1);
  });
  return button;
}

function card(label, value, hint) {
  const item = node('article', null, 'card');
  item.append(node('p', label, 'card-title'), node('strong', value, 'card-value'), node('p', hint, 'card-hint'));
  return item;
}

function formatDay(utcMs) {
  return new Date(utcMs + 8 * 3600000).toISOString().slice(0, 10);
}

function drawChart(report) {
  cancelAnimationFrame(chartFrame);
  const costMode = chartMode === 'cost';
  const format = costMode ? money : count;
  const tick = costMode ? money : (value) => compact.format(value);
  const start = Date.parse(report.period.start);
  const daily = new Map(report.daily.map((item) => [item.day, costMode ? item.costMicros : tokens(item)]));
  const points = Array.from({ length: report.period.days }, (_, index) => {
    const day = formatDay(start + index * 86400000);
    return { day, value: daily.get(day) || 0 };
  });
  const max = Math.max(0, ...daily.values());
  const step = Math.max(1, Math.ceil(max / 4));
  el('chart-empty').hidden = max > 0;
  el('scale').replaceChildren(...[4, 2, 0].map((unit) => node('span', max ? tick(step * unit) : unit === 0 ? tick(0) : '')));
  const axisSteps = Array.from(new Set([0, Math.floor((points.length - 1) / 2), points.length - 1]));
  el('axis').replaceChildren(...axisSteps.map((index) => node('span', points[index].day.slice(5).replace('-', '/'))));
  el('axis').style.justifyContent = points.length === 1 ? 'center' : '';
  let selected = points.findLastIndex(({ value }) => value > 0);
  if (selected < 0) selected = points.length - 1;
  const plot = el('plot');
  const styles = getComputedStyle(plot);
  const colors = {
    point: styles.getPropertyValue('--primary').trim(),
    card: styles.getPropertyValue('--card').trim(),
    line: styles.getPropertyValue('--chart-line').trim(),
  };
  const tooltip = el('chart-tooltip');
  let cursor = selected;
  let reveal = motion.matches || max === 0 ? 1 : 0;
  tooltip.removeAttribute('data-visible');
  const buttons = points.map(({ day, value }, index) => {
    const button = node('button', null, 'point');
    button.type = 'button';
    button.tabIndex = index === selected ? 0 : -1;
    button.setAttribute('aria-label', day + ' ' + format(value) + (costMode ? '' : ' Tokens'));
    button.addEventListener('focus', () => select(index, true, true));
    button.addEventListener('mouseenter', () => select(index, false, true));
    button.addEventListener('click', () => select(index, true, true));
    return button;
  });
  function placeTooltip() {
    const width = tooltip.offsetWidth;
    const center = (cursor + .5) * (plot.clientWidth / points.length);
    tooltip.style.left = Math.max(4, Math.min(plot.clientWidth - width - 4, center - width / 2)) + 'px';
  }
  function select(index, remember, preview) {
    if (remember) {
      buttons[selected].tabIndex = -1;
      selected = index;
      buttons[selected].tabIndex = 0;
    }
    cursor = index;
    const point = points[cursor];
    const value = format(point.value) + (costMode ? '' : ' Tokens');
    el('chart-output').replaceChildren(node('strong', value), node('span', point.day));
    const show = preview && max > 0;
    tooltip.toggleAttribute('data-visible', show);
    if (show) {
      // Interactions take priority over the entrance animation.
      reveal = 1;
      cancelAnimationFrame(chartFrame);
      el('chart-tooltip-day').textContent = point.day;
      el('chart-tooltip-value').textContent = value;
    }
    repaintChart();
  }
  repaintChart = () => {
    paintTrend(points, 4 * step, cursor, max > 0, reveal, colors);
    if (tooltip.hasAttribute('data-visible')) placeTooltip();
  };
  el('daily').onmouseleave = () => select(selected, false, false);
  el('daily').onfocusout = (event) => {
    if (!el('daily').contains(event.relatedTarget)) select(selected, false, false);
  };
  el('daily').onkeydown = (event) => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    let index = selected;
    if (event.key === 'ArrowLeft') index = Math.max(0, selected - 1);
    if (event.key === 'ArrowRight') index = Math.min(points.length - 1, selected + 1);
    if (event.key === 'Home') index = 0;
    if (event.key === 'End') index = points.length - 1;
    buttons[index].focus();
  };
  el('daily').replaceChildren(...buttons);
  select(selected, false, false);
  if (reveal < 1) {
    const started = performance.now();
    function showCurve(now) {
      const progress = motion.matches ? 1 : Math.min(1, (now - started) / 380);
      reveal = 1 - (1 - progress) ** 3;
      repaintChart();
      if (progress < 1) chartFrame = requestAnimationFrame(showCurve);
    }
    chartFrame = requestAnimationFrame(showCurve);
  }
}

function paintTrend(points, ceiling, cursor, hasData, reveal, colors) {
  const canvas = el('trend-canvas');
  const { width, height } = canvas.getBoundingClientRect();
  if (!width || !height) return;
  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  const newWidth = Math.round(width * ratio);
  const newHeight = Math.round(height * ratio);
  if (canvas.width !== newWidth || canvas.height !== newHeight) {
    canvas.width = newWidth;
    canvas.height = newHeight;
  }
  const context = canvas.getContext('2d');
  if (!context) return;
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  context.clearRect(0, 0, width, height);
  if (!hasData) return;
  const top = 9;
  const bottom = height - 1;
  const coordinates = points.map(({ value }, i) => ({
    x: (i + .5) * (width / points.length),
    y: bottom - (bottom - top) * value / ceiling,
  }));
  const first = coordinates[0];
  const last = coordinates[coordinates.length - 1];
  function trace() {
    context.moveTo(first.x, first.y);
    for (let i = 1; i < coordinates.length; i += 1) {
      const a = coordinates[i - 1];
      const b = coordinates[i];
      const control = (a.x + b.x) / 2;
      context.bezierCurveTo(control, a.y, control, b.y, b.x, b.y);
    }
  }
  if (coordinates.length > 1) {
    context.save();
    if (reveal < 1) {
      context.beginPath();
      context.rect(0, 0, width * reveal, height);
      context.clip();
    }
    const fill = context.createLinearGradient(0, top, 0, bottom);
    fill.addColorStop(0, colors.line + '2a');
    fill.addColorStop(1, colors.line + '01');
    context.beginPath();
    trace();
    context.lineTo(last.x, bottom);
    context.lineTo(first.x, bottom);
    context.closePath();
    context.fillStyle = fill;
    context.fill();
    context.beginPath();
    trace();
    context.lineWidth = 2;
    context.strokeStyle = colors.line;
    context.stroke();
    context.restore();
  }
  const active = coordinates[cursor];
  const markerOpacity = Math.min(1, Math.max(0, 6 * (reveal - (coordinates.length > 1 ? active.x / width - .18 : 0))));
  if (!markerOpacity) return;
  context.save();
  context.globalAlpha = markerOpacity;
  context.beginPath();
  context.setLineDash([3, 4]);
  context.moveTo(active.x, top);
  context.lineTo(active.x, bottom);
  context.lineWidth = 1;
  context.strokeStyle = colors.line + '50';
  context.stroke();
  context.setLineDash([]);
  context.beginPath();
  context.arc(active.x, active.y, 4, 0, Math.PI * 2);
  context.fillStyle = colors.point;
  context.fill();
  context.strokeStyle = colors.card;
  context.lineWidth = 1.5;
  context.stroke();
  context.restore();
}

function drawOutcomes(totals) {
  const { tasks } = totals;
  const outcomes = [
    ['成功', 'success', totals.succeeded], ['失败', 'failed', totals.failed],
    ['进行中', 'running', totals.running], ['取消', 'canceled', totals.canceled],
    ['未知', 'unknown', totals.legacyTasks + totals.unknownOutcome],
  ];
  el('outcomes-total').textContent = compact.format(tasks);
  el('outcomes-total').title = count(tasks);
  const segments = outcomes.filter(([, , value]) => value > 0);
  let from = 0;
  const stops = segments.flatMap(([, tone, value]) => {
    const size = value / tasks * 100;
    const end = from + size;
    const gap = segments.length > 1 ? Math.min(.85, size / 3) : 0;
    const stop = 'var(--outcome-' + tone + ') ' + from + '% ' + (end - gap) + '%';
    from = end;
    return gap ? [stop, 'var(--card) ' + (end - gap) + '% ' + end + '%'] : [stop];
  });
  const ring = segments.length > 1 ? 'conic-gradient(from -90deg, ' + stops.join(', ') + ')'
    : segments.length === 1 ? 'var(--outcome-' + segments[0][1] + ')' : 'var(--ring-track)';
  const dial = el('outcome-ring');
  const changed = dial.style.getPropertyValue('--chart-ring') !== ring;
  dial.style.setProperty('--chart-ring', ring);
  if (changed && tasks && !motion.matches) {
    dial.getAnimations().forEach((animation) => animation.cancel());
    dial.animate([{ '--sweep': '0%' }, { '--sweep': '100%' }], { duration: 420, easing: 'cubic-bezier(.2,.7,.3,1)' });
  }
  el('outcome-list').replaceChildren(...outcomes.map(([label, tone, value]) => {
    const item = node('div', null, 'outcome-item ' + tone);
    item.append(node('span', null, 'dot'), node('span', label), node('strong', count(value)));
    return item;
  }));
}

function limits(row) {
  return [
    row.limitReason === 'cost' ? '成本上限' : row.limitReason === 'calls' ? '请求上限' : '',
    row.walletBlocks ? '余额不足 ×' + count(row.walletBlocks) : '',
    row.rejectedStatus ? 'HTTP ' + row.rejectedStatus : '',
  ].filter(Boolean).join(' · ');
}

function statusBadge(status) {
  const [label, tone] = taskStates[status] ?? taskStates.unknown;
  const badge = node('span', null, 'status ' + tone);
  badge.append(node('span', null, 'dot'), node('span', label));
  return badge;
}

function taskDetail(row) {
  el('detail-subtitle').textContent = (kinds[row.kind] ?? kinds.unknown) + ' · ' + localDate.format(new Date(row.startedAt));
  const fields = [
    ['任务 ID', node('span', row.id, 'mono')], ['账户 ID', accountLink(row.account, false)],
    ['结果', statusBadge(row.status)], ['模型', row.models], ['尝试次数', row.attempts ? count(row.attempts) : '—'],
    ['请求数', count(row.requests)], ['Tokens', count(tokens(row)) + '（缓存 ' + count(row.inputHit) + ' / 未缓存 ' + count(row.inputMiss) + ' / 输出 ' + count(row.output) + '）'],
    ['供应商成本', money(row.costMicros)], ['任务预算', money(row.budgetMicros)],
    ...(row.customerChargeMicros == null ? [] : [['客户扣费', money(row.customerChargeMicros)]]),
    ['待结算', money(row.heldMicros)], ['最近尝试耗时', seconds(row.attemptDurationMs)],
    ['拦截 / 供应商拒绝', limits(row) || '—'],
  ];
  el('detail-items').replaceChildren(...fields.flatMap(([label, value]) => {
    const detail = node('dd');
    appendValue(detail, value);
    return [node('dt', label), detail];
  }));
  el('detail').showModal();
}

function drawOverview(report) {
  const t = report.totals;
  el('metrics').replaceChildren(
    card('模型成本', money(t.costMicros), count(t.reported) + ' 条请求已回传用量'),
    card('Token 用量', count(tokens(t)), count(t.inputHit) + ' 缓存 · ' + count(t.inputMiss) + ' 未缓存 · ' + count(t.output) + ' 输出'),
    card('任务数', count(t.tasks), count(t.activeAccounts) + ' 个活跃账户'),
    card('待结算预留', money(t.heldMicros), count(t.pending) + ' 条待结算 · ' + count(t.overdue) + ' 条超 15 分钟'),
  );
  drawChart(report);
  drawOutcomes(t);
  const diagnostics = [
    ['模型请求', count(t.requests), count(t.providerRejected) + ' 拒绝 · ' + count(t.transportErrors) + ' 传输失败 · ' + count(t.interruptedCalls) + ' 中断'],
    ['平均模型耗时', seconds(t.timedRequests ? t.durationMs / t.timedRequests : null), count(t.timedRequests) + ' 条已计时请求'],
    ['预算与余额拦截', count(t.costLimitTasks + t.callLimitTasks) + ' 个预算受限任务', count(t.walletBlocks) + ' 次余额不足拦截'],
  ];
  el('diagnostics').replaceChildren(...diagnostics.map(([label, value, hint]) => {
    const item = node('div');
    item.append(node('dt', label), node('dd', value, null), node('small', hint));
    return item;
  }));
}

function kindLink(kind) {
  const filter = node('button', kinds[kind] ?? kinds.unknown, 'text-button');
  filter.type = 'button';
  filter.addEventListener('click', () => {
    el('kind').value = Object.hasOwn(kinds, kind) ? kind : 'unknown';
    void load(1);
  });
  return filter;
}

function drawCosts(report) {
  const totals = report.totals;
  const credits = report.walletCredits;
  const amounts = [
    ['已计量成本', totals.costMicros, count(totals.reported) + ' 条请求已回传用量'],
    ['待结算预留', totals.heldMicros, count(totals.pending) + ' 条待结算 · ' + count(totals.overdue) + ' 条超 15 分钟'],
    ['其中重试成本', totals.retryCostMicros, count(totals.retryRequests) + ' 条后续尝试请求'],
    ['账本入账', credits.creditedMicros, count(credits.entries) + ' 笔手动入账'],
  ];
  el('cost-summary').replaceChildren(...amounts.map(([label, amount, hint]) => {
    const tile = node('div');
    const value = node('dd', money(amount));
    value.append(node('small', hint));
    tile.append(node('dt', label), value);
    return tile;
  }));

  const contributors = report.byKind.filter((row) => row.costMicros > 0).slice(0, 6);
  el('allocation').replaceChildren(...(contributors.length ? contributors.map((row) => {
    const share = row.costMicros / totals.costMicros;
    const item = node('div', null, 'allocation-row');
    const track = node('div', null, 'allocation-track');
    const bar = node('span');
    track.setAttribute('aria-hidden', 'true');
    bar.style.width = Math.min(100, share * 100) + '%';
    track.append(bar);
    const label = node('div', null, 'allocation-label');
    const figure = node('span', money(row.costMicros), 'allocation-value');
    figure.append(node('small', percent.format(share)));
    label.append(kindLink(row.kind), figure);
    item.append(label, track);
    return item;
  }) : [node('p', '所选范围暂无已计量成本', 'allocation-empty')]));

  const shareOfCost = (amount) => totals.costMicros ? percent.format(amount / totals.costMicros) : '—';
  table('types', ['类型', '任务', '请求', '已计量成本', '占比', '其中重试成本', '待结算'],
    report.byKind.map((row) => [kindLink(row.kind), count(row.tasks), count(row.requests), money(row.costMicros),
      shareOfCost(row.costMicros), money(row.retryCostMicros), money(row.heldMicros)]), [1, 2, 3, 4, 5, 6]);
  table('accounts', ['账户 ID', '任务', '已计量成本', '待结算', '预览钱包余额'],
    report.accounts.map((row) => [accountLink(row.account), count(row.tasks), money(row.costMicros),
      money(row.heldMicros), row.availableMicros == null ? '—' : money(row.availableMicros)]), [1, 2, 3, 4]);
}

function drawRecords(report) {
  const t = report.totals;
  const filters = [
    ['', '全部', t.tasks], ['succeeded', '成功', t.succeeded], ['failed', '失败', t.failed],
    ['running', '进行中', t.running], ['canceled', '取消', t.canceled], ['unknown', '结果未知', t.unknownOutcome],
    ['legacy', '历史记录', t.legacyTasks],
  ];
  el('task-states').replaceChildren(...filters.map(([status, label, total]) => {
    const button = node('button', label, 'record-filter');
    button.type = 'button';
    button.setAttribute('aria-pressed', String(report.taskStatus === status));
    button.append(node('span', count(total)));
    button.addEventListener('click', () => {
      if (status === taskStatus) return;
      taskStatus = status;
      void load(1, true);
    });
    return button;
  }));
  const legacyRequests = report.legacyRequests.requests;
  el('legacy').hidden = legacyRequests === 0 || (report.taskStatus !== '' && report.taskStatus !== 'legacy');
  el('legacy').replaceChildren(node('strong', '早期请求记录 · ' + count(legacyRequests) + ' 条'), node('small', '这一批记录缺少任务和用量明细。'));
  table('tasks', ['启动时间', '任务', '账户 ID', '结果', 'Tokens', '供应商成本', '操作'],
    report.tasks.map((row) => {
      const identity = node('div', kinds[row.kind] ?? kinds.unknown);
      identity.append(node('span', row.id.slice(0, 10) + '…', 'cell-sub mono'));
      identity.title = row.id;
      const cost = node('div', money(row.costMicros));
      if (row.customerChargeMicros != null) cost.append(node('span', '客户扣费 ' + money(row.customerChargeMicros), 'cell-sub'));
      if (limits(row)) cost.append(node('span', limits(row), 'cell-sub'));
      const details = node('button', '查看明细', 'text-button');
      details.type = 'button';
      details.addEventListener('click', () => taskDetail(row));
      return [localDate.format(new Date(row.startedAt)), identity, accountLink(row.account), statusBadge(row.status),
        count(tokens(row)), cost, details];
    }), [4, 5]);
  el('records-count').textContent = '匹配 ' + count(report.taskCount) + ' 条 · 每页 50 条';
  el('page').textContent = '第 ' + page + ' 页';
  el('prev').disabled = page <= 1;
  el('next').disabled = !report.hasMore;
}

function drawCustomerReport(report) {
  const totals = report.totals;
  const items = [
    ['注册用户', count(totals.users), count(totals.newUsers) + ' 位在本期注册'],
    ['充值入账', money(totals.creditedFen * 10_000), count(totals.creditedOrders) + ' 笔在本期入账'],
    ['待确认订单', count(totals.pendingOrders), count(totals.newOrders) + ' 笔在本期创建'],
    ['客户计费', money(totals.retailUsageMicros), '客户余额合计 ' + money(totals.balanceMicros)],
  ];
  el('customer-summary').replaceChildren(...items.map(([label, value, hint]) => {
    const tile = node('div');
    const amount = node('dd', value);
    amount.append(node('small', hint));
    tile.append(node('dt', label), amount);
    return tile;
  }));
  const date = (value) => value ? localDate.format(new Date(value)) : '—';
  table('customer-list', ['用户名', '账户 ID', '注册时间', '最近登录', '客户余额'],
    report.customers.map((row) => [row.username, accountLink(row.account), date(row.createdAt),
      date(row.lastLoginAt), money(row.balanceMicros)]), [4]);
  table('recharge-list', ['订单号', '用户', '金额', '状态', '创建时间', '入账时间', '渠道', '确认凭证'],
    report.orders.map((row) => {
      const order = node('code', row.id.slice(0, 12) + '…', 'mono');
      order.title = row.id;
      return [order, row.username, money(row.amountFen * 10_000), row.status === 'credited' ? '已入账' : '待确认',
        date(row.createdAt), date(row.creditedAt), row.channel === 'shop-code' ? '小铺兑换码' : '运营确认', row.reference];
    }), [2]);
}

function draw(report) {
  const start = Date.parse(report.period.start);
  const end = Date.parse(report.period.end) - 1;
  el('period').textContent = formatDay(start) + ' 至 ' + formatDay(end) + ' · 北京时间';
  el('updated').textContent = '更新于 ' + localTime.format(new Date(report.generatedAt));
  if (currentView === 'overview') drawOverview(report);
  if (currentView === 'breakdown') drawCosts(report);
  if (currentView === 'records') drawRecords(report);
  if (currentView === 'customers') drawCustomerReport(report);
}

function syncView(focus = false) {
  const hash = location.hash.slice(1);
  const view = Object.hasOwn(views, hash) ? hash : 'overview';
  if (currentView === view) return;
  const dataChanged = (currentView === 'customers') !== (view === 'customers');
  currentView = view;
  el('kind-field').hidden = view === 'customers';
  if (dataChanged) currentReport = undefined;
  cancelAnimationFrame(chartFrame);
  repaintChart = () => {};
  for (const key of Object.keys(views)) el(key).hidden = key !== view;
  for (const link of navLinks) {
    if (link.hash === '#' + view) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  const [title, label, description] = views[view];
  el('view-title').textContent = title;
  el('view-description').textContent = description;
  el('location').textContent = label;
  if (currentReport) draw(currentReport);
  if (dataChanged && token) void load(1);
  if (focus && el('login').hidden) {
    window.scrollTo(0, 0);
    el('view-title').focus({ preventScroll: true });
  }
}

function setBusy(busy) {
  el('login-submit').disabled = busy;
  el('apply').disabled = busy;
  el('apply').toggleAttribute('data-refreshing', busy);
  el('refresh-label').textContent = busy ? '刷新中' : '刷新';
  el('dashboard').setAttribute('aria-busy', String(busy));
}

async function load(nextPage, focusStatus = false) {
  request?.abort();
  const attempt = new AbortController();
  request = attempt;
  const params = new URLSearchParams({
    days: el('days').value, kind: el('kind').value, account: el('account').value.trim(),
    page: String(nextPage), status: taskStatus,
  });
  notice('');
  setBusy(true);
  try {
    const resource = currentView === 'customers' ? 'customers' : 'usage';
    const response = await fetch('/admin/api/' + resource + '?' + params, {
      headers: { Authorization: 'Bearer ' + token }, cache: 'no-store', signal: attempt.signal,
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
    currentReport = report;
    draw(report);
    const signingIn = !el('login').hidden;
    el('login').hidden = true;
    el('dashboard').hidden = false;
    if (signingIn) el('view-title').focus();
    else if (focusStatus && currentView === 'records') el('task-states').querySelector('[aria-pressed="true"]')?.focus({ preventScroll: true });
  } catch (error) {
    if (!attempt.signal.aborted) notice(error.message || '暂时无法读取报表');
  } finally {
    if (request === attempt) setBusy(false);
  }
}

function logout() {
  request?.abort();
  token = '';
  currentReport = undefined;
  cancelAnimationFrame(chartFrame);
  repaintChart = () => {};
  page = 1;
  taskStatus = '';
  if (el('detail').open) el('detail').close();
  setBusy(false);
  el('dashboard').hidden = true;
  el('login').hidden = false;
  notice('');
  el('token').focus();
}

for (const button of chartButtons) {
  button.addEventListener('click', () => {
    if (chartMode === button.dataset.chart) return;
    chartMode = button.dataset.chart;
    for (const other of chartButtons) other.setAttribute('aria-pressed', String(other === button));
    if (currentReport) drawChart(currentReport);
  });
}
for (const link of navLinks) {
  link.addEventListener('click', (event) => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    if (location.hash !== link.hash) history.pushState(null, '', link.hash);
    syncView(true);
  });
}
window.addEventListener('popstate', () => syncView(true));
window.addEventListener('hashchange', () => syncView(true));
syncView();
el('login-form').addEventListener('submit', (event) => {
  event.preventDefault();
  token = el('token').value.trim();
  el('token').value = '';
  void load(1);
});
el('filters').addEventListener('submit', (event) => { event.preventDefault(); void load(1); });
el('clear-filters').addEventListener('click', () => { el('filters').reset(); taskStatus = ''; void load(1); });
el('logout').addEventListener('click', logout);
el('prev').addEventListener('click', () => { if (page > 1) void load(page - 1); });
el('next').addEventListener('click', () => { if (currentReport?.hasMore) void load(page + 1); });
el('close-detail').addEventListener('click', () => el('detail').close());
`;
