import { chromium } from 'playwright';
import fs from 'node:fs';
fs.mkdirSync('test-results', { recursive: true });
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const page = await browser.newPage({
  viewport: { width: 1440, height: 1000 },
  deviceScaleFactor: 1,
});
const errors = [];
page.on('pageerror', (error) => errors.push(error.message));
await page.goto('http://localhost:4318');
await page.getByRole('textbox', { name: /发送消息给/ }).waitFor();
await page.screenshot({ path: 'test-results/desktop.png', fullPage: true });
await page.getByRole('button', { name: 'Bot 资料与运行活动' }).click();
await page.getByRole('button', { name: '身份', exact: true }).waitFor();
await page.screenshot({ path: 'test-results/details.png', fullPage: true });
await page.getByRole('button', { name: '关闭编辑资料' }).click();
await page.getByRole('button', { name: '切换深色' }).click();
await page.screenshot({ path: 'test-results/dark.png', fullPage: true });
await page.getByRole('button', { name: '切换浅色' }).click();
await page.getByRole('button', { name: '设置', exact: true }).click();
await page.getByRole('heading', { name: '引擎提供方', exact: true }).waitFor();
await page.screenshot({ path: 'test-results/settings.png', fullPage: true });
await page.getByRole('button', { name: '关闭', exact: true }).click();
await page.setViewportSize({ width: 390, height: 844 });
await page.waitForTimeout(350);
await page.screenshot({ path: 'test-results/mobile.png', fullPage: true });
const overflow = await page.evaluate(
  () => document.documentElement.scrollWidth > window.innerWidth,
);
console.log(JSON.stringify({ errors, overflow, title: await page.title() }));
await browser.close();
if (errors.length || overflow) process.exitCode = 1;
