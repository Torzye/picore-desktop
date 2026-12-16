import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ExternalLink,
  Plug,
  Plus,
  RefreshCw,
  Search,
  Terminal,
} from 'lucide-react';
import { api, post } from './api';
import { cliProviders, isCliEngine } from '../shared/cli-providers.ts';
import { apiPresets } from '../shared/api-providers.ts';
import { IconButton, engineName } from './ui';

const effortNames = {
  default: '由引擎决定',
  off: '关闭',
  none: '关闭',
  minimal: '极低',
  low: '低',
  medium: '中',
  high: '高',
  xhigh: '很高',
  max: '最高',
};
const apiEfforts = ['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'];
const apiTypes = [
  ['openai-completions', 'OpenAI 兼容 · Chat Completions'],
  ['openai-responses', 'OpenAI · Responses'],
  ['anthropic-messages', 'Anthropic · Messages'],
];
const updateSelection = (id, body) => api('/threads/' + id + '/model', { method: 'PUT', body });

export function ProviderMark({ engine, connection, size = 17 }) {
  if (engine === 'demo' || engine === 'unconfigured')
    return (
      <span aria-hidden="true" className="provider-mark" style={{ width: size, height: size }}>
        π
      </span>
    );
  let host = '';
  try {
    host = new URL(connection?.baseUrl).hostname.toLowerCase();
  } catch {}
  const brand = isCliEngine(engine)
    ? cliProviders[engine].brand
    : /(^|\.)openai\.com$/.test(host)
      ? 'openai'
      : connection?.api === 'anthropic-messages' && /(^|\.)anthropic\.com$/.test(host)
        ? 'claude'
        : /(^|\.)deepseek\.com$/.test(host)
          ? 'deepseek'
          : /(^|\.)openrouter\.ai$/.test(host)
            ? 'openrouter'
            : /(^|\.)googleapis\.com$/.test(host)
              ? 'googlegemini'
              : /(^|\.)x\.ai$/.test(host)
                ? 'x'
                : /(^|\.)mistral\.ai$/.test(host)
                  ? 'mistralai'
                  : null;
  if (!brand && isCliEngine(engine)) {
    if (engine === 'pi-agent')
      return (
        <span className="provider-mark" aria-hidden="true">
          π
        </span>
      );
    return <Terminal size={size} aria-hidden="true" />;
  }
  if (!brand) return <Plug size={size} aria-hidden="true" />;
  return (
    <span
      className={
        'provider-mark ' + (['openai', 'x', 'openrouter'].includes(brand) ? 'monochrome' : '')
      }
      style={{ width: size, height: size }}
    >
      <img src={'/providers/' + brand + '.svg'} alt="" />
    </span>
  );
}

