import { chromium } from 'playwright';
import { createApp } from '../server/index.ts';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import assert from 'node:assert/strict';

const seen = [];
const provider = http.createServer(async (req, res) => {
  if (req.url === '/v1/models') {
    res.setHeader('content-type', 'application/json');
    res.end(
      JSON.stringify({
        data: [{ id: 'alpha-model' }, { id: 'beta-model' }, { id: 'gamma-model' }],
      }),
    );
    return;
  }
  let data = '';
  for await (const part of req) data += part;
  seen.push(JSON.parse(data));
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  const body = {
    id: 'fixture',
    object: 'chat.completion.chunk',
    created: 42,
    model: 'beta-model',
    choices: [
      {
        index: 0,
        delta: { role: 'assistant', content: '已用所选模型完成。' },
        finish_reason: null,
      },
    ],
  };
  res.end(
    'data: ' +
      JSON.stringify(body) +
      '\n\ndata: ' +
      JSON.stringify({
        ...body,
        usage: { prompt_tokens: 2800, completion_tokens: 100, total_tokens: 2900 },
        choices: [{ index: 0, delta: {}, finish_reason: 'stop' }],
      }) +
      '\n\ndata: [DONE]\n\n',
  );
});
await new Promise((r) => provider.listen(0, '127.0.0.1', r));
const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'picore-picker-'));
const s = createApp({ directory });
const server = s.app.listen(0, '127.0.0.1');
await new Promise((r) => server.once('listening', r));
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const page = await browser.newPage({ viewport: { width: 1295, height: 900 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
const button = (name) => page.getByRole('button', { name, exact: true });
fs.mkdirSync('test-results', { recursive: true });

try {
  await page.goto('http://127.0.0.1:' + server.address().port + '/');
  await page.locator('.sidebar-person > button').first().click();
  await page.getByRole('menu').getByRole('button', { name: '设置', exact: true }).click();
  await button('直连 API').click();
  await button('添加连接').click();
  await page.getByLabel('连接名称').fill('测试提供方');
  await page
    .getByLabel('API 地址', { exact: true })
    .fill('http://127.0.0.1:' + provider.address().port + '/v1');
  await page.getByLabel('API Key', { exact: true }).fill('fixture-key');
  await page.getByLabel('默认模型', { exact: true }).fill('alpha-model');
  await page.getByLabel('附加模型（每行一个）').fill('beta-model');
  await page.getByText('模型能力与上下文', { exact: true }).click();
  await page.getByRole('checkbox', { name: '此连接的模型支持推理强度' }).check();
  await button('保存连接').click();
  await page.getByText('已配置 · alpha-model', { exact: false }).waitFor();
  await page
    .getByText('测试提供方', { exact: true })
    .locator('../..')
    .getByRole('button', { name: '设置', exact: true })
    .click();
  await button('从已保存的连接读取模型目录').click();
  await page.getByText(/已读取 3 个模型/).waitFor();
  assert.match(await page.getByLabel('附加模型（每行一个）').inputValue(), /gamma-model/);
  await button('保存连接').click();
  await page
    .getByRole('dialog', { name: '设置' })
    .getByRole('button', { name: '关闭', exact: true })
    .click();
  await page.locator('.model-picker .engine-pill').click();
  await button('测试提供方').click();
  await page.getByRole('textbox', { name: '搜索模型' }).fill('beta');
  await button('beta-model').click();
  await page.getByLabel('推理强度', { exact: true }).selectOption('high');
  await page.screenshot({ path: 'test-results/model-picker.png' });
  await button('应用').click();
  await page.locator('.model-picker .engine-pill').getByText('beta-model').waitFor();
  const main = s.store.get(
    "SELECT t.* FROM threads t JOIN bots b ON b.id=t.bot_id WHERE b.name='Pi' LIMIT 1",
  );
  assert.equal(s.store.setting('local', 'threadModel:' + main.id).model, 'beta-model');
  assert.equal(s.store.get('SELECT engine FROM bots WHERE id=?', main.bot_id).engine, 'unconfigured');
  await page.getByRole('textbox', { name: /发送消息给/ }).fill('验证所选模型');
  await button('发送消息').click();
  await page.getByText('已用所选模型完成。', { exact: true }).waitFor();
  assert.equal(seen[0].model, 'beta-model');
  assert.equal(seen[0].reasoning_effort, 'high');
  await button('上下文容量窗口').click();
  await page.getByText('已用 2.9K 标记，共 128K', { exact: true }).waitFor();
  await page.keyboard.press('Escape');

  const accepted = s.store.get("SELECT * FROM turn_models WHERE selection LIKE '%beta-model%'");
  assert.equal(JSON.parse(accepted.selection).effort, 'high');
  await page.locator('.model-picker .engine-pill').click();
  await button('对话 + Bot 默认').click();
  await button('gamma-model').click();
  await button('应用').click();
  await page.locator('.model-picker .engine-pill').getByText('gamma-model').waitFor();
  assert.equal(s.store.setting('local', 'botModel:' + main.bot_id).model, 'gamma-model');
  assert.equal(s.store.setting('local', 'threadModel:' + main.id), null);
  await button('新建对话').click();
  await page.locator('.model-picker .engine-pill').getByText('gamma-model').waitFor();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('.model-picker .engine-pill').click();
  const bounds = await page.getByRole('dialog', { name: '模型和引擎' }).boundingBox();
  assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= 390.5);
  assert.deepEqual(errors, []);
  console.log(
    'Passed provider settings, discovered catalog, picker search, conversation override, real Pi AI reasoning request, bot defaults and mobile.',
  );
} finally {
  await browser.close();
  provider.closeAllConnections();
  await new Promise((r) => provider.close(r));
  server.closeAllConnections();
  await new Promise((r) => server.close(r));
  await s.close();
}
