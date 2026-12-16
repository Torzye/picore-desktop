export type ToolPolicy = 'allow' | 'ask' | 'deny';

export type EngineKind = 'pi' | 'codex' | 'claude' | 'dsh' | 'unconfigured' | string;

export type TurnStatus =
  | 'queued'
  | 'running'
  | 'waiting_approval'
  | 'paused'
  | 'interrupted'
  | 'completed'
  | 'failed'
  | 'cancelled';

export interface TurnRecord {
  id: string;
  workspace: string;
  thread_id: string;
  bot_id: string;
  send_id?: string;
  input?: string;
  engine: EngineKind;
  status?: TurnStatus;
  root_id?: string | null;
  parent_id?: string | null;
  native_turn_id?: string | null;
  error?: string | null;
  started?: number | null;
  finished?: number | null;
  created?: number;
  isSubagent?: boolean;
  subagentId?: string;
  subagentRole?: string;
  selection?: Record<string, any>;
}

export type SubagentWorkspaceMode = 'readonly' | 'branch' | 'isolated';

export interface SubagentTaskSpec {
  role: string;
  prompt: string;
  workspace_mode?: SubagentWorkspaceMode;
}

export interface SubagentWorkspaceChange {
  path: string;
  kind: 'created' | 'modified' | 'deleted';
  size?: number;
  preview?: string;
}

export interface SubagentRunResult {
  subagentId: string;
  role: string;
  workspaceMode: SubagentWorkspaceMode;
  status: 'completed' | 'failed';
  elapsedMs: number;
  toolCalls: string[];
  workspaceChanges?: SubagentWorkspaceChange[];
  output?: string;
  error?: string;
}

export interface DemoBudgetStatus {
  enabled: boolean;
  providerId: string;
  model: string;
  spentCny: number;
  limitCny: number;
  remainingCny: number;
  exhausted: boolean;
  inputTokens: number;
  outputTokens: number;
  guestDailyUsed?: number;
  guestDailyLimit?: number;
  guestRpmLimit?: number;
}
