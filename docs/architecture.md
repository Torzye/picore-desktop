# PiCore 第一版架构

本工程重新编写。参考对象为 OpenMausBot 0.1.181 的源码和仓库截图，不读取或复用旧 PiCore 工程；不采用 ui-ux-pro-max 生成的方案。

```mermaid
flowchart TD
    UI[React Web / 配对手机] -->|HTTP + device cookie| API[Express 准入与所有权检查]
    API -->|sendId 去重 / 先落库| Q[SQLite turns 队列]
    Q --> R[每会话串行 / 全局并发 4]
    R --> C[Bot 指令 + 分区记忆 + 引擎内会话历史]
    C --> PI[Pi Driver / Pi Durable + Pi AI]
    C --> CLI[Codex Driver / stdio JSON-RPC]
    PI --> G[工具目录 + 权限 broker]
    CLI --> G
    G --> A[精确参数审批]
    A --> T[记忆 / 文档 / 分派 / MCP]
    T --> DB[(SQLite + 效果回执)]
    PI --> E[归一化事件 / 先持久化]
    CLI --> E
    E -->|SSE + sequence replay| UI
```

## 准入和运行

`server/index.mjs` 处理来源检查、工作区归属和配对身份。浏览器收到 HttpOnly SameSite=Strict cookie。设备 token 只存哈希。宿主配置只能在本地 owner 页面操作；访客可以体验自己工作区的演示工具，不能启动 CLI 或使用宿主模型 Key。

`runtime.enqueue` 用 workspace + sendId 唯一索引防重复，把用户消息和 queued turn 一起提交。`pump` 保证同 thread 不并行，暂停／中断任务构成顺序屏障。不同 thread 最多 4 个 active turn；等待审批的任务也计入这个上限。

模型决定工具和分派意图。程序检查具体工具名、参数、记忆范围与 Bot 权限。不是靠系统提示词限制跨 Bot 私有资料读取。每个 Bot 的所有会话也都限定其 session_search 范围。

## 过程和回复

Driver 将提供商公开输出归一化为 `content.delta` / `content.snapshot`，并区分 `assistant_text` 与 `reasoning_text`。工具记录另外保存 start/end；审批保存 required/resolved。快照是同一个 item 的完整当前文字，前端替换该 item，而不是重复追加。

`Process` 展示公开 reasoning 和执行日志，任务结束后自动收起，计时来源为持久化 started/finished。用时包括等待审批的时间。正文放在普通消息区。界面显示的不是完整隐藏思维链，也不做虚构的思维树。

`emit` 先写 events，再发事件总线。SSE 只读取当前 workspace，并按 seq 补发。撤销设备后拒绝其新请求，已有 SSE 在下一次事件／心跳关闭。

## Pi Durable 与外层职责

每个 PiCore thread 对应一个 Durable SQLite 会话。模型入口使用 pi-ai Provider，支持三类协议。注册自有工具扩展，未直接装载 unrestricted CodingTools。每次模型请求重新渲染 workspace section，从数据库读取权限内记忆。历史模型消息与工具观察由 Durable 维护。

压缩设置按配置的 contextWindow 计算预留输出、近期保留和后台提前触发额度。压缩不改聊天展示表。手动压缩也在 Durable 原生会话执行。

Durable 的 requestId 固定为 PiCore turn ID；失败重试、工具阶段和部分输出由 Durable 存储。外层队列、权限、记忆分类、设备与 UI 不由 Durable 提供。API 请求的上下文预算取决于用户填写的模型规格，不会自动准确发现任意兼容端点的真实上限。

## 跨 Bot 与定时

delegate_task 在后端创建接收者 turn，保存 root_id 和 parent_id。工具立即返回任务回执；子任务独立推进。第一版不开放子任务递归分派。完成消息与 task_reports 发件标记同事务保存。发件过程使用稳定 sendId 和 inbox ID，即使提交回报后重启也不会重复跟进。

定时器扫描持久化 next_run，过期任务启动新会话，恢复时不补跑每个错过的周期。它不是 Gmail 或 QQ 监听器，没有配置的外部信息不会被自动接收。

## 参考入口

- [OpenMausBot 仓库与总体架构](https://github.com/milind-soni/OpenMausBot)
- [原项目主题](https://github.com/milind-soni/OpenMausBot/blob/main/src/styles.css)
- [原项目 Codex Driver](https://github.com/milind-soni/OpenMausBot/blob/main/server/drivers/codex.ts)
- [原项目受限 CLI 配置](https://github.com/milind-soni/OpenMausBot/blob/main/server/drivers/codex-guest.ts)
- [原项目记忆文档](https://github.com/milind-soni/OpenMausBot/blob/main/docs/memory.md)
- [Pi Durable](https://github.com/earendil-works/pi/tree/main/packages/durable)

`reference/` 保留本次只读审阅的上游材料，带上游许可证；运行时不加载这些文件。
