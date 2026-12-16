import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const directory = path.join(root, '.picore');
const installation = createHash('sha256').update(directory.toLowerCase()).digest('hex');
const address = 'http://127.0.0.1:4318';
const sources = fs.globSync(['server/**/*.mjs', 'shared/**/*.mjs', 'package-lock.json', '.env'], { cwd: root });
const lastSourceChange = Math.max(...sources.map((file) => fs.statSync(path.join(root, file)).mtimeMs));

async function inspect() {
  try {
    const response = await fetch(address + '/api/host/launcher', {
      headers: { 'X-PiCore-Launcher': '1' },
      redirect: 'error',
      signal: AbortSignal.timeout(1500),
    });
    if (!response.ok) throw Error('4318 已被其他服务占用。');
    const host = await response.json();
    if (host.installation !== installation || !Number.isSafeInteger(host.pid) || host.pid <= 0)
      throw Error('4318 已被另一个 PiCore 工作区占用。');
    return host;
  } catch (error) {
    if (error.cause?.code === 'ECONNREFUSED') return null;
    throw error;
  }
}

async function start() {
  if (!fs.existsSync(path.join(root, 'dist', 'index.html')))
    throw Error('网页尚未构建。请先运行 npm.cmd run build。');
  const probe = spawnSync(process.execPath, ['--version'], { windowsHide: true, timeout: 4000 });
  if (probe.error || probe.status !== 0)
    throw Error('此窗口无法启动子进程。请从 Windows 文件资源管理器双击 PiCore.cmd。');

  const host = await inspect();
  if (host && !host.previewHost && host.startedAt >= lastSourceChange) return;
  if (host) {
    if (host.busy) throw Error('PiCore 还有任务正在执行，请稍后再启动。');
    // Replace only the idle PiCore process identified by this installation's local endpoint.
    process.kill(host.pid, 'SIGTERM');
    for (let attempt = 0; attempt < 20; attempt++) {
      if (!(await inspect())) break;
      if (attempt === 19) throw Error('PiCore 的旧后端尚未退出。');
      await delay(150);
    }
  }

  const stdout = fs.openSync(path.join(directory, 'picore-host.out.log'), 'a');
  const stderr = fs.openSync(path.join(directory, 'picore-host.err.log'), 'a');
  let child;
  let launchError;
  try {
    child = spawn(process.execPath, [path.join(root, 'server', 'index.mjs')], {
      cwd: root,
      env: {
        ...process.env,
        PICORE_PORT: '4318',
        PICORE_DATA_DIR: directory,
        PICORE_PREVIEW_HOST: '',
        PICORE_PUBLIC_DEMO: '',
      },
      detached: true,
      windowsHide: true,
      stdio: ['ignore', stdout, stderr],
    });
    child.on('error', (error) => { launchError = error; });
  } finally {
    fs.closeSync(stdout);
    fs.closeSync(stderr);
  }
  for (let attempt = 0; attempt < 50; attempt++) {
    if (launchError || child.exitCode != null) throw Error('启动失败，请查看 .picore/picore-host.err.log。');
    const ready = await inspect();
    if (ready && !ready.previewHost) {
      child.unref();
      return;
    }
    await delay(200);
  }
  child.unref();
  throw Error('等待 PiCore 启动超时，请查看 .picore/picore-host.err.log。');
}

fs.mkdirSync(directory, { recursive: true });
const lock = path.join(directory, 'desktop-start.lock');
let handle;
try {
  try {
    handle = fs.openSync(lock, 'wx');
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
    if (Date.now() - fs.statSync(lock).mtimeMs < 30000) throw Error('PiCore 正在启动，请稍候。');
    fs.unlinkSync(lock);
    handle = fs.openSync(lock, 'wx');
  }
  await start();
  console.log('PiCore 已启动 http://localhost:4318');
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  if (handle !== undefined) {
    fs.closeSync(handle);
    fs.unlinkSync(lock);
  }
}
