import { id, now } from './store.ts';

export interface PluginItem {
  id: string;
  name: string;
  description: string;
  category: string;
  scope: 'builtin' | 'global';
  enabled: boolean;
  source?: string;
  created?: number;
}

export interface SkillItem {
  id: string;
  slug: string;
  description: string;
  instructions: string;
  scope: 'builtin' | 'global';
  enabled: boolean;
  created?: number;
}

export const BUILTIN_PLUGINS: PluginItem[] = [
  {
    id: 'builtin:cloud-sandbox',
    name: 'Cloud bwrap Sandbox',
    description: 'Linux 命名空间隔离沙箱，为 Coding Agent 提供安全的文件读写与 Bash 执行环境。',
    category: '运行环境',
    scope: 'builtin',
    enabled: true,
    source: 'PiCore Core',
  },
  {
    id: 'builtin:privacy-redaction',
    name: 'Privacy Redaction Gateway',
    description: '本地脱敏网关：在请求发往云端模型前自动替换邮箱、手机号、API Key 与自定义机密。',
    category: '隐私安全',
    scope: 'builtin',
    enabled: true,
    source: 'PiCore Core',
  },
  {
    id: 'builtin:subagent-swarm',
    name: 'Dynamic Subagents',
    description: '支持在长任务中自主派生 1–3 个临时匿名子智能体并行执行并自动汇总。',
    category: '多智能体',
    scope: 'builtin',
    enabled: true,
    source: 'PiCore Core',
  },
];

export const BUILTIN_SKILLS: SkillItem[] = [
  {
    id: 'builtin:web-app-builder',
    slug: 'web-app-builder',
    description: '生成单文件高颜值交互式 HTML/CSS/JS 网页应用，并自动通过 app_create 注册预览与导出。',
    instructions:
      '构建交互式小应用或小游戏时，使用纯原生单文件 HTML/CSS/JS（不依赖外部 CDN），优先调用 app_create 保存以便用户直接在线预览与导出。',
    scope: 'builtin',
    enabled: true,
  },
  {
    id: 'builtin:sandbox-coding',
    slug: 'sandbox-coding',
    description: '在云端 bwrap 隔离沙箱中编写代码、运行测试脚本并将成品写入 outputs/ 目录供导出。',
    instructions:
      '执行代码编写与验证任务时，使用 write/edit/read/bash 在隔离沙箱中完成，需要交付的文件写入 outputs/<turnId>/ 目录。',
    scope: 'builtin',
    enabled: true,
  },
  {
    id: 'builtin:routine-briefing',
    slug: 'routine-briefing',
    description: '设计并落地定时巡检与简报自动化任务，支持通过 routine_create 直接写入「自动化/定时」。',
    instructions:
      '当用户要求创建定时任务、每日简报或周期巡检时，先明确触发频率与输出结构，再调用 routine_create 直接落盘到自动化面板。',
    scope: 'builtin',
    enabled: true,
  },
  {
    id: 'builtin:multi-agent-decompose',
    slug: 'multi-agent-decompose',
    description: '将复杂多维度调研、架构对比或并行代码审查拆分为多个独立匿名子智能体协同完成。',
    instructions:
      '面对多视角分析或可并行的复杂任务，主动调用 run_subagents 派生 2–3 个临时子智能体分别处理，再由主 Bot 汇总去重。',
    scope: 'builtin',
    enabled: true,
  },
  {
    id: 'builtin:extension-installer',
    slug: 'extension-installer',
    description: '通过自然语言为 PiCore 自动安装全局技能、扩展插件或接入 Streamable HTTP MCP 服务器。',
    instructions:
      '当用户要求安装插件、技能或连接 MCP 时，调用 plugin_install / skill_install / mcp_connect 发起人工审批安装，不要让用户手动改配置。',
    scope: 'builtin',
    enabled: true,
  },
];

export function isPrivateMcpHost(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    const h = parsed.hostname.toLowerCase();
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
  } catch {
    return true;
  }
}

export function getWorkspaceCustomizations(store: any, workspace: string) {
  const savedPlugins: PluginItem[] = store.setting(workspace, 'customizations:plugins', []) || [];
  const savedSkills: SkillItem[] = store.setting(workspace, 'customizations:skills', []) || [];
  const builtinStates: Record<string, boolean> =
    store.setting(workspace, 'customizations:builtinStates', {}) || {};

  const plugins: PluginItem[] = [
    ...BUILTIN_PLUGINS.map((p) => ({
      ...p,
      enabled: Object.hasOwn(builtinStates, p.id) ? !!builtinStates[p.id] : p.enabled,
    })),
    ...savedPlugins.map((p) => ({ ...p, scope: 'global' as const })),
  ];

  const skills: SkillItem[] = [
    ...BUILTIN_SKILLS.map((s) => ({
      ...s,
      enabled: Object.hasOwn(builtinStates, s.id) ? !!builtinStates[s.id] : s.enabled,
    })),
    ...savedSkills.map((s) => ({ ...s, scope: 'global' as const })),
  ];

  return { plugins, skills };
}

