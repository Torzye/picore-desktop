import { chromium } from 'playwright';
import { createApp } from '../server/index.ts';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'picore-ui-test-'));
const instance = createApp({ directory });
const server = instance.app.listen(0, '127.0.0.1');
await new Promise((r) => server.once('listening', r));
const url = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const page = await browser.newPage({ viewport: { width: 1360, height: 900 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
try {
  await page.addInitScript(() => {
    Crypto.prototype.randomUUID = undefined;
  });
  await page.goto(url);
  await page.getByRole('textbox', { name: /发送消息给/ }).fill('记住我习惯使用中文，希望回答清晰、简洁。');
  await page.getByRole('button', { name: '发送消息', exact: true }).click();
  await page.getByRole('button', { name: '允许这一次' }).waitFor();
  await page.screenshot({ path: 'test-results/approval.png', fullPage: true });
  await page.getByRole('button', { name: '允许这一次' }).click();
  await page
    .getByText('记住了。这条内容已经保存到')
    .waitFor({ state: 'visible', timeout: 15000 })
    .catch(async () => {
      await page.getByText(/记住了。这条内容已经保存到/).waitFor({ timeout: 15000 });
    });
  await page.getByRole('button', { name: /用时 \d+ 秒/ }).waitFor({ timeout: 15000 });
  assert.equal(
    await page.getByRole('button', { name: /用时 \d+ 秒/ }).getAttribute('aria-expanded'),
    'false',
  );
  await page.screenshot({ path: 'test-results/chat-completed.png', fullPage: true });
  await page.getByRole('button', { name: 'Bot 资料与运行活动' }).click();
  await page.getByRole('button', { name: '记忆', exact: true }).click();
  await page.getByText('你希望我记住的事').waitFor();
  // Return through the selected recent conversation, then send a second independent turn.
  await page.getByRole('button', { name: '关闭编辑资料' }).click();
  await page.getByRole('textbox', { name: /发送消息给/ }).fill('帮我整理一份工作计划，保存文档。');
  await page.getByRole('button', { name: '发送消息', exact: true }).click();
  await page.getByRole('button', { name: '允许这一次' }).waitFor({ timeout: 12000 });
  await page.getByRole('button', { name: '拒绝', exact: true }).click();
  await page.getByText(/没有保存文档。/).waitFor({ timeout: 15000 });
  assert.equal(instance.store.get('SELECT count(*) AS n FROM artifacts').n, 0);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(300);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
  await page.getByRole('button', { name: '打开导航' }).click();
  await page.locator('.tree-identity').filter({ hasText: 'Pi' }).click();
  await page.getByRole('button', { name: 'Bot 资料与运行活动' }).click();
  await page.getByRole('button', { name: '记忆', exact: true }).click();
  await page.getByText('你希望我记住的事').waitFor();
  await page.screenshot({ path: 'test-results/mobile-library.png', fullPage: true });
  assert.deepEqual(errors, []);
  console.log(
    JSON.stringify({
      approval: true,
      autoCollapse: true,
      memoryPersisted: true,
      denialNoWrite: true,
      mobileNavigation: true,
      pageErrors: errors,
    }),
  );
} finally {
  await browser.close();
  server.closeAllConnections();
  await new Promise((r) => server.close(r));
  await instance.close();
}
