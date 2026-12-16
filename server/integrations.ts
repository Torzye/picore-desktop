import { integrations, supportsAppTools } from '../shared/integrations.ts';
import { hash, id } from './store.ts';

const base = 'https://backend.composio.dev/api/';
const remoteId = (value, prefix) => typeof value === 'string' && new RegExp(`^${prefix}_[A-Za-z0-9_-]+$`).test(value);
const githubDescriptions = {
  GITHUB_GET_THE_AUTHENTICATED_USER: '读取当前授权的 GitHub 账号身份。用户询问你能否读到「我的 GitHub」或连接的是哪个账号时，先用此工具验证，无需询问用户名。',
  GITHUB_LIST_REPOSITORIES_FOR_THE_AUTHENTICATED_USER: '列出当前授权 GitHub 账号可以访问的仓库，包括 OAuth 允许访问的私有仓库。用户询问「我的仓库」时使用此工具。',
  GITHUB_GET_REPOSITORY_CONTENT: '读取指定 GitHub 仓库的文件内容或目录列表。需要 owner、repo 和文件路径，例如 README.md，可按工具参数指定分支。',
};
const githubNames = {
  GITHUB_GET_THE_AUTHENTICATED_USER: 'app_github_current_account',
  GITHUB_LIST_REPOSITORIES_FOR_THE_AUTHENTICATED_USER: 'app_github_my_repositories',
  GITHUB_GET_REPOSITORY_CONTENT: 'app_github_read_file',
};

