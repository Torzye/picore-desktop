import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';
import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import { cliProviders } from '../../shared/cli-providers.ts';
import { apiConnection, turnModel } from '../model-options.ts';
import { apiPresets } from '../../shared/api-providers.ts';
import { classifyTool, normalizePlanSteps } from '../turn-events.ts';
import { createDshTextFilter, firstDshProtocolMarker } from '../../shared/dsh-protocol.ts';
import { deliveryDirectory, outputDirectory } from '../artifact-files.ts';
import { hash } from '../store.ts';
import { cliPermission } from '../../shared/cli-permissions.ts';
import { cliLaunchError, engineEnvironment, locateEngine, withCli } from './stdio.ts';
import { installExternalCli, knownInstallDirectories, npmInstallers } from './cli-install.ts';
import { withAppMcp } from '../app-mcp.ts';
import { availableTools } from '../tools.ts';
import { isHostedMcpTool } from '../../shared/integrations.ts';

const exec = promisify(execFile);
const claudeArgs = [
  '--safe-mode',
  '--setting-sources',
  '',
  '--disable-slash-commands',
  '--print',
  '--output-format',
  'stream-json',
  '--verbose',
  '--include-partial-messages',
  '--no-session-persistence',
  '--tools',
  '',
  '--strict-mcp-config',
  '--mcp-config',
  '{"mcpServers":{}}',
  '--permission-mode',
  'dontAsk',
];
const piArgs = [
  '--mode',
  'rpc',
  '--no-session',
  '--no-tools',
  '--no-extensions',
  '--no-mcp',
  '--no-skills',
  '--no-prompt-templates',
  '--no-context-files',
];
const specs = {
  claude: {
    commands: ['claude'],
    binEnv: 'PICORE_CLAUDE_BIN',
    credentials: ['ANTHROPIC_API_KEY'],
    packages: ['@anthropic-ai/claude-code'],
    run: runClaude,
  },
  grok: {
    commands: ['grok'],
    binEnv: 'PICORE_GROK_BIN',
    acp: ['--no-auto-update', 'agent', 'stdio'],
  },
  antigravity: { commands: ['agy'], binEnv: 'PICORE_ANTIGRAVITY_BIN', acp: ['acp'] },
  dsh: {
    commands: ['dsh'],
    binEnv: 'PICORE_DSH_BIN',
    packages: ['@deepseek-ai/dsh'],
    acp: ['--profile', 'acp'],
    homeVariable: 'DSH_HOME',
    privateHome: true,
    credentials: ['DEEPSEEK_API_KEY'],
    run: runDsh,
  },
  cursor: {
    commands: ['cursor-agent', 'agent'],
    binEnv: 'PICORE_CURSOR_BIN',
    acp: ['acp'],
    credentials: ['CURSOR_API_KEY', 'CURSOR_AUTH_TOKEN'],
    privateHome: true,
    run: runCursor,
  },
  kimi: {
    commands: ['kimi'],
    binEnv: 'PICORE_KIMI_BIN',
    packages: [npmInstallers.kimi],
    acp: ['acp'],
    homeVariable: 'KIMI_CODE_HOME',
    privateHome: true,
    run: runKimi,
  },
  'pi-agent': {
    commands: ['pi'],
    binEnv: 'PICORE_PI_AGENT_BIN',
    run: runPiAgent,
    packages: ['@earendil-works/pi-coding-agent', '@mariozechner/pi-coding-agent'],
    credentials: [
      'PI_CODING_AGENT_DIR',
      'ANTHROPIC_API_KEY',
      'OPENAI_API_KEY',
      'GEMINI_API_KEY',
      'GOOGLE_API_KEY',
      'OPENROUTER_API_KEY',
      'XAI_API_KEY',
      'DEEPSEEK_API_KEY',
      'MISTRAL_API_KEY',
    ],
  },
};
const configureKey = (id) => 'externalCli:' + id;
const workingDir = (store, engine) => path.join(store.directory, 'external-cli', engine);
const registryEntry = (id) => (Object.hasOwn(specs, id) ? specs[id] : null);
const authConfigured = (spec) => spec.credentials?.some((key) => !!process.env[key]);
const dshOfficialKeyRef = 'PICORE_DSH_OFFICIAL_API_KEY';
const dshOfficialBase = 'https://api.deepseek.com/anthropic';

function savedOfficialDeepSeek(store) {
  const connection = apiConnection(store, 'local', 'preset-deepseek');
  return connection?.preset === 'deepseek' && connection.baseUrl === apiPresets.deepseek.baseUrl
    ? connection.key
    : null;
}

