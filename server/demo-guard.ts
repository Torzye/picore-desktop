import { createHash } from 'node:crypto';
import type { DemoBudgetStatus } from '../shared/types.ts';

export const DEMO_PROVIDER_ID = 'demo-deepseek';
export const DEMO_BUDGET_WORKSPACE = '__demo__';
export const DEMO_BUDGET_KEY = 'budget';

// Conservative CNY pricing per 1M tokens so estimated spend never exceeds real ¥10 cap.
const INPUT_CNY_PER_M = 2.0;
const OUTPUT_CNY_PER_M = 8.0;
const MIN_TURN_ESTIMATE_CNY = 0.005;

const guestMinuteWindows = new Map<string, number[]>();
const ipWorkspaceWindows = new Map<string, number[]>();

export function clientIpHash(req: any): string {
  const realIp =
    (typeof req?.headers?.['x-real-ip'] === 'string' && req.headers['x-real-ip'].trim()) ||
    (typeof req?.headers?.['x-forwarded-for'] === 'string' &&
      req.headers['x-forwarded-for'].split(',')[0].trim()) ||
    req?.socket?.remoteAddress ||
    'unknown';
  return createHash('sha256').update(String(realIp)).digest('hex').slice(0, 16);
}

function todayKey(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function demoEnvConfig() {
  const isDesktop = process.env.PICORE_DESKTOP === '1';
  const apiKey = isDesktop ? '' : (process.env.PICORE_DEMO_API_KEY || '').trim();
  const baseUrl = (process.env.PICORE_DEMO_BASE_URL || 'https://api.deepseek.com/v1').trim();
  const model = (process.env.PICORE_DEMO_MODEL || 'deepseek-flash').trim();
  const limitCny = Math.max(0.1, Number(process.env.PICORE_DEMO_BUDGET_CNY || 10));
  const guestRpmLimit = Math.max(1, Number(process.env.PICORE_DEMO_GUEST_RPM || 5));
  const guestDailyLimit = Math.max(1, Number(process.env.PICORE_DEMO_GUEST_DAILY_TURNS || 30));
  const ipDailyLimit = Math.max(1, Number(process.env.PICORE_DEMO_IP_DAILY_TURNS || 60));
  const ipHourlyWorkspaces = Math.max(1, Number(process.env.PICORE_DEMO_IP_HOURLY_WORKSPACES || 5));
  const maxTokens = Math.max(256, Math.min(65536, Number(process.env.PICORE_DEMO_MAX_TOKENS || 32768)));
  const contextWindow = Math.max(32768, Number(process.env.PICORE_DEMO_CONTEXT_WINDOW || 1048576));
  return {
    enabled: !!apiKey,
    apiKey,
    baseUrl,
    model,
    limitCny,
    guestRpmLimit,
    guestDailyLimit,
    ipDailyLimit,
    ipHourlyWorkspaces,
    maxTokens,
    contextWindow,
  };
}

export function demoEnabled(): boolean {
  return demoEnvConfig().enabled;
}

export function buildDemoConnection() {
  const cfg = demoEnvConfig();
  if (!cfg.enabled) return null;
  return {
    id: DEMO_PROVIDER_ID,
    name: 'DeepSeek · 体验演示（内置）',
    preset: 'deepseek',
    api: 'openai-completions',
    baseUrl: cfg.baseUrl,
    model: cfg.model,
    models: [cfg.model, 'deepseek-v4-pro'].filter((v, i, a) => a.indexOf(v) === i),
    contextWindow: cfg.contextWindow,
    maxTokens: cfg.maxTokens,
    reasoning: false,
    demo: true,
    envKey: true,
    key: null,
  };
}

export function getDemoBudgetStatus(store: any, workspace?: string): DemoBudgetStatus {
  const cfg = demoEnvConfig();
  const saved = store.setting(DEMO_BUDGET_WORKSPACE, DEMO_BUDGET_KEY, null) || {
    spentCny: 0,
    inputTokens: 0,
    outputTokens: 0,
    turns: 0,
  };
  const spentCny = Number((Number(saved.spentCny) || 0).toFixed(4));
  const remainingCny = Number(Math.max(0, cfg.limitCny - spentCny).toFixed(4));
  let guestDailyUsed: number | undefined;
  if (workspace && workspace !== 'local') {
    const startOfDay = new Date();
    startOfDay.setHours(0, 0, 0, 0);
    guestDailyUsed =
      store.get(
        'SELECT count(*) AS count FROM turns WHERE workspace=? AND created>=?',
        workspace,
        startOfDay.getTime(),
      )?.count ?? 0;
  }
  return {
    enabled: cfg.enabled,
    providerId: DEMO_PROVIDER_ID,
    model: cfg.model,
    spentCny,
    limitCny: cfg.limitCny,
    remainingCny,
    exhausted: cfg.enabled && spentCny >= cfg.limitCny,
    inputTokens: Number(saved.inputTokens) || 0,
    outputTokens: Number(saved.outputTokens) || 0,
    guestDailyUsed,
    guestDailyLimit: cfg.guestDailyLimit,
    guestRpmLimit: cfg.guestRpmLimit,
  };
}

export function assertDemoBudgetAvailable(store: any) {
  const status = getDemoBudgetStatus(store);
  if (!status.enabled) throw Error('未配置内置演示模型，请先填入您自己的 API Key。');
  if (status.exhausted) {
    throw Error(
      `内置 DeepSeek 演示额度已达 ¥${status.limitCny.toFixed(2)} 上限。请在「设置 → 模型」中填入您自己的 API Key 继续体验。`,
    );
  }
}

export function recordDemoUsage(store: any, inputTokens = 0, outputTokens = 0) {
  const cfg = demoEnvConfig();
  if (!cfg.enabled) return;
  const inTok = Math.max(0, Number(inputTokens) || 0);
  const outTok = Math.max(0, Number(outputTokens) || 0);
  const cost = Math.max(
    MIN_TURN_ESTIMATE_CNY,
    (inTok / 1_000_000) * INPUT_CNY_PER_M + (outTok / 1_000_000) * OUTPUT_CNY_PER_M,
  );
  store.transaction(() => {
    const saved = store.setting(DEMO_BUDGET_WORKSPACE, DEMO_BUDGET_KEY, null) || {
      spentCny: 0,
      inputTokens: 0,
      outputTokens: 0,
      turns: 0,
    };
    store.setSetting(DEMO_BUDGET_WORKSPACE, DEMO_BUDGET_KEY, {
      spentCny: Number(((Number(saved.spentCny) || 0) + cost).toFixed(6)),
      inputTokens: (Number(saved.inputTokens) || 0) + inTok,
      outputTokens: (Number(saved.outputTokens) || 0) + outTok,
      turns: (Number(saved.turns) || 0) + 1,
      updatedAt: Date.now(),
    });
  });
}

export function assertGuestWorkspaceCreateQuota(req: any) {
  const cfg = demoEnvConfig();
  const ipHash = clientIpHash(req);
  const nowMs = Date.now();
  const recent = (ipWorkspaceWindows.get(ipHash) || []).filter((ts) => nowMs - ts < 3_600_000);
  if (recent.length >= cfg.ipHourlyWorkspaces) {
    throw Error(`当前网络每小时最多新建 ${cfg.ipHourlyWorkspaces} 个访客工作区，请稍后再试。`);
  }
  recent.push(nowMs);
  ipWorkspaceWindows.set(ipHash, recent);
}

export function assertGuestQuota(store: any, workspace: string, req?: any) {
  if (!workspace || workspace === 'local') return;
  const cfg = demoEnvConfig();
  const nowMs = Date.now();
  const recent = (guestMinuteWindows.get(workspace) || []).filter((ts) => nowMs - ts < 60_000);
  if (recent.length >= cfg.guestRpmLimit) {
    throw Error(`访客发送过于频繁，每分钟最多 ${cfg.guestRpmLimit} 次请求，请稍后再试。`);
  }
  const startOfDay = new Date();
  startOfDay.setHours(0, 0, 0, 0);
  const dailyCount =
    store.get(
      'SELECT count(*) AS count FROM turns WHERE workspace=? AND created>=?',
      workspace,
      startOfDay.getTime(),
    )?.count ?? 0;
  if (dailyCount >= cfg.guestDailyLimit) {
    throw Error(`今日访客免费体验次数已达上限（${cfg.guestDailyLimit} 轮/日），欢迎明天再来或在设置中填入自有 API Key。`);
  }
  if (req) {
    const ipKey = `ipDaily:${todayKey()}:${clientIpHash(req)}`;
    const ipCount = Number(store.setting(DEMO_BUDGET_WORKSPACE, ipKey, 0)) || 0;
    if (ipCount >= cfg.ipDailyLimit) {
      throw Error(`当前网络今日访客体验次数已达上限（${cfg.ipDailyLimit} 轮/日），请明天再来或在设置中填入自有 API Key。`);
    }
    store.setSetting(DEMO_BUDGET_WORKSPACE, ipKey, ipCount + 1);
  }
  recent.push(nowMs);
  guestMinuteWindows.set(workspace, recent);
}

// In-memory ephemeral API key vault for guest workspaces (never persisted to SQLite disk).
const guestEphemeralKeys = new Map<string, string>();

export function setGuestEphemeralKey(workspace: string, connectionId: string, apiKey: string) {
  if (!workspace || workspace === 'local') return;
  guestEphemeralKeys.set(`${workspace}:${connectionId}`, apiKey);
}

export function getGuestEphemeralKey(workspace: string, connectionId: string): string {
  if (!workspace || workspace === 'local') return '';
  return guestEphemeralKeys.get(`${workspace}:${connectionId}`) || '';
}

export function hasGuestEphemeralKey(workspace: string, connectionId: string): boolean {
  return !!getGuestEphemeralKey(workspace, connectionId);
}

export function clearGuestEphemeralKeys(store: any, workspace: string): number {
  if (!workspace || workspace === 'local') return 0;
  let removed = 0;
  const prefix = `${workspace}:`;
  for (const key of [...guestEphemeralKeys.keys()]) {
    if (key.startsWith(prefix)) {
      guestEphemeralKeys.delete(key);
      removed += 1;
    }
  }
  store.setSetting(workspace, 'apiConnections', []);
  return removed;
}
