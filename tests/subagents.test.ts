import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../server/index.ts';
import { codingDirectory } from '../server/artifact-files.ts';
import { executeTool, toolPermission, availableTools } from '../server/tools.ts';
import { runEphemeralSubagents } from '../server/subagents.ts';

function startMockOpenAI() {
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => { body += chunk; });
    req.on('end', () => {
      const parsed = JSON.parse(body || '{}');
      const messages = parsed.messages || [];
      const last = messages[messages.length - 1];
      const allText = JSON.stringify(messages);
      const isA = allText.includes('SUBAGENT_TASK_A');
      const isB = allText.includes('SUBAGENT_TASK_B');
      const hasToolResult = messages.some((m) => m.role === 'tool');

      const sendSse = (chunks) => {
        res.writeHead(200, { 'Content-Type': 'text/event-stream' });
        for (const chunk of chunks) {
          res.write(`data: ${JSON.stringify(chunk)}\n\n`);
        }
        res.write('data: [DONE]\n\n');
        res.end();
      };

      if (!hasToolResult && (isA || isB)) {
        const toolName = 'write';
        const args = isA
          ? { file_path: 'branch-a.txt', content: 'RESULT_FROM_BRANCH_A' }
          : { file_path: 'branch-b.txt', content: 'RESULT_FROM_BRANCH_B' };
        const callId = isA ? 'call_a_1' : 'call_b_1';
        sendSse([
          {
            id: 'cmpl-1',
            object: 'chat.completion.chunk',
            model: 'mock-model',
            choices: [{
              index: 0,
              delta: {
                role: 'assistant',
                tool_calls: [{
                  index: 0,
                  id: callId,
                  type: 'function',
                  function: { name: toolName, arguments: JSON.stringify(args) },
                }],
              },
              finish_reason: null,
            }],
          },
          {
            id: 'cmpl-1',
            object: 'chat.completion.chunk',
            model: 'mock-model',
            choices: [{ index: 0, delta: {}, finish_reason: 'tool_calls' }],
          },
        ]);
        return;
      }

      const reply = isA
        ? '子智能体 A 已在独立分支完成写入'
        : isB
          ? '子智能体 B 已在独立分支完成写入'
          : `收到工具结果：${String(last?.content || '').slice(0, 60)}`;
      sendSse([
        {
          id: 'cmpl-2',
          object: 'chat.completion.chunk',
          model: 'mock-model',
          choices: [{ index: 0, delta: { role: 'assistant', content: reply }, finish_reason: null }],
        },
        {
          id: 'cmpl-2',
          object: 'chat.completion.chunk',
          model: 'mock-model',
          choices: [{ index: 0, delta: {}, finish_reason: 'stop' }],
        },
      ]);
    });
  });

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({
        baseUrl: `http://127.0.0.1:${port}/v1`,
        close: () => new Promise((done) => server.close(done)),
      });
    });
  });
}