function isDshOfficialModel(model) {
  if (!model) return true;
  try {
    const route = JSON.parse(model);
    return Array.isArray(route) && route[0] === 'deepseek-official';
  } catch {
    return false;
  }
}

const managedKey = (engine) => 'managedExternalCli:' + engine;

function resolveCommand(store, id, spec) {
  const installed = store.setting('local', managedKey(id), null);
  const target = installed?.prefix?.[0] || installed?.binary;
  if (target && fs.statSync(target, { throwIfNoEntry: false })?.isFile()) return installed;
  return locateEngine(spec, knownInstallDirectories(id));
}

function prepareDirectory(store, id) {
  const cwd = workingDir(store, id);
  fs.mkdirSync(cwd, { recursive: true });
  if (id === 'cursor') {
    const settings = path.join(cwd, '.cursor');
    fs.mkdirSync(settings, { recursive: true });
    const denied = ['Shell(*)', 'Read(**)', 'Write(**)', 'WebFetch(*)', 'Mcp(*:*)'];
    const root = path.parse(cwd).root.replaceAll('\\', '/');
    denied.push('Read(' + root + '**)', 'Write(' + root + '**)');
    fs.writeFileSync(
      path.join(settings, 'cli-config.json'),
      JSON.stringify({
        version: 1,
        permissions: { allow: [], deny: denied },
      }),
    );
    fs.writeFileSync(path.join(settings, 'mcp.json'), '{"mcpServers":{}}');
  }
  return cwd;
}

async function cliOutput(spec, command, cwd, flag) {
  try {
    const { stdout, stderr } = await exec(command.binary, [...command.prefix, flag], {
      cwd,
      env: engineEnvironment(spec, cwd),
      windowsHide: true,
      timeout: 9000,
      maxBuffer: 131072,
    });
    return stdout + '\n' + stderr;
  } catch (error) {
    if (error.code === 'EPERM' || error.code === 'EACCES')
      throw cliLaunchError(error);
    throw Error('CLI 未能报告版本或帮助信息，请检查本机安装');
  }
}

async function probeVersion(spec, command, cwd) {
  const banner = await cliOutput(spec, command, cwd, '--version');
  const version = banner.match(/\b\d+\.\d+(?:\.\d+)?(?:-[\w.]+)?\b/)?.[0];
  if (!version) throw Error('CLI 未返回可识别的版本');
  return version;
}

async function initializeAcp(io) {
  const reply = await io.request('initialize', {
    protocolVersion: 1,
    clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
    clientInfo: { name: 'picore', version: '0.1.0' },
  });
  if (reply?.protocolVersion !== 1) throw Error('CLI 未确认支持 ACP v1');
  return reply.agentCapabilities;
}

const acpAppServer = (apps, caps) => apps && caps?.mcpCapabilities?.http === true
  ? [{ name: apps.name, type: apps.type, url: apps.url, headers: apps.headers }]
  : [];

function acpFilesDenied(io, event) {
  if (!event.method || event.id == null) return;
  if (event.method === 'session/request_permission') {
    io.send({ jsonrpc: '2.0', id: event.id, result: { outcome: { outcome: 'cancelled' } } });
  } else {
    io.send({
      jsonrpc: '2.0',
      id: event.id,
      error: { code: -32601, message: 'Method not available' },
    });
  }
}

async function prepareCursor(io, cwd, apps) {
  const mcpServers = acpAppServer(apps, await initializeAcp(io));
  const session = await io.request('session/new', { cwd, mcpServers });
  if (!session?.sessionId) throw Error('Cursor 没有返回会话 ID');
  if (session.modes?.currentModeId !== 'ask') {
    if (!session.modes?.availableModes?.some((mode) => mode.id === 'ask'))
      throw Error('当前 Cursor 版本未报告只读 Ask 模式');
    await io.request('session/set_mode', { sessionId: session.sessionId, modeId: 'ask' });
  }
  return { ...session, appsMounted: mcpServers.length > 0 };
}

function normalizeModels(list) {
  const seen = new Set();
  return (Array.isArray(list) ? list : [])
    .flatMap((item) => {
      if (typeof item?.id !== 'string' || item.id.length > 200 || seen.has(item.id)) return [];
      seen.add(item.id);
      return [{ id: item.id, name: String(item.name || item.id).slice(0, 200), efforts: [] }];
    })
    .slice(0, 100);
}

