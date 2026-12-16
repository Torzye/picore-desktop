import { id, now, json, parse, hash } from './store.ts';
import { turnModel } from './model-options.ts';
import { piPermissionMode } from '../shared/pi-permissions.ts';
import { installPlugin, installSkill, isPrivateMcpHost } from './customizations.ts';
import { classifyTool } from './turn-events.ts';
import { classifyApprovalScope } from './approval-scope.ts';
import { isExternalTool, isIntegrationTool, isLocalControlTool } from '../shared/integrations.ts';
import { readSharedSkill } from './shared-skills.ts';
import { codingDirectory } from './artifact-files.ts';
import { codingToolDefinitions, isCodingTool, codingToolAvailable, executeCodingTool } from './coding-tools.ts';
import { sandboxEnabled } from './coding-sandbox.ts';
import { backgroundToolDefinitions, backgroundReadTools, isBackgroundTool } from './background-browser.ts';
import { canRecall, searchHistory, visibleMemory } from './history-recall.ts';
import { subagentToolDefinition, runEphemeralSubagents } from './subagents.ts';
const object = (properties, required = []) => ({
  type: 'object',
  properties,
  required,
  additionalProperties: false,
});
const str = (description) => ({ type: 'string', description });
const sharedSkillTool = {
  name: 'shared_skill_read',
  description: '读取已列出的本机共享技能及其配套文本文件。省略 file 时读取 SKILL.md。',
  parameters: object({ skill: str('来源/技能名'), file: str('技能目录内的相对路径') }, ['skill']),
};
const planStatuses = ['pending', 'in_progress', 'completed'];
export const toolDefinitions = [
  ...codingToolDefinitions,
  ...backgroundToolDefinitions,
  {
    name: 'update_plan',
    description: '保存本轮任务的完整计划和进度。适用于需要多个实质步骤的任务，可先调查再制定计划。按实际进度更新，最多一个步骤进行中。',
    parameters: object({
      plan: {
        type: 'array',
        minItems: 1,
        maxItems: 12,
        items: object({
          step: { type: 'string', minLength: 1, maxLength: 240 },
          status: { type: 'string', enum: planStatuses },
        }, ['step', 'status']),
      },
    }, ['plan']),
  },
  {
    name: 'memory_search',
    description: '检索你有权限读取的记忆。私有记忆只能读取自己的。',
    parameters: object({ query: str('关键词；空字符串列出最近记忆') }, ['query']),
  },
  {
    name: 'memory_save',
    description:
      '保存长期有用的资料，系统将要求用户确认。profile 是用户偏好，longterm 是稳定事实，shared 是团队资料，private 是本 Bot 笔记。',
    parameters: object(
      {
        scope: { type: 'string', enum: ['profile', 'longterm', 'shared', 'private'] },
        title: str('简短标题'),
        content: str('待记忆内容'),
      },
      ['scope', 'title', 'content'],
    ),
  },
  {
    name: 'artifact_create',
    description: '把 Markdown 或其他纯文本文件保存到资料空间，需用户批准。CSV、TSV、JSON、TXT 等交付物可指定文件名。',
    parameters: object({
      title: str('文档标题'),
      content: str('完整文本内容'),
      filename: str('可选，带扩展名的纯文本文件名，例如 明细.csv'),
    }, ['title', 'content']),
  },
  {
    name: 'app_create',
    description:
      '保存 Bot 构建的网页应用草稿，需用户批准。提供完整单文件 HTML，可内联 CSS 和 JavaScript，不可依赖外部资源。用户在 PiCore 预览后选择发布。',
    parameters: object({ title: str('应用名称'), content: str('完整的 HTML 文档') }, [
      'title',
      'content',
    ]),
  },
  { name: 'team_list', description: '列出可以分派任务的团队成员。', parameters: object({}) },
  {
    name: 'delegate_task',
    description:
      '向另一个 Bot 分派独立任务。目标未配置模型时，本次可复用发起方的直连 API 模型。返回任务 ID；完成后写入收件箱并跟进原会话。不会同步等候。',
    parameters: object({ bot_id: str('成员 ID'), task: str('完整目标和必要上下文') }, [
      'bot_id',
      'task',
    ]),
  },
  subagentToolDefinition,
  {
    name: 'session_search',
    description: '搜索本 Bot 的历史对话，不可读取其他 Bot 私有会话。',
    parameters: object({ query: str('搜索关键词') }, ['query']),
  },
  { name: 'current_time', description: '读取宿主的当前时间。', parameters: object({}) },
  {
    name: 'routine_create',
    description:
      '在当前工作区的「自动化/定时」面板中直接创建一条定时自动化任务（需用户批准）。创建后立即出现在左侧「自动化/定时」列表中。',
    parameters: object(
      {
        title: str('定时任务名称，例如 每日工作巡检简报'),
        prompt: str('每次定时触发时自动发给 Bot 执行的完整提示词'),
        interval_minutes: {
          type: 'number',
          description: '执行间隔（分钟），范围 5 到 10080，例如 60 表示每小时、1440 表示每天',
        },
      },
      ['title', 'prompt', 'interval_minutes'],
    ),
  },
  {
    name: 'ask_user',
    description:
      '在需求不明确或需要用户做关键决策时，弹出交互式提问卡向用户确认（支持预设选项或自定义输入）。',
    parameters: object(
      {
        question: str('向用户提出的问题，简洁明确'),
        options: {
          type: 'array',
          description: '可选的快捷选项列表（2–5 个短选项，用户也可选择自定义输入）',
          items: { type: 'string' },
        },
      },
      ['question'],
    ),
  },
  {
    name: 'plugin_install',
    description:
      '通过自然语言为 PiCore 工作区安装扩展插件（需用户批准），安装后立即显示在左侧「自定义 → 插件」面板中。',
    parameters: object(
      {
        name: str('插件名称，例如 SQLite Visualizer 或 GitHub PR Assistant'),
        description: str('一句话说明插件提供的核心能力'),
        category: str('插件分类，例如 开发工具、效率协作、数据可视化'),
        source: str('来源说明或地址，例如 Agent 安装 或 GitHub 仓库链接'),
      },
      ['name', 'description'],
    ),
  },
  {
    name: 'skill_install',
    description:
      '通过自然语言为 PiCore 安装全局 Skill（需用户批准），安装后立即显示在左侧「自定义 → 技能」中（带「全局」标签），并自动对工作区所有 Bot 生效。',
    parameters: object(
      {
        slug: str('技能短标识（不含斜杠），例如 code-review 或 sql-optimizer'),
        description: str('一句话描述该技能的触发场景与能力'),
        instructions: str('完整的技能执行规范与步骤说明（SKILL.md 正文）'),
      },
      ['slug', 'description', 'instructions'],
    ),
  },
  {
    name: 'mcp_connect',
    description:
      '通过自然语言为 PiCore 接入一个支持 Streamable HTTP 的外部 MCP 服务器（需用户批准），接入后自动读取工具并显示在左侧「自定义 → MCP 服务器」中。',
    parameters: object(
      {
        url: str('MCP 服务器的 Streamable HTTP 完整地址，例如 https://example.com/mcp'),
      },
      ['url'],
    ),
  },
];
export const defaultPolicy = {
  read: 'allow',
  write: 'ask',
  edit: 'ask',
  bash: 'ask',
  background_browser_open: 'allow',
  background_browser_read: 'allow',
  background_browser_screenshot: 'allow',
  background_browser_click: 'ask',
  background_browser_fill: 'ask',
  update_plan: 'allow',
  memory_search: 'allow',
  team_list: 'allow',
  session_search: 'allow',
  current_time: 'allow',
  shared_skill_read: 'allow',
  memory_save: 'ask',
  artifact_create: 'ask',
  app_create: 'ask',
  delegate_task: 'ask',
  run_subagents: 'allow',
  routine_create: 'ask',
  ask_user: 'allow',
  plugin_install: 'ask',
  skill_install: 'ask',
  mcp_connect: 'ask',
};
export function availableTools(runtime, turn) {
  const bot = runtime.store.get('SELECT permissions FROM bots WHERE id=? AND workspace=?',
    turn.bot_id, turn.workspace);
  return [...toolDefinitions, ...runtime.mcp.list(turn.workspace), ...runtime.integrations.tools(turn),
    ...(runtime.sharedSkills?.get(turn)?.size ? [sharedSkillTool] : []),
    ...(runtime.localControl?.tools(turn) || [])]
    .filter((tool) => toolPermission(runtime.store, turn, bot, tool.name) !== 'deny');
}

