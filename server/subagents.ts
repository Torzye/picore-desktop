import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { BACKGROUND_CONTEXT as context } from '@earendil-works/chord/context';
import {
  Harness,
  createRegistry,
  defineExtension,
  defineTool,
  section,
  AssistantEntry,
} from '@earendil-works/pi-durable';
import { openNodeSqliteStorage } from '@earendil-works/pi-durable/storage/sqlite/node';
import { codingDirectory } from './artifact-files.ts';
import {
  codingToolAvailable,
  codingToolDefinitions,
  executeInDirectory,
} from './coding-tools.ts';
import {
  cleanSandboxWorkspace,
  runSandboxTool,
  sandboxEnabled,
  sandboxWorkspace,
} from './coding-sandbox.ts';
import { readSharedSkill } from './shared-skills.ts';

export const MAX_SUBAGENTS_PER_BATCH = 3;
export const SUBAGENT_MAX_TURNS = 10;
export const SUBAGENT_TIMEOUT_MS = 90_000;
const MAX_BRANCH_COPY_BYTES = 10 * 1024 * 1024;
const MAX_PREVIEW_BYTES = 4 * 1024;
const SKIP_DIRS = new Set(['.git', 'node_modules', 'outputs', 'subagent-workspaces']);

export const subagentToolDefinition = {
  name: 'run_subagents',
  description:
    '在当前会话内无感动态创建 1 到 3 个临时匿名子智能体并行执行子任务，每个子智能体拥有独立干净的上下文与受控隔离工作区，完成后自动汇总结果并立即销毁（不污染侧边栏 Bot 列表）。适合把复杂、多角度或可并行拆解的任务自动分解执行以提升质量；简单单步问题不要调用。',
  parameters: {
    type: 'object',
    required: ['tasks'],
    additionalProperties: false,
    properties: {
      tasks: {
        type: 'array',
        description: '要并行派出的临时子任务列表（1 到 3 项）',
        items: {
          type: 'object',
          required: ['role', 'prompt'],
          additionalProperties: false,
          properties: {
            role: {
              type: 'string',
              description: '临时子智能体的角色定位，例如 代码审查员、资料调研员、方案对比员',
            },
            prompt: {
              type: 'string',
              description: '清晰、自包含的子任务目标、上下文和期望输出格式',
            },
            workspace_mode: {
              type: 'string',
              enum: ['readonly', 'branch', 'isolated'],
              description:
                '工作区隔离模式：readonly（只读父工作区，默认）、branch（复制父工作区快照到独立临时分支目录，可安全读写改且互不干扰，用完自动销毁）、isolated（全新空白隔离临时目录，用完自动销毁）',
            },
          },
        },
      },
    },
  },
};

function copyTreeSafe(sourceDir, targetDir, budget = { remaining: MAX_BRANCH_COPY_BYTES }) {
  if (!fs.existsSync(sourceDir)) return;
  fs.mkdirSync(targetDir, { recursive: true });
  for (const entry of fs.readdirSync(sourceDir, { withFileTypes: true })) {
    if (entry.isSymbolicLink()) continue;
    if (entry.isDirectory() && SKIP_DIRS.has(entry.name)) continue;
    const src = path.join(sourceDir, entry.name);
    const dst = path.join(targetDir, entry.name);
    if (entry.isDirectory()) {
      copyTreeSafe(src, dst, budget);
    } else if (entry.isFile()) {
      const stats = fs.lstatSync(src);
      if (stats.nlink !== 1 || stats.size > budget.remaining) continue;
      budget.remaining -= stats.size;
      fs.copyFileSync(src, dst);
    }
  }
}

function snapshotFiles(rootDir) {
  const files = new Map();
  if (!rootDir || !fs.existsSync(rootDir)) return files;
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory() && SKIP_DIRS.has(entry.name)) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile()) {
        const stats = fs.lstatSync(full);
        const rel = path.relative(rootDir, full).replace(/\\/g, '/');
        files.set(rel, { size: stats.size, mtimeMs: stats.mtimeMs });
      }
    }
  };
  walk(rootDir);
  return files;
}

