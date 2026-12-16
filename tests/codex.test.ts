import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../server/index.ts';
import { runCodex } from '../server/codex-driver.ts';
import { id } from '../server/store.ts';

test('Codex adapter persists native IDs, routes tools, normalizes items and resumes the same thread', async (t) => {
  const s = createApp({ directory: fs.mkdtempSync(path.join(os.tmpdir(), 'picore-cli-test-')) });
  s.runtime.closing = true;
  t.after(() => s.close());
  s.store.setSetting('local', 'codex', { enabled: true });
  const calls = [];
  let launch = 0;
  s.runtime.spawn = () => {
    launch++;
    const proc = new EventEmitter();
    proc.stdin = new PassThrough();
    proc.stdout = new PassThrough();
    proc.stderr = new PassThrough();
    proc.kill = () => {
      proc.emit('exit', 0);
    };
    const out = (msg) => proc.stdout.write(JSON.stringify(msg) + '\n');
    let buffer = '';
    proc.stdin.on('data', (data) => {
      buffer += data;
      let i;
      while ((i = buffer.indexOf('\n')) >= 0) {
        const m = JSON.parse(buffer.slice(0, i));
        buffer = buffer.slice(i + 1);
        calls.push(m);
        if (m.method === 'initialize') out({ id: m.id, result: { userAgent: 'fixture' } });
        else if (m.method === 'config/read')
          out({
            id: m.id,
            result: {
              config: { features: { shell_tool: false, unified_exec: false, view_image: false } },
            },
          });
        else if (m.method === 'thread/start' || m.method === 'thread/resume')
          out({ id: m.id, result: { thread: { id: 'native-thread' } } });
        else if (m.method === 'turn/start') {
          out({ id: m.id, result: { turn: { id: `native-turn-${launch}` } } });
          out({ method: 'turn/started', params: { turn: { id: `native-turn-${launch}` } } });
          out({
            method: 'item/reasoning/summaryTextDelta',
            params: { itemId: 'thought', delta: '公开推理摘要' },
          });
          out({
            id: 999,
            method: 'item/tool/call',
            params: { tool: 'current_time', arguments: {}, callId: 'time-call' },
          });
        } else if (m.id === 999 && m.result) {
          assert.equal(m.result.success, true);
          out({ method: 'item/agentMessage/delta', params: { itemId: 'answer', delta: '完成' } });
          out({
            method: 'item/completed',
            params: { item: { type: 'agentMessage', id: 'answer', text: '完成：已读取时间' } },
          });
          out({ method: 'turn/completed', params: { turn: { status: 'completed' } } });
        }
      }
    });
    return proc;
  };
  const thread = s.store.get("SELECT * FROM threads WHERE workspace='local' LIMIT 1");
  s.store.run("UPDATE bots SET engine='codex' WHERE id=?", thread.bot_id);
  const first = s.runtime.enqueue('local', thread.id, { text: '读取时间', sendId: id() });
  assert.equal(await runCodex(s.runtime, first, new AbortController().signal), '完成：已读取时间');
  assert.equal(
    s.store.get('SELECT native_turn_id FROM turns WHERE id=?', first.id).native_turn_id,
    'native-turn-1',
  );
  const snapshot = s.store.get(
    "SELECT payload FROM events WHERE turn_id=? AND kind='context.injected'",
    first.id,
  );
  assert.equal(
    JSON.parse(snapshot.payload).text,
    calls.find((call) => call.method === 'thread/start').params.baseInstructions,
  );
  const next = s.runtime.enqueue('local', thread.id, { text: '再读一次', sendId: id() });
  s.store.setSetting('local', 'cliPermission:' + thread.bot_id, { codex: 'workspace-write' });
  await runCodex(s.runtime, next, new AbortController().signal);
  assert.equal(calls.filter((c) => c.method === 'thread/start').length, 1);
  assert.equal(calls.filter((c) => c.method === 'thread/resume').length, 1);
  assert.equal(calls.find((c) => c.method === 'thread/resume').params.threadId, 'native-thread');
  assert.equal(calls.find((c) => c.method === 'thread/resume').params.sandbox, 'workspace-write');
  assert.equal(calls.findLast((c) => c.method === 'turn/start').params.sandboxPolicy.type, 'workspaceWrite');
  assert.ok(
    calls
      .find((c) => c.method === 'thread/start')
      .params.dynamicTools.some((t) => t.name === 'memory_save'),
  );
  assert.ok(
    s.store.get(
      "SELECT * FROM events WHERE turn_id=? AND kind='content.delta' AND instr(payload,'reasoning_text')>0",
      first.id,
    ),
  );
});
