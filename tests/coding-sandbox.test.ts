import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { executeCodingTool } from '../server/coding-tools.ts';
import { collectOutputFiles, outputDirectory } from '../server/artifact-files.ts';
import { cleanSandboxWorkspace, sandboxWorkspace } from '../server/coding-sandbox.ts';

const turn = { id: 'first', workspace: 'local', bot_id: 'demo', engine: 'pi' };
const signal = new AbortController().signal;

test('cloud configuration errors never fall back to host commands', async () => {
  const previous = process.env.PICORE_CODING_SANDBOX;
  process.env.PICORE_CODING_SANDBOX = 'invalid-for-test';
  try {
    await assert.rejects(executeCodingTool({}, turn, 'bash', {
      command: 'true', description: 'Check fallback',
    }, 'bash', signal), /未知的云沙箱配置/u);
  } finally {
    if (previous === undefined) delete process.env.PICORE_CODING_SANDBOX;
    else process.env.PICORE_CODING_SANDBOX = previous;
  }
});

test('a non-Linux host refuses to execute in bwrap mode', {
  skip: process.platform === 'linux',
}, async () => {
  const previous = process.env.PICORE_CODING_SANDBOX;
  process.env.PICORE_CODING_SANDBOX = 'bwrap';
  try {
    await assert.rejects(executeCodingTool({}, turn, 'read', {
      file_path: 'example.txt',
    }, 'read', signal), /执行器不可用/u);
  } finally {
    if (previous === undefined) delete process.env.PICORE_CODING_SANDBOX;
    else process.env.PICORE_CODING_SANDBOX = previous;
  }
});

test('Linux worker generates, checks, exports and isolates a webpage', {
  skip: process.env.PICORE_CODING_SANDBOX !== 'bwrap',
}, async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'picore-sandbox-test-'));
  const store = { directory };
  const run = (name, args, task = turn) => executeCodingTool(store, task, name, args, name, signal);
  const shell = (command, task, timeoutMs) => run('bash', { command, description: 'Smoke check', timeoutMs }, task);
  try {
    const file_path = 'outputs/first/index.html';
    await fs.writeFile(path.join(directory, 'host-private.txt'), 'private fixture');
    await run('write', { file_path: 'scratch.txt', content: 'first task' });
    await run('write', { file_path, content: '<!doctype html><h1>Draft</h1>' });
    await run('edit', { file_path, old_string: 'Draft', new_string: 'Portfolio' });
    assert.match((await run('read', { file_path })).content, /Portfolio/u);
    assert.equal((await shell('grep -q Portfolio outputs/first/index.html')).exitCode, 0);
    assert.equal((await shell(`test ! -e '${directory}/host-private.txt' && test ! -e /sys/class/net/eth0 && test "$(ls /proc/net/dev | wc -l)" -le 3`)).exitCode, 0);
    assert.equal((await shell('test ! -e scratch.txt', { ...turn, id: 'second' })).exitCode, 0);
    const timeout = await shell('sleep 5', turn, 100);
    assert.equal(timeout.timedOut, true);
    cleanSandboxWorkspace(store, turn);
    await assert.rejects(fs.access(sandboxWorkspace(store, turn)), { code: 'ENOENT' });
    assert.deepEqual(collectOutputFiles(store, outputDirectory(store, turn)).map(({ filename }) => filename), ['index.html']);
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
});
