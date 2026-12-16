import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { supportsAppTools } from '../shared/integrations.ts';

const require = createRequire(import.meta.url);
const browserChannels = { msedge: ['Microsoft', 'Edge', 'msedge.exe'], chrome: ['Google', 'Chrome', 'chrome.exe'] };
function installedBrowser(channel) {
  if (process.platform !== 'win32') return;
  const [vendor, browser, exe] = browserChannels[channel];
  return [process.env['ProgramFiles(x86)'], process.env.ProgramFiles, process.env.LOCALAPPDATA]
    .filter(Boolean).map((folder) => path.join(folder, vendor, browser, 'Application', exe))
    .find((binary) => fs.statSync(binary, { throwIfNoEntry: false })?.isFile());
}
const allowed = {
  browser: new Set(['browser_snapshot', 'browser_navigate', 'browser_tabs', 'browser_click',
    'browser_type', 'browser_fill_form', 'browser_select_option', 'browser_press_key', 'browser_take_screenshot']),
  desktop: new Set(['AX', 'GUI']),
};
const cuaTools = new Set(['list_apps', 'launch_app', 'list_windows', 'get_window_state',
  'get_desktop_state', 'bring_to_front', 'click', 'double_click', 'drag', 'type_text', 'press_key', 'hotkey', 'scroll']);
const observationTools = new Set(['browser_snapshot', 'browser_take_screenshot', 'list_apps', 'list_windows',
  'get_window_state', 'get_desktop_state', 'bring_to_front', 'scroll']);
const projectCuaDriver = fileURLToPath(new URL('../.picore/drivers/trycua/cua-driver.exe', import.meta.url));
const cuaLaunchParameters = {
  type: 'object',
  properties: {
    name: { type: 'string', description: 'Windows 显示的应用名称。' },
    path: { type: 'string', description: '已知的本机 Windows .exe 绝对路径。' },
  },
  oneOf: [{ required: ['name'] }, { required: ['path'] }],
  additionalProperties: false,
};

function webAddress(value) {
  let url;
  try { url = new URL(value); } catch { throw Error('请提供完整网页地址'); }
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password)
    throw Error('只支持无内嵌凭据的 HTTP(S) 网页地址');
  return url;
}

function operationScope(grant, tool, args) {
  if (observationTools.has(tool) || (tool === 'browser_tabs' && args.action === 'list'))
    return { type: 'observe' };
  if (tool === 'open_url' || tool === 'browser_navigate') {
    const url = webAddress(args.url);
    if (tool === 'open_url' && !grant.browsers[args.browser || grant.channel]) throw Error('未找到指定浏览器');
    if (url.pathname === '/' && !url.search && !url.hash)
      return { type: 'target', target: url.origin, key: [tool, args.browser || grant.channel, url.origin] };
  }
  if (tool === 'launch_app') {
    const { name, path: executable } = args;
    const validName = typeof name === 'string' && name === name.trim()
      && /^[\p{L}\p{N}][\p{L}\p{N} ._()+-]{0,127}$/u.test(name)
      && !/\.(bat|cmd|ps1|vbs|js|msi|lnk|appref-ms)$/i.test(name);
    const validPath = typeof executable === 'string' && /^[a-z]:\\[^<>:"|?*\r\n]+\.exe$/i.test(executable);
    if (Object.keys(args).length !== 1 || !(validName || validPath))
      throw Error('请提供一个应用名称或本机 .exe 的绝对路径');
    if (validPath) return { type: 'target', target: executable, key: [tool, executable] };
  }
  return { type: 'action' };
}

function program(kind, channel) {
  if (kind === 'browser') {
    try {
      const script = path.join(path.dirname(require.resolve('@playwright/mcp')), 'cli.js');
      if (fs.statSync(script).isFile()) return { command: process.execPath, args: [script, '--extension', '--browser', channel] };
    } catch {}
  } else if (kind === 'desktop') {
    const binary = process.env.PICORE_HCU_BIN;
    if (binary && path.isAbsolute(binary) && fs.statSync(binary, { throwIfNoEntry: false })?.isFile())
      return { command: binary, args: ['mcp'] };
    if (process.platform === 'win32') {
      const installed = process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA,
        'Programs', 'trycua', 'cua-driver-rs', 'bin', 'cua-driver.exe');
      const driver = [process.env.PICORE_CUA_DRIVER_BIN, projectCuaDriver, installed].find((candidate) =>
        candidate && path.isAbsolute(candidate) && fs.statSync(candidate, { throwIfNoEntry: false })?.isFile());
      if (driver) return { command: driver, args: ['mcp'], provider: 'trycua' };
    }
  }
  return null;
}

