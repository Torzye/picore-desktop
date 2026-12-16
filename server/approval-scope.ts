import path from 'node:path';

export interface ApprovalScopeInfo {
  scopeKey: string;
  scopeLabel: string;
  risk: 'high' | 'medium' | 'low';
  options: Array<'accept' | 'acceptForTurn' | 'acceptForSession' | 'decline'>;
}

const HIGH_RISK_BASH_PATTERNS: RegExp[] = [
  /\brm\s+-[a-z]*r[a-z]*f\b/i,
  /\brm\s+-[a-z]*f[a-z]*r\b/i,
  /\brm\s+-rf\s+\//i,
  /\bdel\s+\/[a-z]*[fq]/i,
  /\brd\s+\/s/i,
  /\brmdir\s+\/s/i,
  /\bRemove-Item\b.*-Recurse/i,
  /\bformat\s+[a-z]:/i,
  /\bmkfs\b/i,
  /\bdd\s+if=/i,
  /\bshutdown\b|\breboot\b|\bStop-Computer\b/i,
  /\breg\s+delete\b/i,
  /\bgit\s+push\b.*(--force|-f\b)/i,
  /\bgit\s+reset\s+--hard\b/i,
  /\bchmod\s+777\b/i,
  /\b(curl|wget)\b.*\|\s*(sh|bash|powershell|pwsh)/i,
];

function extractCommandPrefix(command: string): string {
  const firstLine = String(command || '')
    .trim()
    .split(/\r?\n|&&|\|\||;/)[0]
    .trim();
  const tokens = firstLine.split(/\s+/).filter(Boolean);
  if (!tokens.length) return 'shell';
  const head = tokens[0].toLowerCase().replace(/^["']|["']$/g, '');
  if (['npm', 'npx', 'git', 'python', 'python3', 'node', 'pip', 'docker'].includes(head) && tokens[1] && !tokens[1].startsWith('-')) {
    return `${head} ${tokens[1]}`;
  }
  return head;
}

export function classifyApprovalScope(tool: string, args: any = {}): ApprovalScopeInfo {
  const a = args && typeof args === 'object' ? args : {};

  if (tool === 'bash') {
    const cmd = String(a.command || '');
    if (HIGH_RISK_BASH_PATTERNS.some((re) => re.test(cmd))) {
      return {
        scopeKey: `bash:high:${Date.now()}`,
        scopeLabel: '高危命令 · 仅限本次',
        risk: 'high',
        options: ['accept', 'decline'],
      };
    }
    const prefix = extractCommandPrefix(cmd);
    return {
      scopeKey: `bash:${prefix}`,
      scopeLabel: `命令 ${prefix}`,
      risk: 'medium',
      options: ['accept', 'acceptForTurn', 'acceptForSession', 'decline'],
    };
  }

  if (tool === 'write' || tool === 'edit') {
    const rawPath = String(a.path || a.file_path || '.');
    const dir = path.dirname(rawPath).replace(/\\/g, '/');
    const normDir = dir === '.' ? '当前工作区' : dir;
    return {
      scopeKey: `${tool}:${normDir}`,
      scopeLabel: `目录 ${normDir}`,
      risk: 'low',
      options: ['accept', 'acceptForTurn', 'acceptForSession', 'decline'],
    };
  }

  if (tool === 'mcp_connect' || tool === 'plugin_install') {
    return {
      scopeKey: `tool:${tool}`,
      scopeLabel: '扩展安装 · 仅限本次或本轮',
      risk: 'medium',
      options: ['accept', 'acceptForTurn', 'decline'],
    };
  }

  if (tool.startsWith('mcp_')) {
    const serverPrefix = tool.split('_').slice(0, 2).join('_');
    return {
      scopeKey: `mcp:${serverPrefix}`,
      scopeLabel: `MCP 工具 ${serverPrefix}`,
      risk: 'medium',
      options: ['accept', 'acceptForTurn', 'acceptForSession', 'decline'],
    };
  }

  if (tool.startsWith('app_') && tool !== 'app_create') {
    const appPrefix = tool.split('_').slice(0, 2).join('_');
    return {
      scopeKey: `app:${appPrefix}`,
      scopeLabel: `外部应用 ${appPrefix.replace(/^app_/, '')}`,
      risk: 'medium',
      options: ['accept', 'acceptForTurn', 'acceptForSession', 'decline'],
    };
  }

  return {
    scopeKey: `tool:${tool}`,
    scopeLabel: '当前工作区同类操作',
    risk: 'low',
    options: ['accept', 'acceptForTurn', 'acceptForSession', 'decline'],
  };
}