function diffWorkspace(rootDir, before) {
  const after = snapshotFiles(rootDir);
  const changes = [];
  for (const [rel, meta] of after.entries()) {
    const prev = before.get(rel);
    if (!prev || prev.size !== meta.size || Math.abs(prev.mtimeMs - meta.mtimeMs) > 1) {
      let preview = null;
      if (meta.size <= MAX_PREVIEW_BYTES) {
        try {
          const text = fs.readFileSync(path.join(rootDir, rel), 'utf8');
          if (!text.includes('\u0000')) preview = text;
        } catch {
          preview = null;
        }
      }
      changes.push({
        path: rel,
        kind: prev ? 'modified' : 'created',
        size: meta.size,
        ...(preview !== null ? { preview } : {}),
      });
    }
  }
  for (const rel of before.keys()) {
    if (!after.has(rel)) changes.push({ path: rel, kind: 'deleted' });
  }
  return changes;
}

function buildSubagentTools({ runtime, parentTurn, subTurn, workspaceMode, workdir, toolCalls, visibleMemories, sharedSkillTool }) {
  const localCodingAllowed = (parentTurn.workspace === 'local' || sandboxEnabled()) && parentTurn.engine === 'pi';
  const defs = [];

  if (localCodingAllowed && workdir) {
    const allowedCodingNames =
      workspaceMode === 'readonly'
        ? new Set(['read'])
        : new Set(['read', 'write', 'edit', ...(codingToolAvailable('bash') ? ['bash'] : [])]);
    for (const def of codingToolDefinitions) {
      if (!allowedCodingNames.has(def.name)) continue;
      defs.push(
        defineTool({
          ...def,
          replay: ['write', 'edit', 'bash'].includes(def.name) ? 'unsafe' : 'safe',
          execute: async (args, api, executionContext) => {
            toolCalls.push({ name: def.name, args });
            const sig = executionContext?.abortSignal || new AbortController().signal;
            const result =
              sandboxEnabled() && workspaceMode !== 'readonly'
                ? await runSandboxTool(runtime.store, subTurn, def.name, args, api.callId, sig)
                : await executeInDirectory(workdir, def.name, args, api.callId, sig);
            return { output: [{ type: 'text', text: JSON.stringify(result) }] };
          },
        }),
      );
    }
  }

  if (visibleMemories) {
    defs.push(
      defineTool({
        name: 'memory_search',
        description: '检索当前 Bot 权限范围内的记忆（只读）。',
        parameters: {
          type: 'object',
          required: ['query'],
          additionalProperties: false,
          properties: { query: { type: 'string', description: '关键词' } },
        },
        replay: 'safe',
        execute: async (args) => {
          toolCalls.push({ name: 'memory_search', args });
          const memories = visibleMemories(
            runtime.store,
            parentTurn.workspace,
            parentTurn.bot_id,
            args.query,
            { includeCaptured: true },
          );
          return { output: [{ type: 'text', text: JSON.stringify({ memories }) }] };
        },
      }),
    );
  }

  defs.push(
    defineTool({
      name: 'current_time',
      description: '读取宿主的当前时间。',
      parameters: { type: 'object', properties: {}, additionalProperties: false },
      replay: 'safe',
      execute: async () => {
        toolCalls.push({ name: 'current_time', args: {} });
        const result = {
          utc: new Date().toISOString(),
          timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        };
        return { output: [{ type: 'text', text: JSON.stringify(result) }] };
      },
    }),
  );

  if (sharedSkillTool && runtime.sharedSkills?.get(parentTurn)?.size) {
    defs.push(
      defineTool({
        ...sharedSkillTool,
        replay: 'safe',
        execute: async (args) => {
          toolCalls.push({ name: sharedSkillTool.name, args });
          const result = readSharedSkill(runtime.sharedSkills.get(parentTurn), args.skill, args.file);
          return { output: [{ type: 'text', text: JSON.stringify(result) }] };
        },
      }),
    );
  }

  return defs;
}

