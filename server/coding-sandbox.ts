import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const project = fileURLToPath(new URL('../', import.meta.url));
const resultLimit = 512 * 1024;
const runtimeLimit = 125_000;
let busy = false;

export const sandboxEnabled = () => !!process.env.PICORE_CODING_SANDBOX;

function taskKey(turn) {
  return createHash('sha256').update(JSON.stringify([turn.workspace, turn.bot_id, turn.id])).digest('hex');
}

export function sandboxWorkspace(store, turn) {
  return path.join(store.directory, 'sandbox-work', taskKey(turn));
}

export function sandboxOutputDirectory(store, turn) {
  if (!/^[a-zA-Z0-9_-]+$/u.test(turn.id)) throw Error('沙箱任务编号无效。');
  return path.join(store.directory, 'sandbox-results', taskKey(turn), turn.id);
}

function prepareDirectory(root, target) {
  const realRoot = fs.realpathSync(root);
  const rel = path.relative(root, target);
  const effectiveRel = rel.startsWith('..') ? path.relative(realRoot, target) : rel;
  let directory = realRoot;
  for (const segment of effectiveRel.split(path.sep)) {
    if (!segment || segment === '.' || segment === '..') throw Error('沙箱目录无效。');
    directory = path.join(directory, segment);
    try {
      fs.mkdirSync(directory, { mode: 0o700 });
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
    }
    if (!fs.lstatSync(directory).isDirectory()) throw Error('沙箱目录必须是普通目录。');
  }
  return directory;
}

export function cleanSandboxWorkspace(store, turn) {
  if (!sandboxEnabled() || turn.engine !== 'pi') return;
  fs.rmSync(sandboxWorkspace(store, turn), { recursive: true, force: true });
}

function invoke(args, request, signal) {
  return new Promise((resolve, reject) => {
    const child = spawn('/usr/bin/prlimit', args, {
      env: { PATH: '/usr/bin:/bin', LANG: 'C.UTF-8' },
      stdio: ['pipe', 'pipe', 'pipe'],
      detached: true,
    });
    const output = [];
    let diagnostic = '';
    let bytes = 0;
    let failure;
    const stop = (error) => {
      failure ??= error;
      if (child.pid) {
        try { process.kill(-child.pid, 'SIGKILL'); } catch { child.kill(); }
      }
    };
    const abort = () => stop(signal.reason ?? Error('沙箱任务已取消。'));
    const timeout = setTimeout(() => stop(Error('沙箱执行器超时。')), runtimeLimit);
    signal.addEventListener('abort', abort, { once: true });
    if (signal.aborted) abort();
    child.stdin.on('error', () => {});
    child.stdin.end(JSON.stringify(request));
    child.stdout.on('data', (chunk) => {
      bytes += chunk.length;
      if (bytes > resultLimit) stop(Error('沙箱输出超过限制。'));
      else output.push(chunk);
    });
    child.stderr.on('data', (chunk) => { diagnostic = (diagnostic + chunk.toString('utf8')).slice(-1000); });
    child.on('error', (error) => { failure ??= error; });
    child.on('close', (code) => {
      clearTimeout(timeout);
      signal.removeEventListener('abort', abort);
      if (failure) return reject(failure);
      if (code !== 0) return reject(Error(`云沙箱无法执行（状态 ${code}）：${diagnostic.trim() || '执行器退出'}`));
      try {
        const reply = JSON.parse(Buffer.concat(output).toString('utf8'));
        if (reply.error) reject(Error(reply.error));
        else resolve(reply.result);
      } catch {
        reject(Error('云沙箱没有返回有效结果。'));
      }
    });
  });
}

export async function runSandboxTool(store, turn, name, args, callId, signal) {
  signal.throwIfAborted();
  if (process.env.PICORE_CODING_SANDBOX !== 'bwrap') throw Error('未知的云沙箱配置。');
  const bwrap = process.env.PICORE_BWRAP_PATH || '/usr/bin/bwrap';
  if (process.platform !== 'linux' || !path.isAbsolute(bwrap) ||
      !fs.existsSync(bwrap) || !fs.existsSync('/usr/bin/prlimit'))
    throw Error('云沙箱执行器不可用，需要 Linux、bubblewrap 和 prlimit。');
  if (busy) throw Error('云沙箱正在处理另一个工具调用，请稍后重试。');
  busy = true;
  try {
    const workspace = prepareDirectory(store.directory, sandboxWorkspace(store, turn));
    const output = prepareDirectory(store.directory, sandboxOutputDirectory(store, turn));
    prepareDirectory(store.directory, path.join(workspace, 'outputs'));
    const wrapper = [
      '--fsize=16777216:16777216', '--nofile=256:256', '--', bwrap,
      '--unshare-pid', '--unshare-net', '--unshare-ipc', '--unshare-uts', '--unshare-user',
      '--disable-userns', '--cap-drop', 'ALL', '--die-with-parent', '--new-session',
      '--ro-bind', '/usr', '/usr', '--symlink', 'usr/bin', '/bin',
      '--symlink', 'usr/lib', '/lib', '--symlink', 'usr/lib64', '/lib64',
      '--proc', '/proc', '--dev', '/dev', '--size', '33554432', '--tmpfs', '/tmp',
      '--ro-bind', process.execPath, '/runtime/node',
      '--ro-bind', path.join(project, 'server'), '/app/server',
      '--ro-bind', path.join(project, 'shared'), '/app/shared',
      '--ro-bind', path.join(project, 'node_modules'), '/app/node_modules',
      '--bind', workspace, '/workspace',
      '--bind', path.dirname(output), '/workspace/outputs',
      '--chdir', '/workspace', '--clearenv',
      '--setenv', 'PATH', '/runtime:/usr/bin:/bin', '--setenv', 'HOME', '/workspace',
      '--setenv', 'LANG', 'C.UTF-8', '--setenv', 'TMPDIR', '/tmp',
      '--', '/runtime/node', '/app/server/coding-sandbox-worker.ts',
    ];
    return await invoke(wrapper, { name, args, callId }, signal);
  } finally {
    busy = false;
  }
}
