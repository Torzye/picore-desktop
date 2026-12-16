import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { createApp } from '../server/index.ts';
import { availableTools, executeTool, visibleMemories } from '../server/tools.ts';
import { id, now, json } from '../server/store.ts';
import { collectOutputFiles, outputDirectory, saveOutputFiles } from '../server/artifact-files.ts';
import { modelBudget, modelConfig } from '../server/model-options.ts';
import { recallForTurn, searchHistory } from '../server/history-recall.ts';
const delay = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, timeout = 12000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    const value = await fn();
    if (value) return value;
    await delay(30);
  }
  throw Error('condition timed out');
}
async function setup(t, options = {}) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'picore-test-'));
  const instance = createApp({ directory, ...options });
  const server = instance.app.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  const url = `http://127.0.0.1:${(server.address() as any).port}`;
  const client = () => {
    let cookie = '';
    return async (route: string, body?: any, method: string = body === undefined ? 'GET' : 'POST') => {
      const response = await fetch(url + '/api' + route, {
        method,
        headers: { 'content-type': 'application/json', cookie },
        body: body === undefined ? undefined : json(body),
      });
      if (response.headers.get('set-cookie'))
        cookie = response.headers.get('set-cookie').split(';')[0];
      return { status: response.status, body: await response.json() };
    };
  };
  t.after(async () => {
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
    await instance.close();
  });
  return { ...instance, url, client, directory };
}

test('asset library keeps the attachment record after its local file is removed', async (t) => {
  const { store, client, url } = await setup(t);
  const owner = client();
  await owner('/session', {});
  const { bots } = (await owner('/state')).body;
  const turn = { id: id(), workspace: 'local', bot_id: bots[0].id, engine: 'codex' };
  const output = outputDirectory(store, turn);
  fs.mkdirSync(path.join(output, 'slides'), { recursive: true });
  const filename = path.join(output, 'slides', 'deck.pptx');
  fs.writeFileSync(filename, Buffer.from([0, 255, 10]));
  fs.writeFileSync(path.join(output, '.temporary'), 'temporary');
  const files = collectOutputFiles(store, output);
  assert.deepEqual(files.map((file) => file.filename), ['deck.pptx']);
  store.transaction(() => saveOutputFiles(store, turn, files));
  store.transaction(() => saveOutputFiles(store, turn, files));
  const assets = (await owner('/state')).body.artifacts;
  assert.equal(assets.length, 1);
  const [asset] = assets;
  assert.equal(asset.available, true);
  assert.equal(asset.relative_path, undefined);
  assert.deepEqual((await owner('/artifacts/availability')).body, { [asset.id]: true });

  const session = await fetch(url + '/api/session', { method: 'POST' });
  const download = () => fetch(`${url}/api/artifacts/${asset.id}/download`, {
    headers: { cookie: session.headers.get('set-cookie').split(';')[0] },
  });
  const response = await download();
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-disposition'), /^attachment/);
  assert.deepEqual([...new Uint8Array(await response.arrayBuffer())], [0, 255, 10]);

  const auth = { headers: { cookie: session.headers.get('set-cookie').split(';')[0] } };
  const preview = await fetch(`${url}/api/artifacts/${asset.id}/preview`, auth);
  assert.equal(preview.status, 200);
  assert.equal(preview.headers.get('content-type'), 'application/octet-stream');
  const version = preview.headers.get('x-picore-artifact-version');
  assert.match(version, /^[a-f0-9]{64}$/);
  await preview.arrayBuffer();
  const annotation = { body: 'Keep this slide', anchor: { kind: 'file' }, version };
  const notesRoute = `/artifacts/${asset.id}/annotations`;
  assert.equal((await owner(notesRoute, annotation)).status, 201);
  fs.writeFileSync(filename, Buffer.from([0, 254, 10]));
  assert.equal((await owner(notesRoute, annotation)).status, 409);

  fs.unlinkSync(filename);
  assert.deepEqual((await owner('/artifacts/availability')).body, { [asset.id]: false });
  const missing = await download();
  assert.equal(missing.status, 410);
  assert.deepEqual(await missing.json(), { error: '链接/文件已失效' });
  assert.deepEqual((await owner(notesRoute)).body.map((note) => note.body), ['Keep this slide']);
  assert.equal((await owner(notesRoute, annotation)).status, 410);
  assert.equal((await owner('/state')).body.artifacts[0].id, asset.id);

  const draft = id();
  const html = '<html><body>Site preview</body></html>';
  store.run('INSERT INTO artifacts VALUES(?,?,?,?,?,?,?,?)',
    draft, 'local', bots[0].id, turn.id, 'Site preview', html, 'text/html', now());
  assert.equal((await owner('/publications', { artifactId: draft })).status, 200);
  const state = (await owner('/state')).body;
  assert.ok(state.artifacts.some((file) => file.id === draft));

  const pdfPath = path.join(output, 'document.pdf');
  fs.writeFileSync(pdfPath, '%PDF-1.4\n');
  saveOutputFiles(store, turn, collectOutputFiles(store, output));
  const pdf = (await owner('/state')).body.artifacts.find((file) => file.title === 'document.pdf');
  const pdfPreview = await fetch(`${url}/api/artifacts/${pdf.id}/preview`, auth);
  assert.equal(pdfPreview.headers.get('x-picore-artifact-format'), 'pdf');
  const pdfVersion = pdfPreview.headers.get('x-picore-artifact-version');
  await pdfPreview.arrayBuffer();
  const anchor = { kind: 'region', page: 1, x: 0.2, y: 0.1, width: 0.5, height: 0.2, quote: '选区原文' };
  const pdfNotes = `/artifacts/${pdf.id}/annotations`;
  assert.equal((await owner(pdfNotes, { anchor, version: pdfVersion, body: '批注' })).status, 201);
  assert.deepEqual((await owner(pdfNotes)).body[0].anchor, anchor);
  const workspace = (await owner('/workspace-ui')).body;
  const site = workspace.published.find((publication) => publication.artifact_id === draft);
  assert.ok(site);
  assert.equal((await owner('/publications/' + site.id)).body.content, html);
});

