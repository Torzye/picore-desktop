import { isCliEngine } from '../shared/cli-providers.ts';
import { id, json, parse } from './store.ts';
import durable from '@earendil-works/pi-durable/package.json' with { type: 'json' };
import { apiPresets } from '../shared/api-providers.ts';
import { discoverPreset } from './api-presets.ts';
import {
  DEMO_PROVIDER_ID,
  assertDemoBudgetAvailable,
  buildDemoConnection,
  clearGuestEphemeralKeys,
  demoEnabled,
  demoEnvConfig,
  getDemoBudgetStatus,
  getGuestEphemeralKey,
  hasGuestEphemeralKey,
  setGuestEphemeralKey,
} from './demo-guard.ts';

function isPrivateHost(hostname: string): boolean {
  const h = hostname.toLowerCase();
  return (
    h === 'localhost' ||
    h === '::1' ||
    h === '0.0.0.0' ||
    h.endsWith('.local') ||
    /^127\./.test(h) ||
    /^10\./.test(h) ||
    /^192\.168\./.test(h) ||
    /^169\.254\./.test(h) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(h)
  );
}

export const magpieHy4Id = 'magpie-hy4-flash';
const magpieBase = 'http://127.0.0.1:3425/v1';
const magpieModel = 'workbuddy-ai/hy4flash-free';
const magpieApp = 'magpie-picore';

export async function verifyMagpieHy4() {
  let response;
  try {
    response = await fetch(magpieBase + '/models', {
      headers: { authorization: 'Bearer ' + magpieApp },
      redirect: 'error',
      signal: AbortSignal.timeout(6000),
    });
  } catch {
    throw Error('无法连接本机 Magpie，请确认网关正在 3425 端口运行。');
  }
  if (!response.ok) throw Error('Magpie 模型目录返回 HTTP ' + response.status);
  const catalog = await readModelCatalog(response);
  const model = catalog.find((entry) => entry?.id === magpieModel);
  const zero = (price) =>
    (typeof price === 'number' || (typeof price === 'string' && price.trim() !== '')) &&
    Number(price) === 0;
  if (!zero(model?.pricing?.prompt) || !zero(model?.pricing?.completion))
    throw Error('Magpie 当前未报告免费的 WorkBuddy Hy4 Flash，请检查模型是否启用及限免状态。');
  return model;
}

async function readModelCatalog(response) {
  const list = [];
  let size = 0;
  for await (const part of response.body) {
    size += part.length;
    if (size > 2_000_000) throw Error('模型目录过大');
    list.push(part);
  }
  const models = JSON.parse(Buffer.concat(list).toString()).data;
  if (!Array.isArray(models)) throw Error('提供方未返回兼容的模型目录');
  return models;
}

export const efforts = [
  'default',
  'off',
  'none',
  'minimal',
  'low',
  'medium',
  'high',
  'xhigh',
  'max',
];
function documentedLimits(connection, model) {
  const { preset, baseUrl } = connection;
  if (preset === 'tokenhub' && baseUrl === apiPresets.tokenhub.baseUrl &&
      ['hy4', 'hy4-flash', 'hy4-preview'].includes(model))
    return { totalWindow: 1024000, maxInputTokens: 960000, maxOutputTokens: 64000, outputBudget: 8192 };
  if (preset === 'tokenhub' && baseUrl === apiPresets.tokenhub.baseUrl && model === 'hy3')
    return { totalWindow: 256000, maxInputTokens: 192000, maxOutputTokens: 128000 };
  if (preset === 'deepseek' && baseUrl === apiPresets.deepseek.baseUrl &&
      ['deepseek-flash', 'deepseek-v4-flash', 'deepseek-v4-flash-vision-exp', 'deepseek-v4-pro'].includes(model))
    return { totalWindow: 1048576, outputBudget: 32768 };
  if (preset === 'openai' && baseUrl === apiPresets.openai.baseUrl) {
    if (['gpt-5-mini', 'gpt-5-mini-2025-08-07'].includes(model))
      return { totalWindow: 400000, maxOutputTokens: 128000 };
    if (['gpt-4.1-mini', 'gpt-4.1-mini-2025-04-14'].includes(model))
      return { totalWindow: 1047576, maxOutputTokens: 32768 };
  }
  if (preset === 'anthropic' && baseUrl === apiPresets.anthropic.baseUrl && model === 'claude-sonnet-4-6')
    return { totalWindow: 1000000, maxOutputTokens: 128000 };
  return null;
}

