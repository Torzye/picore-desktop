// Read-only native CLI contract check. Does not submit a model turn or use user credentials.
import { spawn } from 'node:child_process';
import readline from 'node:readline';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'picore-codex-contract-'));
const proc = spawn(
  process.env.PICORE_CODEX_BIN || 'codex',
  [
    'app-server',
    '-c',
    'features.shell_tool=false',
    '-c',
    'features.unified_exec=false',
    '-c',
    'features.view_image=false',
    '-c',
    'web_search="disabled"',
  ],
  {
    cwd: home,
    windowsHide: true,
    env: {
      PATH: process.env.PATH,
      SystemRoot: process.env.SystemRoot,
      HOME: home,
      USERPROFILE: home,
      CODEX_HOME: home,
    },
  },
);
let seq = 0;
const requests = new Map();
let stderr = '';
proc.stderr.on('data', (x) => {
  stderr += x;
});
readline.createInterface({ input: proc.stdout }).on('line', (line) => {
  try {
    const msg = JSON.parse(line);
    if (msg.id !== undefined && requests.has(msg.id)) {
      const { resolve, reject, timer } = requests.get(msg.id);
      clearTimeout(timer);
      requests.delete(msg.id);
      msg.error ? reject(Error(msg.error.message)) : resolve(msg.result);
    }
  } catch {}
});
proc.on('error', (e) => {
  for (const r of requests.values()) {
    clearTimeout(r.timer);
    r.reject(e);
  }
});
const rpc = (method, params) =>
  new Promise((resolve, reject) => {
    const id = ++seq;
    const timer = setTimeout(
      () => reject(Error('RPC timeout: ' + method + ' ' + stderr.slice(-400))),
      15000,
    );
    requests.set(id, { resolve, reject, timer });
    proc.stdin.write(JSON.stringify({ id, method, params }) + '\n');
  });
try {
  const init = await rpc('initialize', {
    clientInfo: { name: 'picore_contract_test', title: 'PiCore test', version: '0.1.0' },
    capabilities: { experimentalApi: true },
  });
  proc.stdin.write('{"method":"initialized"}\n');
  const config = await rpc('config/read', { includeLayers: false });
  const features = config.config.features;
  if (
    features.shell_tool !== false ||
    features.unified_exec !== false ||
    features.view_image !== false
  )
    throw Error('native confinement flags not effective');
  const thread = await rpc('thread/start', {
    cwd: home,
    approvalPolicy: 'untrusted',
    sandbox: 'read-only',
    baseInstructions: 'PiCore contract check. No work requested.',
    dynamicTools: [
      {
        name: 'current_time',
        description: 'Read host time',
        inputSchema: { type: 'object', properties: {}, required: [] },
      },
    ],
  });
  if (!thread.thread?.id) throw Error('missing thread id');
  console.log(
    JSON.stringify({
      initialized: !!init.userAgent,
      confinement: true,
      threadStart: true,
      modelTurnSubmitted: false,
    }),
  );
} finally {
  proc.kill();
  for (const r of requests.values()) clearTimeout(r.timer);
}
