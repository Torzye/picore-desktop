import React, { useEffect, useRef, useState } from 'react';
import {
  Plus,
  ArrowUpRight,
  Smartphone,
  Laptop,
  QrCode,
  Link,
  Copy,
  Check,
  Download,
  Trash2,
  Pencil,
  FileText,
  Brain,
  Users,
  Clock3,
  Inbox,
  ShieldCheck,
  Plug,
  ChevronRight,
  ExternalLink,
  Moon,
  Sun,
  Monitor,
  KeyRound,
  Search,
  Database,
  Bell,
  X,
} from 'lucide-react';
import { api, post } from './api';
import { integrations } from '../shared/integrations.ts';
import { EngineSettings, ApiSettings } from './models';
import {
  Avatar,
  botColor,
  Modal,
  IconButton,
  Empty,
  Markdown,
  engineName,
  scopeName,
  time,
  toolName,
} from './ui';

export function BotForm({ onClose, onSave, bot }) {
  const [name, setName] = useState(bot?.name || ''),
    [role, setRole] = useState(bot?.role || ''),
    [instructions, setInstructions] = useState(bot?.instructions || ''),
    [color, setColor] = useState(bot?.color || 'green');
  return (
    <Modal title={bot ? '编辑 Bot' : '添加一个 Bot'} onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onSave({ name, role, instructions, color, avatar: 'orbit' });
        }}
        className="form"
      >
        <div className="bot-form-avatar">
          <Avatar bot={{ name: name || 'P', color }} size={64} />
          <div className="swatches">
            {['green', 'blue', 'purple', 'orange', 'pink'].map((c) => (
              <button
                title={c}
                aria-label={`选择 ${c} 颜色`}
                type="button"
                className={`swatch ${c} ${color === c ? 'selected' : ''}`}
                key={c}
                onClick={() => setColor(c)}
              >
                {color === c && <Check size={12} />}
              </button>
            ))}
          </div>
        </div>
        <label>
          名字
          <input
            required
            maxLength={40}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="例如：我的研究助理"
          />
        </label>
        <label>
          负责什么
          <input
            value={role}
            onChange={(e) => setRole(e.target.value)}
            maxLength={80}
            placeholder="用一句话描述它的职责"
          />
        </label>
        <label>
          工作指令
          <textarea
            rows={5}
            value={instructions}
            onChange={(e) => setInstructions(e.target.value)}
            placeholder="告诉它该怎么做、你的偏好，以及需要遵守的约束。"
          />
        </label>
        <p className="hint">创建后可以为 Bot 选择模型并配置工具权限。</p>
        <div className="form-actions">
          <button type="button" className="button" onClick={onClose}>
            取消
          </button>
          <button className="button primary">{bot ? '保存修改' : '创建 Bot'}</button>
        </div>
      </form>
    </Modal>
  );
}

function AppBotAccess({ appName, bots, granted, pending, onClose, onSave }) {
  const dialog = useRef<any>(null);
  const [changes, setChanges] = useState<any>({});
  const [failed, setFailed] = useState(false);
  const hasAccess = (id) => changes[id] ?? granted.includes(id);
  useEffect(() => {
    const node = dialog.current;
    const trigger = document.activeElement;
    node.showModal();
    return () => {
      node.close();
      trigger?.focus();
    };
  }, []);
  const finish = async (event) => {
    event.preventDefault();
    if (pending) return;
    setFailed(false);
    const selected = bots.filter(({ id }) => hasAccess(id)).map(({ id }) => id);
    if (bots.every(({ id }) => hasAccess(id) === granted.includes(id)) || await onSave(selected)) onClose();
    else setFailed(true);
  };
  return (
    <dialog ref={dialog} className="app-access-dialog" aria-labelledby="app-access-title"
      onKeyDown={(event) => event.stopPropagation()}
      onCancel={(event) => { event.preventDefault(); if (!pending) onClose(); }}>
      <form onSubmit={finish}>
        <header>
          <h3 id="app-access-title">管理 {appName} 的 Bot 授权</h3>
          <IconButton label="关闭 Bot 授权" onClick={onClose} disabled={pending}><X size={17} /></IconButton>
        </header>
        <div className="app-access-bots">
          {bots.map((bot) => {
            const enabled = hasAccess(bot.id);
            return <div className="app-access-row" key={bot.id}>
              <Avatar bot={bot} size={32} />
              <span className="app-access-name">{bot.name}</span>
              <button type="button" role="switch" aria-label={bot.name} aria-checked={enabled}
                className={'switch app-access-switch' + (enabled ? ' on' : '')}
                style={{ '--access-color': botColor(bot) }} disabled={pending}
                onClick={() => setChanges((prior) => ({ ...prior, [bot.id]: !enabled }))}><span /></button>
            </div>;
          })}
          {bots.length === 0 && <p className="muted">暂无可授权的 Bot</p>}
        </div>
        {failed && <p className="app-access-error" role="alert">保存失败，请重试。</p>}
        <footer>
          <button type="submit" className="button primary" disabled={pending}>{pending ? '保存中…' : '完成'}</button>
        </footer>
      </form>
    </dialog>
  );
}

