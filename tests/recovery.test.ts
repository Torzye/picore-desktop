import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../server/index.ts';
import { id } from '../server/store.ts';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn) {
  for (let i = 0; i < 700; i++) {
    const v = fn();
    if (v) return v;
    await wait(30);
  }
  throw Error('recovery timed out');
}
test('hard process termination recovers the pending Pi submission and its task plan', async (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'picore-restart-test-'));
  let count = 0;
  const requests = [];
  const model = http.createServer(async (req, res) => {
    let body = '';
    for await (const c of req) body += c;
    requests.push(JSON.parse(body));
    count++;
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    const chunk = (delta) =>
      `data: ${JSON.stringify({ id: 'restart', object: 'chat.completion.chunk', choices: [{ index: 0, delta, finish_reason: null }] })}\n\n`;
    res.write(chunk({ role: 'assistant' }));
    if (count === 1) {
      res.write(chunk({ tool_calls: [{ index: 0, id: 'write-plan', type: 'function', function: {
        name: 'update_plan',
        arguments: JSON.stringify({ plan: [
          { step: '确认任务要求', status: 'completed' },
          { step: '完成断点恢复验证', status: 'in_progress' },
        ] }),
      } }] }));
      res.end('data: {"id":"restart","object":"chat.completion.chunk","choices":[{"index":0,"delta":{},"finish_reason":"tool_calls"}]}\n\ndata: [DONE]\n\n');
    } else if (count > 2) {
      res.write(chunk({ content: '断点恢复成功' }));
      res.end(
        'data: {"id":"restart","object":"chat.completion.chunk","choices":[{"index":0,"delta":{},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n',
      );
    }
  });
  await new Promise((r) => model.listen(0, '127.0.0.1', r));
  t.after(() => {
    model.closeAllConnections();
    model.close();
  });
  const setup = createApp({ directory });
  setup.runtime.closing = true;
  setup.store.setSetting('local', 'model', {
    api: 'openai-completions',
    baseUrl: `http://127.0.0.1:${model.address().port}/v1`,
    model: 'fixture',
    key: setup.store.encrypt('test'),
    contextWindow: 32000,
    maxTokens: 2048,
  });
  const thread = setup.store.get("SELECT * FROM threads WHERE workspace='local' LIMIT 1");
  setup.store.run("UPDATE bots SET engine='pi' WHERE id=?", thread.bot_id);
  const turn = setup.runtime.enqueue('local', thread.id, {
    text: '重启后继续这个任务',
    sendId: id(),
  });
  await setup.close();
  const worker = spawn(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      `import {createApp} from './server/index.mjs'; createApp({directory:process.env.TEST_DIRECTORY}); setInterval(()=>{},10000);`,
    ],
    {
      cwd: process.cwd(),
      windowsHide: true,
      env: { ...process.env, TEST_DIRECTORY: directory },
      stdio: 'pipe',
    },
  );
  let errors = '';
  worker.stderr.on('data', (b) => {
    errors += b;
  });
  t.after(() => worker.kill());
  await until(() => count === 2 || worker.exitCode !== null);
  assert.equal(count, 2, errors);
  worker.kill('SIGKILL');
  await new Promise((r) => worker.once('exit', r));
  const restored = createApp({ directory });
  t.after(() => restored.close());
  const done = await until(() =>
    restored.store.get(
      "SELECT * FROM turns WHERE id=? AND status IN ('completed','failed')",
      turn.id,
    ),
  );
  assert.equal(done.status, 'completed', done.error);
  assert.equal(requests.at(-1).messages.filter((m) => m.role === 'user').length, 1);
  const plan = JSON.parse(restored.store.get('SELECT steps FROM turn_plans WHERE turn_id=?', turn.id).steps);
  assert.equal(plan[1].status, 'in_progress');
  assert.match(
    JSON.stringify(requests.at(-1).messages.filter((message) => message.role === 'system')),
    /本轮已保存的计划/,
  );
  assert.equal(restored.store.get(
    "SELECT count(*) AS n FROM events WHERE turn_id=? AND kind='tool.end' AND json_extract(payload,'$.name')='update_plan'",
    turn.id,
  ).n, 1);
  assert.equal(
    restored.store.get(
      "SELECT count(*) AS n FROM messages WHERE turn_id=? AND role='assistant'",
      turn.id,
    ).n,
    1,
  );
  assert.match(
    restored.store.get("SELECT content FROM messages WHERE turn_id=? AND role='assistant'", turn.id)
      .content,
    /断点恢复成功/,
  );
});
