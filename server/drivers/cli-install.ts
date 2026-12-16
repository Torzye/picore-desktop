import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const exec = promisify(execFile);
const windows = process.platform === 'win32';

export const npmInstallers = {
  claude: '@anthropic-ai/claude-code',
  dsh: '@deepseek-ai/dsh',
  kimi: '@moonshot-ai/kimi-code',
  'pi-agent': '@earendil-works/pi-coding-agent',
};

const vendorInstallers = {
  grok: {
    windows: 'https://x.ai/cli/install.ps1',
    posix: 'https://x.ai/cli/install.sh',
  },
  antigravity: {
    windows: 'https://antigravity.google/cli/install.ps1',
    posix: 'https://antigravity.google/cli/install.sh',
  },
  cursor: {
    windows: 'https://cursor.com/install?win32=true',
    posix: 'https://cursor.com/install',
  },
};

export function knownInstallDirectories(id) {
  const home = os.homedir();
  const local = process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');
  if (id === 'grok') return [path.join(home, '.grok', 'bin'), path.join(home, '.local', 'bin')];
  if (id === 'antigravity')
    return [path.join(local, 'agy', 'bin'), path.join(home, '.local', 'bin')];
  if (id === 'cursor') return [path.join(local, 'cursor-agent'), path.join(home, '.local', 'bin')];
  return [];
}

function installerEnvironment() {
  // Vendor installers need OS and proxy configuration, not credentials for any agent or PiCore.
  const allowed = [
    'PATH',
    'SystemRoot',
    'WINDIR',
    'ComSpec',
    'TMP',
    'TEMP',
    'TMPDIR',
    'HOME',
    'USERPROFILE',
    'PATHEXT',
    'APPDATA',
    'LOCALAPPDATA',
    'PROCESSOR_ARCHITECTURE',
    'PROCESSOR_ARCHITEW6432',
    'OS',
    'ProgramFiles',
    'ProgramFiles(x86)',
    'ProgramW6432',
    'ProgramData',
    'HTTPS_PROXY',
    'HTTP_PROXY',
    'NO_PROXY',
    'NODE_EXTRA_CA_CERTS',
    'SSL_CERT_FILE',
  ];
  return Object.fromEntries(
    allowed.filter((key) => process.env[key]).map((key) => [key, process.env[key]]),
  );
}

function commandForPackage(prefix, pkg, name) {
  const folder = path.join(prefix, 'node_modules', pkg);
  const manifest = JSON.parse(fs.readFileSync(path.join(folder, 'package.json'), 'utf8'));
  if (manifest.name !== pkg) throw Error('下载包的名称与引擎配置不符');
  const bin = typeof manifest.bin === 'string' ? manifest.bin : manifest.bin?.[name];
  const target = typeof bin === 'string' ? path.resolve(folder, bin) : '';
  if (
    target.startsWith(folder + path.sep) &&
    fs.statSync(target, { throwIfNoEntry: false })?.isFile()
  ) {
    if (/\.[mc]?js$/i.test(target)) return { binary: process.execPath, prefix: [target] };
    if (!windows || /\.exe$/i.test(target)) return { binary: target, prefix: [] };
  }
  throw Error('未在厂商安装包中找到 CLI 入口');
}

