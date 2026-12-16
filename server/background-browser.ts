import fs from 'node:fs/promises';
import path from 'node:path';
import { outputDirectory } from './artifact-files.ts';
import { openBrowserProxy, publicAddress } from './browser-network.ts';

const string = (description) => ({ type: 'string', description });
const selector = string('CSS selector for a single element identified from the page.');
const definitions = [
  ['open', 'Open a public HTTP(S) URL in this Bot’s separate background Chromium session.', { url: string('Public URL') }],
  ['read', 'Read the current background page title, visible text, links and accessibility snapshot.', {}],
  ['click', 'Click one element in the background page, using an exact CSS selector.', { selector }],
  ['fill', 'Fill a single field in the background page. Use click separately to submit forms.', { selector, text: string('Text to enter') }],
  ['screenshot', 'Capture the visible background browser viewport and save the PNG as a task attachment.', {}],
];
export const backgroundToolDefinitions = definitions.map(([action, description, properties]) => ({
  name: 'background_browser_' + action,
  description,
  parameters: { type: 'object', properties, required: Object.keys(properties), additionalProperties: false },
}));
export const isBackgroundTool = (name) => backgroundToolDefinitions.some((tool) => tool.name === name);
export const backgroundReadTools = new Set(['background_browser_open', 'background_browser_read', 'background_browser_screenshot']);

async function screenshotFile(store, turn, page) {
  const destination = outputDirectory(store, turn);
  let directory = await fs.realpath(store.directory);
  for (const component of path.relative(store.directory, destination).split(path.sep)) {
    if (!component || component === '..') throw Error('任务输出目录无效');
    directory = path.join(directory, component);
    await fs.mkdir(directory).catch((error) => { if (error.code !== 'EEXIST') throw error; });
    if (path.relative(directory, await fs.realpath(directory))) throw Error('任务输出目录不可通过链接访问');
  }
  const filename = '网页截图-' + Date.now() + '.png';
  await fs.writeFile(path.join(directory, filename), await page.screenshot({ timeout: 10000 }), { flag: 'wx' });
  return { saved: true, filename };
}

export class BackgroundBrowser {
  [key: string]: any;
  constructor(store) {
    this.store = store;
    this.contexts = new Map();
    this.pages = new Map();
  }
  connection() {
    return this.connecting ||= (async () => {
      const proxy = await openBrowserProxy();
      const options = {
        headless: true,
        timeout: 12000,
        proxy: { server: proxy.url, bypass: '<-loopback>' },
        args: ['--force-webrtc-ip-handling-policy=disable_non_proxied_udp'],
      };
      try {
        const { chromium } = await import('playwright');
        let browser;
        if (process.env.PICORE_BROWSER_BIN) {
          browser = await chromium.launch({ ...options, executablePath: process.env.PICORE_BROWSER_BIN });
        } else {
          try { browser = await chromium.launch(options); }
          catch (error) {
            if (process.platform !== 'win32') throw error;
            try { browser = await chromium.launch({ ...options, channel: 'msedge' }); }
            catch { browser = await chromium.launch({ ...options, channel: 'chrome' }); }
          }
        }
        browser.once('disconnected', () => {
          this.connecting = undefined;
          this.contexts.clear();
          this.pages.clear();
          void proxy.close();
        });
        return { browser, proxy };
      } catch {
        await proxy.close();
        this.connecting = undefined;
        throw Error('无法启动独立 Chromium。请安装 Playwright Chromium，或设置 PICORE_BROWSER_BIN 指向可用的浏览器。');
      }
    })();
  }
  context(turn) {
    const key = turn.workspace + ':' + turn.bot_id;
    if (!this.contexts.has(key)) {
      const pending = this.connection().then(async ({ browser }) => {
        const context = await browser.newContext({
          viewport: { width: 1280, height: 800 }, acceptDownloads: false, serviceWorkers: 'block',
        });
        await context.route('**/*', (route) => /^https?:/iu.test(route.request().url())
          ? route.continue() : route.abort());
        await context.routeWebSocket('**/*', (socket) => socket.close());
        return context;
      }).catch((error) => { this.contexts.delete(key); throw error; });
      this.contexts.set(key, pending);
    }
    return this.contexts.get(key);
  }
  async call(turn, name, args, signal) {
    const key = turn.workspace + ':' + turn.thread_id;
    signal?.throwIfAborted();
    if (name === 'background_browser_open') await publicAddress(new URL(args.url));
    if (!this.pages.has(key)) {
      if (name !== 'background_browser_open') throw Error('请先用 background_browser_open 打开网页。');
      const context = await this.context(turn);
      const page = await context.newPage();
      page.setDefaultTimeout(8000);
      this.pages.set(key, page);
      page.once('close', () => { if (this.pages.get(key) === page) this.pages.delete(key); });
      page.on('popup', (popup) => { void popup.close().catch(() => {}); });
    }
    const page = this.pages.get(key);
    const abort = () => { void page.close().catch(() => {}); };
    signal?.addEventListener('abort', abort, { once: true });
    try {
      signal?.throwIfAborted();
      if (name === 'background_browser_open') {
        const response = await page.goto(args.url, { waitUntil: 'domcontentloaded', timeout: 18000 });
        const status = response?.status();
        if (status && status >= 400) return { url: page.url(), status, error: '站点返回 HTTP ' + status };
        return { url: page.url(), status, title: await page.title() };
      }
      if (name === 'background_browser_read') {
        const content = await page.locator('body').evaluate((body) => ({
          text: body.innerText.slice(0, 12000),
          links: Array.from(body.querySelectorAll('a[href]')).slice(0, 30)
            .map((link) => ({ text: link.innerText.trim().slice(0, 100), url: link.href.slice(0, 1200) })),
        }));
        return { url: page.url(), title: await page.title(), ...content,
          elements: (await page.locator('body').ariaSnapshot()).slice(0, 7000) };
      }
      if (name === 'background_browser_click') await page.locator(args.selector).click();
      if (name === 'background_browser_fill') await page.locator(args.selector).fill(args.text);
      if (name === 'background_browser_screenshot') return { url: page.url(), ...await screenshotFile(this.store, turn, page) };
      return { url: page.url(), title: await page.title() };
    } finally {
      signal?.removeEventListener('abort', abort);
      if (signal?.aborted) abort();
    }
  }
  async close() {
    const connection = await this.connecting?.catch(() => null);
    if (connection) {
      await connection.browser.close().catch(() => {});
      await connection.proxy.close();
    }
  }
}
