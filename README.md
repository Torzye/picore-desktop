# PiCore Desktop

**PiCore** 是一款本地优先（Local-First）的多智能体 AI 个人工作台桌面应用，基于 **TypeScript + React 19 + Vite 8 + Express 5 + SQLite WAL + Pi Durable + Electron** 构建。

> 🌐 **在线公网体验版**：[https://picore.torzye.online](https://picore.torzye.online)（内置 DeepSeek 演示模型与云端 Linux `bwrap` 隔离沙箱，免安装即开即用）  
> 💻 **桌面完整版（本仓库）**：无额度限制、支持本机 CLI 引擎（Codex / Claude Code）、本地文件与终端执行、Composio 外部应用 OAuth 授权、本地 `stdio` / `Streamable HTTP` MCP 以及系统托盘后台常驻定时任务。

---

## 核心特性

- **多引擎统一调度**：支持直连 API（DeepSeek / OpenAI / Anthropic / 自定义 OpenAI-Compatible）与本机 CLI 引擎（Codex App Server / Claude Code 等），底层由 `Pi Durable` 提供持久化断点恢复与自动上下文压缩。
- **动态匿名子智能体（Subagents）**：主 Bot 面对复杂长任务时可自主派生 1–3 个临时匿名子智能体并行处理（`readonly` / `branch` / `isolated` 隔离工作区），汇总结果后自动销毁。
- **混合 Steer（中途插话）+ 双队列**：任务运行中支持实时插话纠偏（工具边界无感注入 / 纯文本期原生 `root.abort()` 即时改道）或切换为顺序排队等待。
- **底部审批卡 & 交互提问卡**：写文件、执行命令、创建定时任务、安装扩展等敏感操作自动挂起，在底部 Dock 弹出审批卡由人工逐次或按会话授权；支持 `ask_user` 交互式提问卡。
- **本地隐私脱敏网关（Privacy Redaction）**：在请求离开本机发往云端模型前，自动将邮箱、手机号、API Key 与自定义敏感词替换为临时编码（如 `{{EMAIL_xxxx}}`），返回后本地无感还原。
- **自定义扩展中心（Plugins / Skills / MCP）**：支持可视化管理内置/全局技能、插件与 MCP 服务器，并配备 `plugin_install`、`skill_install`、`mcp_connect` 工具让 Bot 通过自然语言审批安装。
- **桌面端原生体验**：Electron 系统托盘常驻、单实例锁、本地 SQLite WAL 数据完全存储在 `%APPDATA%/PiCore/data`，关窗后定时巡检与简报任务持续在后台运行。

---

## 公网体验版 vs 桌面完整版

| 能力维度 | 公网体验版（`picore.torzye.online`） | 桌面完整版（`picore-desktop`） |
| --- | --- | --- |
| 访问方式 | 浏览器直开，零安装 | Windows 安装包（`.exe`）/ 绿色版（`.zip`） |
| 模型与额度 | 内置 DeepSeek 演示额度 + 支持自带临时 Key | 完全使用自有 API Key 或本机订阅 CLI，无平台额度限制 |
| 本地 CLI 引擎（Codex / Claude） | 关闭（公网安全隔离） | **完整支持** |
| 编码与终端执行 | 云端 Linux `bwrap` 隔离沙箱 | **本机工作目录完整读写与终端执行** |
| 外部应用授权（Composio） | 仅展示目录 | **完整支持 OAuth 授权（Gmail / GitHub / Google Drive 等）** |
| MCP 服务器 | 远程公网 HTTPS `Streamable HTTP` | **Streamable HTTP + 本机 localhost / stdio MCP** |
| 数据存储 | 访客隔离工作区 | **100% 本地 SQLite WAL，隐私不离机** |

---

## 本地开发与打包

环境要求：**Node.js >= 24**

```bash
# 1. 安装依赖
npm install

# 2. 构建并启动 Electron 桌面端开发预览
npm run desktop:dev

# 3. 打包 Windows 安装包（.exe）与绿色压缩包（.zip），产物输出在 release/ 目录
npm run desktop:pack
```

---

## 版本演进

详见 [CHANGELOG.md](./CHANGELOG.md)。

## License

MIT
