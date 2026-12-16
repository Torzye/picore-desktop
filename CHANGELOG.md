# Changelog

All notable changes to **PiCore Desktop** will be documented in this file.

## [v0.1.0] - 2026-12-16

### Added
- **Electron 桌面端首发**：内置 PiCore TypeScript 服务（本地 `127.0.0.1` 随机空闲端口）、单实例锁、系统托盘后台常驻与本地数据目录持久化（`%APPDATA%/PiCore/data`）。
- **多智能体与长任务内核**：基于 `Pi Durable` + `SQLite WAL` 的多 Bot 协作、动态临时匿名子智能体（`run_subagents`）、混合中途插话（`steer` + `root.abort()`）与排队双模式。
- **底部交互式审批卡与提问卡**：工具审批（`strict` / `supervised` / `workspace-auto` 三档）与 `ask_user` 提问卡统一收束至底部 Dock 区域。
- **本地隐私脱敏网关**：支持邮箱、手机号、API Key 与自定义敏感词保险箱，发送前本地替换占位符、返回后本地无感还原。
- **自定义扩展中心**：统一管理内置/全局 Skills、Plugins 与 MCP 服务器，支持 Bot 通过 `skill_install` / `plugin_install` / `mcp_connect` 自然语言审批安装。
- **全新 Bot 编辑抽屉与侧边栏状态徽章**：重构为横向胶囊标签卡片抽屉；侧边栏会话实时展示执行中、等待审批、等待回复与完成未读蓝点状态。