test('API presets validate keys before saving and expose selectable models without credentials', async (t) => {
  const local = await setup(t);
  const visitor = await setup(t, { publicDemo: true });
  const owner = local.client();
  const guest = visitor.client();
  await owner('/session', {});
  await guest('/session', {});
  const fetchLocal = globalThis.fetch;
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    if (url.startsWith('http://127.0.0.1:')) return fetchLocal(url, init);
    assert.equal(url, 'https://api.openai.com/v1/models');
    assert.equal(init.redirect, 'error');
    return init.headers.authorization === 'Bearer test-valid-key'
      ? Response.json({
          data: [
            { id: 'gpt-4.1-mini', context_length: 128000, max_input_tokens: 120000, max_output_tokens: 2048 },
            { id: 'gpt-5-mini' },
            { id: 'text-embedding-3-small' },
          ],
        })
      : new Response(null, { status: 401 });
  });
  const route = '/settings/api-presets/openai/connect';
  assert.equal((await guest(route, { apiKey: 'test-valid-key' })).status, 400);
  assert.equal((await owner(route, { apiKey: 'invalid-key' })).status, 400);
  const connected = await owner(route, {
    apiKey: 'test-valid-key',
    baseUrl: 'https://example.invalid',
  });
  assert.equal(connected.status, 200);
  assert.equal(connected.body.model, 'gpt-5-mini');
  assert.deepEqual(connected.body.models, ['gpt-4.1-mini']);
  assert.equal(connected.body.budgets['gpt-5-mini'].source, 'documented');
  const alternate = connected.body.budgets['gpt-4.1-mini'];
  assert.equal(alternate.source, 'catalog');
  assert.equal(alternate.inputBudget, 120000);
  assert.equal(alternate.outputTokens, 2048);
  const config = modelConfig(local.store, 'local', { provider: 'preset-openai', model: 'gpt-4.1-mini' });
  assert.equal(config.contextWindow, alternate.contextWindow);
  assert.equal(config.maxTokens, alternate.outputTokens);
  assert.equal(JSON.stringify(connected.body).includes('test-valid-key'), false);
  assert.equal((await owner(route, { apiKey: 'invalid-key' })).status, 400);
  assert.equal((await owner(route, {})).status, 200);
  const result = await owner('/model-options');
  assert.equal(result.status, 200, JSON.stringify(result.body));
  const options = result.body;
  assert.deepEqual(
    options.api.find((connection) => connection.preset === 'openai'),
    connected.body,
  );
  const state = (await owner('/state')).body;
  assert.equal(
    (
      await owner(
        '/threads/' + state.threads[0].id + '/model',
        {
          scope: 'thread',
          engine: 'pi',
          provider: 'preset-openai',
          model: 'gpt-4.1-mini',
        },
        'PUT',
      )
    ).status,
    200,
  );
});

test('TokenHub applies its documented budget only to the matching route and model', () => {
  const oldConnection = {
    preset: 'tokenhub',
    baseUrl: 'https://tokenhub.tencentmaas.com/v1',
    model: 'hy4-flash',
    contextWindow: 32768,
    maxTokens: 4096,
  };
  const budget = modelBudget(oldConnection);
  assert.equal(budget.source, 'documented');
  assert.equal(budget.totalWindow, 1024000);
  assert.equal(budget.contextWindow - budget.reserveTokens, 960000);
  assert.equal(budget.outputTokens, 8192);
  assert.equal(modelBudget(oldConnection, 'hy3').inputBudget, 192000);
  assert.equal(modelBudget(oldConnection, 'other-model').source, 'estimated');
  assert.equal(modelBudget({ ...oldConnection, baseUrl: 'https://other.invalid/v1' }).totalWindow, 32768);
});