export function createExternalCliManager(store, { install = installExternalCli } = {}) {
  const lastCheck = new Map();
  const releases = new Map();
  const dshEfforts = new Map();
  const ongoing = new Map();
  const connections = new Map();
  function status(id) {
    const spec = registryEntry(id);
    const saved = store.setting('local', configureKey(id), {});
    const observed = lastCheck.get(id);
    return {
      id,
      enabled: !!saved.enabled,
      installed: observed?.installed ?? null,
      version: observed?.version || saved.version || '',
      verified: !!observed?.verified,
      runnable: !!spec.run,
      usable: !!spec.run && !!saved.enabled && observed?.installed !== false && !observed?.error,
      models: observed?.models || saved.models || [],
      error: observed?.error,
      catalogError: observed?.catalogError,
      binEnv: spec.binEnv,
      connecting: connections.has(id),
      managed: !!store.setting('local', managedKey(id), null),
      ...releases.get(id),
      ...(['kimi', 'dsh'].includes(id) ? { cliHome: workingDir(store, id) } : {}),
      ...(id === 'dsh' ? {
        credentialSource: authConfigured(spec) ? 'host' : savedOfficialDeepSeek(store) ? 'deepseek-preset' : null,
      } : {}),
    };
  }
  async function inspect(id, verify) {
    const spec = registryEntry(id);
    if (!spec) throw Error('未知 CLI 引擎');
    const command = resolveCommand(store, id, spec);
    if (!command) {
      lastCheck.set(id, {
        installed: false,
        error: '本机未检测到 CLI，可以点击安装并连接',
      });
      return status(id);
    }
    const cwd = prepareDirectory(store, id);
    const found: any = { installed: true };
    try {
      found.version = await probeVersion(spec, command, cwd);
      if (!verify && lastCheck.get(id)?.version === found.version) {
        found.verified = lastCheck.get(id).verified;
        found.models = lastCheck.get(id).models;
      }
      if (verify && id === 'claude') {
        const help = await cliOutput(spec, command, cwd, '--help');
        if (
          !['--tools', '--safe-mode', '--strict-mcp-config', '--no-session-persistence'].every(
            (flag) => help.includes(flag),
          )
        )
          throw Error('这个 Claude Code 版本缺少受限模式选项，请更新 CLI');
        found.verified = true;
      } else if (verify && id === 'kimi') {
        const help = await cliOutput(spec, command, cwd, '--help');
        if (Number(found.version.split('.')[0]) < 2 || !help.includes('--agent-file'))
          throw Error('请安装支持 Markdown Agent 配置的 Kimi Code CLI 2.x');
        await withCli(spec, command, spec.acp, { cwd, timeout: 15000 }, async (io) => {
          io.listen((message) => acpFilesDenied(io, message));
          await initializeAcp(io);
        });
        found.verified = true;
      } else if (verify && id === 'pi-agent') {
        found.models = await withCli(spec, command, piArgs, { cwd, timeout: 15000 }, async (io) => {
          await io.request('get_state', {}, true);
          const modelList = await io.request('get_available_models', {}, true);
          return normalizeModels(
            modelList?.models?.map((model) => ({
              id: model.provider + '/' + model.id,
              name: model.name || model.id,
            })),
          );
        });
        found.verified = true;
      } else if (verify && id === 'dsh') {
        found.models = await withDsh(spec, command, { cwd, timeout: 45000 }, async (io) => {
          io.listen((message) => acpFilesDenied(io, message));
          await initializeAcp(io);
          found.verified = true;
          const session = await io.request('session/new', { cwd, mcpServers: [] });
          return readDshModels(session.configOptions, dshEfforts);
        });
        const saved = store.setting('local', configureKey(id), {});
        if (saved.enabled && found.models.length)
          store.setSetting('local', configureKey(id), { ...saved, models: found.models });
      } else if (verify && spec.acp) {
        if (id === 'cursor' && !authConfigured(spec))
          throw Error('宿主进程需要 CURSOR_API_KEY 或 CURSOR_AUTH_TOKEN，以在独立配置目录里接入');
        await withCli(spec, command, spec.acp, { cwd, timeout: 15000 }, async (io) => {
          io.listen((message) => acpFilesDenied(io, message));
          if (id === 'cursor') {
            const session = await prepareCursor(io, cwd);
            found.models = normalizeModels(
              session.models?.availableModels?.map((model) => ({
                id: model.modelId,
                name: model.name,
              })),
            );
          } else await initializeAcp(io);
        });
        found.verified = true;
      }
    } catch (error) {
      if (id === 'dsh' && found.verified)
        found.catalogError = 'ACP 已连接，模型目录暂时不可用，请重新检查。';
      else found.error = error.code ? 'CLI 检测未完成，请确认本机版本和配置' : error.message;
    }
    lastCheck.set(id, found);
    return status(id);
  }
  function check(id, verify = false) {
    const key = id + ':' + verify;
    if (!ongoing.has(key))
      ongoing.set(
        key,
        inspect(id, verify).finally(() => ongoing.delete(key)),
      );
    return ongoing.get(key);
  }
  async function ensureConnection(id) {
    const spec = registryEntry(id);
    if (!spec) throw Error('未知 CLI 引擎');
    let result = await check(id, true);
    if (!result.installed || /版本缺少|请安装支持/.test(result.error || '')) {
      const command = await install(store, id, spec);
      if (command) store.setSetting('local', managedKey(id), command);
      result = await check(id, true);
    }
    if (!result.verified) {
      // Retain an installed CLI so fixing authentication does not download it again.
      return status(id);
    }
    store.setSetting('local', configureKey(id), {
      enabled: true,
      version: result.version,
      models: result.models,
    });
    return status(id);
  }
  return {
    status,
    list: () => Object.keys(specs).map(status),
    check,
    async catalog(id, { model, latest } = {}) {
      const spec = registryEntry(id);
      if (!spec) throw Error('未知 CLI 引擎');
      if (model) {
        if (id !== 'dsh' || !status(id).models.some((entry) => entry.id === model))
          throw Error('模型不在引擎清单中');
        const command = resolveCommand(store, id, spec);
        if (!command) throw Error('未检测到 DSH');
        const cwd = prepareDirectory(store, id);
        const models = await withDsh(spec, command, { cwd, timeout: 45000 }, async (io) => {
          io.listen((message) => acpFilesDenied(io, message));
          await initializeAcp(io);
          const session = await io.request('session/new', { cwd, mcpServers: [] });
          const baseline = readDshModels(session.configOptions, dshEfforts);
          const result = await setDshOption(io, session.sessionId, 'model', model);
          const defaultId = baseline.find((entry) => entry.isDefault)?.id;
          return readDshModels(result.configOptions, dshEfforts).map((entry) => ({
            ...entry,
            isDefault: entry.id === defaultId,
          }));
        });
        lastCheck.set(id, { ...lastCheck.get(id), installed: true, verified: true, models });
        return status(id);
      }
      const version =
        latest && npmInstallers[id]
          ? fetch(
              'https://registry.npmjs.org/' + encodeURIComponent(npmInstallers[id]) + '/latest',
              {
                signal: AbortSignal.timeout(6500),
              },
            )
              .then(async (response) => {
                if (!response.ok) throw Error('registry');
                const { version } = await response.json();
                if (typeof version !== 'string' || !/^\d+\.\d+\.\d+(?:-[\w.-]+)?$/.test(version))
                  throw Error('version');
                releases.set(id, { latest: version });
              })
              .catch(() => releases.set(id, { versionError: '暂时无法查询 npm 发布版本' }))
          : Promise.resolve();
      await Promise.all([check(id, true), version]);
      return status(id);
    },
    connect(id) {
      if (!connections.has(id))
        connections.set(
          id,
          ensureConnection(id)
            .catch((error) => {
              if (!registryEntry(id)) throw error;
              lastCheck.set(id, { ...lastCheck.get(id), error: error.message, verified: false });
            })
            .finally(() => connections.delete(id))
            .then(() => status(id)),
        );
      return connections.get(id);
    },
    disconnect(id) {
      if (!registryEntry(id)) throw Error('未知 CLI 引擎');
      if (connections.has(id)) throw Error('安装与连接仍在进行');
      store.setSetting('local', configureKey(id), {});
      return status(id);
    },
  };
}

