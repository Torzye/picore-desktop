# Changelog

All notable changes to **PiCore Desktop** will be documented in this file.

## [v0.2.7] - 2026-12-16

### Added
- **Mem0 语义向量记忆可视化配置面板**：在「设置 → 记忆」中为 Mem0 新增简约折叠式配置抽屉，不再依赖系统环境变量：
  - **提炼模型（Chat）**：支持一键复用已在「直连 API」配置好的模型连接，也支持自定义 OpenAI 兼容接口。
  - **向量模型（Embedding）**：内置硅基流动（`BAAI/bge-m3`）、OpenAI（`text-embedding-3-small`）、智谱（`embedding-3`）、Ollama 本地（`nomic-embed-text`）与自定义预设，保存后即时生效并落盘持久化。

## [v0.2.6] - 2026-12-16

### Fixed
- **修复桌面版一键安装外部 CLI 提示「宿主 npm 不可用」**：新增 `server/node-runtime.ts`，在 Electron 打包环境下自动定位宿主真实的 `node.exe` 与 `npm-cli.js`（兼容标准安装、NVM、Scoop 与 `PATH`），彻底修复 Codex、DeepSeek Harness (DSH)、Claude Code 等 CLI 一键安装与 JS 入口启动问题。

## [v0.2.5] - 2026-12-16

### Fixed
- **净化初次安装时的模型选择器列表**：未安装/未启用的外部 CLI（如 Codex）与尚未填写密钥的直连 API 占位项不再默认出现在模型选择器左侧栏；全新安装时仅保留「外部 CLI +」与「直连 API +」两个连接入口，配置完成后自动显示对应来源。

## [v0.2.4] - 2026-12-16

### Fixed
- **校准顶部标题栏窗口控制按钮高度与对齐**：将 Electron `titleBarOverlay.height` 精确匹配顶部栏内部高度（`28px`），使最小化、窗口化、关闭按钮与左侧深色模式、设置图标严格处于同一水平中线，且悬停热区完全收束在顶部栏边界内不再向下溢出。

## [v0.2.3] - 2026-12-16

### Improved
- **一体化无边框标题栏**：移除 Windows 默认双层顶栏，采用 Electron `titleBarStyle: 'hidden'` + `titleBarOverlay` 将最小化、窗口化、关闭按钮原生融合进「这台电脑」顶部栏最右侧，并将深色模式切换与设置按钮紧贴排列在最小化左侧，支持拖拽移动与双击最大化。

## [v0.2.2] - 2026-12-16

### Fixed
- **修复桌面版启动时 `Cannot find package 'playwright'` 崩溃**：将 `server/background-browser.ts` 中的 `playwright` 改为按需动态加载（lazy import），启动速度更快且不再因未打包浏览器依赖而闪退。

## [v0.2.1] - 2026-12-16

### Added & Improved
- **三层作用域审批体系（`server/approval-scope.ts`）**：引入「**允许一次** / **允许本轮（`acceptForTurn`）** / **允许本会话（`acceptForSession`）**」三层授权机制。
- **细粒度 Scope Key 自动放行**：按命令前缀（如 `bash:npm test`）、文件目录（如 `write:src/`）、MCP 服务与外部应用分别记录作用域白名单；本轮授权在任务结束后自动清空回收，轨迹面板记录 `approval.auto_granted` 审计节点。
- **高危破坏性命令保护**：自动识别 `rm -rf`、`del /f`、`git push --force`、`git reset --hard`、`curl | sh` 等高危命令，底部审批卡亮红色高危警示且强制**仅限单次授权**（禁止加入本轮/本会话白名单）。

## [v0.2.0] - 2026-12-16

### Added & Improved
- **多驱动统一事件归一化层（`server/turn-events.ts`）**：引入 Adapter 模式，将直连 API（`pi-driver`）、Codex App Server（`codex-driver`）与外部 CLI（Claude Code / DSH）返回的工具调用、任务规划与阶段正文统一映射为标准 `plan.updated`、`tool.start(category, summary)` 与分段 `content.snapshot` 事件。
- **交错式任务时间线 UI**：
  - 顶部双胶囊控制栏：左侧「总耗时」折叠开关 + 右侧实时「`X/Y 步` 任务规划清单」胶囊（支持勾选完成 / 进行中 / 待办状态实时切换）。
  - 连续工具调用自动按类别聚合成紧凑折叠行（如 `已探索文件、已执行命令、已编辑文件 >`），点开才看每条明细。
  - 阶段性进度汇报正文自然穿插在工具组之间，子智能体 / 隐私脱敏 / 中途插话以独立里程碑摘要条呈现。
  - 思维链（Reasoning）始终收纳在独立限高滚动暗盒（`max-height: 210px`）中，长任务绝不刷屏。

## [v0.1.0] - 2026-12-16

### Added
- **Electron 桌面端首发**：内置 PiCore TypeScript 服务（本地 `127.0.0.1` 随机空闲端口）、单实例锁、系统托盘后台常驻与本地数据目录持久化（`%APPDATA%/PiCore/data`）。
- **多智能体与长任务内核**：基于 `Pi Durable` + `SQLite WAL` 的多 Bot 协作、动态临时匿名子智能体（`run_subagents`）、混合中途插话（`steer` + `root.abort()`）与排队双模式。
- **底部交互式审批卡与提问卡**：工具审批（`strict` / `supervised` / `workspace-auto` 三档）与 `ask_user` 提问卡统一收束至底部 Dock 区域。
- **本地隐私脱敏网关**：支持邮箱、手机号、API Key 与自定义敏感词保险箱，发送前本地替换占位符、返回后本地无感还原。
- **自定义扩展中心**：统一管理内置/全局 Skills、Plugins 与 MCP 服务器，支持 Bot 通过 `skill_install` / `plugin_install` / `mcp_connect` 自然语言审批安装。
- **全新 Bot 编辑抽屉与侧边栏状态徽章**：重构为横向胶囊标签卡片抽屉；侧边栏会话实时展示执行中、等待审批、等待回复与完成未读蓝点状态。