test('quick creation persists random Bots and group threads without mixing private chat history', async (t) => {
  const s = await setup(t);
  s.runtime.closing = true;
  const owner = s.client();
  await owner('/session', {});
  const first = await owner('/bots', { random: true });
  const second = await owner('/bots', { random: true });
  assert.equal(first.status, 200);
  assert.equal(second.status, 200);
  assert.notEqual(first.body.name, second.body.name);
  assert.equal((await owner('/workspace-ui')).body.profiles[first.body.id].avatarSource, 'mascot');
  const botIds = [first.body.id, second.body.id];
  assert.equal((await owner('/groups', { botIds: [botIds[0], botIds[0]] })).status, 400);
  assert.equal((await owner('/groups', { botIds: ['unknown'] })).status, 400);
  const solo = await owner('/groups', { botIds: [botIds[0]] });
  assert.equal(solo.status, 201);
  const soloRoute = '/groups/' + solo.body.id;
  assert.equal(
    (await owner(soloRoute, { title: '新群名', description: '群聊说明' }, 'PATCH')).status,
    200,
  );
  assert.equal((await owner(soloRoute)).body.group.description, '群聊说明');
  assert.equal(
    (await owner('/state')).body.groups.find((group) => group.id === solo.body.id).title,
    '新群名',
  );
  assert.equal((await owner(soloRoute, {}, 'DELETE')).status, 200);
  assert.equal((await owner(soloRoute)).status, 400);
  assert.equal((await owner('/threads/' + solo.body.members[0].id)).status, 400);
  assert.ok(!(await owner('/state')).body.groups.some((group) => group.id === solo.body.id));
  const created = await owner('/groups', { botIds });
  assert.equal(created.status, 201);
  const { id: groupId, members } = created.body;
  const state = (await owner('/state')).body;
  assert.deepEqual(
    members.map((member) => member.bot_id),
    botIds,
  );
  assert.ok(state.groups.some((group) => group.id === groupId));
  assert.ok(members.every((member) => !state.threads.some((thread) => thread.id === member.id)));
  const privateThread = await owner('/threads', { botId: botIds[0] });
  assert.equal(privateThread.body.bot_id, botIds[0]);
  const privateThreadState = async () => (await owner('/state')).body.threads.find(
    (thread) => thread.id === privateThread.body.id,
  );
  assert.equal((await privateThreadState()).has_messages, 0);
  for (const botId of botIds) s.store.run("UPDATE bots SET engine='codex' WHERE id=?", botId);
  const firstMessage = await owner(`/threads/${privateThread.body.id}/messages`, {
    text: 'private fixture',
    sendId: id(),
  });
  assert.equal(firstMessage.status, 202);
  assert.equal((await privateThreadState()).has_messages, 1);
  const route = `/groups/${groupId}/messages`;
  assert.equal((await owner(route, { botId: 'unknown', text: 'no', sendId: id() })).status, 400);
  const earlier = await owner(route, { text: 'shared fixture', sendId: id() });
  const later = await owner(route, { text: `@${second.body.name} ask next`, sendId: id() });
  assert.equal(earlier.status, 202);
  assert.equal(later.status, 202);
  assert.equal(earlier.body.turns[0].thread_id, members[0].id);
  assert.deepEqual(
    later.body.turns.map((turn) => turn.thread_id),
    [members[1].id],
  );
  assert.match(s.runtime.input(later.body.turns[0]), /shared fixture/);
  assert.doesNotMatch(s.runtime.input(later.body.turns[0]), /private fixture/);
  const group = (await owner(`/groups/${groupId}`)).body;
  assert.deepEqual(
    group.messages.map((message) => message.content),
    ['shared fixture', `@${second.body.name} ask next`],
  );
  assert.equal((await owner(route, { text: '@unknown member', sendId: id() })).status, 400);
  const all = { text: '@everyone 群聊广播', sendId: id() };
  const sent = await owner(route, all);
  assert.equal(sent.status, 202);
  assert.deepEqual(
    sent.body.turns.map((turn) => turn.thread_id),
    members.map((member) => member.id),
  );
  assert.deepEqual((await owner(route, all)).body.turns, sent.body.turns);
  assert.equal((await owner(route, { ...all, text: 'changed' })).status, 400);
  assert.equal(s.runtime.input(sent.body.turns[1]).split('群聊广播').length - 1, 1);
  s.store.run("UPDATE bots SET engine='unconfigured' WHERE id=?", botIds[1]);
  const partial = await owner(route, { text: '＠everyone 再发一条', sendId: id() });
  assert.equal(partial.status, 202);
  assert.equal(partial.body.turns.length, 1);
  assert.match(partial.body.skipped[0], /私聊/);
  s.store.setSetting('local', 'threadModel:' + privateThread.body.id, { engine: 'codex' });
  const scoutMain = (await owner('/workspace-ui')).body.main[botIds[1]];
  s.store.setSetting('local', 'threadModel:' + scoutMain, { engine: 'codex' });
  assert.equal(
    (await owner(route, { text: `@${second.body.name} 继承私聊配置`, sendId: id() })).status,
    202,
  );
});

test('team map departments persist and mentions enqueue one private turn per visible Bot', async (t) => {
  const s = await setup(t);
  s.runtime.closing = true;
  const owner = s.client();
  await owner('/session', {});
  const state = (await owner('/state')).body;
  const scout = state.bots.find((bot) => bot.name === 'Scout');
  const quill = state.bots.find((bot) => bot.name === 'Quill');
  await owner('/bots/' + quill.id + '/profile', { hidden: true }, 'PATCH');
  s.store.run("UPDATE bots SET engine='codex' WHERE workspace='local'");
  const department = await owner('/team-map/departments', { name: '测试部', botId: scout.id });
  assert.equal(department.status, 200);
  const ui = (await owner('/workspace-ui')).body;
  assert.deepEqual(ui.departments, ['测试部']);
  assert.equal(ui.profiles[scout.id].department, '测试部');
  const route = '/team-map/messages';
  assert.equal((await owner(route, { text: '无提及', sendId: id() })).status, 400);
  const request = { text: '@测试部 @Scout 请处理', sendId: id() };
  const sent = await owner(route, request);
  assert.equal(sent.status, 202);
  assert.deepEqual(sent.body.deliveries, [{ botId: scout.id, threadId: ui.main[scout.id] }]);
  assert.deepEqual((await owner(route, request)).body.deliveries, sent.body.deliveries);
  assert.equal(s.store.get('SELECT count(*) n FROM turns').n, 1);
  const all = await owner(route, { text: '@everyone 请检查', sendId: id() });
  assert.equal(all.status, 202);
  assert.equal(all.body.deliveries.length, state.bots.length - 1);
  assert.ok(!all.body.deliveries.some(({ botId }) => botId === quill.id));
  const members = '/team-map/departments/members';
  assert.equal(
    (await owner(members, { name: '测试部', added: ['missing'], removed: [scout.id] }, 'PATCH'))
      .status,
    400,
  );
  assert.equal((await owner('/workspace-ui')).body.profiles[scout.id].department, '测试部');
  assert.equal(
    (await owner(members, { name: '测试部', added: [], removed: [scout.id] }, 'PATCH')).status,
    200,
  );
  const afterRemoval = (await owner('/workspace-ui')).body;
  assert.deepEqual(afterRemoval.departments, ['测试部']);
  assert.equal(afterRemoval.profiles[scout.id].department, '');
  assert.equal(
    (await owner(members, { name: '测试部', added: [scout.id], removed: [] }, 'PATCH')).status,
    200,
  );
  assert.equal((await owner('/workspace-ui')).body.profiles[scout.id].department, '测试部');
});