export async function runExternalCli(runtime, turn, signal) {
  const spec = registryEntry(turn.engine);
  if (
    turn.workspace !== 'local' ||
    !spec?.run ||
    !runtime.store.setting(turn.workspace, configureKey(turn.engine), {})?.enabled
  )
    throw Error('请先在宿主电脑的引擎设置中连接 ' + (cliProviders[turn.engine]?.name || 'CLI'));
  const command = resolveCommand(runtime.store, turn.engine, spec);
  if (!command) throw Error('本机 CLI 已不可用，请重新检测连接');
  const cwd = prepareDirectory(runtime.store, turn.engine);
  const selection = turnModel(runtime.store, turn);
  const run = (apps) => spec.run(runtime, { ...turn, selection }, { cwd, signal, spec, command, apps });
  if (turn.engine === 'claude' && !authConfigured(spec)) return run();
  return withAppMcp(runtime, turn, signal, run);
}

function bridge(runtime, turn, io) {
  const itemId = io.id;
  let output = '';
  const usageKeys = new Set();
  const emit = (kind, payload) => runtime.emit(turn, kind, payload);
  return {
    start() {
      emit('model.started', { itemId });
    },
    receipt(id) {
      if (typeof id === 'string' && id.length <= 256)
        emit('driver.receipt', { sessionId: id, threadId: id, turnId: turn.id, resumable: false });
    },
    delta(text) {
      if (typeof text !== 'string' || !text) return;
      output += text;
      if (output.length > 1_000_000) throw Error('CLI 回复超过上限');
      emit('content.delta', { streamKind: 'assistant_text', itemId, text });
    },
    snapshot(text) {
      if (typeof text !== 'string' || !text || text === output) return;
      if (text.length > 1_000_000) throw Error('CLI 回复超过上限');
      output = text;
      emit('content.snapshot', { streamKind: 'assistant_text', itemId, text });
    },
    usage(data) {
      if (!data || typeof data !== 'object') return;
      const usage = {};
      for (const [k, v] of Object.entries(data)) if (Number.isFinite(v) && v >= 0) usage[k] = v;
      const key = JSON.stringify(usage);
      if (key !== '{}' && !usageKeys.has(key)) {
        usageKeys.add(key);
        emit('usage', { reportedBy: turn.engine, usage });
      }
    },
    finish() {
      if (!output.trim()) throw Error('CLI 本轮未返回正文');
      emit('model.finished', { itemId });
      return output;
    },
  };
}

