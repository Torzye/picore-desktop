import test from 'node:test';
import assert from 'node:assert/strict';
import { AppIntegrations } from '../server/integrations.ts';
import { availableTools, executeTool } from '../server/tools.ts';
import { withAppMcp } from '../server/app-mcp.ts';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

test('Composio connects a toolkit, scopes it to a Bot and gates execution', async () => {
  const values = new Map();
  let executions = 0;
  let active = false;
  let approve = true;
  let fileError;
  const store = {
    setting: (_workspace, key, fallback) => values.get(key) ?? fallback,
    setSetting: (_workspace, key, value) => values.set(key, value),
    encrypt: (value) => 'encrypted:' + value,
    decrypt: (value) => value.slice('encrypted:'.length),
    get: (sql) => sql.includes('bots') ? { permissions: '{"app_github_search_repositories":"allow"}' } : undefined,
  };
  const integration = new AppIntegrations(store, async (url, request) => {
    assert.equal(new URL(url).origin, 'https://backend.composio.dev');
    assert.equal(request.headers['x-api-key'], 'fixture-key');
    const pathname = new URL(url).pathname;
    const body = request.body && JSON.parse(request.body);
    if (pathname === '/api/v3/auth_configs' && request.method === 'GET') return Response.json({ items: [] });
    if (pathname === '/api/v3/auth_configs') {
      assert.equal(body.toolkit.slug, 'github');
      assert.ok(body.auth_config.restrict_to_following_tools.includes('GITHUB_SEARCH_REPOSITORIES'));
      return Response.json({ auth_config: { id: 'ac_test' } });
    }
    if (pathname === '/api/v3/auth_configs/ac_test') return Response.json({ toolkit: { slug: 'github' } });
    if (pathname.endsWith('/link')) {
      assert.equal(body.user_id, values.get('composioUser'));
      return Response.json({ connected_account_id: 'ca_test', redirect_url: 'https://connect.composio.dev/link/ln_test' });
    }
    if (pathname === '/api/v3/connected_accounts/ca_test') {
      if (request.method === 'DELETE') return new Response(null, { status: 204 });
      return Response.json({ id: 'ca_test', toolkit: { slug: 'github' }, status: active ? 'ACTIVE' : 'INITIATED' });
    }
    if (pathname.includes('/tools/execute/')) {
      assert.equal(body.connected_account_id, 'ca_test');
      if (pathname.endsWith('GITHUB_GET_THE_AUTHENTICATED_USER'))
        return Response.json({ successful: true, data: { login: 'fixture-account', email: 'private@example.invalid' } });
      if (pathname.endsWith('GITHUB_LIST_REPOSITORIES_FOR_THE_AUTHENTICATED_USER'))
        return Response.json({ successful: true, data: [{ full_name: 'fixture/demo', private: true }] });
      if (pathname.endsWith('GITHUB_GET_REPOSITORY_CONTENT')) {
        if (fileError) return Response.json({ successful: false, data: { status_code: fileError } });
        return Response.json({ successful: true, data: { path: 'README.md', encoding: 'base64', content: '5L2g5aW9' } });
      }
      assert.equal(body.arguments.q, 'PiCore');
      executions++;
      return Response.json({ successful: true, data: { items: [] } });
    }
    if (pathname.includes('/tools/')) {
      const slug = pathname.split('/').at(-1);
      return Response.json({ slug, description: 'GitHub lookup', input_parameters: {
        type: 'object', ...(slug === 'GITHUB_SEARCH_REPOSITORIES' ? { properties: { q: { type: 'string' } }, required: ['q'] } : { properties: {} }),
      } });
    }
    assert.fail(`Unexpected request: ${pathname}`);
  });
  const turn = { id: 'turn', workspace: 'local', bot_id: 'bot-1', engine: 'pi' };
  const runtime = {
    store, integrations: integration, mcp: { list: () => [] }, emit() {},
    approve: async () => approve, toolResult: (_turn, _id, _name, result) => result,
  };
  await integration.configure('local', 'fixture-key');
  assert.equal(values.get('composioKey'), 'encrypted:fixture-key');
  await integration.connect('local', 'github');
  assert.match(integration.state('local').apps.github.authorizeUrl, /^https:\/\/connect\.composio\.dev\//);
  await integration.refresh('local', 'github');
  assert.equal(integration.state('local').apps.github.status, 'pending');
  assert.deepEqual(integration.tools(turn), []);
  active = true;
  await integration.refresh('local', 'github');
  assert.equal(integration.state('local').apps.github.status, 'active');
  assert.deepEqual(integration.tools(turn), []);
  integration.setBots('local', 'github', ['bot-1']);
  const tool = integration.tools(turn)[0];
  assert.equal(tool.name, 'app_github_search_repositories');
  assert.deepEqual(integration.tools({ ...turn, bot_id: 'bot-2' }), []);
  assert.equal(integration.tools({ ...turn, engine: 'codex' }).length, 5);
  assert.deepEqual(integration.tools({ ...turn, engine: 'pi-agent' }), []);
  const record = integration.record('local', 'github');
  integration.save('local', 'github', { ...record, definitions: record.definitions.slice(0, 2) });
  await integration.prepare(turn);
  assert.equal(integration.record('local', 'github').accountId, 'ca_test');
  assert.equal(integration.tools(turn).length, 5);
  store.setSetting('local', 'piPermission:bot-1', 'read-only');
  assert.ok(!availableTools(runtime, turn).some((entry) => entry.name === tool.name));
  store.setSetting('local', 'piPermission:bot-1', 'supervised');
  approve = false;
  assert.match((await executeTool(runtime, turn, tool.name, { q: 'PiCore' }, 'a')).error, /拒绝/);
  assert.equal(executions, 0);
  approve = true;
  assert.deepEqual(await executeTool(runtime, turn, tool.name, { q: 'PiCore' }, 'b'), { status: 'read', data: { items: [] } });
  assert.equal(executions, 1);
  const cliTurn = { ...turn, engine: 'dsh' };
  let bridgeUrl;
  await withAppMcp(runtime, cliTurn, new AbortController().signal, async (apps) => {
    bridgeUrl = apps.url;
    assert.equal((await fetch(apps.url)).status, 403);
    const client = new Client({ name: 'fixture-cli', version: '1.0.0' });
    await client.connect(new StreamableHTTPClientTransport(new URL(apps.url), {
      requestInit: { headers: { Authorization: `Bearer ${apps.token}` } },
    }));
    try {
      assert.equal((await client.listTools()).tools.length, 5);
      const read = async (name) => JSON.parse((await client.callTool({ name, arguments: {} })).content[0].text);
      approve = false;
      assert.match((await read('app_github_current_account')).error, /拒绝/);
      approve = true;
      assert.deepEqual(await read('app_github_current_account'), { status: 'read', data: { login: 'fixture-account' } });
      assert.equal((await read('app_github_my_repositories')).data[0].private, true);
      assert.equal((await read('app_github_read_file')).data.text, '你好');
      fileError = 403;
      assert.equal((await read('app_github_read_file')).status, 'permission_denied');
      fileError = 404;
      assert.equal((await read('app_github_read_file')).status, 'not_found_or_inaccessible');
      integration.setBots('local', 'github', []);
      assert.deepEqual((await client.listTools()).tools, []);
      assert.match((await read('app_github_current_account')).error, /无权/);
    } finally { await client.close(); }
  });
  await assert.rejects(fetch(bridgeUrl));
  await integration.disconnect('local', 'github');
  await assert.rejects(integration.call(turn, tool, { q: 'PiCore' }), /授权已变更/);
});