test('HTTP admission deduplicates sendId, validates ownership and isolates visitor workspaces', async (t) => {
  const s = await setup(t, { publicDemo: true });
  const a = s.client(),
    b = s.client();
  await a('/session', {});
  await b('/session', {});
  const sa = (await a('/state')).body,
    sb = (await b('/state')).body;
  assert.notEqual(sa.workspace.id, sb.workspace.id);
  const thread = sa.threads[0];
  const payload = { text: '你好', sendId: id() };
  assert.equal((await a(`/threads/${thread.id}/messages`, payload)).status, 400);
  const local = await setup(t);
  local.runtime.closing = true;
  const owner = local.client();
  await owner('/session', {});
  const localThread = (await owner('/state')).body.threads[0];
  assert.equal((await owner(`/threads/${localThread.id}/messages`, payload)).status, 400);
  local.store.run("UPDATE bots SET engine='codex' WHERE id=?", localThread.bot_id);
  const first = await owner(`/threads/${localThread.id}/messages`, payload);
  const dup = await owner(`/threads/${localThread.id}/messages`, payload);
  assert.equal(first.status, 202);
  assert.equal(first.body.id, dup.body.id);
  assert.equal(
    local.store.get('SELECT count(*) AS n FROM messages WHERE turn_id=?', first.body.id).n,
    1,
  );
  assert.equal((await b(`/threads/${thread.id}`)).status, 400);
  assert.equal(
    (await b(`/threads/${thread.id}/messages`, { text: '访问他人', sendId: id() })).status,
    400,
  );
  assert.equal(
    (await owner(`/threads/${localThread.id}/messages`, { ...payload, text: '另一个任务' })).status,
    400,
  );
  assert.equal((await a(`/bots/${thread.bot_id}`, { engine: 'pi' }, 'PATCH')).status, 400);
  const cross = await fetch(s.url + '/api/session', {
    method: 'POST',
    headers: { origin: 'https://evil.example', 'content-type': 'application/json' },
    body: '{}',
  });
  assert.equal(cross.status, 403);
});

test('memory scope is enforced in backend and approvals are bound to exact tool arguments', async (t) => {
  const s = await setup(t);
  const bots = s.store.all("SELECT * FROM bots WHERE workspace='local'");
  s.store.run(
    'INSERT INTO memories VALUES(?,?,?,?,?,?,?,1)',
    id(),
    'local',
    'private',
    bots[1].id,
    '秘密',
    'bot2 private fact',
    now(),
  );
  s.store.run(
    'INSERT INTO memories VALUES(?,?,?,?,?,?,?,1)',
    id(),
    'local',
    'shared',
    null,
    '共享',
    'shared fact',
    now(),
  );
  assert.equal(visibleMemories(s.store, 'local', bots[0].id).length, 1);
  assert.equal(visibleMemories(s.store, 'local', bots[1].id).length, 2);
  const turn = {
    id: id(),
    workspace: 'local',
    bot_id: bots[0].id,
    thread_id: s.store.get('SELECT id FROM threads WHERE bot_id=?', bots[0].id).id,
  };
  s.store.run(
    'INSERT INTO turns(id,workspace,thread_id,bot_id,status,created) VALUES(?,?,?,?,?,?)',
    turn.id,
    'local',
    turn.thread_id,
    turn.bot_id,
    'running',
    now(),
  );
  s.runtime.active.set(turn.id, { turn, controller: new AbortController() });
  let promise = executeTool(
    s.runtime,
    turn,
    'memory_save',
    { scope: 'profile', title: '语言', content: '中文' },
    'call1',
  );
  const approval = await until(() =>
    s.store.get("SELECT * FROM approvals WHERE turn_id=? AND status='pending'", turn.id),
  );
  assert.throws(() => s.runtime.decide('local', approval.id, 'acceptForSession'), /不提供该选项/);
  s.runtime.decide('local', approval.id, false);
  assert.match((await promise).error, /拒绝/);
  assert.equal(s.store.get("SELECT count(*) AS n FROM memories WHERE scope='profile'").n, 0);
  promise = executeTool(
    s.runtime,
    turn,
    'memory_save',
    { scope: 'profile', title: '语言', content: '中文' },
    'call2',
  );
  const approval2 = await until(() =>
    s.store.get("SELECT * FROM approvals WHERE turn_id=? AND status='pending'", turn.id),
  );
  s.runtime.decide('local', approval2.id, true);
  assert.equal((await promise).saved, true);
  await executeTool(
    s.runtime,
    turn,
    'memory_save',
    { scope: 'profile', title: '语言', content: '中文' },
    'call2',
  );
  assert.equal(s.store.get("SELECT count(*) AS n FROM memories WHERE scope='profile'").n, 1);
  s.runtime.active.delete(turn.id);
});

test('direct API read-only and supervised gates enforce the tool boundary', async (t) => {
  const s = await setup(t);
  const owner = s.client();
  await owner('/session', {});
  const [bot, target] = (await owner('/state')).body.bots;
  const thread = s.store.get('SELECT * FROM threads WHERE bot_id=?', target.id);
  s.runtime.closing = true;
  s.store.run("UPDATE bots SET engine='codex' WHERE id=?", target.id);
  assert.throws(() => s.runtime.enqueue('local', thread.id, {
    text: 'fixture', sendId: id(), parentId: id(), fallbackModel: { engine: 'pi' },
  }), /只能分派给使用直连 API/);

  assert.equal((await owner('/bots/' + bot.id, { piPermission: 'read-only' }, 'PATCH')).status, 200);
  const turn = { id: id(), workspace: 'local', bot_id: bot.id, engine: 'pi',
    thread_id: s.store.get('SELECT id FROM threads WHERE bot_id=?', bot.id).id };
  s.store.run("INSERT INTO turns(id,workspace,thread_id,bot_id,engine,status) VALUES(?,?,?,?,?,'running')",
    turn.id, turn.workspace, turn.thread_id, bot.id, turn.engine);
  s.store.run('UPDATE bots SET permissions=? WHERE id=?', json({ memory_save: 'allow', mcp_demo: 'allow' }), bot.id);
  const catalog = { name: 'mcp_demo', remoteName: 'demo', authorization: 'first', parameters: { type: 'object' } };
  s.runtime.mcp.catalogs.set('local', [catalog]);
  assert.deepEqual(availableTools(s.runtime, turn).map((tool) => tool.name),
    ['read', 'update_plan', 'memory_search', 'team_list', 'session_search', 'current_time']);
  assert.equal(availableTools(s.runtime, { ...turn, engine: 'codex' }).some((tool) => tool.name === 'update_plan'), false);
  const denied = await executeTool(s.runtime, turn, 'memory_save',
    { scope: 'profile', title: '示例', content: '示例' }, 'readonly');
  assert.match(denied.error, /无权/);
  const plan = [{ step: '核实请求', status: 'in_progress' }];
  assert.equal((await executeTool(s.runtime, turn, 'update_plan', { plan }, 'plan-1')).saved, true);
  const updated = [{ step: '核实请求', status: 'completed' }];
  await executeTool(s.runtime, turn, 'update_plan', { plan: updated }, 'plan-2');
  await executeTool(s.runtime, turn, 'update_plan', { plan }, 'plan-1');
  assert.deepEqual(JSON.parse(s.store.get('SELECT steps FROM turn_plans WHERE turn_id=?', turn.id).steps), updated);
  assert.equal(s.store.get('SELECT id FROM approvals WHERE turn_id=?', turn.id), undefined);
  s.store.run("UPDATE turns SET status='paused' WHERE id=?", turn.id);
  assert.equal((await owner('/bots/' + bot.id, { piTaskPlan: false }, 'PATCH')).status, 200);
  assert.equal(availableTools(s.runtime, turn).some((tool) => tool.name === 'update_plan'), false);
  assert.equal(JSON.parse(s.store.get('SELECT permissions FROM bots WHERE id=?', bot.id).permissions).mcp_demo, 'allow');

  s.store.setSetting('local', 'piPermission:' + bot.id, 'supervised');
  const pending = executeTool(s.runtime, turn, 'mcp_demo', {}, 'mcp-call');
  const approval = s.store.get("SELECT * FROM approvals WHERE turn_id=? AND status='pending'", turn.id);
  assert.equal(approval?.tool, 'mcp_demo');
  s.runtime.mcp.catalogs.set('local', [{ ...catalog, authorization: 'other' }]);
  assert.equal((await owner('/approvals/' + approval.id, { allow: true })).status, 200);
  assert.match((await pending).error, /连接已变更/);
});

