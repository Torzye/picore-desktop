import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import readline from 'node:readline';

const exec = promisify(execFile);
const npmPackage = '@openai/codex';
export const cliLimits = [
  '-c',
  'shell_environment_policy.inherit="none"',
  '-c',
  'features.shell_tool=false',
  '-c',
  'features.unified_exec=false',
  '-c',
  'features.view_image=false',
  '-c',
  'features.apps=false',
  '-c',
  'features.plugins=false',
  '-c',
  'features.skill_mcp_dependency_install=false',
  '-c',
  'mcp_servers={}',
  '-c',
  'web_search="disabled"',
];

export const blockedMcpArgs = (names = []) =>
  names
    .filter((name) => /^[\w-]+$/.test(name))
    .flatMap((name) => ['-c', 'mcp_servers.' + name + '.enabled=false']);
const activeMcpNames = (config: any) =>
  Object.entries(config?.mcp_servers || {})
    .filter(([, v]: [string, any]) => v.enabled !== false)
    .map(([name]) => name);

export function cliProcess(store, config, cwd) {
  const shared = config.authMode === 'system';
  const cliHome = shared
    ? process.env.CODEX_HOME || path.join(os.homedir(), '.codex')
    : path.join(store.directory, 'codex-home');
  if (!shared) fs.mkdirSync(cliHome, { recursive: true });
  const binary =
    store.setting('local', 'managedCodex')?.binary || process.env.PICORE_CODEX_BIN || 'codex';
  const sqliteHome = path.join(store.directory, shared ? 'codex-state' : 'codex-private-state');
  fs.mkdirSync(sqliteHome, { recursive: true });
  return {
    binary,
    env: {
      PATH: process.env.PATH,
      SystemRoot: process.env.SystemRoot,
      USERPROFILE: shared ? os.homedir() : cwd,
      HOME: shared ? os.homedir() : cwd,
      CODEX_HOME: cliHome,
      CODEX_SQLITE_HOME: sqliteHome,
      APPDATA: shared ? process.env.APPDATA : undefined,
      LOCALAPPDATA: shared ? process.env.LOCALAPPDATA : undefined,
      ...(!shared && process.env.PICORE_CODEX_API_KEY
        ? { OPENAI_API_KEY: process.env.PICORE_CODEX_API_KEY }
        : {}),
    },
  };
}

export function verifyCliLimits(config: any, { shared = false, apps }: any = {}) {
  const features = config?.features;
  if (
    features?.shell_tool !== false ||
    features.unified_exec !== false ||
    features.view_image !== false
  )
    throw Error('Codex 未确认工具限制，请使用兼容版本');
  if (
    (shared || apps) &&
    (features.apps !== false ||
      features.plugins !== false ||
      activeMcpNames(config).some((name) => name !== apps?.name))
  )
    throw Error('当前 CLI 配置仍开放原生应用或 MCP，PiCore 无法安全接入');
  if (apps && (config.mcp_servers?.[apps.name]?.url !== apps.url ||
      config.mcp_servers[apps.name].enabled === false))
    throw Error('Codex 未确认 PiCore 应用桥接配置');
}