function promptFor(runtime, turn) {
  const history = runtime.store
    .all(
      `SELECT m.role,m.content,t.engine FROM messages m JOIN turns t ON m.turn_id=t.id
      WHERE m.workspace=? AND m.thread_id=? AND t.status='completed' AND t.id<>? AND t.created<=?
      ORDER BY m.created DESC,m.rowid DESC LIMIT 12`,
      turn.workspace,
      turn.thread_id,
      turn.id,
      turn.created,
    )
    .reverse()
    .filter((message) => message.role !== 'assistant' || message.engine !== 'dsh' ||
      firstDshProtocolMarker(message.content) === -1)
    .map((message) => message.role + ': ' + message.content)
    .join('\n')
    .slice(-14000);
  return (
    (history ? '以下是本会话近期历史，仅供参考：\n' + history + '\n\n' : '') +
    '本次用户请求：\n' +
    runtime.input(turn)
  );
}

async function runClaude(runtime, turn, { cwd, signal, spec, command, apps }) {
  const model = turn.selection?.model;
  const args = [...claudeArgs, ...(model ? ['--model', model] : [])];
  const allowed = new Set();
  const env = {};
  if (apps) {
    args[0] = '--bare';
    env.PICORE_APP_MCP_TOKEN = apps.token;
    env.NO_PROXY = [process.env.NO_PROXY || process.env.no_proxy, '127.0.0.1', 'localhost'].filter(Boolean).join(',');
    env.ENABLE_TOOL_SEARCH = 'false';
    args[args.indexOf('--mcp-config') + 1] = JSON.stringify({ mcpServers: {
      [apps.name]: { type: 'http', url: apps.url, headers: { Authorization: 'Bearer ${PICORE_APP_MCP_TOKEN}' } },
    } });
    for (const tool of availableTools(runtime, turn).filter(({ name }) => isHostedMcpTool(name)))
      allowed.add(`mcp__${apps.name}__${tool.name}`);
    args.push('--allowedTools', [...allowed].join(','));
  }
  return withCli(spec, command, args, { cwd, signal, env, timeout: apps ? 15 * 60_000 : 120000 }, async (io) => {
    const stream = bridge(runtime, turn, io);
    let completed = false;
    let initialized = false;
    io.listen((record) => {
      if (record.type === 'system' && record.subtype === 'init') {
        if (!Array.isArray(record.tools) || record.tools.some((tool) => !allowed.has(tool) && !(apps && tool === 'EndConversation')))
          throw Error('Claude Code 未确认所有原生工具已关闭');
        if (apps && !record.tools.some((tool) => allowed.has(tool)))
          throw Error('Claude Code 未加载 PiCore 应用工具，请更新到支持 --bare 和 HTTP MCP 的版本。');
        initialized = true;
        stream.receipt(record.session_id);
      }
      if (!initialized && ['assistant', 'stream_event', 'result'].includes(record.type))
        throw Error('Claude Code 没有确认本轮工具配置');
      if (record.type === 'stream_event' && record.event?.delta?.type === 'text_delta')
        stream.delta(record.event.delta.text);
      if (record.type === 'assistant') {
        const blocks = record.message?.content;
        if (blocks?.some((block) => block.type === 'tool_use' && !allowed.has(block.name)))
          throw Error('收到未开放的 Claude 工具调用');
        stream.snapshot(
          blocks
            ?.filter((block) => block.type === 'text')
            .map((block) => block.text)
            .join(''),
        );
      }
      if (record.type === 'result') {
        if (record.is_error || record.subtype !== 'success')
          throw Error('Claude Code 未完成本轮，请检查 CLI 的登录和模型额度');
        stream.snapshot(record.result);
        stream.usage(record.usage);
        completed = true;
      }
    });
    stream.start();
    io.writeInput(runtime.context(turn, { trace: true, appToolsMounted: !!apps }) + '\n\n' + promptFor(runtime, turn));
    await io.exit;
    if (!completed) throw Error('Claude Code 退出前未报告完成');
    return stream.finish();
  });
}

