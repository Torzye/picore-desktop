import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { apply as registerFiles } from './vendor/dsh/tool-fs.mjs';
import { apply as registerBash } from './vendor/dsh/tool-bash.mjs';
import { LocalFileSystem } from './vendor/dsh/fs-local.mjs';
import { codingDirectory } from './artifact-files.ts';
import { sandboxEnabled, runSandboxTool } from './coding-sandbox.ts';

const within = (root, target) => {
  const relative = path.relative(root, target);
  return relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative);
};
const maxOutputBytes = 24 * 1024;

function bashExecutable() {
  if (process.env.PICORE_BASH_PATH) return path.resolve(process.env.PICORE_BASH_PATH);
  if (process.platform !== 'win32') return '/bin/bash';
  return [
    path.join(process.env.ProgramFiles || 'C:/Program Files', 'Git/bin/bash.exe'),
    path.join(process.env.LOCALAPPDATA || 'C:/', 'Programs/Git/bin/bash.exe'),
    'C:/Git/bin/bash.exe',
  ].find((candidate) => fs.existsSync(candidate));
}

function runShell({ command, workdir, timeoutMs, signal }) {
  const executable = bashExecutable();
  if (!executable || !fs.existsSync(executable))
    throw Error('找不到 Bash。Windows 可安装 Git for Windows，或配置 PICORE_BASH_PATH。');
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const windows = process.platform === 'win32';
    const env = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
      /^(PATH|PATHEXT|SYSTEMROOT|WINDIR|COMSPEC|SYSTEMDRIVE|TEMP|TMP|TMPDIR|LANG|LC_ALL)$/i.test(key),
    ));
    // Give Bash a predictable starting directory and avoid loading host startup files.
    env.HOME = workdir;
    const child = spawn(executable, ['--noprofile', '--norc', '-c', command], {
      cwd: workdir, env, windowsHide: true, detached: !windows, stdio: ['ignore', 'pipe', 'pipe'],
    });
    let timedOut = false;
    const stop = () => {
      if (!child.pid) return;
      if (windows) {
        const taskkill = path.join(process.env.SystemRoot || 'C:/Windows', 'System32/taskkill.exe');
        const killer = spawn(taskkill, ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
        killer.on('error', () => child.kill());
        killer.on('exit', (code) => { if (code) child.kill(); });
      } else {
        try { process.kill(-child.pid, 'SIGKILL'); } catch { child.kill(); }
      }
    };
    const timer = setTimeout(() => { timedOut = true; stop(); }, timeoutMs);
    const collect = (stream) => {
      let data = Buffer.alloc(0), bytes = 0;
      stream.on('data', (chunk) => {
        bytes += chunk.length;
        data = Buffer.concat([data, chunk]).subarray(-maxOutputBytes);
      });
      return () => ({ text: data.toString('utf8'), truncated: bytes > data.length, totalBytes: bytes });
    };
    const stdout = collect(child.stdout), stderr = collect(child.stderr);
    signal.addEventListener('abort', stop, { once: true });
    const cleanup = () => { clearTimeout(timer); signal.removeEventListener('abort', stop); };
    child.once('error', (error) => { cleanup(); reject(error); });
    child.once('close', (exitCode, exitSignal) => {
      cleanup();
      resolve({ exitCode, signal: exitSignal, timedOut, aborted: signal.aborted, timeoutMs, stdout: stdout(), stderr: stderr() });
    });
  });
}

const registered = new Map();
const provider = new LocalFileSystem(null, { diffBasisMaxBytes: 64 * 1024 });
async function checkedTarget(root, requested, signal) {
  signal?.throwIfAborted();
  const filename = path.resolve(root, requested);
  if (!within(root, filename) ||
      (process.platform === 'win32' && /[:<>"|?*\x00-\x1f]|(?:^|[\\/])(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|[\\/]|$)|[ .](?:[\\/]|$)/iu.test(path.relative(root, filename))))
    throw Error('路径必须位于当前 Bot 的工作目录内。');
  const target = await provider.resolve(filename, { cwd: root, signal });
  if (!within(root, target.targetKey) || path.relative(filename, target.targetKey))
    throw Error('工具无法通过链接访问该路径。');
  const stats = await fs.promises.lstat(filename).catch((error) => {
    if (error.code !== 'ENOENT') throw error;
  });
  if (stats?.isFile() && stats.nlink !== 1) throw Error('工具无法访问硬链接文件。');
  return target;
}
const context = {
  tools: { register: (tool) => registered.set(tool.name, tool) },
  systemPrompt: { section() {} },
  fs: {
    resolve: (requested, { cwd, signal }) => checkedTarget(cwd, requested, signal),
    stat: provider.stat.bind(provider),
    readText: provider.readText.bind(provider),
    streamText: provider.streamText.bind(provider),
    writeText: provider.writeText.bind(provider),
    editText: provider.editText.bind(provider),
  },
  bash: {
    resolve: (request) => ({ ...request, timeoutMs: Math.min(120000, request.timeoutMs ?? 30000) }),
    run: runShell,
  },
  bashEnv: { collect: () => ({}) },
  emit() {},
  waterfall: async (_name, target, exec) => {
    const prior = await provider.stat(target, exec.signal);
    return prior ? { kind: 'replaceIfVersion', version: prior.version } : { kind: 'createIfAbsent' };
  },
};
registerFiles(context, { readLimit: 2000, readMaxLineLength: 2000, readMaxBytes: 50 * 1024, readStreamMinSize: 64 * 1024 });
registerBash(context, { enableRunInBackground: false });

export const codingToolDefinitions = [...registered.values()].map(({ name, description, parameters }) => ({
  name,
  description: name === 'bash'
    ? 'Execute Bash with explicit user approval and return stdout, stderr and exit status. When cloud sandboxing is configured, execution uses the isolated task workspace without network access. Otherwise the working directory alone does not confine host access.'
    : description + ' Paths are scoped to the current working directory.',
  parameters: {
    type: 'object',
    required: Object.keys(parameters).filter((key) => parameters[key].required),
    properties: Object.fromEntries(Object.entries(parameters).map(([key, { required, ...schema }]) => [key, schema])),
    additionalProperties: false,
  },
}));
export const isCodingTool = (name) => registered.has(name);
export const codingToolAvailable = (name) => sandboxEnabled() || name !== 'bash' || !!bashExecutable();

export async function executeCodingTool(store, turn, name, args, callId, signal) {
  if (sandboxEnabled()) return runSandboxTool(store, turn, name, args, callId, signal);
  const directory = codingDirectory(store, turn);
  let root = fs.realpathSync(store.directory);
  for (const folder of path.relative(store.directory, directory).split(path.sep)) {
    if (!folder || folder === '.' || folder === '..') throw Error('Bot 工作目录无效。');
    const next = path.join(root, folder);
    if (!fs.existsSync(next)) fs.mkdirSync(next);
    if (path.relative(next, fs.realpathSync(next))) throw Error('Bot 工作目录不可通过链接访问。');
    root = next;
  }
  return executeInDirectory(root, name, args, callId, signal);
}

export async function executeInDirectory(root, name, args, callId, signal) {
  if (name === 'bash' && args.workdir !== undefined)
    await checkedTarget(root, args.workdir, signal);
  const tool = registered.get(name);
  const value = await tool.execute(args, { callId, signal, agent: { session: { header: { cwd: root } } } });
  const content = tool.output.render(args, value).map(({ text }) => text).join('\n');
  return name === 'bash'
    ? { content, exitCode: value.exitCode, timedOut: value.timedOut }
    : { path: value.path, content };
}