export class AppIntegrations {
  [key: string]: any;
  constructor(store, request = fetch) {
    this.store = store;
    this.request = request;
    this.busy = new Set();
    this.githubRefresh = new Map();
  }
  key(workspace) {
    return this.store.setting(workspace, 'composioKey');
  }
  record(workspace, app) {
    return this.store.setting(workspace, 'composioApp:' + app, {}) || {};
  }
  save(workspace, app, record) {
    this.store.setSetting(workspace, 'composioApp:' + app, record);
  }
  state(workspace) {
    return {
      configured: !!this.key(workspace),
      apps: Object.fromEntries(Object.keys(integrations).map((app) => {
        const { status, bots = [], accountId, link, started } = this.record(workspace, app);
        return [app, { status: status || 'disconnected', bots, hasAccount: !!accountId,
          ...(status === 'pending' && link && Date.now() - started < 10 * 60000
            ? { authorizeUrl: this.store.decrypt(link) } : {}),
        }];
      })),
    };
  }
  async remote(workspace, path, method = 'GET', body, key, signal) {
    const secret = this.key(workspace);
    const apiKey = key || (secret && this.store.decrypt(secret));
    if (!apiKey) throw Error('请先设置 Composio 项目 API Key');
    const timeout = AbortSignal.timeout(20000);
    signal?.throwIfAborted();
    const response = await this.request(base + path, {
      method, headers: { 'x-api-key': apiKey, 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      redirect: 'error', signal: signal ? AbortSignal.any([timeout, signal]) : timeout,
    }).catch(() => { throw Error('无法连接 Composio，请检查宿主网络'); });
    if (!response.ok) {
      const error = Error(`Composio 请求失败（HTTP ${response.status}）`);
      error.status = response.status;
      throw error;
    }
    return response.status === 204 ? {} : response.json();
  }
  async lock(workspace, work) {
    if (this.busy.has(workspace)) throw Error('连接设置正在更新，请稍后重试');
    this.busy.add(workspace);
    try { return await work(); }
    finally { this.busy.delete(workspace); }
  }
  async configure(workspace, key) {
    return this.lock(workspace, async () => {
      if (Object.keys(integrations).some((app) => this.record(workspace, app).accountId))
        throw Error('请先断开现有应用，再更换 Composio 项目密钥');
      await this.remote(workspace, 'v3/auth_configs?limit=1', 'GET', undefined, key);
      this.store.setSetting(workspace, 'composioKey', this.store.encrypt(key));
      for (const app of Object.keys(integrations)) this.save(workspace, app, {});
    });
  }
  async connect(workspace, app, optionalConfig) {
    return this.lock(workspace, async () => {
      const config = integrations[app];
      const record = this.record(workspace, app);
      if (record.accountId) throw Error('请先断开当前连接');
      let user = this.store.setting(workspace, 'composioUser');
      if (!user) {
        user = 'picore-' + id();
        this.store.setSetting(workspace, 'composioUser', user);
      }
      let authId = optionalConfig || record.authId;
      if (!authId) {
        const auth = await this.remote(workspace, 'v3/auth_configs', 'POST', {
          toolkit: { slug: app },
          auth_config: { type: 'use_composio_managed_auth', restrict_to_following_tools: config.tools },
        });
        authId = auth.auth_config?.id ?? auth.id;
      }
      if (!remoteId(authId, 'ac')) throw Error('Composio Auth Config ID 无效');
      const auth = await this.remote(workspace, 'v3/auth_configs/' + authId);
      if (auth.toolkit?.slug?.toLowerCase() !== app) throw Error('Auth Config 属于其他应用');
      this.save(workspace, app, { authId });
      const link = await this.remote(workspace, 'v3/connected_accounts/link', 'POST', {
        auth_config_id: authId, user_id: user,
      });
      const destination = new URL(link.redirect_url);
      if (!remoteId(link.connected_account_id, 'ca') || destination.protocol !== 'https:' ||
          destination.username || destination.password || !['connect.composio.dev', 'backend.composio.dev'].includes(destination.hostname))
        throw Error('Composio 返回了无法验证的授权链接');
      this.save(workspace, app, { authId, accountId: link.connected_account_id, status: 'pending', bots: [],
        link: this.store.encrypt(destination.href), started: Date.now() });
      return { ok: true };
    });
  }
  async refresh(workspace, app) {
    return this.lock(workspace, async () => {
      const record = this.record(workspace, app);
      if (!record.accountId) return;
      const account = await this.remote(workspace, 'v3/connected_accounts/' + record.accountId).catch((error) => {
        if (error.status === 404) return null;
        throw error;
      });
      if (account && (account.id !== record.accountId || account.toolkit?.slug?.toLowerCase() !== app ||
          (account.user_id !== undefined && account.user_id !== this.store.setting(workspace, 'composioUser')) ||
          (account.auth_config?.id && account.auth_config.id !== record.authId)))
        throw Error('Composio 连接与当前应用不匹配');
      if (account?.status !== 'ACTIVE') {
        const status = ['INITIATED', 'INITIALIZING'].includes(account?.status) &&
          Date.now() - record.started < 10 * 60000 ? 'pending' : 'expired';
        this.save(workspace, app, { ...record, status });
        return;
      }
      const definitions = await this.fetchDefinitions(workspace, app, integrations[app].tools);
      this.save(workspace, app, { ...record, link: undefined, status: 'active', definitions });
    });
  }
  async fetchDefinitions(workspace, app, slugs) {
    return Promise.all(slugs.map(async (slug) => {
      const tool = await this.remote(workspace, 'v3.1/tools/' + slug);
      if (tool.slug !== slug || tool.input_parameters?.type !== 'object')
        throw Error('Composio 工具结构不匹配');
      return {
        name: githubNames[slug] || 'app_' + slug.toLowerCase(), slug, app,
        description: githubDescriptions[slug] || tool.description || integrations[app].description,
        parameters: { ...tool.input_parameters, additionalProperties: false },
        version: tool.version || 'latest',
      };
    }));
  }
  async prepare(turn) {
    if (turn.workspace !== 'local' || !supportsAppTools(turn.engine)) return;
    const record = this.record(turn.workspace, 'github');
    if (record.status !== 'active' || !record.bots.includes(turn.bot_id)) return;
    const missing = integrations.github.tools.filter((slug) => !record.definitions?.some((tool) => tool.slug === slug));
    if (!missing.length) return;
    if (!this.githubRefresh.has(record.accountId)) {
      const pending = this.fetchDefinitions(turn.workspace, 'github', missing).then((definitions) => {
        const current = this.record(turn.workspace, 'github');
        if (this.busy.has(turn.workspace) || current.status !== 'active' || current.accountId !== record.accountId) return;
        const catalog = new Map((current.definitions || []).map((tool) => [tool.slug, tool]));
        for (const tool of definitions) catalog.set(tool.slug, tool);
        this.save(turn.workspace, 'github', { ...current, definitions: [...catalog.values()] });
      }).catch(() => {
        // Keep the existing tools usable when Composio is temporarily unavailable.
      }).finally(() => this.githubRefresh.delete(record.accountId));
      this.githubRefresh.set(record.accountId, pending);
    }
    await this.githubRefresh.get(record.accountId);
  }
  setBots(workspace, app, bots) {
    if (this.busy.has(workspace)) throw Error('连接设置正在更新，请稍后重试');
    const record = this.record(workspace, app);
    if (record.status !== 'active') throw Error('请先完成应用授权');
    this.save(workspace, app, { ...record, bots });
  }
  async disconnect(workspace, app) {
    return this.lock(workspace, async () => {
      const { accountId, authId } = this.record(workspace, app);
      if (accountId) await this.remote(workspace, 'v3/connected_accounts/' + accountId, 'DELETE').catch((error) => {
        if (error.status !== 404) throw error;
      });
      this.save(workspace, app, { authId });
    });
  }
  tools(turn) {
    if (turn.workspace !== 'local' || !supportsAppTools(turn.engine)) return [];
    return Object.keys(integrations).flatMap((app) => {
      const record = this.record(turn.workspace, app);
      if (record.status !== 'active' || !record.bots.includes(turn.bot_id)) return [];
      return (record.definitions || []).filter((definition) => integrations[app].tools.includes(definition.slug)).map((definition) => ({ ...definition,
        authorization: hash(JSON.stringify([record.accountId, definition])),
      }));
    });
  }
  async call(turn, expected, args, signal) {
    if (this.busy.has(turn.workspace)) throw Error('连接设置正在更新，请稍后重试');
    const current = this.tools(turn).find((tool) => tool.name === expected.name);
    if (!current || current.authorization !== expected.authorization)
      throw Error('应用连接或 Bot 授权已变更，请重新提交任务');
    const account = this.record(turn.workspace, current.app);
    const result = await this.remote(turn.workspace, 'v3.1/tools/execute/' + current.slug, 'POST', {
      connected_account_id: account.accountId,
      user_id: this.store.setting(turn.workspace, 'composioUser'),
      version: current.version, arguments: args,
    }, undefined, signal).catch((error) => {
      if (error.status === 401 || error.status === 403)
        return { gatewayError: { status: 'composio_access_denied', error: 'Composio 拒绝了项目的工具执行请求。请检查项目密钥及其工具执行权限。' } };
      throw error;
    });
    if (result.gatewayError) return result.gatewayError;
    if (result.successful !== true) return executionFailure(result);
    if (current.app !== 'github') {
      const data = JSON.stringify(result.data ?? null);
      return data.length > 24000 ? { truncated: true, content: data.slice(0, 24000) } : { data: result.data };
    }
    return githubReceipt(current.slug, result.data);
  }
}

function executionFailure(result) {
  const code = Number(result.data?.status_code);
  const message = String(result.data?.message || result.error || '');
  if (code === 429 || /rate.limit/i.test(message))
    return { status: 'rate_limited', error: '应用暂时限制了请求频率，请稍后再试。' };
  if (code === 401 || /USER_NOT_LOGGED_IN|NO_CONNECTED_ACCOUNT|ACCESS_TOKEN_EXPIRED/i.test(message))
    return { status: 'reauthorize', error: '当前账号凭据不可用，请在应用连接里检查并重新授权。' };
  if (code === 403 || /INSUFFICIENT_SCOPE|ACCESS_TOKEN_SCOPE_INSUFFICIENT|RESOURCE NOT ACCESSIBLE/i.test(message))
    return { status: 'permission_denied', error: '应用拒绝访问，请检查当前账号授权、OAuth 权限或组织策略。' };
  if (code === 404)
    return { status: 'not_found_or_inaccessible', error: '应用未返回该资源。请检查路径和分支，私有资源无访问权限时也可能返回 404。' };
  return { status: 'failed', error: '应用工具执行失败。此次回执无法确认是否由授权导致。' };
}

function githubReceipt(slug, payload) {
  let data = payload?.data ?? payload?.response_data ?? payload;
  if (slug === 'GITHUB_GET_THE_AUTHENTICATED_USER') {
    if (typeof data?.login !== 'string' || !data.login)
      return { status: 'unverified', error: '工具未返回可核实的 GitHub 登录名。' };
    data = { login: data.login, html_url: data.html_url };
  }
  if (slug === 'GITHUB_LIST_REPOSITORIES_FOR_THE_AUTHENTICATED_USER') {
    const repos = Array.isArray(data) ? data : data?.repositories ?? data?.items;
    if (!Array.isArray(repos) || repos.some((repo) => typeof repo?.full_name !== 'string'))
      return { status: 'unverified', error: '工具未返回可核实的仓库列表。' };
    data = repos.map(({ full_name, private: isPrivate, default_branch, html_url }) => ({
      full_name, private: isPrivate, default_branch, html_url,
    }));
  }
  if (slug === 'GITHUB_GET_REPOSITORY_CONTENT' && data?.encoding === 'base64' && typeof data.content === 'string') {
    const file = Buffer.from(data.content, 'base64');
    let text;
    try { text = new TextDecoder('utf-8', { fatal: true }).decode(file); } catch {}
    return { status: 'read', data: { path: data.path, sha: data.sha, size: data.size, html_url: data.html_url,
      ...(text === undefined || text.includes('\0') ? { binary: true } : { text: text.slice(0, 20000), truncated: text.length > 20000 }),
    } };
  }
  if (data == null) return { status: 'unverified', error: 'GitHub 工具没有返回可核实的数据。' };
  const serialized = JSON.stringify(data);
  return { status: 'read', ...(serialized.length > 24000
    ? { truncated: true, content: serialized.slice(0, 24000) } : { data }) };
}
