import { spawn } from 'node:child_process';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { randomUUID } from 'node:crypto';
import { resolveNodeBinary } from '../node-runtime.ts';

const onWindows = process.platform === 'win32';

export function locateEngine(spec, additionalDirectories = []) {
  const override = process.env[spec.binEnv];
  if (override) {
    if (!path.isAbsolute(override) || !fs.statSync(override, { throwIfNoEntry: false })?.isFile())
      return null;
    if (/\.[mc]?js$/i.test(override)) return { binary: resolveNodeBinary(), prefix: [override] };
    if (!onWindows || /\.exe$/i.test(override)) return { binary: override, prefix: [] };
    return null;
  }

  for (const directory of new Set([
    ...additionalDirectories,
    ...(process.env.PATH || '').split(path.delimiter),
  ])) {
    if (!path.isAbsolute(directory)) continue;
    for (const name of spec.commands) {
      const binary = path.join(directory, name + (onWindows ? '.exe' : ''));
      try {
        if (fs.statSync(binary, { throwIfNoEntry: false })?.isFile()) {
          fs.accessSync(binary, fs.constants.X_OK);
          return { binary, prefix: [] };
        }
      } catch {}
      if (!onWindows) continue;
      for (const pkg of spec.packages || []) {
        const root = path.join(directory, 'node_modules', pkg);
        try {
          const manifest = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
          const bin = typeof manifest.bin === 'string' ? manifest.bin : manifest.bin?.[name];
          if (manifest.name === pkg && typeof bin === 'string') {
            const script = path.resolve(root, bin);
            if (!script.startsWith(root + path.sep) || !fs.statSync(script).isFile()) continue;
            if (/\.exe$/i.test(script)) return { binary: script, prefix: [] };
            if (/\.[mc]?js$/i.test(script)) return { binary: resolveNodeBinary(), prefix: [script] };
          }
        } catch {}
      }
    }
  }
  return null;
}

export function engineEnvironment(spec, cwd) {
  const permitted = [
    'PATH',
    'SystemRoot',
    'WINDIR',
    'TMP',
    'TEMP',
    'TMPDIR',
    'HTTPS_PROXY',
    'HTTP_PROXY',
    'NO_PROXY',
    'NODE_EXTRA_CA_CERTS',
    ...(spec.credentials || []),
  ];
  const env = Object.fromEntries(
    permitted.filter((key) => process.env[key]).map((key) => [key, process.env[key]]),
  );
  const home = spec.privateHome ? cwd : os.homedir();
  return {
    ...env,
    HOME: home,
    USERPROFILE: home,
    ...(spec.homeVariable ? { [spec.homeVariable]: cwd } : {}),
    ...(spec.privateHome
      ? { APPDATA: cwd, LOCALAPPDATA: cwd, XDG_CONFIG_HOME: cwd, XDG_DATA_HOME: cwd }
      : { APPDATA: process.env.APPDATA, LOCALAPPDATA: process.env.LOCALAPPDATA }),
  };
}

export function cliLaunchError(error) {
  if (error.code === 'EPERM' || error.code === 'EACCES')
    return Error('当前 PiCore 后端没有权限启动本机 CLI。请从普通 PowerShell 启动 PiCore，再重新发送消息。');
  return Error('无法启动本机 CLI，请检查引擎安装和可执行文件路径。');
}

export function withCli(
  spec,
  command,
  args,
  { cwd, signal, timeout = 120000, spawnProcess = spawn, env = {} },
  run,
) {
  signal?.throwIfAborted();
  let proc;
  try {
    proc = spawnProcess(command.binary, [...command.prefix, ...args], {
      cwd,
      env: { ...engineEnvironment(spec, cwd), ...env },
      windowsHide: true,
      shell: false,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
  } catch (error) {
    throw cliLaunchError(error);
  }

  let onMessage = () => {};
  let sequence = 0;
  let buffered = '';
  let stderr = '';
  let bytes = 0;
  const pending = new Map();
  let fail;
  let exited;
  const stopped = new Promise((_, reject) => {
    fail = reject;
  });
  const exit = new Promise((resolve) => {
    exited = resolve;
  });
  const stop = () => fail(Error('运行已暂停'));
  const timer = setTimeout(() => fail(Error('CLI 没有在规定时间内完成')), timeout);
  signal?.addEventListener('abort', stop, { once: true });
  proc.on('error', (error) => fail(cliLaunchError(error)));
  proc.stdin.on('error', () => fail(Error('CLI 输入流已关闭')));
  proc.stderr.setEncoding('utf8').on('data', (chunk) => {
    stderr = (stderr + chunk).slice(-4000);
  });
  proc.stdout.setEncoding('utf8').on('data', (chunk) => {
    bytes += chunk.length;
    if (bytes > 10_000_000) return fail(Error('CLI 输出超过上限'));
    buffered += chunk;
    let split;
    while ((split = buffered.indexOf('\n')) >= 0) {
      const line = buffered.slice(0, split).trim();
      buffered = buffered.slice(split + 1);
      const message = decode(line);
      if (message) {
        try {
          const wait = pending.get(message.id);
          if (wait && !message.method && (message.type === 'response' || !message.type)) {
            pending.delete(message.id);
            if (message.error || message.success === false) {
              const auth = /auth|login|unauthori[sz]ed|api.key/i.test(
                JSON.stringify(message.error),
              );
              const error = Error(auth ? 'CLI 尚未登录或凭据不可用' : 'CLI 拒绝请求：' + wait.method);
              if (auth) error.code = 'CLI_AUTH';
              wait.reject(error);
            } else wait.resolve(message.result ?? message.data);
          } else onMessage(message);
        } catch (error) {
          fail(error);
          return;
        }
      }
    }
  });
  proc.once('close', (code) => {
    if (pending.size || code !== 0) {
      fail(
        Error(
          /auth|login|not signed|unauthori[sz]ed|api.key/i.test(stderr)
            ? 'CLI 尚未登录或凭据不可用'
            : 'CLI 已退出，请检查安装、版本和终端配置',
        ),
      );
    }
    if (buffered.trim()) {
      const message = decode(buffered.trim());
      if (message) {
        try {
          onMessage(message);
        } catch (error) {
          fail(error);
        }
      }
    }
    exited({ tail: buffered });
  });
  const send = (msg) => proc.stdin.write(JSON.stringify(msg) + '\n');
  const request = (method, params, pi = false) =>
    new Promise((resolve, reject) => {
      const id = pi ? String(++sequence) : ++sequence;
      pending.set(id, { method, resolve, reject });
      send(pi ? { id, type: method, ...params } : { jsonrpc: '2.0', id, method, params });
    });

  const task = Promise.resolve().then(() =>
    run({
      request,
      send,
      exit,
      listen(fn) {
        onMessage = fn;
      },
      writeInput(text) {
        proc.stdin.end(text);
      },
      id: randomUUID(),
    }),
  );
  return Promise.race([task, stopped]).finally(() => {
    clearTimeout(timer);
    signal?.removeEventListener('abort', stop);
    for (const waiter of pending.values()) waiter.reject(Error('CLI 会话已关闭'));
    pending.clear();
    proc.kill();
  });
}

function decode(line) {
  if (!line.startsWith('{')) return null;
  try {
    return JSON.parse(line);
  } catch {
    return null;
  }
}
