import { chromium } from 'playwright';
import { createApp } from '../server/index.ts';
import { id, now } from '../server/store.ts';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import http from 'node:http';

const instance = createApp({
  directory: fs.mkdtempSync(path.join(os.tmpdir(), 'picore-workspace-')),
});
const server = instance.app.listen(0, '127.0.0.1');
await new Promise((r) => server.once('listening', r));
const url = 'http://127.0.0.1:' + server.address().port;
const png =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jJ3sAAAAASUVORK5CYII=';
let imageRequest;
const imageServer = http.createServer(async (req, res) => {
  const parts = [];
  for await (const part of req) parts.push(part);
  imageRequest = { path: req.url, body: JSON.parse(Buffer.concat(parts).toString('utf8')) };
  res.setHeader('content-type', 'application/json');
  res.end(JSON.stringify({ data: [{ b64_json: png }] }));
});
await new Promise((r) => imageServer.listen(0, '127.0.0.1', r));
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const page = await browser.newPage({ viewport: { width: 1295, height: 900 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
const button = (name) => page.getByRole('button', { name, exact: true });
const scout = instance.store.get("SELECT * FROM bots WHERE name='Scout' AND workspace='local'");
fs.mkdirSync('test-results', { recursive: true });
try {
  await page.goto(url);
  await page.getByRole('region', { name: '开始对话' }).waitFor();
  await page.screenshot({ path: 'test-results/workspace-chat.png' });
  const botRow = page.locator('.tree-bot').filter({ hasText: 'Scout' });
  await botRow.click({ button: 'right' });
  await button('设为总协调机器人').click();
  await page.locator('.tree-bot').first().getByText('Scout').waitFor();
  assert.equal(instance.store.setting('local', 'chief'), scout.id);
  await botRow.click({ button: 'right' });
  await button('编辑资料').click();
  await page.locator('.bot-inspector').waitFor();
  await button('蓝色').click();
  await page.waitForFunction(
    () => document.querySelector('.chat')?.style.getPropertyValue('--bot-accent') === '#0662c9',
  );
  await button('吉祥物图库').click();
  await button('水滴').click();
  await page.waitForFunction(() => document.querySelector('.identity-avatar .body-drop'));
  await button('方脑袋').click();
  await page.waitForFunction(() => document.querySelector('.identity-avatar .mascot-art'));
  await button('星眼大笑').click();
  await page.locator('.identity-avatar .mascot-art circle').waitFor();
  await button('麻薯').click();
  await page.waitForFunction(
    () =>
      document
        .querySelector('.identity-avatar .mascot-art g[transform]')
        ?.getAttribute('transform') === 'translate(50 61)',
  );
  assert.equal(await button('星眼大笑').getAttribute('aria-pressed'), 'true');
  assert.equal(instance.store.setting('local', 'profile:' + scout.id).body, 'mochi');
  assert.equal(instance.store.setting('local', 'profile:' + scout.id).expression, 'sparkle');
  await page.screenshot({ path: 'test-results/workspace-identity.png' });
  await page.getByRole('textbox', { name: /发送消息给/ }).fill('你好，Scout');
  await button('发送消息').click();
  await page.locator('.user-message .message-bubble').getByText('你好，Scout').waitFor();
  assert.match(
    await page
      .locator('.user-message .message-bubble')
      .evaluate((el) => getComputedStyle(el).backgroundImage),
    /gradient/,
  );
  await page
    .getByLabel('上传头像')
    .setInputFiles({ name: 'test.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
  await page.locator('.identity-avatar img').waitFor();
  const before = await page.locator('.identity-avatar img').getAttribute('src');
  await button('使用搭配头像').click();
  await page.locator('.identity-avatar .mascot-art').waitFor();
  await button('使用已保存图片').click();
  await page.locator('.identity-avatar img').waitFor();
  assert.equal(await page.locator('.identity-avatar img').getAttribute('src'), before);
  await button('打开图片设置').click();
  await page
    .getByLabel('API 地址', { exact: true })
    .fill('http://127.0.0.1:' + imageServer.address().port + '/v1');
  await page.getByLabel('API Key', { exact: true }).fill('test-image-key');
  await button('保存图片设置').click();
  await page.getByRole('textbox', { name: '生成方向' }).fill('蓝色吉祥物');
  await button('生成头像').click();
  await page.waitForFunction(
    (previous) => document.querySelector('.identity-avatar img')?.getAttribute('src') !== previous,
    before,
  );
  assert.equal(imageRequest.path, '/v1/images/generations');
  assert.match(imageRequest.body.prompt, /蓝色吉祥物/);
  await button('关闭编辑资料').click();
  await button('自动化').click();
  await button('新建').click();
  await page.getByLabel('名称', { exact: true }).fill('每日资料整理');
  await page.getByLabel('任务内容').fill('说一声早上好');
  await button('保存自动化').click();
  await button(/每日资料整理/).count();
  await page.getByText('每日资料整理', { exact: true }).waitFor();
  await page.screenshot({ path: 'test-results/workspace-automations.png' });
  await button('日历').click();
  await page.locator('.cal-event').first().waitFor();
  await page.locator('.calendar-scroll').evaluate((el) => {
    el.scrollTop = 64 * 8;
  });
  await page.screenshot({ path: 'test-results/workspace-calendar.png' });
  await page.locator('.cal-event').first().click();
  await page.getByRole('heading', { name: '编辑自动化' }).waitFor();
  await button('立即运行').click();
  await page.getByText('说一声早上好', { exact: true }).waitFor();
  await page.getByRole('button', { name: /用时 \d+ 秒/ }).waitFor();
  await button('自动化').click();
  await page.getByText('每日资料整理', { exact: true }).click();
  await page
    .locator('.run-list')
    .getByRole('button', { name: /已完成/ })
    .waitFor();
  await button('关闭').click();
  const scheduled = instance.store.get("SELECT * FROM routines WHERE title='每日资料整理'");
  const due = now() - 1000;
  instance.store.run('UPDATE routines SET next_run=? WHERE id=?', due, scheduled.id);
  instance.runtime.tick();
  instance.runtime.tick();
  assert.equal(
    instance.store.get(
      'SELECT COUNT(*) AS n FROM turns WHERE send_id=?',
      'routine:' + scheduled.id + ':' + due,
    ).n,
    1,
  );
  assert.ok(
    instance.store.get('SELECT next_run FROM routines WHERE id=?', scheduled.id).next_run > now(),
  );
  await button('团队地图').click();
  await page.getByRole('heading', { name: '团队地图' }).waitFor();
  await button('已发布的应用').click();
  await page.getByRole('heading', { name: '还没有发布应用' }).waitFor();
  await button('返回聊天').click();
  await page.getByRole('textbox', { name: /发送消息给/ }).fill('做一个待办网页');
  await button('发送消息').click();
  await button('允许这一次').click();
  await page.getByRole('button', { name: /待办清单.*网页应用/ }).click();
  const app = page.frameLocator('iframe[title="待办清单"]').last();
  await app.getByRole('textbox', { name: '添加待办' }).fill('检查发布');
  await app.getByRole('button', { name: '添加', exact: true }).click();
  await app.getByText('检查发布', { exact: true }).waitFor();
  await button('关闭').click();
  await button('已发布的应用').click();
  await button('选择发布').click();
  await page.getByLabel('选择 Bot 网页').selectOption({ label: '待办清单' });
  await button('发布到工作区').click();
  const [published] = await Promise.all([
    page.waitForEvent('popup'),
    page.getByRole('link', { name: /待办清单/ }).click(),
  ]);
  await published
    .frameLocator('iframe[title="待办清单"]')
    .getByRole('heading', { name: '待办清单' })
    .waitFor();
  assert.equal(await published.locator('iframe').getAttribute('sandbox'), 'allow-scripts');
  await published.close();
  await page.reload();
  await page.locator('.tree-bot').first().getByText('Scout').waitFor();
  assert.equal(instance.store.setting('local', 'profile:' + scout.id).body, 'drop');
  await page.setViewportSize({ width: 390, height: 844 });
  await button('打开导航').click();
  await button('自动化').click();
  await page.getByText('每日资料整理', { exact: true }).waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
  assert.deepEqual(errors, []);
  console.log(
    'Validated workspace tree, chief, appearance, chat bubble, recurring schedule, calendar, map, published web app, reload and mobile.',
  );
} finally {
  await browser.close();
  imageServer.closeAllConnections();
  await new Promise((r) => imageServer.close(r));
  server.closeAllConnections();
  await new Promise((r) => server.close(r));
  await instance.close();
}