function AppConnections({ settings, bots, act }) {
  const [key, setKey] = useState('');
  const [pending, setPending] = useState('');
  const [configIds, setConfigIds] = useState<any>({});
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<any>(null);
  const request = async (action, app, body = {}) => {
    setPending(app || 'key');
    try {
      return await act(async () => {
        const path = '/settings/integrations/' + (app ? `${app}/${action}` : 'key');
        await post(path, body);
        if (!app) setKey('');
      });
    } finally {
      setPending('');
    }
  };
  if (!settings) {
    return (
      <section className="integration-settings" aria-label="外部应用集成">
        <div className="apps-hub-notice">
          当前为公网体验版，仅展示外部应用集成目录。在桌面版或本机部署后，填入 Composio API Key 即可一键 OAuth 授权连接 Gmail、GitHub、Notion、Slack 等外部账号。
        </div>
        <div className="integration-search">
          <Search size={15} />
          <input
            aria-label="搜索应用"
            placeholder="搜索外部应用（如 Gmail、GitHub、Notion…）"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </div>
        <div className="integration-list">
          {Object.entries(integrations)
            .filter(([, app]) =>
              `${app.name} ${app.description}`.toLowerCase().includes(search.trim().toLowerCase()),
            )
            .map(([slug, app]) => (
              <article className="integration-card" key={slug}>
                <header>
                  <div className="integration-identity">
                    <span className="integration-icon">
                      <img src={`/integrations/${slug}.svg`} alt="" width="24" height="24" />
                    </span>
                    <div>
                      <strong>{app.name}</strong>
                      <p>{app.description}</p>
                    </div>
                  </div>
                  <small>桌面版可用</small>
                </header>
                <button className="button" disabled>
                  本机 / 桌面版授权连接
                </button>
              </article>
            ))}
        </div>
      </section>
    );
  }
  const editingConnection = editing && settings.apps[editing];
  const statuses = { active: '已连接', pending: '等待授权', expired: '授权失效', disconnected: '未连接' };
  return (
    <section className="integration-settings" aria-label="应用连接">
      <h3>应用连接</h3>
      <p className="muted">通过 Composio 连接账号，再选择可使用该应用的 Bot。直连 API 和支持应用连接的 CLI 都由宿主逐次批准。</p>
      <details open={!settings.configured || undefined}>
        <summary>{settings.configured ? 'Composio 项目密钥已保存' : '设置 Composio 项目密钥'}</summary>
        <form className="integration-key" onSubmit={(event) => { event.preventDefault(); void request('key', null, { apiKey: key.trim() }); }}>
          <input type="password" autoComplete="off" aria-label="Composio 项目 API Key"
            placeholder="Composio 项目 API Key" value={key} onChange={(event) => setKey(event.target.value)} />
          <button className="button" disabled={!!pending || !key.trim()}>验证并保存</button>
        </form>
        <a className="text-button" href="https://dashboard.composio.dev/" target="_blank" rel="noreferrer">打开 Composio 控制台</a>
      </details>
      <div className="integration-search"><Search size={15} /><input aria-label="搜索应用" placeholder="搜索应用" value={search} onChange={(event) => setSearch(event.target.value)} /></div>
      <div className="integration-list">
        {Object.entries(integrations).filter(([, app]) => `${app.name} ${app.description}`.toLowerCase().includes(search.trim().toLowerCase())).map(([slug, app]) => {
          const connection = settings.apps[slug];
          return <article className="integration-card" key={slug}>
            <header>
              <div className="integration-identity">
                <span className="integration-icon"><img src={`/integrations/${slug}.svg`} alt="" width="24" height="24" /></span>
                <div><strong>{app.name}</strong><p>{app.description}</p></div>
              </div>
              <small>{statuses[connection.status]}</small>
            </header>
            {!connection.hasAccount ? <>
              <button className="button" disabled={!settings.configured || !!pending}
                onClick={() => request('connect', slug, { authConfigId: configIds[slug]?.trim() })}>连接</button>
              <details><summary>使用自定义 Auth Config</summary>
                <input aria-label={`${app.name} Auth Config ID`} placeholder="ac_…" value={configIds[slug] || ''}
                  onChange={(event) => setConfigIds((prior) => ({ ...prior, [slug]: event.target.value }))} />
              </details>
            </> : <>
              <div className="integration-actions">
                {connection.authorizeUrl && <a className="button primary" href={connection.authorizeUrl} target="_blank" rel="noopener noreferrer">打开授权页 <ExternalLink size={13} /></a>}
                <button className="button" disabled={!!pending} onClick={() => request('refresh', slug)}>检查连接</button>
                <button className="button" disabled={!!pending} onClick={() => request('disconnect', slug)}>断开</button>
              </div>
              {connection.status === 'active' && <button className="button integration-bots-button"
                type="button" aria-haspopup="dialog" disabled={!!pending} onClick={() => setEditing(slug)}>
                <Users size={14} /> 可用 Bot（{bots.filter((bot) => connection.bots.includes(bot.id)).length}）
                <ChevronRight size={14} />
              </button>}
            </>}
          </article>;
        })}
      </div>
      {editingConnection?.status === 'active' && <AppBotAccess key={editing}
        appName={integrations[editing].name} bots={bots} granted={editingConnection.bots} pending={pending === editing}
        onClose={() => setEditing(null)} onSave={(botIds) => request('bots', editing, { botIds })} />}
    </section>
  );
}

const APP_CATEGORIES: Record<string, string> = {
  github: '开发者工具',
  googledrive: '办公与文档',
  googledocs: '办公与文档',
  googlesheets: '办公与文档',
  googlecalendar: '沟通与日程',
  gmail: '沟通与日程',
};

const APP_FILTER_TABS = ['全部', '开发者工具', '办公与文档', '沟通与日程'];