export function modelBudget(connection, model = connection.model) {
  const documented = documentedLimits(connection, model);
  const catalog = Object.hasOwn(connection.modelLimits || {}, model) ? connection.modelLimits[model] : null;
  const totalWindow = catalog?.totalWindow ?? documented?.totalWindow ??
    catalog?.maxInputTokens ?? connection.contextWindow;
  const maxInputTokens = Math.min(catalog?.maxInputTokens ?? Infinity, documented?.maxInputTokens ?? Infinity);
  const maxOutputTokens = Math.min(catalog?.maxOutputTokens ?? Infinity, documented?.maxOutputTokens ?? Infinity);
  const outputTokens = Math.min(documented?.outputBudget ?? connection.maxTokens, maxOutputTokens, Math.floor(totalWindow / 2));
  const reserveTokens = Math.max(outputTokens, Math.min(outputTokens + 2048, Math.floor(totalWindow / 4)));
  // Pi Durable derives its blocking threshold as contextWindow minus reserveTokens.
  const contextWindow = Math.min(totalWindow, maxInputTokens + reserveTokens);
  return {
    source: catalog?.totalWindow || catalog?.maxInputTokens ? 'catalog' :
      documented ? 'documented' : connection.preset ? 'estimated' : 'configured',
    totalWindow,
    maxInputTokens: Number.isFinite(maxInputTokens) ? maxInputTokens : null,
    maxOutputTokens: Number.isFinite(maxOutputTokens) ? maxOutputTokens : null,
    outputTokens, reserveTokens, contextWindow,
    inputBudget: contextWindow - reserveTokens,
  };
}
export function apiConnections(store, w) {
  const saved = store.setting(w, 'apiConnections', []);
  const demoConn = buildDemoConnection();
  if (w !== 'local') {
    return [...(demoConn ? [demoConn] : []), ...saved];
  }
  const legacy = store.setting(w, 'model', {}) || {};
  const base = {
    id: 'default',
    name: legacy.name || '默认 API 连接',
    api: legacy.api || process.env.PICORE_API_TYPE || 'openai-completions',
    baseUrl: legacy.baseUrl || process.env.PICORE_API_URL || 'https://api.openai.com/v1',
    model: legacy.model || process.env.PICORE_MODEL || 'gpt-4.1-mini',
    contextWindow: Number(legacy.contextWindow || process.env.PICORE_CONTEXT_WINDOW || 128000),
    maxTokens: Number(legacy.maxTokens || 8192),
    reasoning: !!legacy.reasoning,
    models: legacy.models || [],
    key: legacy.key,
    envKey: !!process.env.PICORE_API_KEY,
  };
  const list = !legacy.key && !base.envKey && saved.length && !Object.keys(legacy).length
    ? saved
    : [base, ...saved];
  return demoConn ? [...list, demoConn] : list;
}
export function apiConnection(store, w, provider) {
  const connections = apiConnections(store, w);
  return provider
    ? connections.find((c) => c.id === provider)
    : connections.find((c) => c.key || c.envKey) || connections[0];
}
export function modelConfig(store, w, selection: any = {}) {
  const cfg = apiConnection(store, w, selection.provider);
  if (!cfg) throw Error('所选 API 连接已移除，请重新选择模型');
  const { key, envKey, modelLimits, ...visible } = cfg;
  const model = selection.model || cfg.model;
  const budget = modelBudget(cfg, model);
  if (cfg.id === DEMO_PROVIDER_ID) {
    assertDemoBudgetAvailable(store);
    return {
      ...visible,
      model,
      budget,
      contextWindow: budget.contextWindow,
      maxTokens: budget.outputTokens,
      apiKey: demoEnvConfig().apiKey,
    };
  }
  return {
    ...visible,
    model,
    budget,
    contextWindow: budget.contextWindow,
    maxTokens: budget.outputTokens,
    apiKey:
      w !== 'local'
        ? getGuestEphemeralKey(w, cfg.id)
        : store.decrypt(key) || (envKey ? process.env.PICORE_API_KEY : '') || '',
  };
}
export function publicConnection(connection, w = 'local') {
  const { key, envKey, modelLimits, ephemeralKey, ...c } = connection;
  const guestHasKey = w !== 'local' && hasGuestEphemeralKey(w, connection.id);
  return {
    ...c,
    configured: !!(key || envKey || guestHasKey),
    ephemeral: w !== 'local' && !connection.demo && guestHasKey,
    budgets: Object.fromEntries([c.model, ...(c.models || [])].map((model) => [
      model, modelBudget(connection, model),
    ])),
  };
}
export function modelSelection(store, thread, bot) {
  const config = store.setting(thread.workspace, 'codex', {}) || {};
  const preferred = store.setting(thread.workspace, 'botModel:' + bot.id, null) || {
    engine: bot.engine,
    model: bot.engine === 'codex' ? config.model || '' : '',
    effort: 'default',
  };
  const selected = store.setting(thread.workspace, 'threadModel:' + thread.id, null);
  const available = preferred.engine === 'demo' ? { engine: 'unconfigured' } : preferred;
  const override = selected?.engine === 'demo' ? null : selected;
  let active = override || available;
  if (
    (!active.engine || active.engine === 'unconfigured') &&
    store.get('SELECT 1 FROM chat_group_members WHERE thread_id=?', thread.id)
  ) {
    const privateThreads = store
      .all(
        'SELECT id FROM threads WHERE workspace=? AND bot_id=? AND id NOT IN (SELECT thread_id FROM chat_group_members) ORDER BY created,rowid',
        thread.workspace,
        bot.id,
      )
      .map(({ id }) => ({ id, meta: store.setting(thread.workspace, 'thread:' + id, {}) }))
      .filter(({ meta }) => !meta?.archived && !meta?.trashed);
    const main = privateThreads.find(({ meta }) => meta?.main) || privateThreads[0];
    const inherited = main && store.setting(thread.workspace, 'threadModel:' + main.id);
    if (inherited?.engine && !['demo', 'unconfigured'].includes(inherited.engine))
      active = inherited;
  }
  if ((!active.engine || active.engine === 'unconfigured') && thread.workspace !== 'local' && demoEnabled()) {
    active = {
      engine: 'pi',
      provider: DEMO_PROVIDER_ID,
      model: demoEnvConfig().model,
      effort: 'default',
    };
  }
  return { default: available, override, active };
}
export const turnModel = (store, turn) =>
  parse(store.get('SELECT selection FROM turn_models WHERE turn_id=?', turn.id)?.selection, {});