test('vendored coding tools register for direct API, enforce workspace scope and require shell approval', async (t) => {
  const s = await setup(t);
  const owner = s.client();
  await owner('/session', {});
  const bot = s.store.get("SELECT id FROM bots WHERE workspace='local' LIMIT 1");
  const turn = { id: id(), workspace: 'local', bot_id: bot.id, engine: 'pi',
    thread_id: s.store.get('SELECT id FROM threads WHERE bot_id=?', bot.id).id };
  s.store.run("INSERT INTO turns(id,workspace,thread_id,bot_id,engine,status) VALUES(?,?,?,?,?,'running')",
    turn.id, turn.workspace, turn.thread_id, bot.id, turn.engine);
  s.store.run('UPDATE bots SET permissions=? WHERE id=?', json({ write: 'allow', edit: 'allow', bash: 'allow' }), bot.id);
  const offered = availableTools(s.runtime, turn).map(({ name }) => name);
  assert.deepEqual(offered.filter((name) => ['read', 'write', 'edit'].includes(name)), ['read', 'write', 'edit']);
  assert.equal(availableTools(s.runtime, { ...turn, engine: 'dsh' }).some(({ name }) => name === 'read'), false);

  const file_path = 'src/example.txt';
  const call = (name, args) => executeTool(s.runtime, turn, name, args, id());
  assert.match((await call('write', { file_path, content: 'hello\n' })).content, /Created file/);
  assert.match((await call('read', { file_path })).content, /1: hello/);
  assert.match((await call('edit', { file_path, old_string: 'hello', new_string: 'world' })).content, /updated successfully/);
  assert.match((await call('read', { file_path })).content, /1: world/);
  assert.match((await call('read', { file_path: '../../picore.db' })).error, /工作目录内/);
  if (offered.includes('bash')) {
    const pending = call('bash', { command: 'printf benign', description: 'Confirm approval gate' });
    const approval = s.store.get("SELECT id,options FROM approvals WHERE turn_id=? AND tool='bash' AND status='pending'", turn.id);
    assert.deepEqual(JSON.parse(approval.options), ['accept', 'decline']);
    assert.equal((await owner('/approvals/' + approval.id, { allow: false })).status, 200);
    assert.match((await pending).error, /拒绝/);
  }
});

test('one-time pairing joins existing workspace; revocation invalidates session', async (t) => {
  const s = await setup(t);
  const owner = s.client(),
    phone = s.client();
  await owner('/session', {});
  const pair = await owner('/pair', {});
  assert.equal(pair.status, 200);
  const token = new URL(pair.body.url).hash.split('=')[1];
  const claimed = await phone('/pair/claim', { token, name: '测试手机' });
  assert.equal(claimed.body.workspace, 'local');
  assert.equal((await phone('/state')).body.device.role, 'paired');
  assert.equal((await phone('/pair/claim', { token })).status, 400);
  assert.equal((await phone('/settings/codex', { enabled: true })).status, 400);
  await owner(`/devices/${claimed.body.id}`, {}, 'DELETE');
  assert.equal((await phone('/state')).status, 401);
});