async function runSingleSubagent({ runtime, parentTurn, task, index, config, createPiModels, visibleMemories, sharedSkillTool, signal }) {
  const shortId = randomUUID().replace(/-/g, '').slice(0, 8);
  const subagentId = `sub-${index + 1}-${shortId}`;
  const workspaceMode = ['readonly', 'branch', 'isolated'].includes(task.workspace_mode)
    ? task.workspace_mode
    : 'readonly';
  const role = String(task.role || `子智能体 ${index + 1}`).trim();
  const prompt = String(task.prompt || '').trim();
  if (!prompt) throw Error('子任务 prompt 不能为空');

  const safeTurnId = `${String(parentTurn.id).replace(/[^a-zA-Z0-9_-]/g, '')}_sub_${index + 1}_${shortId}`;
  const subTurn = {
    ...parentTurn,
    id: safeTurnId,
    isSubagent: true,
    subagentId,
    subagentRole: role,
  };

  const tempBase = path.join(runtime.store.directory, 'subagent-workspaces', String(parentTurn.id), subagentId);
  const sessionDbPath = path.join(tempBase, 'ephemeral-session.db');
  const localCodingAllowed = (parentTurn.workspace === 'local' || sandboxEnabled()) && parentTurn.engine === 'pi';

  let workdir = null;
  let beforeSnapshot = null;
  const toolCalls = [];
  const startMs = performance.now();

  runtime.emit(parentTurn, 'subagent.start', {
    subagentId,
    role,
    workspaceMode,
    prompt: prompt.slice(0, 240),
  });

  const controller = new AbortController();
  const onParentAbort = () => controller.abort(signal?.reason || Error('父任务已取消'));
  signal?.addEventListener('abort', onParentAbort, { once: true });
  const timer = setTimeout(() => controller.abort(Error(`子智能体超时（>${SUBAGENT_TIMEOUT_MS / 1000}s）`)), SUBAGENT_TIMEOUT_MS);

  let harness;
  try {
    if (signal?.aborted) throw Error('父任务已取消');
    fs.mkdirSync(tempBase, { recursive: true });

    if (localCodingAllowed) {
      const parentWorkdir = codingDirectory(runtime.store, parentTurn);
      if (workspaceMode === 'readonly') {
        if (fs.existsSync(parentWorkdir)) workdir = fs.realpathSync(parentWorkdir);
      } else {
        workdir = sandboxEnabled()
          ? sandboxWorkspace(runtime.store, subTurn)
          : path.join(tempBase, 'work');
        fs.mkdirSync(workdir, { recursive: true });
        if (workspaceMode === 'branch' && fs.existsSync(parentWorkdir)) {
          copyTreeSafe(parentWorkdir, workdir);
        }
        beforeSnapshot = snapshotFiles(workdir);
      }
    }

    const { models } = createPiModels(config);
    const registry = createRegistry();
    const tools = buildSubagentTools({
      runtime,
      parentTurn,
      subTurn,
      workspaceMode,
      workdir,
      toolCalls,
      visibleMemories,
      sharedSkillTool,
    });

    registry.install(
      defineExtension({
        name: `picore-subagent-${subagentId}`,
        sections: [
          section('subagent_identity', () => [
            `你是 PiCore 动态创建的临时匿名子智能体（角色：${role}，隔离模式：${workspaceMode}）。`,
            '你拥有完全独立的上下文窗口与隔离工作区，任务完成后即自动销毁。',
            '请直接聚焦当前子任务，给出高密度、结构化、可直接被主智能体综合采纳的结论；禁止试图再次分派子任务。',
          ].join('\n')),
        ],
        tools,
      }),
    );

    harness = await Harness.open(
      await openNodeSqliteStorage(sessionDbPath),
      {
        models,
        registry,
        identity: { attribution: { name: `PiCore:${role}` } },
        settings: {
          retry: { maxRetries: 2 },
          stream: { timeoutMs: 60_000 },
          progress: { partialIntervalMs: 120, persistWithinMs: 500 },
          compaction: { enabled: false },
          toolExecution: 'sequential',
        },
      },
      context,
    );

    const root = await harness.root(context, {
      agent: { model: { provider: 'picore', modelId: config.model }, maxTurns: SUBAGENT_MAX_TURNS },
    });
    await root.configure(
      { model: { provider: 'picore', modelId: config.model }, maxTurns: SUBAGENT_MAX_TURNS },
      context,
    );

    const onSubAbort = () => void harness?.close(context);
    controller.signal.addEventListener('abort', onSubAbort, { once: true });
    try {
      const submission = await root.submit({ type: 'input', content: prompt, requestId: subagentId }, context);
      const settled = await submission.wait(context);
      if (settled.status !== 'done') {
        throw Error(['子智能体未完成', settled.reason, settled.detail].filter(Boolean).join(' · '));
      }
      const answer = await root.commit((tx) => tx.entry(AssistantEntry, settled.answer), context);
      const message = answer?.model?.find((m) => m.role === 'assistant');
      const output = (message?.content || [])
        .filter((c) => c.type === 'text')
        .map((c) => c.text)
        .join('\n')
        .trim();

      const workspaceChanges = beforeSnapshot && workdir ? diffWorkspace(workdir, beforeSnapshot) : [];
      const elapsedMs = Math.round(performance.now() - startMs);

      runtime.emit(parentTurn, 'subagent.end', {
        subagentId,
        role,
        workspaceMode,
        status: 'completed',
        elapsedMs,
        toolCallCount: toolCalls.length,
        changedFiles: workspaceChanges.map((c) => c.path),
      });

      return {
        subagentId,
        role,
        workspaceMode,
        status: 'completed',
        elapsedMs,
        toolCalls: toolCalls.map((t) => t.name),
        workspaceChanges,
        output: output || '（子智能体未返回文本）',
      };
    } finally {
      controller.signal.removeEventListener('abort', onSubAbort);
    }
  } catch (error) {
    const elapsedMs = Math.round(performance.now() - startMs);
    runtime.emit(parentTurn, 'subagent.end', {
      subagentId,
      role,
      workspaceMode,
      status: 'failed',
      elapsedMs,
      toolCallCount: toolCalls.length,
      error: error.message,
    });
    return {
      subagentId,
      role,
      workspaceMode,
      status: 'failed',
      elapsedMs,
      toolCalls: toolCalls.map((t) => t.name),
      error: error.message,
    };
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onParentAbort);
    try {
      await harness?.close(context);
    } catch {
      // Ignore close errors during cleanup.
    }
    try {
      if (sandboxEnabled() && workspaceMode !== 'readonly') {
        cleanSandboxWorkspace(runtime.store, subTurn);
      }
    } catch {
      // Ignore sandbox cleanup errors.
    }
    try {
      fs.rmSync(tempBase, { recursive: true, force: true });
    } catch {
      // Ignore temp cleanup errors.
    }
  }
}