export function toolPermission(store, turn, bot, name) {
  if (isCodingTool(name) &&
      (turn.engine !== 'pi' || (turn.workspace !== 'local' && !sandboxEnabled()) || !codingToolAvailable(name))) return 'deny';
  if (isBackgroundTool(name) && (turn.engine !== 'pi' || turn.workspace !== 'local')) return 'deny';
  if (name === 'update_plan' && turn.engine !== 'pi')
    return 'deny';
  if (name === 'run_subagents' && (turn.engine !== 'pi' || turn.isSubagent))
    return 'deny';
  const configured = parse(bot?.permissions, {})[name];
  const defaultDecision = defaultPolicy[name];
  if (configured === 'deny') return 'deny';
  if (turn.engine === 'pi') {
    const mode = piPermissionMode(store, turn.workspace, turn.bot_id);
    if (mode === 'read-only' && (defaultDecision !== 'allow' || isBackgroundTool(name)))
      return 'deny';
    if (isExternalTool(name)) return 'ask';
    if (name === 'bash') return 'ask';
    if (mode === 'strict' && (defaultDecision === 'ask' || name === 'background_browser_open')) return 'ask';
    if (isBackgroundTool(name)) {
      if (mode === 'workspace-auto') return 'allow';
      if (configured === 'ask') return 'ask';
      return backgroundReadTools.has(name) ? 'allow' : 'ask';
    }
    if (mode === 'workspace-auto' && ['write', 'edit', 'app_create', 'artifact_create'].includes(name))
      return 'allow';
  }
  if (isIntegrationTool(name) || isLocalControlTool(name)) return 'ask';
  return configured || defaultDecision || 'ask';
}
export function visibleMemories(store, workspace, botId, query = '', { includeCaptured = true } = {}) {
  return store
    .all(
      `SELECT m.*, o.thread_id AS source_thread_id,o.message_id AS source_message_id
       FROM memories m LEFT JOIN memory_origins o ON o.memory_id=m.id
       WHERE m.workspace=? AND (scope!='private' OR bot_id=?) AND ${visibleMemory('m')}
       ${includeCaptured ? '' : 'AND o.memory_id IS NULL'} ORDER BY updated DESC`,
      workspace,
      botId,
    )
    .filter((m) => !query || `${m.title} ${m.content}`.toLowerCase().includes(query.toLowerCase()))
    .slice(0, 30);
}
export async function executeTool(runtime, turn, name, args, callId, signal) {
  signal?.throwIfAborted();
  const { store } = runtime;
  const effectId = `${turn.id}:${callId}`;
  const existing = store.get('SELECT * FROM effects WHERE id=?', effectId);
  if (existing) {
    if (existing.tool !== name) throw Error('工具调用 ID 已使用');
    if (isLocalControlTool(name)) return { error: '这次本机操作已经处理，请先重新观察界面。' };
    return parse(existing.result);
  }
  const bot = store.get(
    'SELECT * FROM bots WHERE id=? AND workspace=?',
    turn.bot_id,
    turn.workspace,
  );
  if (!bot) throw Error('Bot 已不存在');
  const definition =
    (name === sharedSkillTool.name ? (runtime.sharedSkills?.get(turn)?.size ? sharedSkillTool : null) :
    toolDefinitions.find((t) => t.name === name) || (isLocalControlTool(name)
      ? runtime.localControl?.tools(turn).find((tool) => tool.name === name) : isIntegrationTool(name)
      ? runtime.integrations.tools(turn).find((tool) => tool.name === name)
      : runtime.mcp.definition(turn.workspace, name)));
  if (!definition) throw Error('工具未开放');
  const properties = definition.parameters.properties || {};
  if (!args || typeof args !== 'object' || Array.isArray(args)) throw Error('工具参数无效');
  for (const key of definition.parameters.required || [])
    if (args[key] === undefined) throw Error(`缺少参数 ${key}`);
  for (const [key, value] of Object.entries(args)) {
    const p = properties[key];
    if (!p && definition.parameters.additionalProperties === false) throw Error(`无效参数 ${key}`);
    if (p?.type === 'string' && typeof value !== 'string') throw Error(`参数 ${key} 必须为文本`);
    if (p?.type === 'number' && !Number.isFinite(value)) throw Error(`参数 ${key} 必须为数字`);
    if (p?.type === 'boolean' && typeof value !== 'boolean') throw Error(`参数 ${key} 必须为布尔值`);
    if (p?.enum && !p.enum.includes(value)) throw Error(`参数 ${key} 无效`);
  }
  if (json(args).length > 100000) throw Error('工具内容超出大小限制');
  if (name === 'artifact_create' && args.filename !== undefined &&
      (args.filename.startsWith('.') || !/^[^<>:"/\\|?*\u0000-\u001f]{1,160}$/u.test(args.filename) ||
        !/\.(md|txt|csv|tsv|json|xml|yaml|yml|log|svg|css|js|sql|patch)$/i.test(args.filename)))
    throw Error('请提供带扩展名的纯文本文件名');
  if (
    name === 'app_create' &&
    (!args.title.trim() || args.title.length > 120 || !/<(?:html|body|main)\b/i.test(args.content))
  )
    throw Error('请提供应用名称和完整的 HTML 页面');
  const policy = toolPermission(store, turn, bot, name);
  let localPermit;
  const { category, summary } = classifyTool(name, args);
  runtime.emit(turn, 'tool.start', { name, args, callId, category, summary });
  if (policy === 'deny')
    return runtime.toolResult(turn, effectId, name, {
      error: '此 Bot 无权使用该工具，请尝试其他方案。',
    });
  if (policy === 'ask') {
    let allowed;
    if (isLocalControlTool(name)) {
      localPermit = await runtime.localControl.authorize(turn, definition, args, runtime.approveChoice.bind(runtime));
      allowed = !!localPermit;
      if (localPermit) signal = signal ? AbortSignal.any([localPermit.signal, signal]) : localPermit.signal;
    } else {
      const scope = classifyApprovalScope(name, args);
      if (scope.risk !== 'high' && runtime.hasGrant(turn, scope.scopeKey)) {
        allowed = true;
        runtime.emit(turn, 'approval.auto_granted', {
          tool: name,
          scopeKey: scope.scopeKey,
          scopeLabel: scope.scopeLabel,
        });
      } else {
        const approvalArgs = {
          ...(name === 'bash' ? { ...args, workspace: codingDirectory(store, turn) } : args),
          _scopeLabel: scope.scopeLabel,
          _risk: scope.risk,
        };
        const requestHash = isExternalTool(name)
          ? hash(json([name, definition.authorization, args])).slice(0, 24)
          : hash(json(approvalArgs)).slice(0, 12);
        const decision = await runtime.approveChoice(
          turn,
          `${effectId}:${requestHash}`,
          name,
          approvalArgs,
          signal,
          scope.options,
        );
        allowed = ['accept', 'acceptForTurn', 'acceptForSession'].includes(decision);
        if (decision === 'acceptForTurn' || decision === 'acceptForSession') {
          runtime.recordGrant(turn, scope.scopeKey, decision);
        }
      }
    }
    signal?.throwIfAborted();
    if (!allowed)
      return runtime.toolResult(turn, effectId, name, {
        error: isLocalControlTool(name)
          ? '用户拒绝了这项本机操作。请勿重复请求相同操作，向用户说明进度。'
          : '用户拒绝本次操作。不要重复请求相同操作，请解释或选择其他方案。',
      });
    const current = store.get('SELECT permissions FROM bots WHERE id=? AND workspace=?', turn.bot_id, turn.workspace);
    if (!current || toolPermission(store, turn, current, name) === 'deny')
      return runtime.toolResult(turn, effectId, name, { error: '工具权限已变更，请重新提交任务。' });
  }
  let result;
  if (isBackgroundTool(name)) {
    try {
      result = await runtime.backgroundBrowser.call(turn, name, args, signal);
    } catch (error) {
      signal?.throwIfAborted();
      result = { error: error.message };
    }
    return runtime.toolResult(turn, effectId, name, result);
  }
  if (isCodingTool(name)) {
    try {
      result = await executeCodingTool(store, turn, name, args, callId, signal ?? new AbortController().signal);
    } catch (error) {
      signal?.throwIfAborted();
      result = { error: error.message, ...(error.code ? { code: error.code } : {}) };
    }
    return runtime.toolResult(turn, effectId, name, result);
  }
  // Persistent effects and the idempotency receipt share one SQLite transaction.
  if (name === 'ask_user') {
    const question = String(args.question || '').trim().slice(0, 600);
    const options = Array.isArray(args.options)
      ? args.options.map((item) => String(item || '').trim().slice(0, 120)).filter(Boolean).slice(0, 6)
      : [];
    if (!question) return runtime.toolResult(turn, effectId, name, { error: '请提供明确的提问内容。' });
    const choice = await runtime.approveChoice(
      turn,
      effectId,
      'ask_user',
      { question, options },
      signal,
      ['answer', 'cancel'],
    );
    if (typeof choice === 'string' && choice.startsWith('answer:')) {
      return runtime.toolResult(turn, effectId, name, { answered: true, answer: choice.slice(7) });
    }
    return runtime.toolResult(turn, effectId, name, {
      answered: false,
      error: '用户跳过了此提问，请基于默认最佳实践继续或简要说明。',
    });
  }
  if (name === 'plugin_install') {
    try {
      const plugin = installPlugin(store, turn.workspace, args);
      runtime.change(turn.workspace);
      return runtime.toolResult(turn, effectId, name, { installed: true, plugin });
    } catch (error) {
      return runtime.toolResult(turn, effectId, name, { error: error.message });
    }
  }
  if (name === 'skill_install') {
    try {
      const skill = installSkill(store, turn.workspace, args);
      runtime.change(turn.workspace);
      return runtime.toolResult(turn, effectId, name, { installed: true, skill });
    } catch (error) {
      return runtime.toolResult(turn, effectId, name, { error: error.message });
    }
  }
  if (name === 'mcp_connect') {
    try {
      const url = String(args.url || '').trim();
      if (!/^https?:\/\//i.test(url)) throw Error('请提供以 http:// 或 https:// 开头的 MCP 服务地址');
      if (turn.workspace !== 'local' && isPrivateMcpHost(url)) {
        throw Error('公网体验版禁止接入本机或内网地址的 MCP 服务，请使用公网 HTTPS MCP 地址或在桌面版中连接本地 MCP。');
      }
      const tools = await runtime.mcp.connect(turn.workspace, url);
      runtime.change(turn.workspace);
      return runtime.toolResult(turn, effectId, name, {
        connected: true,
        url,
        toolsCount: Array.isArray(tools) ? tools.length : 0,
      });
    } catch (error) {
      return runtime.toolResult(turn, effectId, name, { error: error.message });
    }
  }
  if (name === 'update_plan') {
    const steps = args.plan;
    if (!Array.isArray(steps) || steps.length < 1 || steps.length > 12 || steps.some((item) =>
      !item || typeof item.step !== 'string' || !item.step.trim() || item.step.length > 240 ||
      !planStatuses.includes(item.status) || Object.keys(item).some((key) => !['step', 'status'].includes(key))
    ) || steps.filter((item) => item.status === 'in_progress').length > 1)
      return runtime.toolResult(turn, effectId, name, { error: '请提供 1–12 个有效步骤，最多一个步骤进行中。' });
    return store.transaction(() => {
      const plan = steps.map(({ step, status }) => ({ step: step.trim(), status }));
      store.run(
        'INSERT INTO turn_plans (turn_id,steps) VALUES (?,?) ON CONFLICT(turn_id) DO UPDATE SET steps=excluded.steps',
        turn.id,
        json(plan),
      );
      runtime.emit(turn, 'plan.updated', { steps: plan });
      return runtime.toolResult(turn, effectId, name, { saved: true, plan });
    });
  }
  if (name === 'memory_save' || name === 'artifact_create' || name === 'app_create' || name === 'routine_create')
    return store.transaction(() => {
      const again = store.get('SELECT result FROM effects WHERE id=?', effectId);
      if (again) return parse(again.result);
      const resource = id();
      if (name === 'routine_create') {
        const title = String(args.title || '').trim().slice(0, 120);
        const prompt = String(args.prompt || '').trim().slice(0, 8000);
        const interval = Math.round(Number(args.interval_minutes));
        if (!title || !prompt || !Number.isFinite(interval) || interval < 5 || interval > 10080) {
          return { error: '请提供有效的任务标题、提示词和执行间隔（5–10080 分钟）。' };
        }
        const createdAt = now();
        store.run(
          'INSERT INTO routines VALUES(?,?,?,?,?,?,?,?,?)',
          resource,
          turn.workspace,
          turn.bot_id,
          title,
          prompt,
          interval,
          createdAt + interval * 60000,
          1,
          createdAt,
        );
        result = { saved: true, id: resource, title, interval_minutes: interval };
        runtime.change?.(turn.workspace);
      } else if (name === 'memory_save') {
        store.run(
          'INSERT INTO memories VALUES(?,?,?,?,?,?,?,1)',
          resource,
          turn.workspace,
          args.scope,
          args.scope === 'private' ? turn.bot_id : null,
          args.title,
          args.content,
          now(),
        );
        result = { saved: true, id: resource, scope: args.scope };
      } else {
        const title = args.filename ?? args.title;
        store.run(
          'INSERT INTO artifacts VALUES(?,?,?,?,?,?,?,?)',
          resource,
          turn.workspace,
          turn.bot_id,
          turn.id,
          title,
          args.content,
          name === 'app_create' ? 'text/html' :
            !args.filename || /\.md$/i.test(title) ? 'text/markdown' : 'text/plain',
          now(),
        );
        result = { saved: true, id: resource, title };
      }
      store.run(
        'INSERT INTO effects VALUES(?,?,?,?,?)',
        effectId,
        turn.workspace,
        name,
        json(result),
        now(),
      );
      return result;
    });
  if (name === sharedSkillTool.name)
    result = readSharedSkill(runtime.sharedSkills.get(turn), args.skill, args.file);
  else if (name === 'memory_search')
    result = { memories: visibleMemories(store, turn.workspace, turn.bot_id, args.query, {
      includeCaptured: canRecall(store, turn),
    }) };
  else if (name === 'team_list')
    result = { bots: store.all('SELECT id,name,role FROM bots WHERE workspace=?', turn.workspace) };
  else if (name === 'current_time')
    result = {
      utc: new Date().toISOString(),
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    };
  else if (name === 'session_search')
    result = { messages: canRecall(store, turn) ? searchHistory(store, turn, args.query) : [] };
  else if (name === 'delegate_task') {
    if (turn.parent_id) throw Error('第一版不允许子任务继续递归分派');
    const target = store.get(
      'SELECT * FROM bots WHERE id=? AND workspace=?',
      args.bot_id,
      turn.workspace,
    );
    if (!target || target.id === turn.bot_id) throw Error('目标 Bot 无效');
    const thread =
      store.get(
        'SELECT * FROM threads WHERE workspace=? AND bot_id=? AND id NOT IN (SELECT thread_id FROM chat_group_members) ORDER BY created LIMIT 1',
        turn.workspace,
        target.id,
      ) || store.createThread(turn.workspace, target.id);
    const child = runtime.enqueue(turn.workspace, thread.id, {
      text: args.task,
      sendId: effectId,
      parentId: turn.id,
      rootId: turn.root_id || turn.id,
      fallbackModel: turnModel(store, turn),
    });
    result = { task_id: child.id, status: child.status, bot: target.name };
  } else if (name === 'run_subagents') {
    const { resolvePiConfig, createPiModels } = await import('./pi-driver.ts');
    try {
      result = await runEphemeralSubagents({
        runtime,
        turn,
        args,
        signal,
        resolvePiConfig,
        createPiModels,
        visibleMemories,
        sharedSkillTool,
      });
    } catch (error) {
      signal?.throwIfAborted();
      result = { error: error.message };
    }
  } else {
    try {
      if (isLocalControlTool(name)) {
        const result = await runtime.localControl.call(turn, definition, args, signal, localPermit);
        runtime.toolResult(turn, effectId, name, { completed: !result.error });
        return result;
      }
      result = isIntegrationTool(name) ? await runtime.integrations.call(turn, definition, args, signal)
        : await runtime.mcp.call(turn.workspace, name, args, definition);
    } catch (error) {
      result = { error: error.message };
    }
  }
  return runtime.toolResult(turn, effectId, name, result);
}