export function ModelPicker({ bot, thread, state, act, onSettings }) {
  const [open, setOpen] = useState(false),
    [options, setOptions] = useState<any>(null),
    [error, setError] = useState(''),
    [checking, setChecking] = useState(false);
  const [choice, setChoice] = useState<any>(null),
    [scope, setScope] = useState('thread'),
    [query, setQuery] = useState(''),
    [showAll, setShowAll] = useState(false),
    [saving, setSaving] = useState(false);
  const ref = useRef();
  const selection = options?.selections[thread?.id] || {
    active: { engine: bot.engine },
    default: { engine: bot.engine },
  };
  const current = selection.active;
  const connections = options?.api || [];
  const visibleConnections = connections.filter(
    (c) => c.configured || (current.engine === 'pi' && current.provider === c.id),
  );
  const cli = options?.cli;
  const showCodex = Boolean(
    cli && ((cli.enabled && cli.installed) || current.engine === 'codex'),
  );
  const external = options?.externalCli || [];
  const visibleExternal = external.filter(
    (source) => (source.runnable && source.enabled) || current.engine === source.id,
  );
  const hasAnySource = showCodex || visibleExternal.length > 0 || visibleConnections.length > 0;
  const selectedCli =
    choice?.engine === 'codex' ? cli : external.find((p) => p.id === choice?.engine);
  const cliChoice = isCliEngine(choice?.engine);
  const activeProvider =
    connections.find((c) => c.id === current.provider) || connections.find((c) => c.configured);
  const activeCli =
    current.engine === 'codex' ? cli : external.find((source) => source.id === current.engine);
  const label =
    (current.model &&
      (activeCli?.models?.find((model) => model.id === current.model)?.name || current.model)) ||
    (current.engine === 'pi'
      ? activeProvider?.model
      : isCliEngine(current.engine)
        ? cliProviders[current.engine].short + ' 默认模型'
        : '选择模型') ||
    engineName[current.engine];
  const latestSource = useRef(0);
  const load = async () => {
    const seq = ++latestSource.current;
    const data = await api('/model-options');
    if (seq === latestSource.current) setOptions(data);
    return data;
  };
  async function check(latest, engine = 'codex', model = '') {
    setChecking(true);
    setError('');
    try {
      if (engine === 'codex') await post('/settings/cli/check', { latest });
      else await post('/settings/external-cli/check', { id: engine, verify: true, latest, model });
      await load();
    } catch (e) {
      setError(e.message);
    } finally {
      setChecking(false);
    }
  }
  useEffect(() => {
    load().catch((e) => setError(e.message));
  }, [thread?.id, state.latestSeq]);
  useEffect(() => {
    setOpen(false);
  }, [thread?.id]);
  useEffect(() => {
    if (!open) return;
    const close = (e) => {
      if (e.key === 'Escape' || (e.type === 'pointerdown' && !ref.current?.contains(e.target)))
        setOpen(false);
    };
    document.addEventListener('keydown', close);
    document.addEventListener('pointerdown', close);
    return () => {
      document.removeEventListener('keydown', close);
      document.removeEventListener('pointerdown', close);
    };
  }, [open]);
  function toggle() {
    if (open) return setOpen(false);
    setScope('thread');
    setQuery('');
    setShowAll(false);
    setChoice({
      ...current,
      engine: current.engine === 'demo' ? 'unconfigured' : current.engine,
      provider: current.provider || activeProvider?.id || '',
      model: current.model || '',
      effort: current.effort || 'default',
    });
    setOpen(true);
    if (current.engine === 'codex' && cli && !cli.signedIn && !cli.error && !checking)
      void check(false);
    if (
      current.engine === 'dsh' &&
      !external.find((source) => source.id === 'dsh')?.models.length &&
      state.device.role === 'owner'
    )
      void check(false, 'dsh');
  }
  function chooseSource(engine, provider = '') {
    if (!choice) return;
    setQuery('');
    setShowAll(false);
    setChoice({
      engine,
      provider,
      model: engine === 'pi' ? connections.find((c) => c.id === provider)?.model || '' : '',
      effort: 'default',
    });
    if (engine === 'codex' && cli && !cli.signedIn && !cli.error && !checking) void check(false);
    if (
      engine === 'dsh' &&
      !external.find((source) => source.id === 'dsh')?.models.length &&
      state.device.role === 'owner'
    )
      void check(false, 'dsh');
  }
  async function apply(inherit = false) {
    if (!thread || saving) return;
    setSaving(true);
    if (
      await act(() =>
        updateSelection(thread.id, inherit ? { scope: 'inherit' } : { ...choice, scope }),
      )
    ) {
      await load().catch(() => {});
      setOpen(false);
    }
    setSaving(false);
  }
  const provider = connections.find((c) => c.id === choice?.provider);
  const list = cliChoice
    ? [{ id: '', name: '使用 CLI 默认模型' }, ...(selectedCli?.models || [])]
    : choice?.engine === 'pi' && provider
      ? [...new Set([provider.model, ...provider.models])].map((id) => ({ id, name: id }))
      : [];
  const matches = list.filter((m) =>
    [m.id, m.name].some((x) => x.toLowerCase().includes(query.trim().toLowerCase())),
  );
  const levels =
    choice?.engine === 'pi' && provider?.reasoning
      ? apiEfforts
      : cliChoice
        ? list.find((m) => (choice.model ? m.id === choice.model : m.isDefault))?.efforts || []
        : [];
  const allowed =
    (choice?.engine === 'codex' &&
      cli?.enabled &&
      cli?.installed &&
      (!cli.error || cli.catalogCached)) ||
    (cliChoice && choice.engine !== 'codex' && selectedCli?.usable) ||
    (choice?.engine === 'pi' && provider?.configured);
  return (
    <div className="engine-select model-picker" ref={ref}>
      <button
        className="engine-pill"
        disabled={!thread}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={toggle}
      >
        <span className="engine-symbol">
          <ProviderMark engine={current.engine} connection={activeProvider} size={14} />
        </span>
        <span>{label}</span>
        <ChevronDown size={12} />
      </button>
      {open && choice && (
        <div className="model-popover" role="dialog" aria-label="模型和引擎">
          <button
            className="use-bot-model"
            onClick={() => (selection.override ? apply(true) : setOpen(false))}
          >
            <span>使用 {bot.name} 的默认模型</span>
            <small>{selection.default.model || engineName[selection.default.engine]}</small>
            {!selection.override && <Check size={15} />}
          </button>
          <div className="model-popover-body">
            <nav aria-label="模型来源" className="engine-rail">
              <small>外部 CLI</small>
              {showCodex && (
                <button
                  aria-label="Codex CLI"
                  className={choice.engine === 'codex' ? 'active' : ''}
                  onClick={() => chooseSource('codex')}
                  title="Codex CLI"
                >
                  <ProviderMark engine="codex" size={19} />
                  <span>Codex</span>
                </button>
              )}
              {visibleExternal.map((source) => {
                  const meta = cliProviders[source.id];
                  return (
                    <button
                      key={source.id}
                      aria-label={meta.name}
                      className={choice.engine === source.id ? 'active' : ''}
                      onClick={() => chooseSource(source.id)}
                      title={meta.name}
                    >
                      <ProviderMark engine={source.id} size={19} />
                      <span>{meta.short}</span>
                    </button>
                  );
                })}
              {(state.device.role === 'owner' || state.device.role === 'guest') && (
                <button
                  aria-label="添加外部 CLI"
                  title="添加外部 CLI"
                  className="rail-add"
                  onClick={() => {
                    setOpen(false);
                    onSettings('engines');
                  }}
                >
                  <Plus size={17} />
                </button>
              )}
              <hr />
              <small>直连 API</small>
              {visibleConnections.map((c) => (
                <button
                  key={c.id}
                  aria-label={c.name}
                  className={choice.engine === 'pi' && choice.provider === c.id ? 'active' : ''}
                  onClick={() => chooseSource('pi', c.id)}
                  title={c.name}
                >
                  <ProviderMark engine="pi" connection={c} size={17} />
                  <span>{c.name}</span>
                </button>
              ))}
              {(state.device.role === 'owner' || state.device.role === 'guest') && (
                <button
                  aria-label="配置直连 API"
                  title="配置直连 API"
                  className="rail-add"
                  onClick={() => {
                    setOpen(false);
                    onSettings('api');
                  }}
                >
                  <Plus size={17} />
                </button>
              )}
            </nav>
            <div className="model-content">
              <div className="model-scope">
                <div className="segmented">
                  <button
                    className={scope === 'thread' ? 'active' : ''}
                    onClick={() => setScope('thread')}
                  >
                    仅此对话
                  </button>
                  <button
                    className={scope === 'bot' ? 'active' : ''}
                    onClick={() => setScope('bot')}
                  >
                    对话 + Bot 默认
                  </button>
                </div>
                <p>
                  {scope === 'thread'
                    ? '此对话保留自己的选择。'
                    : '同时更新此对话和 Bot 默认，已有独立选择的对话保留原设置。'}
                </p>
              </div>
              <header>
                <strong>
                  {cliChoice
                    ? cliProviders[choice.engine].name
                    : choice.engine === 'pi'
                      ? provider?.name
                      : '选择模型来源'}
                </strong>
                {cliChoice && (
                  <div className="cli-version">
                    <IconButton
                      label="检查 CLI 最新版本"
                      onClick={() => check(true, choice.engine)}
                      disabled={checking || state.device.role !== 'owner'}
                    >
                      <RefreshCw size={15} className={checking ? 'spin' : ''} />
                    </IconButton>
                    <span>{selectedCli?.version || '未检测'}</span>
                  </div>
                )}
                {choice.engine === 'pi' && (
                  <small className="version-chip">Pi Durable {options?.durableVersion}</small>
                )}
              </header>
              {cliChoice &&
                choice.engine !== 'codex' &&
                (selectedCli?.latest || selectedCli?.versionError) && (
                  <p className="model-notice">
                    {selectedCli.versionError || 'npm 最新发布版 ' + selectedCli.latest}
                  </p>
                )}
              {choice.engine === 'dsh' &&
                allowed &&
                !checking &&
                selectedCli?.models?.length === 1 && (
                  <p className="model-notice">当前 DSH 配置只报告了一个模型。</p>
                )}
              {choice.engine === 'dsh' && !checking && selectedCli?.catalogError && (
                <p className="model-notice">{selectedCli.catalogError}</p>
              )}
              {choice.engine === 'codex' &&
                (cli?.updateAvailable || cli?.latest || cli?.versionError) && (
                  <p className="model-notice">
                    {cli.versionError ||
                      '最新稳定版 ' + cli.latest + (cli.updateAvailable ? ' · 有更新' : '')}
                    {cli.updateAvailable && (
                      <button
                        className="text-button"
                        onClick={() => {
                          setOpen(false);
                          onSettings('engines');
                        }}
                      >
                        管理更新
                      </button>
                    )}
                  </p>
                )}
              {cliChoice && choice.engine !== 'codex' && !allowed && (
                <p className="model-notice">
                  {selectedCli?.error || '请先连接本机 CLI。'}{' '}
                  <button
                    className="text-button"
                    onClick={() => {
                      setOpen(false);
                      onSettings('engines');
                    }}
                  >
                    打开引擎设置
                  </button>
                </p>
              )}
              {choice.engine === 'codex' && (!allowed || cli?.signedIn === false) && (
                <p className="model-notice">
                  {cli?.error ||
                    (checking
                      ? '正在检测本机 CLI…'
                      : cli?.installed
                        ? '请连接本机 CLI，并确认已登录。'
                        : '请先安装并连接 Codex CLI。')}{' '}
                  <button
                    className="text-button"
                    onClick={() => {
                      setOpen(false);
                      onSettings('engines');
                    }}
                  >
                    打开引擎设置
                  </button>
                </p>
              )}
              {choice.engine === 'pi' && !allowed && (
                <p className="model-notice">
                  未配置连接密钥。{' '}
                  <button
                    className="text-button"
                    onClick={() => {
                      setOpen(false);
                      onSettings('api');
                    }}
                  >
                    打开 API 设置
                  </button>
                </p>
              )}
              {choice.engine === 'unconfigured' ? (
                <p className="model-notice">
                  {hasAnySource
                    ? '从左侧选择外部 CLI 或直连 API。'
                    : '暂未连接任何模型来源，请点击左侧「+」添加外部 CLI 或配置直连 API。'}
                </p>
              ) : (
                <>
                  <label className="model-search">
                    <Search size={15} />
                    <input
                      aria-label="搜索模型"
                      placeholder="搜索模型"
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                    />
                  </label>
                  <div className="model-results">
                    {(showAll || query ? matches : matches.slice(0, 5)).map((m) => (
                      <button
                        key={m.id}
                        disabled={choice.engine === 'dsh' && checking}
                        aria-pressed={choice.model === m.id}
                        onClick={() => {
                          setChoice({ ...choice, model: m.id, effort: 'default' });
                          if (
                            choice.engine === 'dsh' &&
                            m.id &&
                            !m.effortsKnown &&
                            state.device.role === 'owner'
                          )
                            void check(false, 'dsh', m.id);
                        }}
                      >
                        <span>{m.name}</span>
                        {(m.provider || m.isDefault) && (
                          <small>
                            {[m.provider, m.isDefault && '默认'].filter(Boolean).join(' · ')}
                          </small>
                        )}
                        {choice.model === m.id && <Check size={14} />}
                      </button>
                    ))}
                    {!matches.length && <p className="model-notice">没有匹配的模型</p>}
                  </div>
                  {!query && matches.length > 5 && (
                    <button className="more-models" onClick={() => setShowAll(!showAll)}>
                      {showAll ? '收起模型' : '显示全部 ' + matches.length + ' 个模型'}
                      <ChevronDown size={13} />
                    </button>
                  )}
                </>
              )}
              <div className="model-footer">
                {(cliChoice || levels.length > 0) && (
                  <>
                    <label htmlFor="model-effort">推理强度</label>
                    <select
                      id="model-effort"
                      disabled={checking || !levels.length}
                      value={levels.includes(choice.effort) ? choice.effort : 'default'}
                      onChange={(e) => setChoice({ ...choice, effort: e.target.value })}
                    >
                      <option value="default">
                        {choice.engine === 'pi' ? '使用 API 默认设置' : '由引擎决定'}
                      </option>
                      {levels.map((e) => (
                        <option key={e} value={e}>
                          {effortNames[e] || e}
                        </option>
                      ))}
                    </select>
                  </>
                )}
                <button
                  className="button primary"
                  disabled={!allowed || saving || (choice.engine === 'dsh' && checking)}
                  onClick={() => apply()}
                >
                  {saving ? '保存中…' : '应用'}
                </button>
              </div>
              {error && <p className="model-notice danger">{error}</p>}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export function EngineSettings({ owner }) {
  const [status, setStatus] = useState<any>(null),
    [expanded, setExpanded] = useState(false),
    [busy, setBusy] = useState(''),
    [error, setError] = useState('');
  const [providers, setProviders] = useState<any[]>([]);
  const [externalBusy, setExternalBusy] = useState('');
  const [externalOpen, setExternalOpen] = useState('');
  async function refreshExternal(check = false) {
    const list =
      check && owner
        ? await post('/settings/external-cli/check')
        : (await api('/model-options')).externalCli;
    setProviders(list);
  }
  async function manageExternal(id, action) {
    setExternalBusy(id);
    setError('');
    try {
      const next =
        action === 'check'
          ? await post('/settings/external-cli/check', { id, verify: true })
          : await post('/settings/external-cli/' + id + '/' + action);
      setProviders((prev) => prev.map((provider) => (provider.id === id ? next : provider)));
    } catch (e) {
      setError(e.message);
      await refreshExternal().catch(() => {});
    } finally {
      setExternalBusy('');
    }
  }
  const run = async (action, latest = true) => {
    setBusy(action);
    setError('');
    try {
      setStatus(await post('/settings/cli/' + action, { latest }));
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy('');
    }
  };
  useEffect(() => {
    if (!owner) return;
    run('check', false);
    refreshExternal().catch((e) => setError(e.message));
  }, [owner]);
  const reconnecting = !externalBusy && providers.some((provider) => provider.connecting);
  const launchBlocked = status?.launchBlocked;
  useEffect(() => {
    if (!reconnecting) return;
    const timer = setInterval(() => refreshExternal().catch(() => {}), 2500);
    return () => clearInterval(timer);
  }, [reconnecting]);
  if (!owner) {
    return (
      <div className="provider-pane">
        <div className="provider-heading">
          <div>
            <h3>引擎提供方（本地 CLI）</h3>
            <p>支持 Codex CLI、Claude Code、DeepSeek Harness 等本机进程接入</p>
          </div>
        </div>
        <div className="provider-card" style={{ padding: '14px 16px', lineHeight: 1.65 }}>
          <strong>公网访客模式安全说明</strong>
          <p style={{ marginTop: 6, color: 'var(--muted, #57606a)' }}>
            受浏览器安全沙箱限制，远端网页无法直接拉起您自己电脑上的本地 CLI 进程；同时为防止越权访问宿主机，公网演示实例已关闭宿主 CLI 引擎。
          </p>
          <p style={{ marginTop: 8, color: 'var(--muted, #57606a)' }}>
            您可以直接前往左侧 <strong>「直连 API」</strong>：已为您默认内置 <strong>DeepSeek 体验模型</strong>，也支持填入您自己的 API Key（仅暂存于会话内存，不落盘、不可被宿主读取，销毁即清除）。如需体验本机 CLI 引擎，请在本地部署运行 PiCore。
          </p>
        </div>
      </div>
    );
  }
  return (
    <div className="provider-pane">
      <div className="provider-heading">
        <div>
          <h3>引擎提供方</h3>
          <p>适用于这台电脑</p>
        </div>
        <button
          className="text-button"
          disabled={!!busy || !!externalBusy}
          onClick={() => {
            run('check');
            refreshExternal(true).catch((e) => setError(e.message));
          }}
        >
          <RefreshCw size={14} />
          重新检查
        </button>
      </div>
      <div className="provider-card external-provider-list">
        <div className="external-provider">
          <div className="provider-row">
            <span className="provider-icon">
              <ProviderMark engine="codex" size={19} />
            </span>
            <div>
              <strong>Codex CLI</strong>
              <p>
                <i className={status?.enabled && status?.signedIn ? 'ready' : ''} />
                {status?.error ||
                  (!status
                    ? '正在检测…'
                    : status.enabled
                      ? status.signedIn
                        ? '已连接 · 使用当前 CLI 账号'
                        : '已接入 · 等待 CLI 登录'
                      : '已安装 · 未连接 PiCore')}
                {status?.version && ' · ' + status.version}
              </p>
            </div>
            {owner &&
              !launchBlocked &&
              (!status?.enabled || status?.error || status?.updateAvailable) && (
                <button
                  className="button small"
                  disabled={!!busy || !status}
                  onClick={() => {
                    setExpanded(true);
                    run(status.installed && !status.updateAvailable ? 'connect' : 'install');
                  }}
                >
                  {busy
                    ? '正在处理…'
                    : status?.updateAvailable
                      ? '更新并连接'
                      : status?.installed
                        ? '连接'
                        : '安装并连接'}
                </button>
              )}
            <button
              className="button small"
              aria-expanded={expanded}
              aria-label="设置 Codex CLI"
              onClick={() => setExpanded(!expanded)}
            >
              {expanded ? '关闭' : status?.enabled ? '管理' : '设置'}
            </button>
          </div>
          {expanded && (
            <div className="provider-expanded">
              {launchBlocked ? (
                <div className="cli-login-help" role="status">
                  <p>
                    请结束当前 PiCore 后端，再在 Windows PowerShell 中进入 picore-web 目录并运行{' '}
                    <code>npm.cmd start</code>。
                  </p>
                  <p>后端启动后，回到此处点击「检查 CLI 协议」。</p>
                </div>
              ) : (
                <>
                  <p>
                    安装与协议验证在宿主电脑进行。
                    {status?.authMode === 'picore'
                      ? '此连接使用 PiCore 的独立 Codex 登录。'
                      : '接入后使用当前 CLI 登录和额度。'}
                  </p>
                  {!owner && <p>请在宿主电脑上打开 localhost 来安装或连接。</p>}
                  {status?.updateAvailable && <p>可更新至 {status.latest}。</p>}
                  {status?.latest && !status.updateAvailable && <p>最新稳定版 {status.latest}。</p>}
                  {status?.versionError && <p className="danger">{status.versionError}</p>}
                  {status?.installed && !status.signedIn && (
                    <div className="cli-login-help">
                      {status.authMode === 'picore' && status.loginHome && (
                        <p>
                          在 PowerShell 中设置{' '}
                          <code>
                            {"$env:CODEX_HOME = '" + status.loginHome.replaceAll("'", "''") + "'"}
                          </code>
                          。
                        </p>
                      )}
                      在宿主终端执行{' '}
                      <code>
                        {status.loginBinary
                          ? "& '" + status.loginBinary.replaceAll("'", "''") + "' login"
                          : 'codex login'}
                      </code>
                      ，完成后点「重新检查」。
                    </div>
                  )}
                </>
              )}
              <div className="external-provider-actions">
                <button
                  className="button small"
                  disabled={!owner || !!busy}
                  onClick={() => run('check', false)}
                >
                  检查 CLI 协议
                </button>
                <a
                  className="text-link"
                  href="https://developers.openai.com/codex/cli"
                  target="_blank"
                  rel="noreferrer"
                >
                  官方指南 <ExternalLink size={13} />
                </a>
              </div>
            </div>
          )}
        </div>
        {providers.map((provider) => {
          const meta = cliProviders[provider.id];
          const open = externalOpen === provider.id;
          const pending = externalBusy === provider.id || provider.connecting;
          const connectText = provider.installed ? '连接' : '安装并连接';
          const status = pending
            ? '正在安装和连接'
            : provider.usable
              ? '已连接'
              : provider.enabled && !provider.error
                ? 'ACP 已连接'
                : provider.installed === false
                  ? '未安装'
                  : provider.installed
                    ? '已安装 · 待连接'
                    : '待连接';
          return (
            <div key={provider.id} className="external-provider">
              <div className="provider-row">
                <span className="provider-icon">
                  <ProviderMark engine={provider.id} size={19} />
                </span>
                <div>
                  <strong>{meta.name}</strong>
                  <p>
                    <i className={provider.enabled && !provider.error ? 'ready' : ''} />
                    {status} · {meta.protocol}
                    {provider.version && ' · ' + provider.version}
                  </p>
                </div>
                {owner && (!provider.enabled || provider.error) && (
                  <button
                    type="button"
                    className="button small"
                    aria-label={connectText + ' ' + meta.name}
                    disabled={!!externalBusy || pending}
                    onClick={() => {
                      setExternalOpen(provider.id);
                      manageExternal(provider.id, 'connect');
                    }}
                  >
                    {pending ? '正在安装和连接…' : connectText}
                  </button>
                )}
                <button
                  type="button"
                  className="button small"
                  aria-expanded={open}
                  aria-label={(open ? '关闭 ' : '设置 ') + meta.name}
                  onClick={() => setExternalOpen(open ? '' : provider.id)}
                >
                  {open ? '关闭' : provider.enabled ? '管理' : '设置'}
                </button>
              </div>
              {open && (
                <div className="provider-expanded">
                  <p>
                    安装与协议验证在宿主电脑进行。已安装的 CLI 会优先复用。
                    {!provider.runnable && ' 此引擎的连接用于 ACP 协议验证，聊天调用尚未启用。'}
                  </p>
                  {provider.id === 'grok' && owner && (
                    <p>
                      需要授权时，请在宿主终端执行 <code>grok login</code>，然后重新连接。
                    </p>
                  )}
                  {provider.id === 'antigravity' && owner && (
                    <p>
                      需要授权时，请在宿主终端执行 <code>agy acp --login</code>，然后重新连接。
                    </p>
                  )}
                  {provider.id === 'cursor' && (
                    <p>
                      向宿主进程提供 <code>CURSOR_API_KEY</code> 或 <code>CURSOR_AUTH_TOKEN</code>{' '}
                      后， 再连接至 PiCore 的独立 Cursor 配置。
                    </p>
                  )}
                  {provider.id === 'kimi' && owner && (
                    <p>
                      首次使用请在 <code>KIMI_CODE_HOME</code> 为 <code>{provider.cliHome}</code>{' '}
                      的目录登录。
                    </p>
                  )}
                  {provider.id === 'dsh' && owner && (
                    <p>
                      {provider.credentialSource === 'host' ? '官方 DeepSeek 模型使用宿主环境中的 API Key。' :
                        provider.credentialSource === 'deepseek-preset' ? '官方 DeepSeek 模型可使用「直连 API」已保存的 DeepSeek 密钥。' :
                          '官方 DeepSeek 模型需要 API Key，可在「直连 API → DeepSeek」连接。'}
                    </p>
                  )}
                  {!pending && provider.error && (
                    <p className="danger" role="status">
                      {provider.error}
                    </p>
                  )}
                  {pending && (
                    <p role="status">
                      正在检查
                      CLI、按需下载依赖并验证协议。首次安装可能需要几分钟，关闭设置也会继续。
                    </p>
                  )}
                  <div className="external-provider-actions">
                    <button
                      type="button"
                      className="button small"
                      disabled={!owner || !!externalBusy || pending}
                      onClick={() => manageExternal(provider.id, 'check')}
                    >
                      检查 CLI 协议
                    </button>
                    {provider.enabled && (
                      <button
                        type="button"
                        className="button small"
                        disabled={!owner || !!externalBusy || pending}
                        onClick={() => manageExternal(provider.id, 'disconnect')}
                      >
                        断开连接
                      </button>
                    )}
                    <a className="text-link" href={meta.docs} target="_blank" rel="noreferrer">
                      官方指南 <ExternalLink size={13} />
                    </a>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
      {error && (
        <p role="status" className="notice danger">
          {error}
        </p>
      )}
    </div>
  );
}

const magpieHy4Id = 'magpie-hy4-flash';
const blankConnection = {
  name: '',
  api: 'openai-completions',
  baseUrl: 'https://api.openai.com/v1',
  model: '',
  models: [],
  apiKey: '',
  contextWindow: 128000,
  maxTokens: 8192,
  reasoning: false,
};
function ApiPresetRow({ id, preset, connection, owner, onConnected }) {
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const connected = Boolean(connection?.configured);

  async function connect(event) {
    event.preventDefault();
    if (!owner || busy || (!key.trim() && !connected)) return;
    setBusy(true);
    setError('');
    try {
      const saved = await post('/settings/api-presets/' + id + '/connect', { apiKey: key.trim() });
      onConnected(saved);
      setKey('');
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="api-preset" onSubmit={connect}>
      <div className="provider-row">
        <span className="provider-icon">
          <ProviderMark engine="pi" connection={preset} size={19} />
        </span>
        <div>
          <strong>{preset.name}</strong>
          <p>{preset.description}</p>
        </div>
        {connected && (
          <span className="api-preset-connected" role="status">
            <Check size={13} /> 已连接
          </span>
        )}
      </div>
      <div className="api-preset-content">
        <div className="api-preset-controls">
          <input
            aria-label={preset.name + ' API Key'}
            type="password"
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            maxLength={4000}
            disabled={!owner || busy}
            value={key}
            onChange={(event) => {
              setKey(event.target.value);
              setError('');
            }}
            placeholder={connected ? '已保存 · 粘贴新密钥可替换' : '粘贴 API Key'}
          />
          <button
            className={'button small' + (key.trim() ? ' primary' : '')}
            disabled={!owner || busy || (!key.trim() && !connected)}
          >
            {busy ? '连接中…' : connected ? (key.trim() ? '更换并连接' : '重新检查') : '连接'}
          </button>
        </div>
        <div className="api-preset-meta">
          <a href={preset.keyUrl} target="_blank" rel="noreferrer">
            获取密钥 <ExternalLink size={12} />
          </a>
          {connected && (
            <span title={connection.model}>已读取 {1 + connection.models.length} 个模型</span>
          )}
        </div>
        {preset.probe && <p>通过 {preset.probe} 发送短测试，可能消耗少量额度。</p>}
        {error && (
          <p className="api-preset-error" role="alert">
            {error}
          </p>
        )}
      </div>
    </form>
  );
}

export function ApiSettings({ owner, canManageApi = owner }) {
  const editable = !!canManageApi;
  const [options, setOptions] = useState<any[]>([]),
    [editing, setEditing] = useState<any>(null),
    [busy, setBusy] = useState(false),
    [notice, setNotice] = useState('');
  const load = () => api('/model-options').then((data) => setOptions(data.api));
  const updatePreset = (saved) =>
    setOptions((current) => [...current.filter((connection) => connection.id !== saved.id), saved]);
  useEffect(() => {
    load().catch((e) => setNotice(e.message));
  }, []);
  const change = (k, v) => setEditing((f) => ({ ...f, [k]: v }));
  const close = () => {
    setNotice('');
    setEditing(null);
  };
  const open = (c) => {
    setEditing({ ...c, modelText: c.models.join('\n'), apiKey: '' });
    setNotice('');
  };
  async function save(e) {
    e.preventDefault();
    setBusy(true);
    setNotice('');
    try {
      await post('/settings/api-connections', {
        ...editing,
        models: editing.modelText
          .split(/\r?\n/)
          .map((s) => s.trim())
          .filter(Boolean),
      });
      await load();
      close();
    } catch (e) {
      setNotice(e.message);
    } finally {
      setBusy(false);
    }
  }
  async function discover() {
    setBusy(true);
    setNotice('');
    try {
      const result = await post('/settings/api-connections/' + editing.id + '/models');
      change('modelText', result.models.filter((x) => x !== editing.model).join('\n'));
      setNotice('已读取 ' + result.models.length + ' 个模型，保存后可在对话中选择。');
    } catch (e) {
      setNotice(e.message);
    } finally {
      setBusy(false);
    }
  }
  async function connectMagpie() {
    setBusy(true);
    setNotice('');
    try {
      await post('/settings/api-connections/magpie-hy4');
      await load();
      setNotice('已验证 WorkBuddy 的 Hy4 Flash 免费路由，可在对话的「直连 API」里选择。');
    } catch (e) {
      setNotice(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="provider-pane">
      <div className="provider-heading">
        <div>
          <h3>直连 API</h3>
          <p>填写厂商的 API Key。连接后可在对话中选择模型。</p>
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          {!owner && editable && (
            <button
              className="button small"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                setError('');
                try {
                  await post('/settings/guest-keys/clear', {});
                  setNotice('已彻底清除您本次访客会话内存中的自有 API 密钥。');
                  await load();
                } catch (e) {
                  setError(e.message);
                } finally {
                  setBusy(false);
                }
              }}
            >
              清除我的临时密钥
            </button>
          )}
          <button
            className="button small"
            disabled={!editable || !!editing}
            onClick={() => open(blankConnection)}
          >
            <Plus size={15} />
            添加自定义连接
          </button>
        </div>
      </div>
      {!owner && editable && (
        <p className="notice">
          访客隐私保护：您填入的自有 API Key 仅暂存于本次会话内存（绝不写入服务器硬盘，宿主不可查看），清除或工作区销毁后即彻底失效。
        </p>
      )}
      {!editable && <p className="notice">请在最初连接此工作区的设备上管理 API 连接。</p>}
      {options.some((c) => !c.preset && !c.demo && (c.id !== 'default' || c.configured)) && (
        <div className="provider-card api-custom-list">
          {options
            .filter((c) => !c.preset && !c.demo && (c.id !== 'default' || c.configured))
            .map((c) => (
              <div className="provider-row" key={c.id}>
                <span className="provider-icon">
                  <ProviderMark engine="pi" connection={c} size={19} />
                </span>
                <div>
                  <strong>{c.name}</strong>
                  <p>
                    <i className={c.configured ? 'ready' : ''} />
                    {c.configured ? (c.ephemeral ? '已暂存（仅内存）' : '已配置') : '未设置密钥'} · {c.model}
                  </p>
                </div>
                <button
                  className="button small"
                  disabled={!editable || busy || !!editing}
                  onClick={() => (c.id === magpieHy4Id ? connectMagpie() : open(c))}
                >
                  {c.id === magpieHy4Id ? '检查免费模型' : '设置'}
                </button>
              </div>
            ))}
        </div>
      )}
      {editing && (
        <form className="form provider-expanded api-edit" onSubmit={save}>
          <label>
            连接名称
            <input
              required
              maxLength={80}
              value={editing.name}
              onChange={(e) => change('name', e.target.value)}
            />
          </label>
          <label>
            接口协议
            <select value={editing.api} onChange={(e) => change('api', e.target.value)}>
              {apiTypes.map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          <label>
            API 地址
            <input
              required
              type="url"
              value={editing.baseUrl}
              onChange={(e) => change('baseUrl', e.target.value)}
            />
          </label>
          <label>
            API Key
            <input
              type="password"
              autoComplete="off"
              value={editing.apiKey}
              onChange={(e) => change('apiKey', e.target.value)}
              placeholder={editing.configured ? '已保存 · 留空保留' : '输入提供方密钥'}
            />
          </label>
          <label>
            默认模型
            <input
              required
              value={editing.model}
              onChange={(e) => change('model', e.target.value)}
            />
          </label>
          <label>
            附加模型（每行一个）
            <textarea
              rows={3}
              value={editing.modelText}
              onChange={(e) => change('modelText', e.target.value)}
            />
          </label>
          {editing.id && editing.configured && (
            <button type="button" className="text-button" disabled={busy} onClick={discover}>
              <RefreshCw size={14} />
              从已保存的连接读取模型目录
            </button>
          )}
          <details>
            <summary>模型能力与上下文</summary>
            <div className="form two-columns">
              <label>
                上下文窗口
                <input
                  type="number"
                  min="8192"
                  value={editing.contextWindow}
                  onChange={(e) => change('contextWindow', Number(e.target.value))}
                />
              </label>
              <label>
                最大输出
                <input
                  type="number"
                  min="256"
                  value={editing.maxTokens}
                  onChange={(e) => change('maxTokens', Number(e.target.value))}
                />
              </label>
            </div>
            <label className="checkbox">
              <input
                type="checkbox"
                checked={editing.reasoning}
                onChange={(e) => change('reasoning', e.target.checked)}
              />
              此连接的模型支持推理强度
            </label>
          </details>
          <div className="form-actions">
            <button type="button" className="button" onClick={close} disabled={busy}>
              取消
            </button>
            <button className="button primary" disabled={busy}>
              保存连接
            </button>
          </div>
        </form>
      )}
      {notice && (
        <p className="notice" role="status">
          {notice}
        </p>
      )}
      <div className="provider-card api-preset-list">
        {Object.entries(apiPresets).map(([id, preset]) => (
          <ApiPresetRow
            key={id}
            id={id}
            preset={preset}
            connection={options.find((c) => c.preset === id && !c.demo)}
            owner={editable}
            onConnected={updatePreset}
          />
        ))}
      </div>
    </div>
  );
}