test('guest pairing uses the configured HTTPS address and expires within its own workspace', async (t) => {
  const s = await setup(t, { publicDemo: true, publicOrigin: 'https://demo.example.test/' });
  const desktop = s.client();
  const phone = s.client();
  const other = s.client();
  const desktopSession = (await desktop('/session', {})).body;
  const otherSession = (await other('/session', {})).body;
  assert.equal(desktopSession.role, 'guest');
  assert.notEqual(otherSession.workspace, desktopSession.workspace);
  assert.deepEqual((await desktop('/state')).body.pairing, { canManage: true, mode: 'https' });

  const first = (await desktop('/pair', {})).body;
  assert.equal(new URL(first.url).origin, 'https://demo.example.test');
  assert.equal(first.expires, first.serverTime + 300000);
  assert.equal(s.store.get('SELECT expires FROM pairings WHERE workspace=?', desktopSession.workspace).expires, first.expires);
  const token = ({ url }) => new URLSearchParams(new URL(url).hash.slice(1)).get('pair');
  assert.equal((await desktop('/pair/claim', { token: token(first) })).status, 400);
  s.store.run('UPDATE pairings SET expires=? WHERE workspace=?', now() - 1, desktopSession.workspace);
  assert.equal((await phone('/pair/claim', { token: token(first) })).status, 400);

  const fresh = (await desktop('/pair', {})).body;
  assert.notEqual(token(fresh), token(first));
  const claimed = (await phone('/pair/claim', { token: token(fresh), name: '手机访客' })).body;
  assert.equal(claimed.workspace, desktopSession.workspace);
  assert.equal(claimed.role, 'paired');
  const phoneState = (await phone('/state')).body;
  const desktopState = (await desktop('/state')).body;
  assert.deepEqual(phoneState.bots.map(({ id }) => id), desktopState.bots.map(({ id }) => id));
  const botId = desktopState.bots[0].id;
  assert.equal((await desktop(`/bots/${botId}`, { name: '配对共享 Bot' }, 'PATCH')).status, 200);
  assert.equal((await phone('/state')).body.bots.find(({ id }) => id === botId).name, '配对共享 Bot');
  assert.equal((await other('/state')).body.bots.some(({ id }) => id === botId), false);
  assert.equal(phoneState.pairing.canManage, false);
  assert.equal((await phone('/pair', {})).status, 400);
  assert.equal((await phone('/settings/codex', { enabled: true })).status, 400);
  assert.equal((await other(`/devices/${claimed.id}`, {}, 'DELETE')).status, 400);
  assert.equal((await desktop(`/devices/${claimed.id}`, {}, 'DELETE')).status, 200);
  assert.equal((await phone('/state')).status, 401);
});

test('public guest pairing stays unavailable without an HTTPS public origin', async (t) => {
  const s = await setup(t, { publicDemo: true, publicOrigin: 'http://demo.example.test' });
  const visitor = s.client();
  await visitor('/session', {});
  assert.equal((await visitor('/pair', {})).status, 400);
  assert.equal((await visitor('/state')).body.pairing.mode, 'unavailable');
});

test('cross-bot delegation retains root/parent and durable reports do not duplicate follow-ups', async (t) => {
  const s = await setup(t);
  s.runtime.closing = true;
  s.store.run("UPDATE bots SET engine='codex' WHERE workspace='local'");
  const bots = s.store.all("SELECT * FROM bots WHERE workspace='local'");
  s.store.run(
    'UPDATE bots SET permissions=? WHERE id=?',
    json({ delegate_task: 'allow' }),
    bots[0].id,
  );
  const thread = s.store.get('SELECT * FROM threads WHERE bot_id=?', bots[0].id);
  const parent = s.runtime.enqueue('local', thread.id, { text: '分派研究', sendId: id() });
  const result = await executeTool(
    s.runtime,
    parent,
    'delegate_task',
    { bot_id: bots[1].id, task: '整理一个计划' },
    'assignment',
  );
  const child = s.store.get('SELECT * FROM turns WHERE id=?', result.task_id);
  assert.equal(child.root_id, parent.id);
  assert.equal(child.parent_id, parent.id);
  assert.notEqual(child.thread_id, parent.thread_id);
  s.store.run(
    'INSERT INTO messages VALUES(?,?,?,?,?,?,?)',
    id(),
    'local',
    child.thread_id,
    child.id,
    'assistant',
    '研究完成',
    now(),
  );
  s.store.run("UPDATE turns SET status='completed' WHERE id=?", child.id);
  s.store.run('INSERT INTO task_reports VALUES(?,0)', child.id);
  s.runtime.deliverReports();
  s.store.run('UPDATE task_reports SET delivered=0 WHERE turn_id=?', child.id);
  s.runtime.deliverReports();
  assert.equal(
    s.store.get('SELECT count(*) AS n FROM turns WHERE send_id=?', `return:${child.id}`).n,
    1,
  );
  assert.equal(s.store.get('SELECT count(*) AS n FROM inbox WHERE turn_id=?', child.id).n, 1);
});

test('SSE reconnect replays only the authorized workspace after the acknowledged cursor', async (t) => {
  const s = await setup(t, { publicDemo: true });
  let res = await fetch(s.url + '/api/session', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{}',
  });
  const cookie = res.headers.get('set-cookie').split(';')[0];
  const session = await res.json();
  s.runtime.change(session.workspace, 'test.first');
  const seq = s.store.get(
    'SELECT max(seq) AS n FROM events WHERE workspace=?',
    session.workspace,
  ).n;
  s.runtime.change('local', 'test.private');
  s.runtime.change(session.workspace, 'test.second');
  const controller = new AbortController();
  res = await fetch(s.url + `/api/events?after=${seq}`, {
    headers: { cookie },
    signal: controller.signal,
  });
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let replay = '';
  while (!replay.includes('test.second')) {
    const { value, done } = await reader.read();
    if (done) break;
    replay += decoder.decode(value, { stream: true });
  }
  assert.match(replay, /: connected/);
  s.runtime.change(session.workspace, 'test.live');
  while (!replay.includes('test.live')) {
    const { value, done } = await reader.read();
    if (done) break;
    replay += decoder.decode(value, { stream: true });
  }
  controller.abort();
  assert.match(replay, /test.second/);
  assert.match(replay, /test.live/);
  assert.doesNotMatch(replay, /test.first|test.private/);
});

