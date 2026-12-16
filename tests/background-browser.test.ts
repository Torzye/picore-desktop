import test from 'node:test';
import assert from 'node:assert/strict';
import { BackgroundBrowser } from '../server/background-browser.ts';
import { publicAddress } from '../server/browser-network.ts';
import { toolPermission } from '../server/tools.ts';

test('background sessions reuse a context per Bot and use different contexts for other Bots', async () => {
  const sessions = new BackgroundBrowser({});
  let count = 0;
  sessions.connection = async () => ({
    browser: { newContext: async (options) => {
      assert.equal(options.serviceWorkers, 'block');
      return { id: ++count, route: async () => {}, routeWebSocket: async () => {} };
    } },
  });
  const first = { workspace: 'local', bot_id: 'first', thread_id: 'one' };
  const second = { ...first, bot_id: 'second' };
  assert.deepEqual(await Promise.all([
    sessions.context(first), sessions.context({ ...first, thread_id: 'two' }), sessions.context(second),
  ]).then((contexts) => contexts.map(({ id }) => id)), [1, 1, 2]);
});

test('the background browser rejects local and private IPv4, IPv6 and file URLs', async () => {
  for (const url of [
    'http://127.0.0.1', 'http://10.0.0.1', 'http://169.254.169.254',
    'http://[::1]', 'http://[::ffff:127.0.0.1]', 'file:///sample.txt',
  ]) await assert.rejects(publicAddress(new URL(url)));
});

test('composer approval levels change tool decisions without widening host access', () => {
  let mode = 'strict';
  const store = { setting: () => mode };
  const turn = { engine: 'pi', workspace: 'local', bot_id: 'first' };
  const bot = { permissions: '{}' };
  const check = (name) => toolPermission(store, turn, bot, name);
  assert.equal(check('background_browser_open'), 'ask');
  assert.equal(check('background_browser_click'), 'ask');
  assert.equal(check('write'), 'ask');
  mode = 'supervised';
  assert.equal(check('background_browser_open'), 'allow');
  assert.equal(check('background_browser_click'), 'ask');
  mode = 'workspace-auto';
  assert.equal(check('background_browser_click'), 'allow');
  assert.equal(check('write'), 'allow');
  assert.notEqual(check('bash'), 'allow');
  assert.equal(check('mcp_example'), 'ask');
  assert.equal(toolPermission(store, turn, { permissions: '{"write":"deny"}' }, 'write'), 'deny');
  assert.equal(toolPermission(store, { ...turn, workspace: 'guest' }, bot, 'background_browser_open'), 'deny');
});
