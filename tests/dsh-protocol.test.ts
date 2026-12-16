import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { PassThrough } from 'node:stream';
import { createDshTextFilter, dshProtocolError } from '../shared/dsh-protocol.ts';
import { createApp } from '../server/index.ts';
import { id } from '../server/store.ts';

test('DSH commands never reach the text stream even when markup is split across chunks', () => {
  for (const markup of [
    '<｜｜DSML｜｜ calls>\n<｜｜DSML｜｜ invoke name="exec">test',
    '<｜DSML｜tool_calls>test',
    '< | DSML | function_calls>test',
  ]) {
    const text = '正文\n' + markup;
    for (let split = 0; split <= text.length; split++) {
      const stream = createDshTextFilter();
      assert.equal(stream.push(text.slice(0, split)) + stream.push(text.slice(split)), '正文\n');
      assert.throws(() => stream.finish(), { message: dshProtocolError });
    }
  }
});

test('normal text and literal angle brackets remain unchanged', () => {
  const stream = createDshTextFilter();
  assert.equal(stream.push('公式 x <') + stream.push(' 2，最后一个符号 <') + stream.finish(),
    '公式 x < 2，最后一个符号 <');
});

test('DSH uses the native workspace and routes its approval and file into PiCore', { timeout: 3000 }, async (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'picore-dsh-test-'));
  const app = createApp({ directory });
  const { store, runtime } = app;
  runtime.closing = true;
  t.after(() => app.close());
  const thread = store.get("SELECT * FROM threads WHERE workspace='local' LIMIT 1");
  const workspace = path.join(directory, 'external-cli', 'dsh');
  store.setSetting('local', 'managedExternalCli:dsh', { binary: process.execPath, prefix: [] });
  store.setSetting('local', 'externalCli:dsh', { enabled: true });
  store.setSetting('local', 'cliPermission:' + thread.bot_id, { dsh: 'workspace-write' });
  store.run("UPDATE bots SET engine='dsh' WHERE id=?", thread.bot_id);
  const turn = runtime.enqueue('local', thread.id, { text: '创建附件', sendId: id() });
  const toolCallId = 'dsh-tool-1';
  runtime.spawn = (binary, args, options) => {
    assert.deepEqual(args, ['--profile', 'acp']);
    assert.equal(options.env.DSH_HOME, workspace);
    assert.equal(options.env.DSH_PERMISSION_MODE, 'workspace-write');
    assert.equal(options.cwd, path.join(workspace, 'outputs', turn.id));
    const proc = new EventEmitter();
    proc.stdin = new PassThrough();
    proc.stdout = new PassThrough();
    proc.stderr = new PassThrough();
    const lines = readline.createInterface({ input: proc.stdin });
    proc.kill = () => lines.close();
    const send = (message) => proc.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...message }) + '\n');
    const update = (update) => send({ method: 'session/update', params: { sessionId: 'dsh-session', update } });
    let prompt;
    lines.on('line', (line) => {
      const message = JSON.parse(line);
      if (message.method === 'initialize') send({ id: message.id, result: { protocolVersion: 1 } });
      if (message.method === 'session/new') {
        assert.equal(message.params.cwd, options.cwd);
        send({ id: message.id, result: { sessionId: 'dsh-session' } });
      }
      if (message.method === 'session/prompt') {
        prompt = message.id;
        update({ sessionUpdate: 'tool_call', toolCallId, title: '原生写入', rawInput: { file: 'result.md' } });
        send({
          id: 'permission', method: 'session/request_permission', params: {
            sessionId: 'dsh-session', toolCall: { toolCallId }, options: [
              { kind: 'allow_once', optionId: 'native-allow' },
              { kind: 'reject_once', optionId: 'native-reject' },
            ],
          },
        });
        setImmediate(() => {
          const approval = store.get('SELECT * FROM approvals WHERE turn_id=?', turn.id);
          assert.match(approval.args, /result\.md/);
          runtime.decide('local', approval.id, true);
        });
      }
      if (message.id === 'permission') {
        assert.deepEqual(message.result.outcome, { outcome: 'selected', optionId: 'native-allow' });
        fs.writeFileSync(path.join(options.cwd, 'result.html'), '<p>打印源文件</p>');
        fs.mkdirSync(path.join(options.cwd, 'edgeprof_single'));
        fs.writeFileSync(path.join(options.cwd, 'edgeprof_single', 'manifest.json'), '{}');
        fs.writeFileSync(path.join(options.cwd, 'deliverables', 'result.md'), '# 成品');
        update({ sessionUpdate: 'tool_call_update', toolCallId, status: 'completed' });
        update({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: '已生成附件。' } });
        send({ id: prompt, result: { stopReason: 'end_turn' } });
      }
    });
    return proc;
  };
  await runtime.run(turn, AbortSignal.timeout(2000));
  const finished = store.get('SELECT status,error FROM turns WHERE id=?', turn.id);
  assert.equal(finished.status, 'completed', finished.error);
  assert.ok(store.get("SELECT 1 FROM events WHERE turn_id=? AND kind='tool.end'", turn.id));
  const [artifact, ...otherFiles] = store.all('SELECT relative_path FROM artifacts JOIN artifact_files ON artifacts.id=artifact_id WHERE turn_id=?', turn.id);
  assert.deepEqual(otherFiles, []);
  assert.equal(fs.readFileSync(path.join(directory, artifact.relative_path), 'utf8'), '# 成品');
});
