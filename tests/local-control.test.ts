import assert from 'node:assert/strict';
import test from 'node:test';
import { LocalControl } from '../server/local-control.ts';
import { availableTools, executeTool } from '../server/tools.ts';

test('local observation approval is limited to the turn, while input needs its own approval', async () => {
  let calls = 0;
  let closed = false;
  const approvals = [];
  let decision = async () => 'decline';
  const store = { get: (sql) => sql.includes('FROM bots') ? { permissions: '{}' } : null,
    setting: (_scope, _key, fallback) => fallback };
  const localControl = new LocalControl(store, async () => ({
    listTools: async () => ({ tools: ['browser_snapshot', 'browser_take_screenshot', 'browser_click', 'browser_run_code'].map((name) => ({
      name, inputSchema: { type: 'object', properties: {} },
    })) }),
    callTool: async () => { calls++; return { content: [{ type: 'text', text: 'private example' }] }; },
    close: async () => { closed = true; },
  }));
  const receipts = [];
  const runtime = { store, localControl, mcp: { list: () => [] }, integrations: { tools: () => [] },
    emit() {}, approveChoice: (...args) => { approvals.push(args); return decision(...args); },
    toolResult: (_turn, _id, _name, result) => { receipts.push(result); return result; } };
  const turn = { workspace: 'local', bot_id: 'a', id: 'first', engine: 'codex' };
  const other = { ...turn, bot_id: 'b', id: 'other' };
  localControl.claim(turn);
  localControl.claim(other);
  await localControl.prepare(turn, new AbortController().signal);
  await localControl.prepare(other, new AbortController().signal);
  const [tool] = localControl.tools(turn);
  assert.equal(tool.name, 'local_browser_snapshot');
  assert.ok(!localControl.tools(turn).some(({ remoteName }) => remoteName === 'browser_run_code'));
  assert.ok(availableTools(runtime, other).some(({ name }) => name === tool.name));
  assert.notEqual(localControl.tools(other)[0].authorization, tool.authorization);
  assert.equal(approvals.length, 0);
  assert.equal(localControl.state().browser.active, false);
  assert.match((await executeTool(runtime, turn, tool.name, {}, 'rejected')).error, /拒绝/);
  assert.match((await executeTool(runtime, turn, 'local_browser_take_screenshot', {}, 'also-rejected')).error, /拒绝/);
  assert.equal(approvals.length, 1);
  assert.equal(calls, 0);
  assert.equal(localControl.state().browser.active, false);
  await localControl.finish(turn);

  decision = async () => 'accept';
  assert.equal((await executeTool(runtime, other, tool.name, {}, 'approved')).content[0].text, 'private example');
  assert.equal((await executeTool(runtime, other, 'local_browser_take_screenshot', {}, 'also-approved')).content[0].text, 'private example');
  assert.deepEqual(receipts.at(-1), { completed: true });
  assert.equal(approvals.length, 2);
  assert.equal(approvals[1][2], 'local_browser_task_access');
  assert.equal(approvals[1][3].scope, 'observe');
  decision = async () => 'decline';
  assert.match((await executeTool(runtime, other, 'local_browser_click', {}, 'write-rejected')).error, /拒绝/);
  assert.equal(approvals[2][3].scope, 'action');
  assert.deepEqual(approvals[2][5], ['accept', 'decline']);
  assert.equal(localControl.state().browser.active, true);
  await localControl.stop('browser');
  await assert.rejects(executeTool(runtime, other, tool.name, {}, 'stopped'), /未开放/);
  assert.equal(calls, 2);
  assert.equal(closed, true);
  assert.deepEqual(localControl.tools(other), []);

  const next = { ...turn, id: 'second' };
  localControl.claim(next);
  await localControl.prepare(next, new AbortController().signal);
  assert.ok(localControl.tools(next).some(({ name }) => name === tool.name));
  assert.equal(localControl.state().browser.active, false);
  const response = Promise.withResolvers();
  decision = () => response.promise;
  const firstCall = executeTool(runtime, next, tool.name, {}, 'pending');
  const secondCall = executeTool(runtime, next, 'local_browser_take_screenshot', {}, 'also-pending');
  assert.equal(approvals.length, 4);
  assert.equal(localControl.state().browser.active, true);
  await localControl.stop('browser');
  response.resolve('accept');
  await assert.rejects(firstCall, /已停止/);
  await assert.rejects(secondCall, /已停止/);
  assert.equal(calls, 2);
  await localControl.close();
});

test('a browser session approval is scoped to the target and revocable', async () => {
  const store = { get: (sql) => sql.includes('FROM bots') ? { permissions: '{}' } : null,
    setting: (_scope, _key, fallback) => fallback };
  const localControl = new LocalControl(store, async () => ({
    listTools: async () => ({ tools: [{ name: 'browser_navigate', inputSchema: {
      type: 'object', properties: { url: { type: 'string' } }, required: ['url'],
    } }] }),
    callTool: async () => ({ content: [] }),
    close: async () => {},
  }));
  const prompts = [];
  const runtime = { store, localControl, mcp: { list: () => [] }, integrations: { tools: () => [] },
    emit() {}, async approveChoice(_turn, _id, _tool, args, _signal, options) {
      prompts.push(options);
      return args.target === 'https://example.com' ? 'acceptForSession' : 'decline';
    }, toolResult: (_turn, _id, _name, result) => result };
  async function navigate(id, thread_id, url) {
    const turn = { id, thread_id, workspace: 'local', bot_id: 'a', engine: 'codex' };
    localControl.claim(turn);
    await localControl.prepare(turn, new AbortController().signal);
    try { return await executeTool(runtime, turn, 'local_browser_navigate', { url }, id); }
    finally { await localControl.finish(turn); }
  }
  try {
    assert.ok(!(await navigate('1', 'chat', 'https://example.com')).error);
    assert.ok(!(await navigate('2', 'chat', 'https://example.com/')).error);
    assert.equal(prompts.length, 1);
    assert.match((await navigate('3', 'chat', 'https://example.com/account')).error, /拒绝/);
    assert.deepEqual(prompts[1], ['accept', 'decline']);
    assert.match((await navigate('4', 'chat', 'https://example.org')).error, /拒绝/);
    assert.ok(!(await navigate('5', 'other-chat', 'https://example.com')).error);
    assert.equal(prompts.length, 4);
    await localControl.stop('browser');
    assert.ok(!(await navigate('6', 'chat', 'https://example.com')).error);
    assert.equal(prompts.length, 5);
  } finally {
    await localControl.close();
  }
});