export function modelRoutes(app, { store, runtime, owned, owner, text, cli, externalCli, rate }) {
  const refresh = (req, res, result = { ok: true }) => {
    runtime.change(req.workspace);
    res.json(result);
  };
  app.get('/api/model-options', (req, res) => {
    const w = req.workspace;
    const bots = store.all('SELECT * FROM bots WHERE workspace=?', w);
    const byId = new Map(bots.map((b) => [b.id, b]));
    const threads = store.all('SELECT * FROM threads WHERE workspace=?', w);
    res.json({
      durableVersion: durable.version,
      api: apiConnections(store, w).map((c) => publicConnection(c, w)),
      demo: getDemoBudgetStatus(store, w),
      cli: w === 'local' ? cli.status() : null,
      externalCli: w === 'local' ? externalCli.list() : [],
      selections: Object.fromEntries(
        threads.map((t) => [t.id, modelSelection(store, t, byId.get(t.bot_id))]),
      ),
    });
  });
  app.post('/api/settings/api-connections/magpie-hy4', async (req, res) => {
    owner(req);
    rate?.(req, 'magpie-hy4', 12);
    await verifyMagpieHy4();
    const connection = {
      id: magpieHy4Id,
      name: 'WorkBuddy · Hy4 Flash',
      api: 'openai-completions',
      baseUrl: magpieBase,
      model: magpieModel,
      models: [],
      contextWindow: 960000,
      maxTokens: 8192,
      reasoning: false,
      key: store.encrypt(magpieApp),
    };
    const other = store.setting(req.workspace, 'apiConnections', []);
    if (other.length >= 32 && !other.some((row) => row.id === connection.id))
      throw Error('最多可添加 32 个 API 连接');
    store.setSetting(req.workspace, 'apiConnections', [
      ...other.filter((row) => row.id !== connection.id),
      connection,
    ]);
    refresh(req, res, publicConnection(connection));
  });
  app.post('/api/settings/api-presets/:id/connect', async (req, res) => {
    if (req.device?.role === 'paired') throw Error('请在最初连接此工作区的设备上管理 API 密钥');
    rate?.(req, 'api-preset-connect', 30);
    const presetId = req.params.id;
    if (!Object.hasOwn(apiPresets, presetId)) throw Error('未知 API 厂商');
    const preset = apiPresets[presetId];
    const connectionId = 'preset-' + presetId;
    const old = apiConnection(store, req.workspace, connectionId);
    if (old && old.preset !== presetId) throw Error('此厂商的连接标识已被占用。');
    const keyInput = typeof req.body?.apiKey === 'string' ? req.body.apiKey.trim() : '';
    const isGuest = req.workspace !== 'local';
    const key = keyInput || (isGuest ? getGuestEphemeralKey(req.workspace, connectionId) : store.decrypt(old?.key));
    if (!key || key.length > 4000 || /[\r\n]/.test(key)) throw Error('请填写有效的 API Key');
    const { models: discovered, limits } = await discoverPreset(presetId, key);
    const model = discovered.includes(old?.model) ? old.model : discovered[0];
    if (isGuest && keyInput) setGuestEphemeralKey(req.workspace, connectionId, keyInput);
    const connection = {
      id: connectionId,
      preset: presetId,
      name: preset.name,
      api: preset.api || 'openai-completions',
      baseUrl: preset.baseUrl,
      model,
      models: discovered.filter((entry) => entry !== model),
      modelLimits: limits,
      contextWindow: 32768,
      maxTokens: 4096,
      reasoning: false,
      key: isGuest ? null : keyInput ? store.encrypt(key) : old.key,
      ephemeralKey: isGuest,
    };
    const saved = store.setting(req.workspace, 'apiConnections', []);
    if (!isGuest && !keyInput && saved.find((row) => row.id === connectionId)?.key !== old.key)
      throw Error('密钥已更新，请重新检查。');
    if (saved.length >= 32 && !saved.some((row) => row.id === connectionId))
      throw Error('最多可添加 32 个 API 连接');
    store.setSetting(req.workspace, 'apiConnections', [
      ...saved.filter((row) => row.id !== connectionId),
      connection,
    ]);
    refresh(req, res, publicConnection(connection, req.workspace));
  });
  app.put('/api/threads/:id/model', (req, res) => {
    const thread = owned('threads', req, req.params.id);
    const body = req.body;
    if (body.scope === 'inherit') {
      store.setSetting(req.workspace, 'threadModel:' + thread.id, null);
      return refresh(req, res);
    }
    if (!['thread', 'bot'].includes(body.scope)) throw Error('应用范围无效');
    if (body.engine !== 'pi' && !isCliEngine(body.engine)) throw Error('引擎无效');
    if (req.workspace !== 'local' && body.engine !== 'pi') throw Error('访客工作区仅支持直连 API 模型，无法调用宿主 CLI 引擎');
    const effort = body.effort || 'default';
    if (!efforts.includes(effort) && body.engine !== 'dsh') throw Error('推理强度无效');
    const provider = body.engine === 'pi' ? String(body.provider || '') : '';
    const model = String(body.model || '').trim();
    if (model.length > 200) throw Error('模型 ID 过长');
    if (body.engine === 'pi') {
      const connection = apiConnection(store, req.workspace, provider);
      const hasKey = !!(
        connection?.key ||
        connection?.envKey ||
        (req.workspace !== 'local' && hasGuestEphemeralKey(req.workspace, connection?.id))
      );
      if (!hasKey && !process.env.PICORE_ALLOW_KEYLESS)
        throw Error('请先设置直连 API');
      if (model && ![connection.model, ...connection.models].includes(model))
        throw Error('模型不在此 API 连接的清单内');
      if (effort === 'none' || (effort !== 'default' && !connection.reasoning))
        throw Error('此连接尚未开启推理配置');
    }
    if (body.engine === 'codex') {
      const status = cli.status();
      if (!status.enabled || !status.installed || (status.error && !status.catalogCached))
        throw Error('请先在引擎提供方连接本机 Codex CLI');
      const choice = status.models.find((m) => (model ? m.id === model : m.isDefault));
      if (model && !choice && model !== store.setting(req.workspace, 'codex', {}).model)
        throw Error('该模型不在 Codex CLI 的模型列表中');
      if (effort !== 'default' && (!choice || !choice.efforts.includes(effort)))
        throw Error('该模型未报告支持这个推理等级');
    }
    if (isCliEngine(body.engine) && body.engine !== 'codex') {
      const status = externalCli.status(body.engine);
      if (!status.usable) throw Error('请先在引擎提供方连接本机 CLI');
      const choice = status.models.find((item) => (model ? item.id === model : item.isDefault));
      if (effort !== 'default' && !choice?.efforts.includes(effort))
        throw Error('该模型未报告支持这个推理等级');
      if (model && !status.models.some((item) => item.id === model))
        throw Error('该模型不在 CLI 已报告的清单内');
    }
    const selection = { engine: body.engine, provider, model, effort };
    store.transaction(() => {
      if (body.scope === 'bot') {
        store.setSetting(req.workspace, 'botModel:' + thread.bot_id, selection);
        store.run('UPDATE bots SET engine=? WHERE id=?', selection.engine, thread.bot_id);
        store.setSetting(req.workspace, 'threadModel:' + thread.id, null);
      } else store.setSetting(req.workspace, 'threadModel:' + thread.id, selection);
    });
    refresh(req, res);
  });
  app.post('/api/settings/api-connections', (req, res) => {
    if (req.device?.role === 'paired') throw Error('请在最初连接此工作区的设备上管理 API 连接');
    const isGuest = req.workspace !== 'local';
    const b = req.body;
    if (b.id === magpieHy4Id || b.id === DEMO_PROVIDER_ID)
      throw Error('内置演示连接不支持手工覆盖。');
    if (!['openai-completions', 'openai-responses', 'anthropic-messages'].includes(b.api))
      throw Error('模型协议无效');
    const url = new URL(b.baseUrl);
    if (
      !['http:', 'https:'].includes(url.protocol) ||
      url.username ||
      url.password ||
      url.search ||
      url.hash
    )
      throw Error('请输入不含凭据或查询参数的 API 基础地址');
    if (isGuest && (url.protocol !== 'https:' || isPrivateHost(url.hostname)))
      throw Error('访客自定义连接仅支持公网 HTTPS API 地址');
    const cw = Number(b.contextWindow),
      mt = Number(b.maxTokens);
    if (
      !Number.isInteger(cw) ||
      cw < 8192 ||
      cw > 2000000 ||
      !Number.isInteger(mt) ||
      mt < 256 ||
      mt > cw / 2
    )
      throw Error('上下文窗口或输出上限无效');
    const old = b.id ? apiConnection(store, req.workspace, b.id) : null;
    if (b.id && !old) throw Error('API 连接不存在');
    if (old?.preset) throw Error('请从厂商预设更新此连接。');
    const defaultModel = text(b.model, 200);
    if (!Array.isArray(b.models) || b.models.length > 100) throw Error('最多可设置 100 个附加模型');
    const connId = old?.id || id();
    if (isGuest && b.apiKey) setGuestEphemeralKey(req.workspace, connId, text(b.apiKey, 4000));
    const connection = {
      id: connId,
      name: text(b.name, 80),
      api: b.api,
      baseUrl: url.href.replace(/\/$/, ''),
      model: defaultModel,
      models: [...new Set(b.models.map((m) => text(m, 200)))].filter((m) => m !== defaultModel),
      contextWindow: cw,
      maxTokens: mt,
      reasoning: !!b.reasoning,
      key: isGuest ? null : b.apiKey ? store.encrypt(text(b.apiKey, 4000)) : old?.key,
      ephemeralKey: isGuest,
    };
    if (connection.id === 'default' && !isGuest) store.setSetting(req.workspace, 'model', connection);
    else {
      const other = store.setting(req.workspace, 'apiConnections', []);
      if (!old && other.length >= 32) throw Error('最多可添加 32 个 API 连接');
      store.setSetting(req.workspace, 'apiConnections', [
        ...other.filter((x) => x.id !== connection.id),
        connection,
      ]);
    }
    refresh(req, res, publicConnection(connection, req.workspace));
  });
  app.post('/api/settings/guest-keys/clear', (req, res) => {
    if (req.workspace === 'local') throw Error('仅访客工作区支持此操作');
    if (req.device?.role === 'paired') throw Error('请在最初连接此工作区的设备上清除密钥');
    const removed = clearGuestEphemeralKeys(store, req.workspace);
    refresh(req, res, { ok: true, removed });
  });
  app.post('/api/settings/api-connections/:id/models', async (req, res) => {
    if (req.device?.role === 'paired') throw Error('请在最初连接此工作区的设备上管理 API 连接');
    const cfg = modelConfig(store, req.workspace, { provider: req.params.id });
    if (!cfg.apiKey && !process.env.PICORE_ALLOW_KEYLESS) throw Error('请先保存 API Key');
    const headers =
      cfg.api === 'anthropic-messages'
        ? { 'x-api-key': cfg.apiKey, 'anthropic-version': '2023-06-01' }
        : { authorization: 'Bearer ' + cfg.apiKey };
    const response = await fetch(cfg.baseUrl + '/models', {
      headers,
      redirect: 'error',
      signal: AbortSignal.timeout(12000),
    });
    if (!response.ok) throw Error('模型目录返回 HTTP ' + response.status);
    const models = await readModelCatalog(response);
    const values = [
      ...new Set(models.map((m) => m.id).filter((m) => typeof m === 'string' && m.length <= 200)),
    ].slice(0, 100);
    res.json({ models: values });
  });
  app.post('/api/settings/external-cli/check', async (req, res) => {
    owner(req);
    rate?.(req, 'external-cli-check', 24);
    if (req.body.id)
      res.json(
        req.body.latest || req.body.model
          ? await externalCli.catalog(req.body.id, req.body)
          : await externalCli.check(req.body.id, req.body.verify === true),
      );
    else
      res.json(
        await Promise.all(externalCli.list().map((provider) => externalCli.check(provider.id))),
      );
  });
  app.post('/api/settings/external-cli/:id/connect', async (req, res) => {
    owner(req);
    rate?.(req, 'external-cli-check', 24);
    refresh(req, res, await externalCli.connect(req.params.id));
  });
  app.post('/api/settings/external-cli/:id/disconnect', (req, res) => {
    owner(req);
    refresh(req, res, externalCli.disconnect(req.params.id));
  });
  app.post('/api/settings/cli/check', async (req, res) => {
    rate?.(req, 'cli-check', 12);
    if (req.workspace !== 'local') return res.status(403).json({ error: 'CLI 仅对本机工作区开放' });
    res.json(await cli.check({ latest: req.body.latest !== false }));
  });
  app.post('/api/settings/cli/connect', async (req, res) => {
    owner(req);
    refresh(req, res, await cli.connect());
  });
  app.post('/api/settings/cli/install', async (req, res) => {
    owner(req);
    refresh(req, res, await cli.install());
  });
}