async function npmInstall(root, id, name) {
  const npm = [
    process.env.PICORE_NPM_CLI,
    path.join(path.dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js'),
    path.resolve(path.dirname(process.execPath), '../lib/node_modules/npm/bin/npm-cli.js'),
    '/usr/share/nodejs/npm/bin/npm-cli.js',
  ].find((candidate) => candidate && path.isAbsolute(candidate) && fs.existsSync(candidate));
  if (!npm) throw Error('宿主 npm 不可用，无法自动安装此引擎');
  const pkg = npmInstallers[id];
  const prefix = fs.mkdtempSync(path.join(root, 'release-'));
  const timeout = id === 'dsh' ? 20 * 60_000 : 4 * 60_000;
  // Pin the text-only package together with its Windows bootstrap and persistence bindings.
  const slimDsh = id === 'dsh' && windows && process.arch === 'x64';
  const npmFlags = slimDsh ? ['--omit=optional'] : [];
  const packages = slimDsh
    ? [
        pkg + '@0.2.2-rc.5',
        'node-addon-require-builtin-win32-x64-msvc@0.1.10',
        '@koromix/koffi-win32-x64@3.1.1',
      ]
    : [pkg + '@latest'];
  try {
    await exec(
      process.execPath,
      [
        npm,
        'install',
        '--prefix',
        prefix,
        '--cache',
        path.join(path.dirname(root), 'npm-cache'),
        '--ignore-scripts',
        '--no-audit',
        '--no-fund',
        '--prefer-offline',
        '--fetch-retries=1',
        '--fetch-timeout=60000',
        '--registry=https://registry.npmjs.org',
        ...npmFlags,
        '--',
        ...packages,
      ],
      {
        cwd: prefix,
        env: installerEnvironment(),
        windowsHide: true,
        timeout,
        maxBuffer: 1048576,
      },
    );
  } catch (error) {
    try {
      fs.rmSync(prefix, { recursive: true, force: true, maxRetries: 2 });
    } catch {
      // On Windows the interrupted installer may still hold a file open.
    }
    if (error.killed) throw Error('下载 CLI 及其依赖超时，请重试');
    throw Error('官方 npm 包安装失败，请检查宿主网络后重试');
  }
  if (id === 'claude') {
    const family = '@anthropic-ai/claude-code-' + process.platform + '-' + process.arch;
    const binaryName = windows ? 'claude.exe' : 'claude';
    for (const vendor of [family, family + '-musl']) {
      const binary = path.join(prefix, 'node_modules', vendor, binaryName);
      if (fs.statSync(binary, { throwIfNoEntry: false })?.isFile()) return { binary, prefix: [] };
    }
  }
  return commandForPackage(prefix, pkg, name);
}

async function vendorInstall(root, id) {
  const installer = vendorInstallers[id];
  const url = windows ? installer.windows : installer.posix;
  const extension = windows ? '.ps1' : '.sh';
  const folder = fs.mkdtempSync(path.join(root, 'setup-'));
  const script = path.join(folder, 'vendor-install' + extension);
  try {
    const res = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(25000) });
    // Only the publisher's HTTPS installation endpoint (and same-publisher redirects) may supply code.
    const publisher = new URL(url).hostname;
    const destination = new URL(res.url);
    if (
      !res.ok ||
      destination.protocol !== 'https:' ||
      (destination.hostname !== publisher && !destination.hostname.endsWith('.' + publisher))
    ) {
      throw Error('厂商安装源不可用');
    }
    const chunks = [];
    let size = 0;
    for await (const chunk of res.body) {
      size += chunk.length;
      if (size > 2000000) throw Error('厂商安装脚本大小异常');
      chunks.push(chunk);
    }
    if (!size || /^\s*</.test(Buffer.concat(chunks).toString()))
      throw Error('厂商安装脚本响应异常');
    fs.writeFileSync(script, Buffer.concat(chunks), { mode: 0o600, flag: 'wx' });
    const env = installerEnvironment();
    if (windows) {
      const powershell = path.join(
        process.env.SystemRoot || 'C:\\Windows',
        'System32',
        'WindowsPowerShell',
        'v1.0',
        'powershell.exe',
      );
      env.PICORE_VENDOR_INSTALL_FILE = script;
      await exec(
        powershell,
        [
          '-NoProfile',
          '-NonInteractive',
          '-Command',
          '$ErrorActionPreference = "Stop"; & ([ScriptBlock]::Create([IO.File]::ReadAllText($env:PICORE_VENDOR_INSTALL_FILE)))',
        ],
        { env, cwd: folder, windowsHide: true, timeout: 240000, maxBuffer: 1048576 },
      );
    } else
      await exec('/bin/bash', [script], {
        env,
        cwd: folder,
        timeout: 240000,
        maxBuffer: 1048576,
      });
  } catch {
    throw Error('厂商安装程序未完成，请检查宿主网络、系统要求与安装权限后重试');
  } finally {
    fs.rmSync(script, { force: true });
  }
}

export async function installExternalCli(store, id, spec) {
  if (
    !['win32', 'linux', 'darwin'].includes(process.platform) ||
    !['x64', 'arm64'].includes(process.arch)
  )
    throw Error('当前系统没有对应的 CLI 自动安装程序');
  const root = path.join(store.directory, 'engines', id);
  fs.mkdirSync(root, { recursive: true });
  if (Object.hasOwn(npmInstallers, id)) return npmInstall(root, id, spec.commands[0]);
  if (!Object.hasOwn(vendorInstallers, id)) throw Error('未知自动安装来源');
  await vendorInstall(root, id);
  return null;
}