async function runPiAgent(runtime, turn, { cwd, signal, spec, command }) {
  return withCli(spec, command, piArgs, { cwd, signal }, async (io) => {
    const stream = bridge(runtime, turn, io);
    const state = await io.request('get_state', {}, true);
    stream.receipt(state?.sessionId);
    if (turn.selection?.model) {
      const slash = turn.selection.model.indexOf('/');
      if (slash < 1) throw Error('Pi Agent 模型缺少提供方 ID');
      await io.request(
        'set_model',
        {
          provider: turn.selection.model.slice(0, slash),
          modelId: turn.selection.model.slice(slash + 1),
        },
        true,
      );
    }
    let settle;
    const done = new Promise((resolve) => {
      settle = resolve;
    });
    io.listen((record) => {
      if (record.type === 'message_update' && record.assistantMessageEvent?.type === 'text_delta')
        stream.delta(record.assistantMessageEvent.delta);
      if (record.type === 'message_end' && record.message?.role === 'assistant') {
        if (['error', 'aborted'].includes(record.message.stopReason))
          throw Error('Pi Agent 的模型请求未完成，请检查终端认证和模型配置');
        if (record.message.content?.some((block) => block.type === 'toolCall'))
          throw Error('收到未开放的 Pi 工具调用');
        stream.snapshot(
          record.message.content
            ?.filter((block) => block.type === 'text')
            .map((block) => block.text)
            .join(''),
        );
        stream.usage(record.message.usage);
      }
      if (record.type === 'tool_execution_start') throw Error('Pi Agent 启用了未开放的工具');
      if (record.type === 'agent_settled') settle();
    });
    stream.start();
    const accepted = await io.request(
      'prompt',
      {
        message: runtime.context(turn, { trace: true }) + '\n\n' + promptFor(runtime, turn),
      },
      true,
    );
    if (accepted?.disposition === 'handled') throw Error('Pi Agent 未启动模型轮次');
    await Promise.race([
      done,
      io.exit.then(() => {
        throw Error('Pi Agent 未报告轮次完成');
      }),
    ]);
    return stream.finish();
  });
}

async function runKimi(runtime, turn, { cwd, signal, spec, command }) {
  const context = runtime.context(turn, { trace: true });
  const agent = path.join(cwd, turn.id + '.agent.md');
  const prompt = promptFor(runtime, turn);
  // Text is passed as one argument and cannot be interpreted as executable syntax.
  // Windows has a 32 Ki UTF-16 command-line limit, including argument escaping.
  if (Buffer.byteLength(JSON.stringify(prompt), 'utf16le') > 48000)
    throw Error('此轮内容超过 Kimi CLI 的参数长度，请缩短消息或换用其他引擎');
  fs.writeFileSync(
    agent,
    [
      '---',
      'name: picore',
      'description: PiCore text chat',
      'tools: []',
      'subagents: []',
      '---',
      '为用户提供文字答复。以下是 PiCore 提供的工作区上下文：',
      context.replaceAll('${', '$ {'),
    ].join('\n'),
    { mode: 0o600 },
  );
  try {
    return await withCli(
      spec,
      command,
      ['--agent-file', agent, '--output-format', 'stream-json', '-p', prompt],
      { cwd, signal },
      async (io) => {
        const stream = bridge(runtime, turn, io);
        let completed = false;
        io.listen((record) => {
          if (record.role === 'tool' || record.tool_calls?.length)
            throw Error('收到未开放的 Kimi 工具调用');
          if (record.role === 'assistant') {
            const text = Array.isArray(record.content)
              ? record.content
                  .filter((part) => part.type === 'text')
                  .map((part) => part.text)
                  .join('')
              : record.content;
            stream.snapshot(text);
          }
          if (record.type === 'session.resume_hint') {
            stream.receipt(record.session_id);
            completed = true;
          }
        });
        stream.start();
        await io.exit;
        if (!completed) throw Error('Kimi CLI 退出前未报告完成');
        return stream.finish();
      },
    );
  } finally {
    fs.rmSync(agent, { force: true });
  }
}