export class LocalControl {
  [key: string]: any;
  constructor(store, open = openMcp) {
    this.store = store;
    this.open = open;
    this.grants = new Map();
    this.catalogs = new Map();
    this.browserSessions = new Map();
    this.sessionApprovals = new Map();
    this.permits = new WeakSet();
    this.executing = new Set();
  }
  state() {
    return Object.fromEntries(Object.keys(allowed).map((kind) => {
      const active = [...this.grants.values()].some((grant) => grant.kind === kind &&
        (grant.approvedAccess || grant.pendingApprovals) && !grant.controller.signal.aborted)
        || [...this.sessionApprovals.values()].includes(kind);
      return [kind, { active }];
    }));
  }
  claim(turn) {
    if (turn.workspace !== 'local' || !supportsAppTools(turn.engine)) return;
    const saved = this.store.setting('local', `localControl:${turn.bot_id}`, {})?.browser;
    const channel = saved === 'chrome' || (!installedBrowser('msedge') && installedBrowser('chrome')) ? 'chrome' : 'msedge';
    for (const kind of Object.keys(allowed)) {
      const key = `${turn.id}:${kind}`;
      if (this.grants.has(key)) continue;
      const command = program(kind, channel);
      const browsers = kind === 'browser' ? Object.fromEntries(Object.keys(browserChannels).map((name) => [name, installedBrowser(name)])) : {};
      if (!command && !Object.values(browsers).some(Boolean)) continue;
      this.grants.set(key, { key, kind, sessionKey: turn.thread_id || turn.id, turnId: turn.id, command, browsers, channel,
        controller: new AbortController(), token: randomUUID(), tools: [] });
    }
  }
  async prepare(turn, signal) {
    for (const grant of this.grants.values()) {
      if (grant.turnId !== turn.id) continue;
      const { kind } = grant;
      grant.signal = AbortSignal.any([signal, grant.controller.signal]);
      try {
        if (grant.command) await this.prepareMcp(kind, grant);
      } catch { /* Missing tool servers must leave ordinary chat usable. */ }
      if (kind === 'browser' && Object.values(grant.browsers).some(Boolean) && !grant.signal.aborted) grant.tools.push({
        name: 'local_browser_open_url', remoteName: 'open_url', kind, authorization: grant.token,
        description: '在本机 Edge 或 Chrome 中打开 HTTP(S) 网站。仅打开网站时优先使用此工具。回执表示已请求浏览器打开，读取网页需使用 Playwright 扩展。',
        parameters: { type: 'object', properties: { url: { type: 'string' }, browser: { type: 'string', enum: ['msedge', 'chrome'] } },
          required: ['url'], additionalProperties: false },
      });
    }
  }
  async prepareMcp(kind, grant) {
    const key = kind === 'browser' ? `${kind}:${grant.channel}` : grant.command.command;
    if (!this.catalogs.has(key)) {
      const pending = this.readCatalog(grant.command, grant.signal).catch((error) => {
        this.catalogs.delete(key);
        throw error;
      });
      this.catalogs.set(key, pending);
    }
    const catalog = await this.catalogs.get(key);
    grant.signal.throwIfAborted();
    const supported = grant.command.provider === 'trycua' ? cuaTools : allowed[kind];
    grant.tools = catalog.tools.filter(({ name }) => supported.has(name)).map((tool) => ({
      name: `local_${kind}_${kind === 'browser' ? tool.name.replace(/^browser_/, '') : tool.name.toLowerCase()}`,
      remoteName: tool.name, kind,
      description: tool.name === 'launch_app'
        ? '在本机 Windows 登录会话中启动指定应用，返回进程和窗口。可用应用名或已知 .exe 路径。'
        : tool.description || tool.name,
      parameters: tool.name === 'launch_app' ? cuaLaunchParameters : { ...tool.inputSchema, additionalProperties: false },
      authorization: grant.token,
    }));
  }
  async readCatalog(command, signal) {
    const client = await this.open(command, this.store.directory, signal);
    try { return await client.listTools({}, { signal, timeout: 15000 }); }
    finally { await client.close(); }
  }
  async connect(grant, signal) {
    const existing = grant.kind === 'browser' ? this.browserSessions.get(grant.sessionKey) : grant.client;
    if (existing) return existing;
    const client = await this.open(grant.command, this.store.directory, signal);
    if (signal.aborted) await client.close();
    signal.throwIfAborted();
    grant.client = client;
    if (grant.kind === 'browser') {
      this.browserSessions.set(grant.sessionKey, client);
      client.onclose = () => {
        if (this.browserSessions.get(grant.sessionKey) === client) this.browserSessions.delete(grant.sessionKey);
      };
    }
    return client;
  }
  tools(turn) {
    return [...this.grants.values()].flatMap((grant) =>
      grant.turnId === turn.id && !grant.signal?.aborted ? grant.tools : []);
  }
  activeGrant(turn, definition) {
    const grant = this.grants.get(`${turn.id}:${definition.kind}`);
    if (grant?.turnId !== turn.id || !grant.tools.includes(definition) || !grant.signal || grant.signal.aborted)
      throw Error('本机控制授权已结束');
    return grant;
  }
  async authorize(turn, definition, args, approve) {
    const grant = this.activeGrant(turn, definition);
    const scope = operationScope(grant, definition.remoteName, args);
    const sessionKey = scope.key && turn.thread_id && JSON.stringify([
      turn.workspace, turn.thread_id, turn.bot_id, turn.engine, grant.kind, grant.command?.command, scope.key,
    ]);
    grant.requested = true;
    const options = sessionKey ? ['accept', 'acceptForSession', 'decline'] : ['accept', 'decline'];
    if (!sessionKey || !this.sessionApprovals.has(sessionKey)) {
      const request = async () => {
        grant.pendingApprovals = (grant.pendingApprovals || 0) + 1;
        try {
          return await approve(turn, `${turn.id}:${grant.token}:${randomUUID()}`, `local_${grant.kind}_task_access`,
            { firstTool: definition.name, firstArgs: args, scope: scope.type, target: scope.target }, grant.signal, options);
        } finally {
          grant.pendingApprovals--;
        }
      };
      const decision = await (scope.type === 'observe' ? (grant.observationApproval ??= request()) : request());
      grant.signal.throwIfAborted();
      if (decision === 'acceptForSession' && sessionKey) this.sessionApprovals.set(sessionKey, grant.kind);
      else if (decision !== 'accept') return null;
    }
    grant.approvedAccess = true;
    const permit = { grant, definition, args: JSON.stringify(args), signal: grant.signal };
    this.permits.add(permit);
    return permit;
  }
  async call(turn, definition, args, signal, permit) {
    const grant = this.activeGrant(turn, definition);
    signal.throwIfAborted();
    if (!this.permits.delete(permit) || permit.grant !== grant || permit.definition !== definition ||
        permit.args !== JSON.stringify(args)) throw Error('本机操作尚未获准');
    if (definition.remoteName === 'open_url') {
      const url = webAddress(args.url);
      const executable = grant.browsers[args.browser || grant.channel];
      if (!executable) throw Error('未找到指定浏览器');
      const child = spawn(executable, [url.href], { stdio: 'ignore', windowsHide: true, shell: false });
      await once(child, 'spawn');
      child.unref();
      return { content: [{ type: 'text', text: '已向你日常使用的浏览器发出打开网页的请求。当前回执无法确认网页已加载。' }] };
    }
    if (definition.remoteName === 'browser_navigate' && !/^https?:\/\//i.test(args.url || ''))
      throw Error('浏览器导航只接受 HTTP 或 HTTPS 地址');
    if (definition.remoteName === 'browser_tabs' && !['list', 'select'].includes(args.action))
      throw Error('请通过扩展选择标签页，或在已选标签页里导航');
    if (args.filename !== undefined || args.fullPage === true)
      throw Error('本机截图仅返回当前视口');
    if (definition.kind === 'desktop' && Array.isArray(args.actions) && args.actions.length > 1)
      throw Error('每次桌面工具调用只允许执行一个动作');
    if (this.executing.has(grant.kind)) throw Error('另一项本机操作正在执行，请稍后重试');
    this.executing.add(grant.kind);
    let result;
    try {
      const client = await this.connect(grant, signal);
      signal.throwIfAborted();
      result = await client.callTool({ name: definition.remoteName, arguments: args },
        undefined, { signal, timeout: 90000 });
    } finally {
      this.executing.delete(grant.kind);
    }
    const content = result.content.flatMap((part) => {
      if (part.type === 'text') return [{ type: 'text', text: part.text.slice(0, 40000) }];
      if (part.type === 'image' && /^image\/(png|jpeg|webp)$/.test(part.mimeType) && part.data.length <= 4_000_000)
        return [{ type: 'image', mimeType: part.mimeType, data: part.data }];
      return [];
    });
    return { content, ...(result.isError ? { error: '本机操作失败，请根据工具回执检查状态。' } : {}) };
  }
  async disconnectBrowser(sessionKey) {
    const client = this.browserSessions.get(sessionKey);
    this.browserSessions.delete(sessionKey);
    await client?.close();
  }
  async stop(kind) {
    for (const [key, approvedKind] of this.sessionApprovals) {
      if (kind === approvedKind) this.sessionApprovals.delete(key);
    }
    await Promise.allSettled([...this.grants.values()].filter((grant) => grant.kind === kind && grant.requested)
      .map((grant) => this.release(grant)));
  }
  async release(grant, keepBrowser = false) {
    grant.controller.abort(Error('本机控制已停止'));
    try {
      if (grant.kind === 'browser') {
        if (!keepBrowser) await this.disconnectBrowser(grant.sessionKey);
      } else await grant.client?.close();
    }
    finally { if (this.grants.get(grant.key) === grant) this.grants.delete(grant.key); }
  }
  async finish(turn) {
    const claimed = [...this.grants.values()].filter((grant) => grant.turnId === turn.id);
    await Promise.allSettled(claimed.map((grant) => this.release(grant, true)));
    return claimed.some((grant) => grant.requested);
  }
  async close() {
    this.sessionApprovals.clear();
    await Promise.allSettled([...this.grants.values()].map((grant) => this.release(grant)));
    await Promise.allSettled([...this.browserSessions.keys()].map((key) => this.disconnectBrowser(key)));
  }
}

async function openMcp({ command, args }, cwd, signal) {
  const client = new Client({ name: 'PiCore', version: '0.1.0' });
  const transport = new StdioClientTransport({ command, args, cwd, stderr: 'ignore', env: {} });
  try {
    await client.connect(transport, { signal, timeout: 15000 });
    signal.throwIfAborted();
    return client;
  } catch (error) {
    await client.close().catch(() => {});
    throw error;
  }
}