function stream(res, chunks, finishReason = chunks.some((c) => c.tool_calls) ? 'tool_calls' : 'stop') {
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  let i = 0;
  const timer = setInterval(() => {
    if (i < chunks.length) {
      res.write(
        `data: ${json({ id: 'fixture', object: 'chat.completion.chunk', created: 1700000000, model: 'test-model', choices: [{ index: 0, delta: chunks[i++], finish_reason: null }] })}\n\n`,
      );
    } else {
      res.write(
        `data: ${json({ id: 'fixture', object: 'chat.completion.chunk', choices: [{ index: 0, delta: {}, finish_reason: finishReason }], usage: { prompt_tokens: 100, completion_tokens: 15, total_tokens: 115 } })}\n\ndata: [DONE]\n\n`,
      );
      clearInterval(timer);
      res.end();
    }
  }, 90);
  res.on('close', () => clearInterval(timer));
}
test('idle memory capture validates its source and direct API recalls it with old history', async (t) => {
  const s = await setup(t);
  const owner = s.client();
  await owner('/session', {});
  s.store.setSetting('local', 'mem0Enabled', false);
  const bot = s.store.get("SELECT id FROM bots WHERE workspace='local' ORDER BY created,rowid LIMIT 1");
  s.store.run("UPDATE bots SET engine='pi' WHERE id=?", bot.id);
  const oldThread = s.store.createThread('local', bot.id, 'Hy4Flash 调试').id;
  const newThread = s.store.createThread('local', bot.id, '新任务').id;
  const records = [];
  const model = http.createServer(async (req, res) => {
    let data = '';
    for await (const chunk of req) data += chunk;
    const body = JSON.parse(data);
    records.push(body);
    const extraction = body.messages.some((message) => JSON.stringify(message.content).includes('你负责从已结束'));
    if (extraction) {
      const text = body.messages.find((message) => message.role === 'user').content;
      const source = JSON.parse(text).find(({ role }) => role === 'user');
      const candidates = [
        { kind: 'preference', title: 'Hy4Flash 调试输出', content: 'Hy4Flash 调试结果要包含上下文窗口和输入预算。',
          message_id: source.id, quote: '调试结果要包含上下文窗口和输入预算' },
        { kind: 'decision', title: '无来源条目', content: '此条不应保存。', message_id: source.id, quote: '这句话从未出现' },
      ];
      stream(res, [{ role: 'assistant' }, { content: JSON.stringify(candidates) }]);
    } else stream(res, [{ role: 'assistant' }, { content: '已确认窗口。' }]);
  });
  await new Promise((resolve) => model.listen(0, '127.0.0.1', resolve));
  t.after(() => { model.closeAllConnections(); model.close(); });
  s.store.setSetting('local', 'model', {
    api: 'openai-completions', baseUrl: `http://127.0.0.1:${model.address().port}/v1`, model: 'fixture',
    key: s.store.encrypt('test-key'), contextWindow: 32000, maxTokens: 2048,
  });
  const old = s.runtime.enqueue('local', oldThread, {
    text: '以后 Hy4Flash 调试结果要包含上下文窗口和输入预算。此前配置为 32768。', sendId: id(),
  });
  await until(() => s.store.get("SELECT id FROM turns WHERE id=? AND status='completed'", old.id));
  assert.equal((await owner('/bots/' + bot.id, { memoryCapture: true }, 'PATCH')).status, 200);
  await s.runtime.memoryCapture.tick(now() + 130000);
  const memories = s.store.all('SELECT * FROM memories WHERE bot_id=?', bot.id);
  assert.equal(memories.length, 1);
  assert.equal(memories[0].scope, 'private');
  assert.equal(s.store.get('SELECT thread_id FROM memory_origins WHERE memory_id=?', memories[0].id).thread_id, oldThread);
  assert.equal(records.filter((body) => body.messages.some((m) => JSON.stringify(m.content).includes('你负责从已结束'))).length, 1);
  assert.equal(s.runtime.memoryCapture.tick(now() + 150000), undefined);

  const followup = s.runtime.enqueue('local', newThread, { text: '上次 Hy4Flash 32768 是什么？', sendId: id() });
  await until(() => s.store.get("SELECT id FROM turns WHERE id=? AND status='completed'", followup.id));
  const receipt = s.store.get("SELECT payload FROM events WHERE kind='context.recalled' AND turn_id=?", followup.id);
  const recall = JSON.parse(receipt.payload);
  assert.equal(recall.passages[0].thread_id, oldThread);
  assert.equal(recall.notes[0].memory_id, memories[0].id);
  assert.ok(records.at(-1).messages.some((m) => m.role === 'user' && m.content.includes('历史参考资料')));
  assert.equal(records.length, 3);
  assert.equal(recallForTurn(s.store, { ...followup, input: '你好' }), null);
  assert.equal(recallForTurn(s.store, { ...followup, send_id: 'routine:test' }), null);
  assert.deepEqual(searchHistory(s.store, { ...followup, bot_id: 'different' }, '32768'), []);
  s.store.setSetting('local', 'thread:' + oldThread, { trashed: true });
  assert.equal(recallForTurn(s.store, followup), null);
});

test('real Pi Durable and pi-ai execute model → tool → model and persist receipt + stream', async (t) => {
  const s = await setup(t);
  const requests = [];
  const model = http.createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    const data = JSON.parse(body);
    requests.push(data);
    if (requests.length === 2) stream(res, [{ role: 'assistant' }], 'length');
    else if (data.messages.some((m) => m.role === 'tool'))
      stream(res, [
        { role: 'assistant' },
        { content: '时间工具已返回。' },
        { content: '任务完成。' },
      ]);
    else
      stream(res, [
        { role: 'assistant' },
        {
          tool_calls: [
            {
              index: 0,
              id: 'clock-call',
              type: 'function',
              function: { name: 'current_time', arguments: '{}' },
            },
          ],
        },
      ]);
  });
  await new Promise((r) => model.listen(0, '127.0.0.1', r));
  t.after(() => {
    model.closeAllConnections();
    model.close();
  });
  s.store.setSetting('local', 'model', {
    api: 'openai-completions',
    baseUrl: `http://127.0.0.1:${model.address().port}/v1`,
    model: 'test-model',
    key: s.store.encrypt('test-key'),
    contextWindow: 32000,
    maxTokens: 2048,
  });
  const bot = s.store.get("SELECT * FROM bots WHERE workspace='local' ORDER BY created LIMIT 1");
  s.store.run("UPDATE bots SET engine='pi' WHERE id=?", bot.id);
  const thread = s.store.get('SELECT * FROM threads WHERE bot_id=?', bot.id);
  const turn = s.runtime.enqueue('local', thread.id, { text: '查询当前时间', sendId: id() });
  const result = await until(
    () =>
      s.store.get("SELECT * FROM turns WHERE id=? AND status IN ('completed','failed')", turn.id),
    20000,
  );
  assert.equal(result.status, 'completed', result.error);
  assert.equal(requests.length, 3);
  assert.ok(requests[2].messages.some((m) => JSON.stringify(m.content).includes('尚未形成正文')));
  const contexts = s.store.all(
    "SELECT payload FROM events WHERE turn_id=? AND kind='context.injected' ORDER BY seq",
    turn.id,
  );
  assert.equal(contexts.length, 1, 'Identical workspace context is recorded once per run');
  const contextText = JSON.parse(contexts[0].payload).text;
  assert.ok(requests[0].messages.some((message) => message.content?.includes(contextText)));
  assert.match(
    s.store.get("SELECT content FROM messages WHERE turn_id=? AND role='assistant'", turn.id)
      .content,
    /任务完成/,
  );
  assert.ok(s.store.get("SELECT * FROM effects WHERE tool='current_time'"));
  assert.ok(s.store.get("SELECT * FROM events WHERE turn_id=? AND kind='driver.receipt'", turn.id));
  assert.ok(
    s.store.get("SELECT * FROM events WHERE turn_id=? AND kind='content.snapshot'", turn.id),
  );
  assert.ok(fs.existsSync(path.join(s.directory, 'sessions', `${thread.id}.db`)));
});