async function withDsh(spec, command, { cwd, home = cwd, officialApiKey, mode = 'default', ...options }, run) {
  const env = engineEnvironment(spec, home);
  const nativeMode = mode === 'default' ? process.env.DSH_PERMISSION_MODE : mode;
  if (nativeMode) env.DSH_PERMISSION_MODE = nativeMode;
  const args = [...spec.acp];
  let patch;
  if (officialApiKey) {
    // This overlay only binds the already authorized key to DeepSeek's official endpoint.
    patch = path.join(home, 'picore-dsh-' + randomUUID() + '.json');
    fs.writeFileSync(patch, JSON.stringify([{
      id: 'llm-deepseek',
      config: { baseURL: dshOfficialBase, apiKeyEnv: dshOfficialKeyRef },
    }]), { flag: 'wx', mode: 0o600 });
    args.push('--patch', patch);
    env[dshOfficialKeyRef] = officialApiKey;
  }
  try {
    return await withCli(spec, command, args, { cwd, ...options, env }, run);
  } finally {
    if (patch) fs.rmSync(patch, { force: true });
  }
}

function readDshModels(configOptions = [], effortsByModel) {
  const model = configOptions.find((option) => option.id === 'model');
  if (!model) return [];
  const thought = configOptions.find((option) => option.id === 'reasoning_effort');
  effortsByModel.set(
    model.currentValue,
    (thought?.options || [])
      .map((option) => option.value)
      .filter((value) => typeof value === 'string' && value && value !== 'default'),
  );
  const groups = new Map(
    (model.options || []).flatMap((group) =>
      (group.options || [group]).map((entry) => [
        entry.value,
        group.name && group.options ? group.name : '',
      ]),
    ),
  );
  return normalizeModels(
    (model.options || [])
      .flatMap((entry) => entry.options || [entry])
      .map((entry) => ({ id: entry.value, name: entry.name })),
  ).map((entry) => ({
    ...entry,
    provider: groups.get(entry.id),
    efforts: effortsByModel.get(entry.id) || [],
    effortsKnown: effortsByModel.has(entry.id),
    isDefault: entry.id === model.currentValue,
  }));
}

function setDshOption(io, sessionId, configId, value) {
  return io.request('session/set_config_option', { sessionId, configId, value });
}

