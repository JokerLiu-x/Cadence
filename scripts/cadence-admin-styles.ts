export const adminStyles = `
:root {
  color-scheme: light;
  --background: #f4efe6;
  --rail: #eee8dc;
  --card: #fcf8f0;
  --foreground: #28241f;
  --muted-foreground: #655e54;
  --secondary: #50473e;
  --muted: #eee6d9;
  --border: #e1d6c5;
  --input: #cabeaa;
  --ring: #813f4a;
  --primary: #702c3c;
  --primary-hover: #5a2130;
  --primary-foreground: #fff7ec;
  --chart-line: #813848;
  --outcome-success: #763646;
  --outcome-failed: #ae7880;
  --outcome-canceled: #c29b70;
  --outcome-running: #8b7968;
  --outcome-unknown: #cbbdab;
  --mono: "Cascadia Mono", "SFMono-Regular", Consolas, monospace;
  --sans: "Segoe UI", "PingFang SC", "Microsoft YaHei UI", system-ui, sans-serif;
  --serif: "Baskerville Old Face", Baskerville, Georgia, "Songti SC", STSong, "Noto Serif CJK SC", serif;
  --radius: 3px;
  --ease-out: cubic-bezier(.2,.7,.25,1);
}
@property --sweep { syntax: '<percentage>'; inherits: true; initial-value: 100%; }
* { box-sizing: border-box; }
[hidden] { display: none !important; }
html { scroll-padding-top: 76px; }
body { margin: 0; background: var(--background); color: var(--foreground); font: 14px/1.55 var(--sans); font-variant-numeric: lining-nums tabular-nums; }
h1, h2, p, dl, dd { margin: 0; }
a { color: inherit; }
button, input, select { font: inherit; font-variant-numeric: inherit; }
button { cursor: pointer; }
button:disabled { opacity: .52; cursor: default; }
button, a, input, select { -webkit-tap-highlight-color: transparent; }
:focus-visible { outline: 2px solid var(--ring); outline-offset: 3px; }
::selection { background: #e9d4d0; color: var(--foreground); }

.brand { display: flex; align-items: center; gap: 9px; white-space: nowrap; font: 29px/1 var(--serif); letter-spacing: -.045em; }
.mark { position: relative; display: inline-block; flex: none; width: 30px; height: 30px; border-radius: 50%; border: 1px solid var(--primary); color: var(--primary); }
.mark::before { content: ""; position: absolute; width: 13px; height: 13px; top: 6px; left: 6px; border: 1.5px solid currentColor; border-right-color: transparent; border-radius: 50%; }
.mark::after { content: ""; position: absolute; width: 12px; height: 1.5px; top: 13.5px; left: 13px; background: currentColor; }
.button, input, select {
  min-height: 39px; min-width: 0; padding: 7px 11px;
  border: 1px solid var(--input); border-radius: var(--radius); background: var(--card); color: var(--foreground);
}
.button { display: inline-flex; align-items: center; justify-content: center; gap: 8px; font-weight: 560; white-space: nowrap; transition: background-color 140ms, border-color 140ms, color 140ms; }
.button:hover:not(:disabled) { background: var(--muted); border-color: #ad9e87; }
.primary { background: var(--primary); border-color: var(--primary); color: var(--primary-foreground); }
.primary:hover:not(:disabled) { background: var(--primary-hover); border-color: var(--primary-hover); }
.quiet { background: transparent; border-color: var(--border); color: var(--secondary); }
input::placeholder { color: var(--muted-foreground); }
input:hover, select:hover { border-color: #ab9d86; }
label { display: grid; gap: 6px; min-width: 0; color: var(--secondary); font-weight: 590; font-size: 12px; }
label input, label select { width: 100%; font-size: 13px; font-weight: 400; }

.login-shell { display: grid; min-height: 100svh; grid-template-columns: minmax(0,1.22fr) minmax(340px,1fr); }
.login-art {
  position: relative; isolation: isolate; display: flex; align-items: flex-end; overflow: hidden;
  min-height: 460px; padding: clamp(26px,5vw,72px); background: #8e745d;
}
.illustration {
  position: absolute; z-index: 0; inset: 0;
  width: 100%; height: 100%; object-fit: cover; object-position: 56% 58%;
  transform: scale(1.018) translate(var(--art-x,0),var(--art-y,0));
  transition: transform 420ms var(--ease-out);
}
.login-art::after {
  position: absolute; z-index: 1; inset: 0; content: ""; pointer-events: none;
  background: linear-gradient(0deg,rgba(30,19,12,.85),rgba(30,19,12,.24) 34%,transparent 61%);
}
.login-copy { position: relative; z-index: 2; color: #fff6e8; }
.login-copy strong { display: block; font: 400 clamp(48px,7vw,104px)/.94 var(--serif); letter-spacing: -.058em; }
.login-copy p { margin-top: 15px; color: #f2e2cf; font-size: 15px; }
.login-content { display: grid; place-items: center; background: var(--background); padding: 36px; }
.login-card { width: min(400px,100%); border-block: 1px solid var(--input); padding: clamp(24px,3vw,42px) 0; }
.login-card h1 { font: 400 36px/1.27 var(--serif); letter-spacing: -.035em; }
.login-card p { margin-top: 9px; color: var(--muted-foreground); }
.login-card form { display: grid; gap: 17px; margin-top: 28px; }
.login-card input, .login-card .button { min-height: 46px; }
.login-card .button { justify-content: space-between; padding-inline: 15px; }

.shell { display: grid; grid-template-columns: 208px minmax(0,1fr); min-height: 100svh; }
.sidebar {
  position: sticky; top: 0; display: flex; flex-direction: column; align-self: start; gap: 32px;
  min-height: 100svh; min-width: 0; padding: 23px 14px; background: var(--rail); border-right: 1px solid var(--border);
}
.sidebar .brand { padding: 0 7px; }
.sidebar nav { display: grid; gap: 6px; }
.sidebar nav a {
  display: flex; position: relative; align-items: center; gap: 12px; min-height: 42px; padding: 6px 10px;
  border: 1px solid transparent; border-radius: var(--radius); color: var(--muted-foreground); text-decoration: none; white-space: nowrap;
  transition: background-color 150ms, color 150ms;
}
.sidebar nav a:hover, .sidebar nav a[aria-current] { background: var(--card); color: var(--primary); }
.sidebar nav a[aria-current] { border-color: var(--border); font-weight: 620; }
.sidebar nav a[aria-current]::before { content: ""; position: absolute; left: -1px; top: 7px; bottom: 7px; width: 2px; background: var(--primary); }
.nav-mark { position: relative; display: inline-block; flex: none; width: 15px; height: 15px; color: currentColor; }
.nav-overview, .nav-records, .nav-toggle { border: 1.5px solid currentColor; border-radius: 2px; }
.nav-overview::after { content: ""; position: absolute; inset: 2.5px; border: 1.5px solid currentColor; border-radius: 1px; }
.nav-breakdown {
  border: solid currentColor; border-width: 0 0 1.5px 1.5px;
  background: linear-gradient(currentColor,currentColor) 3px bottom / 1.5px 37% no-repeat,
    linear-gradient(currentColor,currentColor) 7px bottom / 1.5px 65% no-repeat,
    linear-gradient(currentColor,currentColor) 11px bottom / 1.5px 87% no-repeat;
}
.nav-records::after { content: ""; position: absolute; top: 3px; left: 2px; right: 2px; height: 4px; border-block: 1.5px solid currentColor; }
.nav-toggle::after { content: ""; position: absolute; inset: 0 auto 0 4px; border-left: 1.5px solid currentColor; }
.rail-footer { margin-top: auto; padding: 13px 7px 0; color: var(--muted-foreground); font-size: 11px; border-top: 1px solid var(--border); }
.workspace { min-width: 0; }
.topbar {
  position: sticky; z-index: 2; top: 0; display: flex; align-items: center; justify-content: space-between;
  min-height: 57px; padding: 8px clamp(16px,3.8vw,54px); gap: 10px;
  border-bottom: 1px solid var(--border); background: rgba(244,239,230,.94); backdrop-filter: blur(9px);
}
.topbar-start, .session { display: flex; align-items: center; gap: 14px; }
.icon-button { min-width: 33px; min-height: 33px; padding: 0; color: var(--secondary); border-color: var(--border); background: transparent; }
.topbar .path { display: flex; gap: 9px; color: var(--muted-foreground); white-space: nowrap; }
.topbar .path strong { color: var(--foreground); font-weight: 570; }
.topbar .session .button { min-height: 32px; }
#updated { display: flex; align-items: center; gap: 7px; color: var(--muted-foreground); font-size: 12px; white-space: nowrap; }
#updated::before { content: ""; width: 5px; height: 5px; border-radius: 50%; background: var(--primary); }
@media (min-width: 841px) {
  .shell { transition: grid-template-columns 210ms var(--ease-out); }
  .shell[data-collapsed] { grid-template-columns: 62px minmax(0,1fr); }
  .shell[data-collapsed] .sidebar { padding-inline: 9px; }
  .shell[data-collapsed] .sidebar .brand { justify-content: center; padding-inline: 0; }
  .shell[data-collapsed] .sidebar a { justify-content: center; padding-inline: 0; }
  .shell[data-collapsed] :is(.brand-label,.nav-label) { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
  .shell[data-collapsed] .rail-footer { display: none; }
}
.content { max-width: 1460px; padding: clamp(28px,3.8vw,52px) clamp(16px,3.8vw,54px) 46px; margin-inline: auto; }
.heading {
  display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: 9px 22px;
  margin-bottom: 23px; padding-bottom: 20px; border-bottom: 1px solid var(--input);
}
.heading h1 { font: 400 clamp(32px,3.75vw,54px)/1.08 var(--serif); letter-spacing: -.053em; }
#view-title:focus { outline: none; }
.heading p { color: var(--muted-foreground); font-size: 12px; }
.heading-title { display: grid; gap: 8px; }
.heading-title p { font-size: 13px; }
#period { white-space: normal; }
.filters {
  display: grid; grid-template-columns: minmax(110px,.65fr) minmax(122px,.75fr) minmax(140px,1.4fr) auto auto;
  align-items: end; gap: 10px; margin-bottom: 22px;
}
#apply { min-width: 93px; }
.refresh-indicator { display: none; }
[data-refreshing] .refresh-indicator { display: inline-block; width: 11px; height: 11px; border: 1.5px solid currentColor; border-right-color: transparent; border-radius: 50%; animation: refresh-spin 650ms linear infinite; }
@keyframes refresh-spin { to { transform: rotate(1turn); } }
.notice { margin-bottom: 13px; padding: 10px 12px; border: 1px solid #d5b2b8; border-radius: var(--radius); background: #f5e7e6; color: var(--primary); }
.login-card .notice { margin: 13px 0 0; }

.report-stage, .grid { display: grid; gap: 16px; margin-bottom: 17px; }
.report-stage { grid-template-columns: minmax(0,1.7fr) minmax(275px,1fr); }
.overview-grid { grid-template-columns: minmax(0,1fr) minmax(0,1.35fr); }
.cost-grid { grid-template-columns: minmax(0,1.12fr) minmax(0,1fr); }
.cost-summary {
  display: grid; grid-template-columns: minmax(0,1.28fr) repeat(3,minmax(0,1fr)); margin: 0 0 17px;
  border: 1px solid var(--border); border-radius: var(--radius); background: var(--card); overflow: hidden;
}
.cost-summary > div { min-width: 0; padding: clamp(12px,1.8vw,24px); }
.cost-summary > div + div { border-left: 1px solid var(--border); }
.cost-summary > div:first-child { background: var(--primary); color: var(--primary-foreground); }
.cost-summary dt { font-size: 12px; font-weight: 610; }
.cost-summary dd { margin-top: 6px; font: 400 clamp(24px,2.72vw,38px)/1.05 var(--serif); font-variant-numeric: tabular-nums; letter-spacing: -.046em; overflow-wrap: anywhere; }
.cost-summary small { display: block; margin-top: 7px; color: var(--muted-foreground); font: 11px/1.45 var(--sans); letter-spacing: 0; }
.cost-summary > div:first-child small { color: #f0dfd9; }
#allocation { display: grid; gap: 13px; }
.allocation-row { min-width: 0; }
.allocation-label { display: flex; justify-content: space-between; gap: 10px; align-items: baseline; font-size: 13px; }
.allocation-label button { padding: 2px 0; text-align: left; }
.allocation-value { font-weight: 570; text-align: right; overflow-wrap: anywhere; }
.allocation-value small { display: inline-block; min-width: 42px; margin-left: 8px; color: var(--muted-foreground); font-weight: 400; }
.allocation-track { height: 4px; margin-top: 6px; border-radius: 2px; background: var(--muted); overflow: hidden; }
.allocation-track span { display: block; height: 100%; min-width: 1px; border-radius: inherit; background: var(--primary); transform-origin: left; }
.allocation-empty { margin: 8px 0 12px; padding: 17px 10px; border-block: 1px solid var(--border); color: var(--muted-foreground); text-align: center; font-size: 12px; }
.record-filters {
  display: flex; flex-wrap: wrap; align-items: center; gap: 5px 7px;
  margin-bottom: 19px; padding: 0 0 8px; border-bottom: 1px solid var(--input);
}
.record-filter {
  display: inline-flex; align-items: center; gap: 7px; min-height: 35px; padding: 5px 8px;
  border: 1px solid transparent; border-radius: var(--radius); background: transparent; color: var(--secondary);
  font-size: 12px; white-space: nowrap; transition: background-color 140ms, border-color 140ms, color 140ms;
}
.record-filter span { color: var(--muted-foreground); font-size: 11px; }
.record-filter:hover { background: var(--muted); }
.record-filter[aria-pressed=true] { background: var(--card); border-color: var(--input); color: var(--primary); font-weight: 620; }
.record-filter[aria-pressed=true] span { color: var(--primary); }
.record-panel th { background: var(--muted); }
.record-panel tbody td { padding-block: 13px; }
.customer-table { margin-bottom: 17px; }
.panel { min-width: 0; padding: clamp(16px,1.8vw,26px); border: 1px solid var(--border); border-radius: var(--radius); background: var(--card); }
.panel-header { display: flex; align-items: flex-start; justify-content: space-between; gap: 9px; margin-bottom: 17px; }
.panel-header h2 { font: 400 22px/1.22 var(--serif); letter-spacing: -.026em; }
.panel-header p { margin-top: 5px; color: var(--muted-foreground); font-size: 11px; }
.trend-panel { display: flex; flex-direction: column; }
.cards { display: grid; grid-template-columns: repeat(2,minmax(0,1fr)); gap: 0 14px; }
.card { display: grid; align-content: start; gap: 5px; min-width: 0; padding: 13px 0 9px; }
.card:first-child { grid-column: 1 / -1; padding: 16px; background: var(--primary); color: var(--primary-foreground); border-radius: var(--radius); }
.card:last-child { grid-column: 1 / -1; border-top: 1px solid var(--border); margin-top: 5px; }
.card-title { font-size: 12px; font-weight: 620; }
.card-value { display: block; font: 400 clamp(24px,2.4vw,35px)/.98 var(--serif); font-variant-numeric: lining-nums tabular-nums; letter-spacing: -.042em; overflow-wrap: anywhere; }
.card:first-child .card-value { font-size: clamp(38px,4vw,54px); }
.card-hint { color: var(--muted-foreground); font-size: 11px; }
.card:first-child .card-hint { color: #f0dfd9; }

.segmented { display: flex; flex: none; padding: 2px; border: 1px solid var(--border); border-radius: var(--radius); background: var(--background); }
.segmented button { border: 1px solid transparent; border-radius: 2px; padding: 3px 8px; color: var(--muted-foreground); background: transparent; font-size: 12px; white-space: nowrap; }
.segmented button:hover { color: var(--primary); }
.segmented button[aria-pressed=true] { background: var(--card); border-color: var(--border); color: var(--primary); font-weight: 620; }
.chart { display: grid; flex: 1; grid-template-columns: max-content minmax(0,1fr); grid-template-rows: minmax(182px,1fr) auto; gap: 0 11px; }
.scale { display: flex; flex-direction: column; justify-content: space-between; text-align: right; color: var(--muted-foreground); font: 11px/1 var(--mono); font-variant-numeric: tabular-nums; }
.plot { position: relative; min-width: 0; overflow: clip; border-bottom: 1px solid var(--border); background: linear-gradient(var(--border),var(--border)) 0 50% / 100% 1px no-repeat; }
#trend-canvas, .points { position: absolute; inset: 0; width: 100%; height: 100%; }
.points { display: flex; align-items: stretch; }
.point { flex: 1; min-width: 0; padding: 0; border: 0; background: transparent; cursor: crosshair; }
.point:focus-visible { outline-offset: -2px; }
.axis { grid-column: 2; display: flex; justify-content: space-between; gap: 4px; padding-top: 9px; color: var(--muted-foreground); font: 11px var(--mono); font-variant-numeric: tabular-nums; }
.chart-output { display: flex; flex-wrap: wrap; align-items: baseline; gap: 3px 11px; min-height: 29px; margin-bottom: 14px; color: var(--muted-foreground); font-size: 12px; }
.chart-output strong { color: var(--primary); font: 400 25px/1 var(--serif); font-variant-numeric: tabular-nums; letter-spacing: -.03em; }
.chart-tooltip {
  position: absolute; top: 8px; left: 4px; z-index: 1; display: grid; gap: 1px; max-width: calc(100% - 8px);
  padding: 6px 9px; border: 1px solid var(--input); border-radius: var(--radius); background: var(--card); color: var(--muted-foreground);
  font-size: 11px; pointer-events: none; opacity: 0; transform: translateY(3px); transition: opacity 115ms, transform 160ms var(--ease-out);
}
.chart-tooltip strong { color: var(--primary); font-size: 12px; font-weight: 620; overflow-wrap: anywhere; }
.chart-tooltip[data-visible] { opacity: 1; transform: translateY(0); }
.chart-empty { position: absolute; inset: 0; display: grid; place-items: center; pointer-events: none; color: var(--muted-foreground); font-size: 12px; }
.chart-empty span { background: var(--card); border: 1px solid var(--border); border-radius: var(--radius); padding: 5px 8px; }

.outcomes-content { display: grid; grid-template-columns: auto minmax(0,1fr); align-items: center; gap: clamp(13px,2vw,26px); }
.outcome-ring {
  --ring-track: #e9dfd0;
  position: relative; isolation: isolate; display: grid; place-content: center; text-align: center;
  width: clamp(98px,9vw,130px); aspect-ratio: 1; border-radius: 50%; background: var(--ring-track);
}
.outcome-ring::before, .outcome-ring::after { content: ""; position: absolute; border-radius: 50%; }
.outcome-ring::before { inset: 9px; z-index: -1; background: var(--card); }
.outcome-ring::after { inset: 0; z-index: -2; background: var(--chart-ring,var(--ring-track)); mask-image: conic-gradient(from -90deg,#000 var(--sweep,100%),transparent 0); }
.outcome-ring strong { font: 400 clamp(24px,2.7vw,38px)/.94 var(--serif); font-variant-numeric: tabular-nums; letter-spacing: -.06em; }
.outcome-ring span { margin-top: 4px; font-size: 10px; color: var(--muted-foreground); }
.outcome-list { display: grid; gap: 5px; width: 100%; }
.outcome-item { display: flex; align-items: center; gap: 7px; color: var(--secondary); font-size: 12px; }
.outcome-item strong { margin-left: auto; color: var(--foreground); font-weight: 620; }
.dot { width: 6px; height: 6px; border-radius: 50%; flex: none; background: var(--tone,#8d8071); }
.success { --tone: var(--outcome-success); }
.running { --tone: var(--outcome-running); }
.failed { --tone: var(--outcome-failed); }
.canceled { --tone: var(--outcome-canceled); }
.unknown { --tone: var(--outcome-unknown); }
.mini { display: grid; grid-template-columns: repeat(2,minmax(0,1fr)); gap: 0 18px; }
.mini div { min-width: 0; padding: 8px 0; border-top: 1px solid var(--border); }
.mini div:last-child { grid-column: 1 / -1; }
.mini dt { color: var(--muted-foreground); font-size: 11px; }
.mini dd { margin-top: 2px; font-weight: 610; overflow-wrap: anywhere; }
.mini small { display: block; color: var(--muted-foreground); font-size: 10px; }
.legacy { display: flex; align-items: baseline; flex-wrap: wrap; gap: 8px; margin-bottom: 17px; padding: 9px 12px; border-left: 2px solid var(--primary); background: #eee4d5; }
.legacy strong { color: var(--primary); font-size: 12px; }
.legacy small { color: var(--muted-foreground); overflow-wrap: anywhere; }

.scroll { overflow: auto; }
table { width: 100%; border-collapse: collapse; font-size: 12px; text-align: left; }
th, td { padding: 10px 8px; border-bottom: 1px solid var(--border); white-space: nowrap; }
th { color: var(--muted-foreground); font-size: 11px; font-weight: 610; background: #f1e9dc; }
tr:last-child td { border-bottom: 0; }
tbody tr:hover { background: #f5ede1; }
tr .empty-cell { padding-block: 23px 18px; color: var(--muted-foreground); text-align: center; }
.is-number { text-align: right; }
.mono { font-family: var(--mono); }
.text-button { padding: 2px; border: 0; border-radius: 2px; background: transparent; color: var(--primary); }
.text-button:hover { text-decoration: underline; text-underline-offset: 3px; }
.cell-sub { display: block; margin-top: 2px; color: var(--muted-foreground); font-size: 10px; }
.status { display: inline-flex; align-items: center; gap: 6px; padding: 2px 7px; border: 1px solid var(--border); border-radius: 2px; color: var(--secondary); font-size: 11px; }
.status .dot { width: 5px; height: 5px; }
.pagination { display: flex; justify-content: flex-end; align-items: center; gap: 10px; margin-top: 10px; color: var(--muted-foreground); font-size: 12px; }
.pagination .button { min-height: 32px; padding: 4px 8px; }
dialog {
  width: min(550px,calc(100% - 28px)); max-height: min(85svh,680px); margin: auto; padding: clamp(16px,2.5vw,28px);
  border: 1px solid var(--input); border-radius: var(--radius); background: var(--card); color: var(--foreground);
}
dialog::backdrop { background: #2e241b75; }
.detail-list { display: grid; grid-template-columns: minmax(86px,auto) minmax(0,1fr); gap: 0 12px; color: var(--secondary); }
.detail-list dt, .detail-list dd { padding-block: 8px; border-bottom: 1px solid var(--border); }
.detail-list dt { color: var(--muted-foreground); }
.detail-list dt:last-of-type, .detail-list dd:last-of-type { border: 0; }
.detail-list dd { overflow-wrap: anywhere; }
.detail-list .mono, .detail-list .text-button { white-space: normal; overflow-wrap: anywhere; text-align: left; }

@keyframes settle-in {
  from { opacity: .68; transform: translateY(7px); }
  to { opacity: 1; transform: translateY(0); }
}
@keyframes fill-in { from { transform: scaleX(0); } to { transform: scaleX(1); } }
@media (prefers-reduced-motion: no-preference) {
  .login-card, .heading, .card, .trend-panel, .outcomes-panel, .cost-summary, .record-panel { animation: settle-in 270ms var(--ease-out) both; }
  .allocation-track span { animation: fill-in 350ms var(--ease-out) both; }
  .card:nth-child(2), .trend-panel { animation-delay: 28ms; }
  .card:nth-child(3), .outcomes-panel { animation-delay: 51ms; }
  .card:nth-child(4) { animation-delay: 73ms; }
  dialog[open] { animation: settle-in 180ms var(--ease-out) both; }
}
@media (prefers-reduced-motion: reduce) {
  .shell, .illustration, .button, .sidebar nav a, .chart-tooltip, .record-filter { transition: none !important; }
  [data-refreshing] .refresh-indicator { animation: none; }
}
@media (min-width: 841px) and (max-width: 1050px) {
  .shell:not([data-collapsed]) { grid-template-columns: 166px minmax(0,1fr); }
}
@media (max-width: 840px) {
  .shell { display: flex; flex-direction: column; }
  .sidebar { position: static; flex-direction: row; flex-wrap: wrap; align-items: center; align-self: stretch; gap: 8px 14px; min-height: 0; padding: 10px 16px; border-right: 0; border-bottom: 1px solid var(--border); }
  .sidebar .brand { padding: 0; }
  .sidebar nav { display: flex; max-width: 100%; overflow: auto; }
  .sidebar nav a { min-height: 34px; padding: 4px 7px; }
  .sidebar .nav-mark { width: 13px; height: 13px; }
  .shell[data-collapsed] .sidebar, .rail-footer { display: none; }
}
@media (max-width: 670px) {
  .topbar { min-height: 48px; }
  .topbar-start, .session { gap: 9px; }
  #updated { display: none; }
  .heading { display: grid; }
  .filters { grid-template-columns: repeat(2,minmax(0,1fr)); }
  .filters .account-field { grid-column: 1 / -1; }
  .report-stage, .overview-grid, .cost-grid { grid-template-columns: minmax(0,1fr); }
  .cost-summary { grid-template-columns: repeat(2,minmax(0,1fr)); }
  .cost-summary > div:nth-child(3) { border-left: 0; }
  .cost-summary > div:nth-child(n+3) { border-top: 1px solid var(--border); }
  .record-filters { gap: 4px; }
  .record-filter { padding-inline: 7px; }
  .record-panel tbody td { padding-block: 0; }
  .report-stage .ledger-panel { grid-row: 1; }
  th, td { padding-inline: 6px; }
  #tasks thead { position: absolute; width: 1px; height: 1px; clip-path: inset(50%); overflow: hidden; white-space: nowrap; }
  #tasks, #tasks tbody { display: block; }
  #tasks tbody tr {
    display: grid; grid-template-columns: minmax(0,1fr) minmax(0,auto);
    grid-template-areas: "time status" "task cost" "account tokens" "action action";
    align-items: start; gap: 5px 9px; padding: 10px 3px; border-bottom: 1px solid var(--border);
  }
  #tasks tbody tr:last-child { border-bottom: 0; }
  #tasks td { padding: 0; border: 0; overflow-wrap: anywhere; white-space: normal; }
  #tasks td:nth-child(1) { grid-area: time; color: var(--muted-foreground); font-size: 12px; }
  #tasks td:nth-child(2) { grid-area: task; font-weight: 600; }
  #tasks td:nth-child(3) { grid-area: account; }
  #tasks td:nth-child(4) { grid-area: status; text-align: right; }
  #tasks td:nth-child(5) { grid-area: tokens; }
  #tasks td:nth-child(5)::before { content: "Tokens "; color: var(--muted-foreground); font-size: 10px; }
  #tasks td:nth-child(6) { grid-area: cost; }
  #tasks td:nth-child(7) { grid-area: action; text-align: right; }
  #tasks .empty-cell { grid-area: 1 / 1 / -1 / -1; padding: 12px 0; }
}
@media (max-width: 720px) {
  .login-shell { grid-template-columns: minmax(0,1fr); grid-template-rows: auto 1fr; }
  .login-art { min-height: 235px; padding: 24px; }
  .illustration { object-position: 51% 64%; }
  .login-content { padding: 26px 20px; }
}
`;
