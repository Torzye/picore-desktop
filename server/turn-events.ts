export type ToolCategory = 'explore' | 'edit' | 'command' | 'subagent' | 'other';

export interface CanonicalPlanStep {
  step: string;
  status: 'pending' | 'in_progress' | 'completed';
}

export function classifyTool(
  name: string,
  args?: any,
): { category: ToolCategory; summary: string } {
  const n = String(name || '').toLowerCase();
  const a = args && typeof args === 'object' ? args : {};

  let category: ToolCategory = 'other';
  if (
    /^(read|grep|glob|find|list|search|ls|cat|session_search|memory_search|team_list|shared_skill_read|background_browser_read|background_browser_open|background_browser_screenshot|local_browser_snapshot|local_desktop_get)/.test(
      n,
    ) ||
    n.includes('search') ||
    n.includes('read') ||
    n.includes('list') ||
    n.includes('inspect')
  ) {
    category = 'explore';
  } else if (
    /^(write|edit|multiedit|patch|artifact_create|app_create|memory_save|routine_create|skill_install|plugin_install)/.test(
      n,
    ) ||
    n.includes('write') ||
    n.includes('edit') ||
    n.includes('filechange') ||
    n.includes('create')
  ) {
    category = 'edit';
  } else if (
    /^(bash|shell|exec|run|terminal|command|mcp_connect)/.test(n) ||
    n.includes('command') ||
    n.includes('bash') ||
    n.includes('terminal')
  ) {
    category = 'command';
  } else if (n.includes('subagent') || n.includes('delegate') || n === 'task') {
    category = 'subagent';
  }

  const rawSummary =
    a.title ||
    a.path ||
    a.file_path ||
    a.filePath ||
    a.slug ||
    a.name ||
    a.query ||
    a.url ||
    (typeof a.command === 'string' ? a.command.split(/\r?\n/)[0] : '') ||
    (typeof a.cmd === 'string' ? a.cmd.split(/\r?\n/)[0] : '') ||
    (typeof a.task === 'string' ? a.task : '') ||
    '';

  const summary = String(rawSummary || '').trim().slice(0, 72);
  return { category, summary };
}

export function normalizePlanSteps(raw: any): CanonicalPlanStep[] {
  const arr = Array.isArray(raw)
    ? raw
    : Array.isArray(raw?.plan)
      ? raw.plan
      : Array.isArray(raw?.steps)
        ? raw.steps
        : Array.isArray(raw?.todos)
          ? raw.todos
          : [];
  const result: CanonicalPlanStep[] = [];
  for (const item of arr) {
    if (!item || typeof item !== 'object') continue;
    const text = String(item.step || item.title || item.content || item.text || '').trim();
    if (!text) continue;
    const rawStatus = String(item.status || 'pending').toLowerCase();
    const status: CanonicalPlanStep['status'] =
      rawStatus === 'completed' || rawStatus === 'done'
        ? 'completed'
        : rawStatus === 'in_progress' || rawStatus === 'running' || rawStatus === 'active'
          ? 'in_progress'
          : 'pending';
    result.push({ step: text.slice(0, 240), status });
    if (result.length >= 12) break;
  }
  return result;
}