async function readCatalog({ binary, env }: any, cwd: string, options: any = {}) {
  const child = spawn(binary, ['app-server', ...cliLimits, ...blockedMcpArgs(options.blockedMcp)], {
    cwd,
    env,
    windowsHide: true,
    shell: false,
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  let stderr = '';
  child.stderr.setEncoding('utf8').on('data', (chunk) => {
    stderr = (stderr + chunk).slice(-8000);
  });
  const lines = readline.createInterface({ input: child.stdout });
  const requests = new Map();
  let count = 0;
  const fail = (error) => {
    for (const { reject } of requests.values()) reject(error);
    requests.clear();
  };
  child.once('error', fail);
  child.once('close', () =>
    fail(
      Error(
        /state DB|sqlite state runtime/i.test(stderr)
          ? 'Codex 无法打开运行状态数据库，请检查 PiCore 数据目录是否可写'
          : 'CLI 进程已退出',
      ),
    ),
  );
  child.stdin.on('error', fail);
  lines.on('line', (line) => {
    let obj;
    try {
      obj = JSON.parse(line);
    } catch {
      return;
    }
    const r = requests.get(obj.id);
    if (!r) return;
    requests.delete(obj.id);
    obj.error ? r.reject(Error('CLI 未完成 ' + r.method)) : r.resolve(obj.result);
  });
  const send = (m) => child.stdin.write(JSON.stringify(m) + '\n');
  const rpc = (method, params) =>
    new Promise((resolve, reject) => {
      const id = ++count;
      requests.set(id, { resolve, reject, method });
      send({ id, method, params });
    });
  const timeout = setTimeout(() => {
    const method = [...requests.values()][0]?.method;
    fail(Error('Codex CLI 响应超时' + (method ? '（' + method + '）' : '')));
    child.kill();
  }, options.timeout || 15000);
  try {
    await rpc('initialize', {
      clientInfo: { name: 'picore', title: 'PiCore', version: '0.1.0' },
      capabilities: { experimentalApi: true },
    });
    send({ method: 'initialized' });
    const config = await rpc('config/read', { includeLayers: false });
    const activeMcp = activeMcpNames(config.config);
    if (activeMcp.length && options.discoverMcp) return { disabledMcp: activeMcp, discover: true };
    verifyCliLimits(config.config, { shared: options.shared });
    const account = await rpc('account/read', { refreshToken: false });
    const models = [];
    let cursor = null;
    for (let page = 0; page < 5; page++) {
      const result = await rpc('model/list', {
        limit: 50,
        includeHidden: false,
        ...(cursor ? { cursor } : {}),
      });
      for (const m of result.data || []) {
        const id = m.model || m.id;
        if (!m.hidden && id && !models.some((row) => row.id === id))
          models.push({
            id,
            name: m.displayName || id,
            efforts: (m.supportedReasoningEfforts || []).map((e) => e.reasoningEffort),
            isDefault: !!m.isDefault,
          });
      }
      cursor = result.nextCursor;
      if (!cursor) break;
    }
    return { signedIn: !!account.account || !account.requiresOpenaiAuth, models };
  } finally {
    clearTimeout(timeout);
    lines.close();
    child.kill();
  }
}

const versionNumbers = (v) =>
  v
    ?.match(/^([0-9]+)\.([0-9]+)\.([0-9]+)/)
    ?.slice(1)
    .map(Number);
function isNewer(latest, current) {
  if (!latest || !current) return false;
  const a = versionNumbers(latest),
    b = versionNumbers(current);
  if (!a || !b) return false;
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i];
  return current.includes('-') && !latest.includes('-');
}
async function latestVersion() {
  const r = await fetch('https://registry.npmjs.org/@openai%2fcodex/latest', {
    signal: AbortSignal.timeout(6000),
  });
  if (!r.ok) throw Error('无法查询 npm 版本');
  const version = (await r.json()).version;
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw Error('稳定版版本号无效');
  return version;
}
export function createCliManager(store) {
  let versionState = {
    installed: false,
    version: '',
    latest: '',
    models: [],
    signedIn: false,
    error: '',
    versionError: '',
  };
  let checking, installing;
  let blockedMcp = [];
  let connectionMode = 'system';
  const status = () => {
    const config = store.setting('local', 'codex', {});
    const binary = store.setting('local', 'managedCodex')?.binary || process.env.PICORE_CODEX_BIN;
    const installed = !!binary && !!codexBinaryStamp(binary);
    const cache = installed ? store.setting('local', 'codexCatalog', {}) : {};
    const catalogCached =
      installed &&
      !versionState.models.length &&
      cache.binary === binary &&
      cache.stamp === codexBinaryStamp(binary) &&
      Array.isArray(cache.models) &&
      cache.models.length > 0;
    return {
      ...versionState,
      installed: versionState.installed || installed,
      version:
        versionState.version ||
        (installed ? store.setting('local', 'managedCodex', {})?.version : '') ||
        '',
      models: catalogCached ? cache.models : versionState.models,
      catalogCached,
      enabled: !!config?.enabled,
      managed: !!store.setting('local', 'managedCodex'),
      updateAvailable: isNewer(versionState.latest, versionState.version),
      authMode: config.authMode === 'picore' ? 'picore' : connectionMode,
      ...(connectionMode === 'picore' || config.authMode === 'picore'
        ? {
            loginHome: path.join(store.directory, 'codex-home'),
            loginBinary:
              store.setting('local', 'managedCodex')?.binary || process.env.PICORE_CODEX_BIN,
          }
        : {}),
    };
  };
  async function probe(latest) {
    const config = store.setting('local', 'codex', {});
    const cwd = path.join(store.directory, 'cli-probe');
    fs.mkdirSync(cwd, { recursive: true });
    const target = cliProcess(store, { ...config, authMode: 'system' }, cwd);
    const remote = latest
      ? latestVersion().then(
          (value) => ({ latest: value, versionError: '' }),
          (error) => ({ versionError: error.message }),
        )
      : Promise.resolve({});
    let version = '',
      models = [],
      signedIn = false,
      launchBlocked = false,
      error = '';
    try {
      const { stdout } = await exec(target.binary, ['--version'], {
        cwd,
        env: target.env,
        windowsHide: true,
        timeout: 4000,
        maxBuffer: 8192,
      });
      version = stdout.match(/\d+\.\d+\.\d+(?:-[\w.-]+)?/)?.[0] || '';
      if (!version) throw Error('无法识别 Codex 版本');
      let result;
      const mode = config.authMode === 'picore' ? 'picore' : 'system';
      connectionMode = mode;
      if (mode === 'system') {
        try {
          result = await readCatalog(target, cwd, { shared: true, discoverMcp: true });
          blockedMcp = result.disabledMcp || [];
          if (result.discover)
            result = await readCatalog(target, cwd, { shared: true, blockedMcp });
        } catch (error) {
          if (!/数据库|已退出|超时/.test(error.message)) throw error;
          connectionMode = 'picore';
        }
      }
      if (!result) {
        blockedMcp = [];
        result = await readCatalog(cliProcess(store, { ...config, authMode: 'picore' }, cwd), cwd, {
          shared: true,
          timeout: 40000,
        });
      }
      ({ models, signedIn } = result);
      if (models.length && codexBinaryStamp(target.binary))
        rememberCodexCatalog(store, target.binary, models);
    } catch (e) {
      launchBlocked = ['EPERM', 'EACCES'].includes(e.code);
      error = launchBlocked
        ? '当前 PiCore 进程没有权限启动 Codex CLI'
        : version
          ? e.message
          : '宿主没有检测到可运行的 Codex CLI';
    }
    versionState = {
      ...versionState,
      installed: !!version,
      version,
      models,
      signedIn,
      launchBlocked,
      error,
      ...(await remote),
    };
    return status();
  }
  const check = ({ latest = true } = {}) => {
    checking ||= probe(latest).finally(() => {
      checking = null;
    });
    return checking;
  };
  async function connect() {
    const found = await check({ latest: false });
    if (!found.installed || found.error) throw Error(found.error || '未安装 Codex CLI');
    const config = store.setting('local', 'codex', {});
    store.setSetting('local', 'codex', {
      ...config,
      enabled: true,
      authMode: connectionMode,
      blockedMcp,
    });
    return status();
  }
  function install() {
    installing ||= installManaged().finally(() => {
      installing = null;
    });
    return installing;
  }
  async function installManaged() {
    const version = await latestVersion();
    const platform = process.platform,
      arch = process.arch;
    if (!['win32', 'linux', 'darwin'].includes(platform) || !['x64', 'arm64'].includes(arch))
      throw Error('当前平台没有可用的 Codex npm 构建');
    const base = path.join(store.directory, 'engines', 'codex');
    fs.mkdirSync(base, { recursive: true });
    const prefix = fs.mkdtempSync(path.join(base, version + '-'));
    const npmCli = [
      process.env.PICORE_NPM_CLI,
      path.join(path.dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js'),
      path.resolve(path.dirname(process.execPath), '../lib/node_modules/npm/bin/npm-cli.js'),
      '/usr/share/nodejs/npm/bin/npm-cli.js',
    ].find((p) => p && fs.existsSync(p));
    if (!npmCli) throw Error('找不到宿主 npm，请通过 PICORE_NPM_CLI 指定 npm-cli.js');
    try {
      await exec(
        process.execPath,
        [
          npmCli,
          'install',
          '--prefix',
          prefix,
          '--ignore-scripts',
          '--no-audit',
          '--no-fund',
          '--registry',
          'https://registry.npmjs.org',
          npmPackage + '@' + version,
        ],
        { cwd: prefix, windowsHide: true, timeout: 180000, maxBuffer: 1024 * 1024 },
      );
    } catch {
      throw Error('Codex 下载或安装失败，请检查宿主到 npm 的连接后重试');
    }
    const vendor = path.join(
      prefix,
      'node_modules',
      '@openai',
      'codex-' + platform + '-' + arch,
      'vendor',
    );
    const filename = platform === 'win32' ? 'codex.exe' : 'codex';
    const binary = fs
      .readdirSync(vendor, { recursive: true })
      .filter((p) => path.basename(p) === filename)
      .map((p) => path.join(vendor, p))
      .find((p) => fs.statSync(p).isFile());
    if (!binary) throw Error('安装包里没有找到对应平台的 Codex 可执行文件');
    const receipt = await exec(binary, ['--version'], {
      cwd: prefix,
      windowsHide: true,
      timeout: 8000,
      maxBuffer: 8192,
    });
    if (!receipt.stdout.trim().endsWith(version)) throw Error('下载版本校验失败');
    const previous = store.setting('local', 'managedCodex');
    store.setSetting('local', 'managedCodex', { version, binary });
    try {
      if (checking) await checking;
      return await connect();
    } catch (error) {
      store.setSetting('local', 'managedCodex', previous);
      await check({ latest: false });
      throw error;
    }
  }
  return { status, check, connect, install };
}

function codexBinaryStamp(binary) {
  if (!path.isAbsolute(binary)) return null;
  try {
    const info = fs.statSync(binary);
    return info.isFile() ? `${info.size}:${info.mtimeMs}` : null;
  } catch {
    return null;
  }
}

export function rememberCodexCatalog(store, binary, models) {
  const stamp = codexBinaryStamp(binary);
  if (stamp) store.setSetting('local', 'codexCatalog', { binary, stamp, models });
}
