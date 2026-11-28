# Cadence

Cadence 是一个本地 AI 设计工作台，可用于制作幻灯片、网页原型和设计稿。桌面端通过本机 Pi 执行设计任务，由 Cadence 网关转发模型请求并记录任务用量和预算。

## 运行本地预览

安装 Node.js 24 后，在 Windows 上双击 [Start Cadence.cmd](Start%20Cadence.cmd)。首次启动会安装工作区依赖和 Pi。

本地预览支持浏览社区示例和编辑项目。使用 AI 生成需要配置 Cadence 网关地址和账号令牌。启动、网关部署及用量结算说明见 [本地预览指南](CADENCE.md)。此版本的余额采用手动入账，面向开发联调。

## 来源与许可

Cadence 基于 [OpenDesign v0.27.2](https://github.com/nexu-io/open-design/tree/open-design-v0.27.2) 修改。原版工作台的开发文档与设计资料见 [上游 README](https://github.com/nexu-io/open-design/blob/open-design-v0.27.2/README.md) 和 [来源索引](docs/references.md)。

项目使用 [Apache License 2.0](LICENSE)，详见 [NOTICE](NOTICE)。社区作品保留原作者署名及随附许可。独立授权的模板和技能继续遵守各自许可，包括 [guizang-ppt](design-templates/guizang-ppt)（MIT，@op7418）、[html-ppt](design-templates/html-ppt)（MIT，@lewislulu）和 [web-clone](skills/web-clone)（MIT，@Jane-xiaoer）。