export function installPlugin(
  store: any,
  workspace: string,
  input: { name: string; description?: string; category?: string; source?: string },
) {
  const name = String(input?.name || '').trim().slice(0, 80);
  if (!name) throw Error('插件名称不能为空');
  const description = String(input?.description || '自定义扩展插件').trim().slice(0, 300);
  const category = String(input?.category || '自定义扩展').trim().slice(0, 30);
  const source = String(input?.source || 'Agent 安装').trim().slice(0, 120);
  const list: PluginItem[] = store.setting(workspace, 'customizations:plugins', []) || [];
  const existing = list.find((p) => p.name.toLowerCase() === name.toLowerCase());
  if (existing) {
    existing.description = description;
    existing.category = category;
    existing.source = source;
    existing.enabled = true;
    store.setSetting(workspace, 'customizations:plugins', list);
    return existing;
  }
  if (list.length >= 40) throw Error('单个工作区最多安装 40 个自定义插件');
  const item: PluginItem = {
    id: 'plugin:' + id(),
    name,
    description,
    category,
    source,
    scope: 'global',
    enabled: true,
    created: now(),
  };
  list.unshift(item);
  store.setSetting(workspace, 'customizations:plugins', list);
  return item;
}

export function toggleOrDeletePlugin(
  store: any,
  workspace: string,
  pluginId: string,
  action: 'toggle' | 'delete',
  enabled?: boolean,
) {
  if (pluginId.startsWith('builtin:')) {
    if (action === 'delete') throw Error('内置插件不可卸载，可将其停用');
    const states = store.setting(workspace, 'customizations:builtinStates', {}) || {};
    states[pluginId] = !!enabled;
    store.setSetting(workspace, 'customizations:builtinStates', states);
    return { ok: true };
  }
  const list: PluginItem[] = store.setting(workspace, 'customizations:plugins', []) || [];
  const next =
    action === 'delete'
      ? list.filter((p) => p.id !== pluginId)
      : list.map((p) => (p.id === pluginId ? { ...p, enabled: !!enabled } : p));
  store.setSetting(workspace, 'customizations:plugins', next);
  return { ok: true };
}

export function installSkill(
  store: any,
  workspace: string,
  input: { slug: string; description?: string; instructions: string },
) {
  const rawSlug = String(input?.slug || '')
    .replace(/^\/+/, '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fa5_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  const instructions = String(input?.instructions || '').trim().slice(0, 6000);
  if (!rawSlug || !instructions) throw Error('技能标识（slug）与执行指令不能为空');
  const description = String(input?.description || instructions.slice(0, 100)).trim().slice(0, 260);
  const list: SkillItem[] = store.setting(workspace, 'customizations:skills', []) || [];
  const existing = list.find((s) => s.slug === rawSlug);
  if (existing) {
    existing.description = description;
    existing.instructions = instructions;
    existing.enabled = true;
    store.setSetting(workspace, 'customizations:skills', list);
    return existing;
  }
  if (list.length >= 60) throw Error('单个工作区最多安装 60 条全局技能');
  const item: SkillItem = {
    id: 'skill:' + id(),
    slug: rawSlug,
    description,
    instructions,
    scope: 'global',
    enabled: true,
    created: now(),
  };
  list.unshift(item);
  store.setSetting(workspace, 'customizations:skills', list);
  return item;
}

export function toggleOrDeleteSkill(
  store: any,
  workspace: string,
  skillId: string,
  action: 'toggle' | 'delete',
  enabled?: boolean,
) {
  if (skillId.startsWith('builtin:')) {
    if (action === 'delete') throw Error('内置技能不可删除，可将其停用');
    const states = store.setting(workspace, 'customizations:builtinStates', {}) || {};
    states[skillId] = !!enabled;
    store.setSetting(workspace, 'customizations:builtinStates', states);
    return { ok: true };
  }
  const list: SkillItem[] = store.setting(workspace, 'customizations:skills', []) || [];
  const next =
    action === 'delete'
      ? list.filter((s) => s.id !== skillId)
      : list.map((s) => (s.id === skillId ? { ...s, enabled: !!enabled } : s));
  store.setSetting(workspace, 'customizations:skills', next);
  return { ok: true };
}