export async function runEphemeralSubagents({ runtime, turn, args, signal, resolvePiConfig, createPiModels, visibleMemories, sharedSkillTool }) {
  if (turn.isSubagent) throw Error('子智能体不允许再次递归创建孙智能体');
  if (turn.engine !== 'pi') throw Error('当前仅 Pi 直连引擎支持动态临时子智能体');
  const tasks = Array.isArray(args?.tasks) ? args.tasks : [];
  if (!tasks.length) throw Error('tasks 不能为空，至少提供 1 个子任务');
  if (tasks.length > MAX_SUBAGENTS_PER_BATCH) {
    throw Error(`单批最多并发创建 ${MAX_SUBAGENTS_PER_BATCH} 个临时子智能体`);
  }

  const config = await resolvePiConfig(runtime.store, turn);
  const settled = await Promise.all(
    tasks.map((task, index) =>
      runSingleSubagent({
        runtime,
        parentTurn: turn,
        task,
        index,
        config,
        createPiModels,
        visibleMemories,
        sharedSkillTool,
        signal,
      }),
    ),
  );

  // Clean up parent batch folder if empty after all subagents destroyed their temp directories.
  const batchFolder = path.join(runtime.store.directory, 'subagent-workspaces', String(turn.id));
  try {
    if (fs.existsSync(batchFolder) && !fs.readdirSync(batchFolder).length) {
      fs.rmdirSync(batchFolder);
    }
  } catch {
    // Ignore non-empty or already removed folder.
  }

  return {
    total: settled.length,
    completed: settled.filter((r) => r.status === 'completed').length,
    failed: settled.filter((r) => r.status === 'failed').length,
    cleanedUp: !fs.existsSync(batchFolder),
    results: settled,
  };
}