export function ExternalAppsModal({ state, act, onClose }) {
  const settings = state.integrations;
  const bots = state.bots || [];
  const [key, setKey] = useState('');
  const [pending, setPending] = useState('');
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('全部');
  const [editing, setEditing] = useState<any>(null);
  const [guestTip, setGuestTip] = useState('');

  const request = async (action: string, app: string | null, body: any = {}) => {
    setPending(app || 'key');
    try {
      return await act(async () => {
        const path = '/settings/integrations/' + (app ? `${app}/${action}` : 'key');
        await post(path, body);
        if (!app) setKey('');
      });
    } finally {
      setPending('');
    }
  };

  const q = search.trim().toLowerCase();
  const entries = Object.entries(integrations).filter(([slug, app]) => {
    const cat = APP_CATEGORIES[slug] || '办公与文档';
    if (category !== '全部' && cat !== category) return false;
    return !q || `${app.name} ${app.description} ${cat}`.toLowerCase().includes(q);
  });

  const connectedEntries = settings
    ? entries.filter(([slug]) => settings.apps?.[slug]?.hasAccount)
    : [];
  const availableEntries = settings
    ? entries.filter(([slug]) => !settings.apps?.[slug]?.hasAccount)
    : entries;

  const activeCount = settings
    ? Object.values(settings.apps || {}).filter((a: any) => a?.status === 'active').length
    : 0;
  const editingConnection = editing && settings?.apps?.[editing];

  return (
    <Modal title="应用" onClose={onClose} wide className="apps-directory-modal">
      <div className="om-apps">
        <div className="om-apps-subbar">
          <p className="muted">只需连接一次应用，再选择哪些 Bot 可以使用。</p>
          <span className="om-apps-count">
            {settings ? `${activeCount} 个已连接` : '桌面版可授权连接'}
          </span>
        </div>

        <label className="om-apps-search">
          <Search size={15} />
          <input
            aria-label="搜索应用"
            placeholder="搜索应用"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>

        <div className="om-apps-cats" role="tablist" aria-label="应用分类">
          {APP_FILTER_TABS.map((tabName) => (
            <button
              type="button"
              role="tab"
              aria-selected={category === tabName}
              key={tabName}
              className={category === tabName ? 'active' : ''}
              onClick={() => setCategory(tabName)}
            >
              {tabName}
            </button>
          ))}
        </div>

        {settings && (
          <details className="om-apps-key" open={!settings.configured || undefined}>
            <summary>
              {settings.configured ? 'Composio 密钥已配置' : '配置 Composio 项目 API Key 以启用授权'}
            </summary>
            <form
              className="om-apps-key-form"
              onSubmit={(e) => {
                e.preventDefault();
                void request('key', null, { apiKey: key.trim() });
              }}
            >
              <input
                type="password"
                autoComplete="off"
                placeholder="输入 Composio 项目 API Key"
                value={key}
                onChange={(e) => setKey(e.target.value)}
              />
              <button className="button primary" disabled={!!pending || !key.trim()}>
                验证并保存
              </button>
              <a
                className="text-button"
                href="https://dashboard.composio.dev/"
                target="_blank"
                rel="noreferrer"
              >
                控制台 <ExternalLink size={12} />
              </a>
            </form>
          </details>
        )}

        {!settings && (
          <div className="om-boundary-note">
            <strong>公网体验版说明：</strong>
            外部应用授权依赖 Composio OAuth 凭证，为保护账号隐私与额度隔离，公网版仅展示应用目录；下载 <strong>PiCore 桌面版</strong>（或本机部署）后即可绑定自己的 Composio Key 授权连接 Gmail、GitHub、Notion 等真实账号。
          </div>
        )}

        {guestTip && <div className="om-apps-tip">{guestTip}</div>}

        {connectedEntries.length > 0 && (
          <section className="om-apps-group">
            <h4>已连接</h4>
            <div className="om-apps-connected-list">
              {connectedEntries.map(([slug, app]) => {
                const conn = settings.apps[slug];
                const botCount = bots.filter((b: any) => conn.bots?.includes(b.id)).length;
                return (
                  <div className="om-app-connected-row" key={slug}>
                    <div className="om-app-icon">
                      <img src={`/integrations/${slug}.svg`} alt="" width="24" height="24" />
                    </div>
                    <div className="om-app-info">
                      <strong>{app.name}</strong>
                      <small>{app.description}</small>
                    </div>
                    <div className="om-app-connected-ops">
                      {conn.authorizeUrl && (
                        <a
                          className="om-btn primary"
                          href={conn.authorizeUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          去授权
                        </a>
                      )}
                      {conn.status === 'active' && (
                        <button
                          type="button"
                          className="om-btn"
                          disabled={!!pending}
                          onClick={() => setEditing(slug)}
                        >
                          可用 Bot（{botCount}）
                        </button>
                      )}
                      <button
                        type="button"
                        className="om-btn"
                        disabled={!!pending}
                        onClick={() => request('refresh', slug)}
                      >
                        检查
                      </button>
                      <button
                        type="button"
                        className="om-btn danger-ghost"
                        disabled={!!pending}
                        onClick={() => request('disconnect', slug)}
                      >
                        断开
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        <section className="om-apps-group">
          <h4>{category === '全部' ? '为你推荐' : category}</h4>
          <div className="om-app-grid">
            {availableEntries.map(([slug, app]) => (
              <div className="om-app-row" key={slug}>
                <div className="om-app-icon">
                  <img src={`/integrations/${slug}.svg`} alt="" width="24" height="24" />
                </div>
                <div className="om-app-info">
                  <strong>{app.name}</strong>
                  <small>{app.description}</small>
                </div>
                <button
                  type="button"
                  className="om-btn"
                  disabled={!!pending || (!!settings && !settings.configured)}
                  onClick={() => {
                    if (!settings) {
                      setGuestTip(
                        `「${app.name}」需要在本机或 PiCore 桌面版中配置 Composio API Key 后发起 OAuth 授权连接。`,
                      );
                      return;
                    }
                    void request('connect', slug, {});
                  }}
                >
                  连接
                </button>
              </div>
            ))}
          </div>
          {!availableEntries.length && !connectedEntries.length && (
            <p className="muted">没有找到匹配的应用。</p>
          )}
        </section>

        {editingConnection?.status === 'active' && (
          <AppBotAccess
            key={editing}
            appName={integrations[editing].name}
            bots={bots}
            granted={editingConnection.bots}
            pending={pending === editing}
            onClose={() => setEditing(null)}
            onSave={(botIds) => request('bots', editing, { botIds })}
          />
        )}
      </div>
    </Modal>
  );
}

export function McpConnectModal({ state, act, onClose }) {
  const [url, setUrl] = useState('');
  const [connecting, setConnecting] = useState(false);
  const isGuest = state.workspace?.id !== 'local';
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!url.trim()) return;
    setConnecting(true);
    try {
      const ok = await act(() => post('/settings/mcp', { url: url.trim() }));
      if (ok) setUrl('');
    } finally {
      setConnecting(false);
    }
  };
  return (
    <Modal title="MCP 服务器配置" onClose={onClose} wide>
      <div className="apps-hub-mcp">
        <p className="muted">
          连接支持 Streamable HTTP 的 MCP 服务器。接入后的外部工具默认每次调用均需人工审批确认；你也可以在对话中直接让 Bot 调用 <code>mcp_connect</code> 自动接入。
        </p>
        {isGuest && (
          <div className="om-boundary-note">
            <strong>公网体验版限制：</strong>
            支持接入公网 <code>https://</code> 远程 Streamable HTTP MCP（内置 SSRF 私网地址拦截，单工作区最多 5 个服务）；<strong>本地 stdio MCP（npx / uvx / python 子进程）与本机 localhost MCP</strong> 需在 <strong>PiCore 桌面版</strong>中完整体验。
          </div>
        )}
        <form className="form" onSubmit={submit}>
          <label>
            MCP 服务地址（Streamable HTTP）
            <input
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder={isGuest ? 'https://example.com/mcp' : 'https://example.com/mcp 或 http://localhost:3000/mcp'}
            />
          </label>
          <button
            type="submit"
            className="button primary self-start"
            disabled={!url.trim() || connecting}
          >
            {connecting ? '正在连接…' : '连接并读取工具'}
          </button>
        </form>
        <div className="list">
          {state.mcp.map((t) => (
            <div className="list-row" key={t.name}>
              <Plug size={18} />
              <div>
                <strong>{t.name}</strong>
                <small>{t.description || t.endpoint}</small>
              </div>
            </div>
          ))}
          {!state.mcp.length && (
            <Empty icon={Plug} title="还没有连接外部 MCP 工具">
              内置的记忆、文档、网页应用与云端沙箱工具可以直接使用。
            </Empty>
          )}
        </div>
      </div>
    </Modal>
  );
}

export function Settings({
  state, onClose, act, theme, setTheme, initial = 'model',
  completionSound, onCompletionSoundChange, onCompletionSoundPreview, openArtifact,
}) {
  const [tab, setTab] = useState(initial === 'model' ? 'engines' : initial);
  const [url, setUrl] = useState('');
  const [query, setQuery] = useState('');
  const owner = state.device.role === 'owner';
  return (
    <Modal title="设置" onClose={onClose} wide className="provider-settings-modal">
      <div className="settings-layout">
        <nav>
          <label className="settings-search">
            <Search size={14} />
            <input
              aria-label="搜索设置"
              placeholder="搜索设置"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          {[
            ['engines', Plug, '引擎提供方'],
            ['api', Database, '直连 API'],
            ['appearance', Sun, '外观'],
            ['notifications', Bell, '通知'],
            ['memory', Brain, '记忆'],
            ['mobile', Smartphone, '移动端配对'],
          ]
            .filter(([, , label]) => label.includes(query.trim()))
            .map(([key, Icon, label]) => (
              <button
                className={tab === key ? 'selected' : ''}
                aria-current={tab === key ? 'true' : undefined}
                key={key}
                onClick={() => setTab(key)}
              >
                <Icon size={17} />
                {label}
              </button>
            ))}
        </nav>
        <div className="settings-content">
          {tab === 'mobile' && <MobilePairing state={state} act={act} />}
          {tab === 'engines' && <EngineSettings owner={owner} />}
          {tab === 'api' && (
            <ApiSettings
              owner={owner}
              canManageApi={state.device.role === 'owner' || state.device.role === 'guest'}
            />
          )}
          {tab === 'memory' && (
            <MemorySettings state={state} act={act} owner={owner} openArtifact={openArtifact} />
          )}
          {tab === 'notifications' && (
            <>
              <h3>通知</h3>
              <div className="list-row">
                <div>
                  <strong>任务完成提示音</strong>
                  <p>在此页面交互一次后，Bot 完成任务时会播放提示音，包括切换到其他标签页时。</p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-label="任务完成提示音"
                  aria-checked={completionSound}
                  className={'switch ' + (completionSound ? 'on' : '')}
                  onClick={() => onCompletionSoundChange(!completionSound)}
                >
                  <span />
                </button>
                <button type="button" className="button" onClick={onCompletionSoundPreview}>试听</button>
              </div>
            </>
          )}
          {tab === 'appearance' && (
            <>
              <h3>外观</h3>
              <p className="muted">沿用 OpenMausBot 的 Daylight / Midnight 主题色。</p>
              <div className="theme-options">
                {[
                  ['light', Sun, '浅色'],
                  ['dark', Moon, '深色'],
                ].map(([value, Icon, label]) => (
                  <button
                    key={value}
                    className={`theme-option ${value} ${theme === value ? 'chosen' : ''}`}
                    onClick={() => setTheme(value)}
                  >
                    <div className="theme-preview">
                      <aside />
                      <main>
                        <i />
                        <i />
                        <i />
                      </main>
                    </div>
                    <span>
                      <Icon size={16} />
                      {label}
                      {theme === value && <Check size={16} />}
                    </span>
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      </div>
    </Modal>
  );
}

function MobilePairing({ state, act }) {
  const [pair, setPair] = useState<any>(null);
  const [expired, setExpired] = useState(false);
  const [copied, setCopied] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState('');
  const { canManage, mode } = state.pairing;

  useEffect(() => {
    if (!pair) return;
    const update = () => {
      if (Date.now() >= pair.deadline) setExpired(true);
    };
    const timer = setTimeout(update, Math.max(0, pair.deadline - Date.now()));
    document.addEventListener('visibilitychange', update);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', update);
    };
  }, [pair]);

  async function create() {
    setGenerating(true);
    setError('');
    setCopied(false);
    try {
      const invitation = await post('/pair');
      const remaining = Math.max(0, invitation.expires - invitation.serverTime);
      setPair({ ...invitation, deadline: Date.now() + remaining });
      setExpired(remaining === 0);
    } catch (error) {
      setError(error.message);
    } finally {
      setGenerating(false);
    }
  }

  const canGenerate = canManage && mode !== 'unavailable';
  return (
    <section className="mobile-pairing" aria-labelledby="mobile-pairing-title">
      <h3 id="mobile-pairing-title">移动端配对</h3>
      <p className="muted">扫码加入当前工作区，在手机上继续对话、查看任务进度和下载成果。</p>
      <div className="mobile-pairing-card">
        {pair && !expired ? (
          <div className="pair-result">
            <img src={pair.qr} alt="手机配对二维码" width={200} height={200} />
            <p>用手机浏览器扫描 · {new Date(pair.expires).toLocaleTimeString('zh-CN')} 到期 · 仅可使用一次</p>
            <button type="button" className="button" onClick={async () => {
              try {
                await navigator.clipboard.writeText(pair.url);
                setCopied(true);
                setError('');
              } catch {
                setError('复制失败，可以展开链接后手动复制。');
              }
            }}>
              {copied ? <Check size={15} /> : <Copy size={15} />}
              {copied ? '已复制' : '复制配对链接'}
            </button>
            <details>
              <summary>查看链接</summary>
              <input aria-label="配对链接" readOnly value={pair.url} onFocus={(e) => e.target.select()} />
            </details>
          </div>
        ) : canGenerate ? (
          <div className="mobile-pairing-action">
            {expired && <p className="hint" role="status">二维码已过期，请重新生成。</p>}
            <button type="button" className="button primary" disabled={generating} onClick={create}>
              <QrCode size={17} />
              {generating ? '正在生成…' : expired ? '重新生成二维码' : '生成配对二维码'}
            </button>
            <p className="hint">{mode === 'https'
              ? '手机可以使用 Wi-Fi 或移动网络扫码。'
              : '手机与运行 PiCore 的电脑需能通过同一局域网互访。'}</p>
          </div>
        ) : (
          <p className="hint">{canManage
            ? '服务器尚未配置移动端配对所需的 HTTPS 地址。'
            : '请在发起配对的设备上生成二维码或撤销设备。'}</p>
        )}
        {error && <p className="hint" role="alert">{error}</p>}
      </div>
      <h4 className="section-label">已连接设备</h4>
      {state.devices.map((device) => (
        <div className="list-row" key={device.id}>
          {device.role === 'paired' ? <Smartphone size={20} /> : <Laptop size={20} />}
          <div>
            <strong>{device.name}</strong>
            <p>{device.id === state.device.id ? '当前设备' : `最近在线 ${time(device.last_seen)}`}</p>
          </div>
          {canManage && device.role === 'paired' && (
            <button type="button" className="text-button danger" aria-label={`撤销 ${device.name}`}
              onClick={() => act(() => api(`/devices/${device.id}`, { method: 'DELETE' }))}>
              撤销
            </button>
          )}
        </div>
      ))}
    </section>
  );
}

export function MemoryEditor({ memory, scope, bots, onClose, onSave }) {
  const [form, setForm] = useState(
    memory
      ? { ...memory, botId: memory.bot_id }
      : { scope: scope || 'profile', title: '', content: '', botId: bots[0]?.id },
  );
  return (
    <Modal title={memory ? '编辑记忆' : '添加记忆'} onClose={onClose}>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          onSave(form);
        }}
      >
        <label>
          记忆分区
          <select
            disabled={!!memory}
            value={form.scope}
            onChange={(e) => setForm({ ...form, scope: e.target.value })}
          >
            {Object.entries(scopeName).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
        {form.scope === 'private' && (
          <label>
            所属 Bot
            <select
              disabled={!!memory}
              value={form.botId}
              onChange={(e) => setForm({ ...form, botId: e.target.value })}
            >
              {bots.map((b) => (
                <option value={b.id} key={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <label>
          标题
          <input
            required
            maxLength={100}
            value={form.title}
            onChange={(e) => setForm({ ...form, title: e.target.value })}
          />
        </label>
        <label>
          内容
          <textarea
            required
            rows={7}
            value={form.content}
            onChange={(e) => setForm({ ...form, content: e.target.value })}
          />
        </label>
        <p className="hint">
          {form.scope === 'private'
            ? '只有所属 Bot 可以通过工具和上下文读取；作为工作区主人，你仍可以管理它。'
            : '这一分区的记忆对当前工作区内所有 Bot 可见。'}
        </p>
        <div className="form-actions">
          <button type="button" className="button" onClick={onClose}>
            取消
          </button>
          <button className="button primary">保存记忆</button>
        </div>
      </form>
    </Modal>
  );
}

const MEM0_EMBED_PRESETS = [
  {
    id: 'siliconflow',
    label: '硅基流动',
    url: 'https://api.siliconflow.cn/v1',
    model: 'BAAI/bge-m3',
    dimensions: 1024,
  },
  {
    id: 'openai',
    label: 'OpenAI',
    url: 'https://api.openai.com/v1',
    model: 'text-embedding-3-small',
    dimensions: 1536,
  },
  {
    id: 'zhipu',
    label: '智谱',
    url: 'https://open.bigmodel.cn/api/paas/v4',
    model: 'embedding-3',
    dimensions: 2048,
  },
  {
    id: 'ollama',
    label: 'Ollama 本地',
    url: 'http://127.0.0.1:11434/v1',
    model: 'nomic-embed-text',
    dimensions: 768,
    local: true,
  },
  {
    id: 'custom',
    label: '自定义',
    url: '',
    model: '',
    dimensions: 1024,
  },
];

function MemorySettings({ state, act, owner, openArtifact }) {
  const { mem0 } = state;
  const [pending, setPending] = useState<any>(null);
  const [editingMem0, setEditingMem0] = useState(false);
  const [savedTip, setSavedTip] = useState('');
  const [form, setForm] = useState<any>(() => {
    const cfg = mem0?.config || {};
    const preset = MEM0_EMBED_PRESETS.find((p) => p.id === (cfg.embedPreset || 'siliconflow')) || MEM0_EMBED_PRESETS[0];
    return {
      chatSource: cfg.chatSource || 'reuse',
      chatConnectionId: cfg.chatConnectionId || mem0?.availableConnections?.[0]?.id || '',
      chatModel: cfg.chatModel || '',
      chatUrl: cfg.chatUrl || '',
      chatKey: '',
      embedPreset: cfg.embedPreset || preset.id,
      embedUrl: cfg.embedUrl || preset.url,
      embedModel: cfg.embedModel || preset.model,
      embedDimensions: cfg.embedDimensions || preset.dimensions,
      embedKey: '',
    };
  });

  function openMem0Config() {
    const cfg = mem0?.config || {};
    const preset = MEM0_EMBED_PRESETS.find((p) => p.id === (cfg.embedPreset || 'siliconflow')) || MEM0_EMBED_PRESETS[0];
    setForm({
      chatSource: cfg.chatSource || 'reuse',
      chatConnectionId: cfg.chatConnectionId || mem0?.availableConnections?.[0]?.id || '',
      chatModel: cfg.chatModel || '',
      chatUrl: cfg.chatUrl || '',
      chatKey: '',
      embedPreset: cfg.embedPreset || preset.id,
      embedUrl: cfg.embedUrl || preset.url,
      embedModel: cfg.embedModel || preset.model,
      embedDimensions: cfg.embedDimensions || preset.dimensions,
      embedKey: '',
    });
    setSavedTip('');
    setEditingMem0((v) => !v);
  }

  function applyEmbedPreset(presetId: string) {
    const p = MEM0_EMBED_PRESETS.find((item) => item.id === presetId);
    if (!p) return;
    setForm((prev) => ({
      ...prev,
      embedPreset: p.id,
      embedUrl: p.id === 'custom' ? prev.embedUrl : p.url,
      embedModel: p.id === 'custom' ? prev.embedModel : p.model,
      embedDimensions: p.id === 'custom' ? prev.embedDimensions : p.dimensions,
    }));
  }

  async function update(key, url, body) {
    setPending(key);
    try {
      await act(() => api(url, { method: 'PATCH', body }));
    } finally {
      setPending(null);
    }
  }

  async function saveMem0Config(e) {
    e.preventDefault();
    setPending('mem0-config');
    setSavedTip('');
    try {
      const ok = await act(() =>
        api('/memory-settings', {
          method: 'PATCH',
          body: {
            config: {
              chatSource: form.chatSource,
              chatConnectionId: form.chatConnectionId,
              chatModel: form.chatModel,
              chatUrl: form.chatUrl,
              chatKey: form.chatKey,
              embedPreset: form.embedPreset,
              embedUrl: form.embedUrl,
              embedModel: form.embedModel,
              embedDimensions: Number(form.embedDimensions) || 1024,
              embedKey: form.embedKey,
            },
          },
        }),
      );
      if (ok) {
        setSavedTip('配置已保存');
        setForm((prev) => ({ ...prev, chatKey: '', embedKey: '' }));
        setEditingMem0(false);
      }
    } finally {
      setPending(null);
    }
  }

  const conns = mem0?.availableConnections || [];
  const isLocalEmbed = /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])/i.test(form.embedUrl || '');

  return (
    <>
      <h3>记忆</h3>
      {mem0 && <div className="memory-settings-group">
        <div className="list-row">
          <div>
            <div className="mem0-title-row">
              <strong>Mem0</strong>
              {mem0.configured && (
                <span className={'mem0-status-pill ' + (mem0.enabled ? 'active' : '')}>
                  {mem0.enabled ? '语义召回中' : '已就绪'}
                </span>
              )}
            </div>
            <p>
              {mem0.configured
                ? (mem0.enabled
                    ? `${mem0.embeddingModel || mem0.embedHost}${mem0.dimensions ? ` · ${mem0.dimensions} 维` : ''}`
                    : '模型已配置，开启开关即可启用语义向量记忆')
                : '配置提炼模型与向量模型后即可启用语义向量记忆'}
            </p>
          </div>
          <div className="mem0-header-actions">
            {owner && (
              <button
                type="button"
                className="mem0-config-trigger"
                onClick={openMem0Config}
              >
                {editingMem0 ? '收起' : '配置'}
              </button>
            )}
            <button type="button" role="switch" aria-label="启用 Mem0" aria-checked={mem0.enabled}
              className={'switch ' + (mem0.enabled ? 'on' : '')}
              disabled={!owner || !!pending || (!mem0.configured && !mem0.enabled)}
              onClick={() => update('mem0', '/memory-settings', { enabled: !mem0.enabled })}><span /></button>
          </div>
        </div>
        {!editingMem0 && mem0.configured && <dl className="memory-models">
          <dt>提炼模型</dt><dd>{mem0.chatModel || mem0.chatHost} <small>{mem0.chatModel && mem0.chatHost}</small></dd>
          <dt>向量模型</dt><dd>{mem0.embeddingModel || mem0.embedHost} {mem0.dimensions && <small>· {mem0.dimensions} 维</small>}</dd>
        </dl>}
        {editingMem0 && (
          <form className="mem0-config-panel" onSubmit={saveMem0Config}>
            <div className="mem0-section">
              <div className="mem0-section-head">
                <span className="mem0-section-title">提炼模型（Chat）</span>
                <div className="mem0-segmented" role="tablist">
                  <button
                    type="button"
                    className={form.chatSource === 'reuse' ? 'active' : ''}
                    onClick={() => setForm((p) => ({ ...p, chatSource: 'reuse' }))}
                  >
                    复用直连 API
                  </button>
                  <button
                    type="button"
                    className={form.chatSource === 'custom' ? 'active' : ''}
                    onClick={() => setForm((p) => ({ ...p, chatSource: 'custom' }))}
                  >
                    自定义
                  </button>
                </div>
              </div>
              {form.chatSource === 'reuse' ? (
                conns.length > 0 ? (
                  <label className="mem0-field">
                    <span>选择已配置的直连 API</span>
                    <select
                      value={form.chatConnectionId}
                      onChange={(e) => setForm((p) => ({ ...p, chatConnectionId: e.target.value }))}
                    >
                      {conns.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name} · {c.model}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : (
                  <p className="mem0-hint">
                    当前尚未配置直连 API。你可以先前往左侧「直连 API」添加密钥，或切换为「自定义」填写。
                  </p>
                )
              ) : (
                <div className="mem0-grid">
                  <label className="mem0-field">
                    <span>Base URL</span>
                    <input
                      type="url"
                      placeholder="https://api.deepseek.com/v1"
                      value={form.chatUrl}
                      onChange={(e) => setForm((p) => ({ ...p, chatUrl: e.target.value }))}
                    />
                  </label>
                  <label className="mem0-field">
                    <span>模型名称</span>
                    <input
                      type="text"
                      placeholder="deepseek-chat"
                      value={form.chatModel}
                      onChange={(e) => setForm((p) => ({ ...p, chatModel: e.target.value }))}
                    />
                  </label>
                  <label className="mem0-field mem0-field-full">
                    <span>API Key</span>
                    <input
                      type="password"
                      placeholder={mem0.config?.hasChatKey ? '已保存密钥（留空保持不变）' : 'sk-...'}
                      value={form.chatKey}
                      onChange={(e) => setForm((p) => ({ ...p, chatKey: e.target.value }))}
                    />
                  </label>
                </div>
              )}
            </div>

            <div className="mem0-section">
              <div className="mem0-section-head">
                <span className="mem0-section-title">向量模型（Embedding）</span>
              </div>
              <div className="mem0-preset-pills">
                {MEM0_EMBED_PRESETS.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    className={'mem0-pill ' + (form.embedPreset === p.id ? 'active' : '')}
                    onClick={() => applyEmbedPreset(p.id)}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
              <div className="mem0-grid">
                <label className="mem0-field">
                  <span>Base URL</span>
                  <input
                    type="url"
                    placeholder="https://api.siliconflow.cn/v1"
                    value={form.embedUrl}
                    onChange={(e) => setForm((p) => ({ ...p, embedUrl: e.target.value }))}
                  />
                </label>
                <label className="mem0-field">
                  <span>向量维度</span>
                  <input
                    type="number"
                    min={32}
                    max={16384}
                    placeholder="1024"
                    value={form.embedDimensions}
                    onChange={(e) => setForm((p) => ({ ...p, embedDimensions: e.target.value }))}
                  />
                </label>
                <label className="mem0-field">
                  <span>Embedding 模型</span>
                  <input
                    type="text"
                    placeholder="BAAI/bge-m3"
                    value={form.embedModel}
                    onChange={(e) => setForm((p) => ({ ...p, embedModel: e.target.value }))}
                  />
                </label>
                <label className="mem0-field">
                  <span>API Key{isLocalEmbed ? '（本地可留空）' : ''}</span>
                  <input
                    type="password"
                    placeholder={
                      isLocalEmbed
                        ? '本地 Ollama 无需填写'
                        : mem0.config?.hasEmbedKey
                          ? '已保存密钥（留空保持不变）'
                          : 'sk-...'
                    }
                    value={form.embedKey}
                    onChange={(e) => setForm((p) => ({ ...p, embedKey: e.target.value }))}
                  />
                </label>
              </div>
            </div>

            <div className="mem0-config-footer">
              <span className="mem0-saved-tip">{savedTip}</span>
              <div className="mem0-footer-btns">
                <button type="button" className="button ghost" onClick={() => setEditingMem0(false)}>
                  取消
                </button>
                <button type="submit" className="button primary" disabled={pending === 'mem0-config'}>
                  {pending === 'mem0-config' ? '保存中…' : '保存配置'}
                </button>
              </div>
            </div>
          </form>
        )}
        <details className="memory-bot-controls">
          <summary>空闲时提炼私聊记忆 · {state.bots.filter((bot) => bot.memoryCapture).length} 个 Bot 已开启</summary>
          <p className="muted">{mem0.configured && mem0.enabled
            ? `脱敏后的内容会交给 ${mem0.chatHost} 提炼，并由 ${mem0.embedHost} 生成向量。`
            : '开启的 Bot 会使用原直连模型提炼私聊记忆。'}</p>
          {state.bots.map((bot) => <div className="list-row" key={bot.id}>
            <Avatar bot={bot} size={24} />
            <strong>{bot.name}</strong>
            <button type="button" role="switch" aria-label={`${bot.name} 空闲时提炼私聊记忆`}
              aria-checked={bot.memoryCapture} className={'switch ' + (bot.memoryCapture ? 'on' : '')}
              disabled={!owner || !!pending}
              onClick={() => update(bot.id, `/bots/${bot.id}`, { memoryCapture: !bot.memoryCapture })}><span /></button>
          </div>)}
        </details>
      </div>}
      <Library state={state} act={act} openArtifact={openArtifact} inSettings />
    </>
  );
}

export function Library({ state, act, openArtifact, inSettings = false }) {
  const [tab, setTab] = useState('all'),
    [query, setQuery] = useState(''),
    [editing, setEditing] = useState<any>(null);
  const items = (
    tab === 'artifacts'
      ? state.artifacts
      : state.memories.filter((m) => tab === 'all' || m.scope === tab)
  ).filter((m) => `${m.title} ${m.content}`.toLowerCase().includes(query.toLowerCase()));
  return (
    <div className={inSettings ? 'settings-memory-library' : 'page'}>
      <div className="page-heading">
        <div>
          {inSettings ? <h3>SQLite 本地记忆与资料</h3> : <>
            <h1>资料库</h1>
            <p>让每次对话，都从已有的积累开始。</p>
          </>}
        </div>
        <button className="button" onClick={() => setEditing({ new: true })}>
          <Plus size={16} />
          添加记忆
        </button>
      </div>
      <div className="tabs">
        {[['all', '全部记忆'], ...Object.entries(scopeName), ['artifacts', inSettings ? '资料' : '成果']].map(
          ([key, label]) => (
            <button className={tab === key ? 'active' : ''} key={key} onClick={() => setTab(key)}>
              {label}
            </button>
          ),
        )}
      </div>
      <div className="search-field">
        <Search size={16} />
        <input
          aria-label="搜索资料"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="搜索标题或内容"
        />
      </div>
      {items.length ? (
        <div className="library-list">
          {items.map((m) => (
            <article key={m.id} className="library-item">
              <div className="library-icon">
                {tab === 'artifacts' ? <FileText size={21} /> : <Brain size={21} />}
              </div>
              <div className="library-body">
                <div className="item-topline">
                  <button onClick={() => (tab === 'artifacts' ? openArtifact(m) : setEditing(m))}>
                    {m.title}
                  </button>
                  <span>
                    {tab === 'artifacts'
                      ? m.mime === 'text/html'
                        ? '网页应用'
                        : 'Markdown'
                      : scopeName[m.scope]}
                  </span>
                </div>
                <p>{m.content?.slice(0, 180)}</p>
                <small>
                  {m.scope === 'private'
                    ? state.bots.find((b) => b.id === m.bot_id)?.name + ' · '
                    : ''}
                  {new Date(m.updated || m.created).toLocaleDateString('zh-CN')}
                </small>
              </div>
              {tab === 'artifacts' ? (
                <a
                  className="icon-button"
                  aria-label={`下载 ${m.title}`}
                  href={`/api/artifacts/${m.id}/download`}
                >
                  <Download size={17} />
                </a>
              ) : (
                <>
                  <IconButton label={`编辑 ${m.title}`} onClick={() => setEditing(m)}>
                    <Pencil size={16} />
                  </IconButton>
                  <IconButton
                    label={`删除 ${m.title}`}
                    onClick={() => act(() => api(`/memories/${m.id}`, { method: 'DELETE' }))}
                  >
                    <Trash2 size={16} />
                  </IconButton>
                </>
              )}
            </article>
          ))}
        </div>
      ) : (
        <Empty
          icon={tab === 'artifacts' ? FileText : Brain}
          title={
            query ? '没有匹配的内容' : tab === 'artifacts' ? '成果会出现在这里' : '从一条记忆开始'
          }
        >
          {tab === 'artifacts'
            ? '让 Bot 写一份文档，确认保存后就能在这里找到。'
            : '告诉 Pi「记住我习惯用中文，回答尽量简洁」，或手动添加一条。'}
        </Empty>
      )}
      {editing && (
        <MemoryEditor
          memory={editing.new ? null : editing}
          scope={['all', 'artifacts'].includes(tab) ? 'profile' : tab}
          bots={state.bots}
          onClose={() => setEditing(null)}
          onSave={async (form) => {
            const ok = await act(() =>
              editing.new
                ? post('/memories', form)
                : api(`/memories/${editing.id}`, { method: 'PATCH', body: form }),
            );
            if (ok) setEditing(null);
          }}
        />
      )}
    </div>
  );
}

export function InboxPage({ state, act, onThread }) {
  const [filter, setFilter] = useState('unread');
  const items = state.inbox.filter((i) => filter === 'all' || !i.read);
  return (
    <div className="page">
      <div className="page-heading">
        <div>
          <h1>收件箱</h1>
          <p>团队的回报，以及值得你看一眼的事。</p>
        </div>
        <Inbox size={24} strokeWidth={1.4} />
      </div>
      <div className="tabs">
        {[
          ['unread', '未读'],
          ['all', '全部'],
        ].map(([k, v]) => (
          <button key={k} className={filter === k ? 'active' : ''} onClick={() => setFilter(k)}>
            {v}
          </button>
        ))}
      </div>
      {items.length ? (
        items.map((item) => (
          <article className="inbox-item" key={item.id}>
            <Avatar bot={state.bots.find((b) => b.id === item.bot_id)} />
            <div>
              <div className="item-topline">
                <strong>{item.title}</strong>
                <small>{time(item.created)}</small>
              </div>
              <Markdown>{item.content.slice(0, 1200)}</Markdown>
              <div className="inline-actions">
                {!item.read && (
                  <button
                    className="text-button"
                    onClick={() =>
                      act(() => api(`/inbox/${item.id}`, { method: 'PATCH', body: {} }))
                    }
                  >
                    <Check size={14} />
                    标为已读
                  </button>
                )}
                {item.turn_id && (
                  <button
                    className="text-button"
                    onClick={() => {
                      const t = state.turns.find((t) => t.id === item.turn_id);
                      if (t) onThread(t.thread_id);
                    }}
                  >
                    打开对话
                    <ArrowUpRight size={14} />
                  </button>
                )}
              </div>
            </div>
          </article>
        ))
      ) : (
        <Empty icon={Inbox} title="暂时没有新的消息">
          分派任务完成后，Bot 会把回报送到这里。
        </Empty>
      )}
    </div>
  );
}
