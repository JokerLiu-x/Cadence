# Cadence 本地预览

Cadence 基于 OpenDesign 工作台，默认使用本机 Pi 1.6.1。安装 Node.js 24 后，双击 `Start Cadence.cmd`。首次运行会安装锁定的工作台依赖和 Pi。原版工作台与 Cadence 的本地项目各自独立。

## 桌面使用

首页可以选择「幻灯片」等创作类型。Cadence 社区沿用现有的预览、作者署名和 Remix 流程。社区内容的创作者和资源许可见作品及附带资料。

要停止 Cadence 开发实例，在 Cadence 目录运行 `node scripts/cadence-start.ts stop`。改完模型配置后先停止，再从同一个 PowerShell 窗口运行 `node scripts/cadence-start.ts`。

## Cadence 模型服务

Cadence 启动器启用托管模式。工作台固定使用本地 Pi 和 `cadence/design`。生成需要 Cadence 网关和账号令牌，其他模型及第三方 API 配置入口关闭。未激活时可浏览项目和社区。

运营方通过 `CADENCE_GATEWAY_URL` 指定 HTTPS API 根地址，须以 `/v1` 结尾。开发联调也可使用本机 HTTP。环境变量 `CADENCE_GATEWAY_TOKEN` 存放用户的 Cadence 令牌。模型供应商密钥只配置在服务器。当前用启动环境变量配置预览版。

服务入口为 `node scripts/cadence-gateway.ts serve`，需要 Node.js 24。设置服务端变量：

- `CADENCE_LEDGER_PATH` 指定持久化的 SQLite 文件。
- 正式计量使用 DeepSeek Flash。将 `CADENCE_UPSTREAM_URL` 设为 `https://api.deepseek.com`，将 `CADENCE_UPSTREAM_MODEL` 设为 `deepseek-flash`，通过 `CADENCE_UPSTREAM_KEY` 配置供应商密钥。本机联调也支持模拟上游。
- `CADENCE_GATEWAY_PORT` 可修改默认端口 7789。服务监听回环地址，公开访问时由 HTTPS 反向代理转发。
- 如果供应商只接受 `max_tokens`，设置 `CADENCE_UPSTREAM_TOKEN_FIELD=max_tokens`。
- `CADENCE_MAX_OUTPUT_TOKENS` 设置单次模型输出上限，默认 4096。生成完整设计稿时，网关和桌面启动器可同步调至 12288，减少文件内容被截断。

`node scripts/cadence-gateway.ts issue` 生成账户 ID 和一次性显示的客户端令牌。`node scripts/cadence-gateway.ts open-wallet <账户ID> <人民币金额>` 一次性设置账户期初金额，`node scripts/cadence-gateway.ts fund <账户ID> <人民币金额>` 为账户手动入账。网关在模型请求前预留人民币金额，收到用量时按量结算，上游明确拒绝时释放预留金额。桌面 daemon 通过 `POST /tasks` 为本次运行注册短期令牌，Pi 用该令牌调用模型。`GET /usage` 返回账户人民币可用余额和用量。用户可以在「用量与余额」调整新任务的预算，默认 ¥0.50。模型成本按 DeepSeek Flash 回传用量及普通工作日费率估算。供应商扣费以其账单为准。

这版使用手动入账，适合联调。真实收款需选定支付商户、定价和支付回调。遇到服务中断，SQLite 账本保留预扣记录，运营方可按供应商记录核对。浏览、手动编辑和导出可使用本地工作台。

## 运营后台

在网关进程中设置独立的 `CADENCE_ADMIN_TOKEN`，然后打开 `http://127.0.0.1:7789/admin`。生成令牌的命令为 `node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"`。后台保持只读，管理员令牌只在页面内存中使用。服务器部署时可通过 SSH 本地端口转发访问，客户反向代理只转发客户所需的 API 路径，后台路径留在回环网络。

后台支持按北京时间、项目类型和账户 ID 查看模型成本、Tokens、任务结果、供应商拒绝、余额拦截和待结算预留。成本趋势按任务启动日期归集，任务重试归于原任务。请求数包含供应商明确拒绝的请求，模型成本只累计已收到的用量。运营页的手动入账是模型账本流水，按入账时间及账户筛选。原有账本在启动时自动增加统计表。旧记录的已知用量可查询，类型和结果缺失时保留未知。只保存请求状态的早期记录单列请求数，无法从该记录恢复 Tokens 或模型成本。

后台分析只使用项目类型、任务标识、账户 ID、状态和用量等结构化数据。未结算记录保留为待核对，超过 15 分钟会单独计数。账户模型成本和预览账本金额均采用供应商成本口径。客户售价、支付和毛利应在独立销售账本中结算。

## 来源

软件来源及适用许可证见 `NOTICE` 和 `LICENSE`。社区资源及模板原署名保留。
