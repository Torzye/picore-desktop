import React, { useMemo, useState } from 'react';
import {
  Blocks,
  ChevronDown,
  ChevronRight,
  Plug,
  Plus,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { api, post } from './api';
import { IconButton, Modal } from './ui';

export function CustomizationsPage({ state, act, onOpenMcpModal }) {
  const [query, setQuery] = useState('');
  const [skillFilter, setSkillFilter] = useState<'all' | 'builtin' | 'global'>('all');
  const [openPlugins, setOpenPlugins] = useState(true);
  const [openSkills, setOpenSkills] = useState(true);
  const [openMcp, setOpenMcp] = useState(true);
  const [viewingSkill, setViewingSkill] = useState<any>(null);
  const [addModal, setAddModal] = useState<'plugin' | 'skill' | null>(null);
  const [pluginForm, setPluginForm] = useState({ name: '', description: '', category: '自定义扩展' });
  const [skillForm, setSkillForm] = useState({ slug: '', description: '', instructions: '' });

  const q = query.trim().toLowerCase();
  const rawPlugins = state.customizations?.plugins || [];
  const rawSkills = state.customizations?.skills || [];
  const rawMcp = state.mcp || [];

  const plugins = useMemo(
    () =>
      rawPlugins.filter(
        (p: any) =>
          !q ||
          `${p.name} ${p.description} ${p.category || ''}`.toLowerCase().includes(q),
      ),
    [rawPlugins, q],
  );

  const skills = useMemo(
    () =>
      rawSkills.filter((s: any) => {
        if (skillFilter !== 'all' && s.scope !== skillFilter) return false;
        return !q || `${s.slug} ${s.description} ${s.instructions || ''}`.toLowerCase().includes(q);
      }),
    [rawSkills, skillFilter, q],
  );

  const mcpServers = useMemo(() => {
    const map = new Map<string, any[]>();
    for (const tool of rawMcp) {
      const endpoint = tool.endpoint || '已连接 MCP';
      if (!map.has(endpoint)) map.set(endpoint, []);
      map.get(endpoint)!.push(tool);
    }
    return [...map.entries()]
      .map(([endpoint, tools]) => ({ endpoint, tools }))
      .filter(
        (srv) =>
          !q ||
          srv.endpoint.toLowerCase().includes(q) ||
          srv.tools.some((t) => `${t.name} ${t.description || ''}`.toLowerCase().includes(q)),
      );
  }, [rawMcp, q]);

  const togglePlugin = (plugin: any) =>
    act(() =>
      api('/customizations/plugins/' + encodeURIComponent(plugin.id), {
        method: 'PATCH',
        body: { enabled: !plugin.enabled },
      }),
    );

  const deletePlugin = (plugin: any) =>
    act(() =>
      api('/customizations/plugins/' + encodeURIComponent(plugin.id), { method: 'DELETE' }),
    );

  const toggleSkill = (skill: any) =>
    act(() =>
      api('/customizations/skills/' + encodeURIComponent(skill.id), {
        method: 'PATCH',
        body: { enabled: !skill.enabled },
      }),
    );

  const deleteSkill = (skill: any) =>
    act(() =>
      api('/customizations/skills/' + encodeURIComponent(skill.id), { method: 'DELETE' }),
    );

  return (
    <div className="customizations-page">
      <div className="customizations-inner">
        <header className="cust-header">
          <h1>自定义</h1>
        </header>

        <label className="cust-search">
          <Search size={15} />
          <input
            placeholder="搜索自定义项（插件、/技能、MCP 工具…）"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>

        {/* Section 1: Plugins */}
        <section className="cust-section">
          <div className="cust-section-head">
            <button
              type="button"
              className="cust-collapse-btn"
              onClick={() => setOpenPlugins((v) => !v)}
            >
              <strong>插件</strong>
              <span className="cust-count">{plugins.length}</span>
              {openPlugins ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
            </button>
            <button
              type="button"
              className="cust-text-action"
              onClick={() => setAddModal('plugin')}
            >
              <Plus size={14} /> 安装
            </button>
          </div>
          {openPlugins && (
            <div className="cust-plugin-grid">
              {plugins.map((p: any) => (
                <article className={'cust-plugin-card' + (p.enabled ? '' : ' muted-card')} key={p.id}>
                  <div className="cust-plugin-icon">
                    <Blocks size={18} />
                  </div>
                  <div className="cust-plugin-body">
                    <div className="cust-plugin-title">
                      <strong>{p.name}</strong>
                      <span className={'cust-scope ' + p.scope}>
                        {p.scope === 'builtin' ? '内置' : '全局'}
                      </span>
                    </div>
                    <p>{p.description}</p>
                  </div>
                  <div className="cust-plugin-ops">
                    <input
                      type="checkbox"
                      aria-label={'启用 ' + p.name}
                      checked={!!p.enabled}
                      onChange={() => togglePlugin(p)}
                    />
                    {p.scope === 'global' && (
                      <IconButton label="卸载插件" onClick={() => deletePlugin(p)}>
                        <Trash2 size={14} />
                      </IconButton>
                    )}
                  </div>
                </article>
              ))}
              {!plugins.length && <p className="muted">没有匹配的插件。</p>}
            </div>
          )}
        </section>

        {/* Section 2: Skills */}
        <section className="cust-section">
          <div className="cust-section-head">
            <button
              type="button"
              className="cust-collapse-btn"
              onClick={() => setOpenSkills((v) => !v)}
            >
              <strong>技能与规则</strong>
              <span className="cust-count">{skills.length}</span>
              {openSkills ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
            </button>
            <div className="cust-head-right">
              <div className="cust-filter-pills" role="group" aria-label="按来源筛选技能">
                {[
                  ['all', '全部'],
                  ['builtin', '内置'],
                  ['global', '全局'],
                ].map(([val, lbl]) => (
                  <button
                    type="button"
                    key={val}
                    className={skillFilter === val ? 'active' : ''}
                    onClick={() => setSkillFilter(val as any)}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
              <button
                type="button"
                className="cust-text-action"
                onClick={() => setAddModal('skill')}
              >
                <Plus size={14} /> 新增
              </button>
            </div>
          </div>
          {openSkills && (
            <div className="cust-skill-list">
              {skills.map((s: any) => (
                <div className={'cust-skill-row' + (s.enabled ? '' : ' muted-card')} key={s.id}>
                  <button
                    type="button"
                    className="cust-skill-main"
                    onClick={() => setViewingSkill(s)}
                  >
                    <code className="cust-skill-slug">/{s.slug}</code>
                    <span className={'cust-scope ' + s.scope}>
                      {s.scope === 'builtin' ? '内置' : '全局'}
                    </span>
                    <span className="cust-skill-desc">{s.description}</span>
                  </button>
                  <div className="cust-skill-ops">
                    <input
                      type="checkbox"
                      aria-label={'启用技能 ' + s.slug}
                      checked={!!s.enabled}
                      onChange={() => toggleSkill(s)}
                    />
                    {s.scope === 'global' && (
                      <IconButton label="删除技能" onClick={() => deleteSkill(s)}>
                        <Trash2 size={14} />
                      </IconButton>
                    )}
                  </div>
                </div>
              ))}
              {!skills.length && <p className="muted">没有匹配的技能。</p>}
            </div>
          )}
        </section>

        {/* Section 3: MCP Servers */}
        <section className="cust-section">
          <div className="cust-section-head">
            <button
              type="button"
              className="cust-collapse-btn"
              onClick={() => setOpenMcp((v) => !v)}
            >
              <strong>MCP 服务器</strong>
              <span className="cust-count">{mcpServers.length}</span>
              {openMcp ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
            </button>
            <button type="button" className="cust-text-action" onClick={onOpenMcpModal}>
              <Plus size={14} /> 接入 MCP
            </button>
          </div>
          {openMcp && (
            <div className="cust-mcp-list">
              {mcpServers.length ? (
                mcpServers.map((srv) => (
                  <article className="cust-mcp-card" key={srv.endpoint}>
                    <div className="cust-mcp-head">
                      <Plug size={15} />
                      <strong>{srv.endpoint}</strong>
                      <span className="cust-scope global">{srv.tools.length} 个工具</span>
                    </div>
                    <div className="cust-mcp-tools">
                      {srv.tools.map((t: any) => (
                        <span className="cust-mcp-tool-pill" key={t.name} title={t.description || ''}>
                          {t.name}
                        </span>
                      ))}
                    </div>
                  </article>
                ))
              ) : (
                <p className="muted">
                  暂无已接入的 MCP 服务器。点击右上角「接入 MCP」，或在对话中直接让 Bot 调用 `mcp_connect` 自动接入。
                  {state.workspace?.id !== 'local' &&
                    '（公网体验版支持远程 HTTPS Streamable HTTP MCP；本地 stdio MCP 与 localhost 服务需使用桌面版）'}
                </p>
              )}
            </div>
          )}
        </section>
      </div>

      {viewingSkill && (
        <Modal title={`/${viewingSkill.slug}`} onClose={() => setViewingSkill(null)}>
          <div className="form">
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <span className={'cust-scope ' + viewingSkill.scope}>
                {viewingSkill.scope === 'builtin' ? '内置技能' : '全局技能'}
              </span>
              <small className="muted">{viewingSkill.description}</small>
            </div>
            <pre className="cust-skill-preview">{viewingSkill.instructions}</pre>
          </div>
        </Modal>
      )}

      {addModal === 'plugin' && (
        <Modal title="安装自定义插件" onClose={() => setAddModal(null)}>
          <form
            className="form"
            onSubmit={async (e) => {
              e.preventDefault();
              if (!pluginForm.name.trim()) return;
              if (await act(() => post('/customizations/plugins', pluginForm))) {
                setPluginForm({ name: '', description: '', category: '自定义扩展' });
                setAddModal(null);
              }
            }}
          >
            <label>
              插件名称
              <input
                required
                placeholder="例如：SQLite Visualizer"
                value={pluginForm.name}
                onChange={(e) => setPluginForm({ ...pluginForm, name: e.target.value })}
              />
            </label>
            <label>
              分类
              <input
                placeholder="开发工具 / 效率协作"
                value={pluginForm.category}
                onChange={(e) => setPluginForm({ ...pluginForm, category: e.target.value })}
              />
            </label>
            <label>
              功能简介
              <textarea
                rows={3}
                required
                placeholder="一句话描述该插件提供的能力"
                value={pluginForm.description}
                onChange={(e) => setPluginForm({ ...pluginForm, description: e.target.value })}
              />
            </label>
            <button className="button primary self-start">确认安装</button>
          </form>
        </Modal>
      )}

      {addModal === 'skill' && (
        <Modal title="新增全局技能" onClose={() => setAddModal(null)}>
          <form
            className="form"
            onSubmit={async (e) => {
              e.preventDefault();
              if (!skillForm.slug.trim() || !skillForm.instructions.trim()) return;
              if (await act(() => post('/customizations/skills', skillForm))) {
                setSkillForm({ slug: '', description: '', instructions: '' });
                setAddModal(null);
              }
            }}
          >
            <label>
              技能标识（slug）
              <input
                required
                placeholder="例如：code-review 或 sql-optimizer"
                value={skillForm.slug}
                onChange={(e) => setSkillForm({ ...skillForm, slug: e.target.value })}
              />
            </label>
            <label>
              一句话简介
              <input
                required
                placeholder="描述什么时候触发该技能"
                value={skillForm.description}
                onChange={(e) => setSkillForm({ ...skillForm, description: e.target.value })}
              />
            </label>
            <label>
              技能规范（SKILL.md 正文）
              <textarea
                rows={6}
                required
                placeholder="写下所有 Bot 都应遵循的执行步骤与输出要求…"
                value={skillForm.instructions}
                onChange={(e) => setSkillForm({ ...skillForm, instructions: e.target.value })}
              />
            </label>
            <button className="button primary self-start">安装全局技能</button>
          </form>
        </Modal>
      )}
    </div>
  );
}