test('run_subagents default policy is allow, blocked for subagents and non-pi engines', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'picore-subagent-policy-'));
  const { store, runtime, close } = createApp({ directory: dir });
  try {
    const bot = store.get("SELECT * FROM bots WHERE workspace='local' ORDER BY created,rowid LIMIT 1");
    const piTurn = { id: 'turn-1', workspace: 'local', bot_id: bot.id, engine: 'pi' };
    const codexTurn = { id: 'turn-2', workspace: 'local', bot_id: bot.id, engine: 'codex' };
    const subTurn = { ...piTurn, isSubagent: true };

    assert.equal(toolPermission(store, piTurn, bot, 'run_subagents'), 'allow');
    assert.equal(toolPermission(store, codexTurn, bot, 'run_subagents'), 'deny');
    assert.equal(toolPermission(store, subTurn, bot, 'run_subagents'), 'deny');
    assert.ok(availableTools(runtime, piTurn).some((t) => t.name === 'run_subagents'));
    assert.ok(!availableTools(runtime, subTurn).some((t) => t.name === 'run_subagents'));
  } finally {
    await close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('run_subagents spawns parallel branch subagents, isolates workspaces, cleans up, and never pollutes bots/threads', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'picore-subagent-e2e-'));
  const mock = await startMockOpenAI();
  const { store, runtime, close } = createApp({ directory: dir });
  try {
    const bot = store.get("SELECT * FROM bots WHERE workspace='local' ORDER BY created,rowid LIMIT 1");
    const thread = store.get('SELECT * FROM threads WHERE bot_id=?', bot.id);
    store.run("UPDATE bots SET engine='pi' WHERE id=?", bot.id);
    store.setSetting('local', 'model', {
      api: 'openai-completions',
      baseUrl: mock.baseUrl,
      model: 'mock-model',
      key: store.encrypt('test-key'),
      contextWindow: 32000,
      maxTokens: 512,
    });

    const botsBefore = store.get('SELECT count(*) AS c FROM bots').c;
    const threadsBefore = store.get('SELECT count(*) AS c FROM threads').c;

    const turn = {
      id: 'turn-parent-1',
      workspace: 'local',
      thread_id: thread.id,
      bot_id: bot.id,
      engine: 'pi',
    };
    const parentWorkdir = codingDirectory(store, turn);
    fs.mkdirSync(parentWorkdir, { recursive: true });
    fs.writeFileSync(path.join(parentWorkdir, 'parent-seed.txt'), 'SEED_CONTENT', 'utf8');

    const result = await executeTool(
      runtime,
      turn,
      'run_subagents',
      {
        tasks: [
          { role: '分支执行员A', prompt: 'SUBAGENT_TASK_A: 创建 branch-a.txt', workspace_mode: 'branch' },
          { role: '分支执行员B', prompt: 'SUBAGENT_TASK_B: 创建 branch-b.txt', workspace_mode: 'branch' },
        ],
      },
      'call-sub-batch-1',
      new AbortController().signal,
    );

    assert.equal(result.total, 2);
    assert.equal(result.completed, 2);
    assert.equal(result.failed, 0);
    assert.equal(result.cleanedUp, true);

    const [resA, resB] = result.results;
    assert.equal(resA.status, 'completed');
    assert.equal(resB.status, 'completed');
    assert.ok(resA.workspaceChanges.some((c) => c.path === 'branch-a.txt' && c.preview === 'RESULT_FROM_BRANCH_A'));
    assert.ok(resB.workspaceChanges.some((c) => c.path === 'branch-b.txt' && c.preview === 'RESULT_FROM_BRANCH_B'));

    // Parent workspace must remain completely untouched by branch subagents
    assert.equal(fs.existsSync(path.join(parentWorkdir, 'branch-a.txt')), false);
    assert.equal(fs.existsSync(path.join(parentWorkdir, 'branch-b.txt')), false);
    assert.equal(fs.readFileSync(path.join(parentWorkdir, 'parent-seed.txt'), 'utf8'), 'SEED_CONTENT');

    // Temporary subagent workspace directory must be completely destroyed
    assert.equal(fs.existsSync(path.join(store.directory, 'subagent-workspaces', turn.id)), false);

    // Zero pollution of bots/threads tables
    assert.equal(store.get('SELECT count(*) AS c FROM bots').c, botsBefore);
    assert.equal(store.get('SELECT count(*) AS c FROM threads').c, threadsBefore);

    // Observability events emitted
    const events = store.all("SELECT kind FROM events WHERE turn_id=? AND kind LIKE 'subagent.%'", turn.id);
    assert.equal(events.filter((e) => e.kind === 'subagent.start').length, 2);
    assert.equal(events.filter((e) => e.kind === 'subagent.end').length, 2);

    // Guardrail: reject >3 tasks and recursive calls
    await assert.rejects(
      () => runEphemeralSubagents({
        runtime,
        turn,
        args: { tasks: Array.from({ length: 4 }, (_, i) => ({ role: `r${i}`, prompt: 'x' })) },
        resolvePiConfig: async () => ({}),
        createPiModels: () => ({}),
      }),
      /最多并发创建 3 个/,
    );
    await assert.rejects(
      () => runEphemeralSubagents({
        runtime,
        turn: { ...turn, isSubagent: true },
        args: { tasks: [{ role: 'r', prompt: 'x' }] },
        resolvePiConfig: async () => ({}),
        createPiModels: () => ({}),
      }),
      /不允许再次递归/,
    );
  } finally {
    await close();
    await mock.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