test('Pi delegation runs an unconfigured Scout with the source turn model and records the result', async (t) => {
  const s = await setup(t);
  const owner = s.client();
  await owner('/session', {});
  const { bots, threads } = (await owner('/state')).body;
  const scout = bots.find((bot) => bot.name === 'Scout');
  const thread = threads.find((item) => item.bot_id !== scout.id);
  const parentBot = bots.find((bot) => bot.id === thread.bot_id);
  const task = '回答 2 加 3 等于几';
  const requests = [];
  const model = http.createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    const data = JSON.parse(body);
    requests.push(data);
    const last = data.messages.at(-1);
    if (last.role === 'user' && last.content === '请分派测试任务') {
      stream(res, [
        { role: 'assistant' },
        {
          tool_calls: [
            {
              index: 0,
              id: 'delegate-call',
              type: 'function',
              function: {
                name: 'delegate_task',
                arguments: json({ bot_id: scout.id, task }),
              },
            },
          ],
        },
      ]);
    } else {
      stream(res, [{ role: 'assistant' }, { content: '任务处理完成' }]);
    }
  });
  await new Promise((r) => model.listen(0, '127.0.0.1', r));
  t.after(() => {
    model.closeAllConnections();
    model.close();
  });
  s.store.setSetting('local', 'model', {
    api: 'openai-completions',
    baseUrl: `http://127.0.0.1:${model.address().port}/v1`,
    model: 'test-model',
    key: s.store.encrypt('test-key'),
  });
  s.store.run(
    'UPDATE bots SET permissions=? WHERE id=?',
    json({ delegate_task: 'allow' }),
    parentBot.id,
  );
  assert.equal(
    (
      await owner(
        '/threads/' + thread.id + '/model',
        {
          scope: 'thread',
          engine: 'pi',
          provider: 'default',
          model: 'test-model',
        },
        'PUT',
      )
    ).status,
    200,
  );
  const sent = await owner('/threads/' + thread.id + '/messages', {
    text: '请分派测试任务',
    sendId: id(),
  });
  assert.equal(sent.status, 202);
  const child = await until(() =>
    s.store.get(
      "SELECT * FROM turns WHERE parent_id=? AND bot_id=? AND status IN ('completed','failed')",
      sent.body.id,
      scout.id,
    ),
  );
  assert.equal(child.status, 'completed', child.error);
  assert.equal(child.root_id, sent.body.id);
  assert.ok(
    requests.some(
      (request) =>
        request.model === 'test-model' &&
        request.messages.some((m) => m.role === 'user' && m.content === task),
    ),
  );
  await until(() => s.store.get('SELECT id FROM inbox WHERE turn_id=?', child.id));
  assert.deepEqual((await owner('/team-map')).body, [
    { source: parentBot.id, target: scout.id, count: 1 },
  ]);
  assert.equal(s.store.get('SELECT engine FROM bots WHERE id=?', scout.id).engine, 'unconfigured');
});

test('Pi Durable pause and resume keeps a single submitted user input', async (t) => {
  const s = await setup(t);
  let count = 0;
  const requests = [];
  const model = http.createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    requests.push(JSON.parse(body));
    count++;
    if (count === 1) {
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.write(
        `data: ${json({ id: 'paused', object: 'chat.completion.chunk', choices: [{ index: 0, delta: { role: 'assistant', content: '开始' }, finish_reason: null }] })}\n\n`,
      );
    } else stream(res, [{ role: 'assistant' }, { content: '恢复成功' }]);
  });
  await new Promise((r) => model.listen(0, '127.0.0.1', r));
  t.after(() => {
    model.closeAllConnections();
    model.close();
  });
  s.store.setSetting('local', 'model', {
    api: 'openai-completions',
    baseUrl: `http://127.0.0.1:${model.address().port}/v1`,
    model: 'test-model',
    key: s.store.encrypt('test-key'),
    contextWindow: 32000,
    maxTokens: 2048,
  });
  const thread = s.store.get("SELECT * FROM threads WHERE workspace='local' LIMIT 1");
  s.store.run("UPDATE bots SET engine='pi' WHERE id=?", thread.bot_id);
  const turn = s.runtime.enqueue('local', thread.id, { text: '继续一个可恢复任务', sendId: id() });
  await until(() => count === 1);
  s.runtime.control('local', turn.id, 'pause');
  await until(() => s.store.get("SELECT * FROM turns WHERE id=? AND status='paused'", turn.id));
  s.runtime.control('local', turn.id, 'resume');
  const result = await until(
    () =>
      s.store.get("SELECT * FROM turns WHERE id=? AND status IN ('completed','failed')", turn.id),
    20000,
  );
  assert.equal(result.status, 'completed', result.error);
  assert.equal(requests.at(-1).messages.filter((m) => m.role === 'user').length, 1);
  assert.match(
    s.store.get("SELECT content FROM messages WHERE turn_id=? AND role='assistant'", turn.id)
      .content,
    /恢复成功/,
  );
});