async function runDsh(runtime, turn, { cwd, signal, spec, command, apps }) {
  const saved = !authConfigured(spec) && isDshOfficialModel(turn.selection.model)
    ? savedOfficialDeepSeek(runtime.store)
    : null;
  const officialApiKey = saved ? runtime.store.decrypt(saved) : undefined;
  const mode = cliPermission(runtime.store, turn);
  const workspace = outputDirectory(runtime.store, turn);
  fs.mkdirSync(deliveryDirectory(runtime.store, turn), { recursive: true });
  runtime.emit(turn, 'permissions.snapshot', {
    text: 'DSH 原生权限 · ' + (mode === 'default' ? '引擎默认' : mode),
    mode,
  });
  return withDsh(spec, command, {
    cwd: workspace,
    home: cwd,
    signal,
    officialApiKey,
    mode,
    timeout: 15 * 60_000,
    spawnProcess: runtime.spawn,
  }, async (io) => {
    const stream = bridge(runtime, turn, io);
    const textFilter = createDshTextFilter();
    const calls = new Map();
    let approvals = Promise.resolve();
    let sessionId;
    io.listen((event) => {
      if (event.method === 'session/request_permission' && event.id != null &&
          sessionId && event.params?.sessionId === sessionId) {
        const callId = event.params.toolCall?.toolCallId;
        const call = calls.get(callId) || event.params.toolCall;
        const input = call?.rawInput;
        const options = Array.isArray(event.params.options) ? event.params.options : [];
        const allow = options.find((option) => option.kind === 'allow_once');
        const reject = options.find((option) => option.kind === 'reject_once');
        const respond = (option) => io.send({
          jsonrpc: '2.0', id: event.id,
          result: { outcome: option
            ? { outcome: 'selected', optionId: option.optionId }
            : { outcome: 'cancelled' } },
        });
        if (typeof callId !== 'string' || !allow) {
          respond(reject);
          return;
        }
        approvals = approvals.then(async () => {
          signal.throwIfAborted();
          const exactCall = hash(JSON.stringify([callId, call.title, input])).slice(0, 20);
          const approved = await runtime.approve(turn, `${turn.id}:${io.id}:${exactCall}`,
            'DSH · ' + (call.title || '原生工具'), { input: JSON.stringify(input ?? null).slice(0, 4000) });
          respond(approved ? allow : reject);
        }).catch(() => respond(reject));
        return;
      }
      acpFilesDenied(io, event);
      if (event.method !== 'session/update' || !sessionId || event.params?.sessionId !== sessionId)
        return;
      const update = event.params.update;
      if (update?.sessionUpdate === 'agent_message_chunk' && update.content?.type === 'text')
        stream.delta(textFilter.push(update.content.text));
      const callId = update?.toolCallId;
      if (update?.sessionUpdate === 'tool_call' && typeof callId === 'string' &&
          typeof update.title === 'string') {
        calls.set(callId, update);
        const { category, summary } = classifyTool(update.title, update.rawInput);
        runtime.emit(turn, 'tool.start', {
          callId, name: update.title, args: update.rawInput, category, summary,
        });
        if (/^(todowrite|update_plan|write_todos)$/i.test(update.title)) {
          const steps = normalizePlanSteps(update.rawInput);
          if (steps.length) runtime.emit(turn, 'plan.updated', { steps });
        }
      }
      if (update?.sessionUpdate === 'tool_call_update' && calls.has(callId) &&
          ['completed', 'failed'].includes(update.status)) {
        const call = calls.get(callId);
        calls.delete(callId);
        runtime.emit(turn, 'tool.end', {
          callId, name: call.title,
          result: update.status === 'completed' ? { completed: true } : { error: 'DSH 原生工具执行失败' },
        });
      }
      if (update?.sessionUpdate === 'usage_update') {
        stream.usage({ used: update.used, contextWindow: update.size });
        if (Number.isFinite(update.used) && Number.isFinite(update.size) && update.size > 0)
          runtime.emit(turn, 'context.usage', {
            engine: 'dsh',
            model: '',
            used: update.used,
            contextWindow: update.size,
          });
      }
    });
    const mcpServers = acpAppServer(apps, await initializeAcp(io));
    const session = await io.request('session/new', { cwd: workspace, mcpServers });
    if (!session?.sessionId) throw Error('DSH 没有返回会话 ID');
    sessionId = session.sessionId;
    if (turn.selection.model) await setDshOption(io, sessionId, 'model', turn.selection.model);
    if (turn.selection.effort && turn.selection.effort !== 'default')
      await setDshOption(io, sessionId, 'reasoning_effort', turn.selection.effort);
    stream.receipt(sessionId);
    stream.start();
    const result = await io.request('session/prompt', {
      sessionId,
      prompt: [
        {
          type: 'text',
          text: runtime.context(turn, { trace: true, appToolsMounted: mcpServers.length > 0 }) + '\n\n' + promptFor(runtime, turn),
        },
      ],
    }).catch((error) => {
      if (error.code === 'CLI_AUTH' && isDshOfficialModel(turn.selection.model))
        throw Error(officialApiKey || authConfigured(spec)
          ? 'DSH 无法使用当前 DeepSeek 凭据，请在「设置 → 直连 API → DeepSeek」重新验证。'
          : 'DSH 的官方模型需要 DeepSeek API Key，请在「设置 → 直连 API → DeepSeek」添加。');
      throw error;
    });
    if (!['end_turn', 'max_tokens'].includes(result?.stopReason)) throw Error('DSH 未正常完成本轮');
    stream.delta(textFilter.finish());
    stream.usage(result.usage);
    return stream.finish();
  });
}

async function runCursor(runtime, turn, { cwd, signal, spec, command, apps }) {
  if (!authConfigured(spec)) throw Error('Cursor 独立配置目录缺少宿主凭据');
  return withCli(spec, command, spec.acp, { cwd, signal, timeout: apps ? 15 * 60_000 : 120000 }, async (io) => {
    const stream = bridge(runtime, turn, io);
    let sessionId;
    io.listen((event) => {
      acpFilesDenied(io, event);
      if (event.method !== 'session/update' || event.params?.sessionId !== sessionId) return;
      const update = event.params.update;
      if (update?._meta?.isReplay || event.params._meta?.isReplay) return;
      if (update?.sessionUpdate === 'agent_message_chunk' && update.content?.type === 'text')
        stream.delta(update.content.text);
      if (update?.sessionUpdate === 'current_mode_update' && update.currentModeId !== 'ask')
        throw Error('Cursor 已离开受限 Ask 模式');
    });
    const session = await prepareCursor(io, cwd, apps);
    sessionId = session.sessionId;
    stream.receipt(sessionId);
    if (turn.selection?.model)
      await io.request('session/set_model', { sessionId, modelId: turn.selection.model });
    stream.start();
    const result = await io.request('session/prompt', {
      sessionId,
      prompt: [
        {
          type: 'text',
          text: runtime.context(turn, { trace: true, appToolsMounted: session.appsMounted }) + '\n\n' + promptFor(runtime, turn),
        },
      ],
    });
    if (!['end_turn', 'max_tokens'].includes(result?.stopReason))
      throw Error('ACP 引擎未正常完成本轮');
    stream.usage(result.usage);
    return stream.finish();
  });
}
