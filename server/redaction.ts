import { createHash } from 'node:crypto';
import { id, now } from './store.ts';

export interface CustomSecret {
  id: string;
  label: string;
  value: string;
  created: number;
}

export interface RedactionConfig {
  enabled: boolean;
  rules: {
    email: boolean;
    phone: boolean;
    apiKey: boolean;
    custom: boolean;
  };
  customSecrets: CustomSecret[];
}

export interface RedactionStats {
  totalRedacted: number;
  requestCount: number;
  uniqueValues: number;
  byType: Record<string, number>;
  lastAt: number | null;
}

export function defaultRedactionConfig(): RedactionConfig {
  return {
    enabled: true,
    rules: {
      email: true,
      phone: true,
      apiKey: true,
      custom: true,
    },
    customSecrets: [],
  };
}

export function getRedactionConfig(store: any, workspace: string, botId: string): RedactionConfig {
  const saved = store.setting(workspace, 'redaction:' + botId, null);
  const base = defaultRedactionConfig();
  if (!saved || typeof saved !== 'object') return base;
  return {
    enabled: saved.enabled !== false,
    rules: {
      email: saved.rules?.email !== false,
      phone: saved.rules?.phone !== false,
      apiKey: saved.rules?.apiKey !== false,
      custom: saved.rules?.custom !== false,
    },
    customSecrets: Array.isArray(saved.customSecrets) ? saved.customSecrets : [],
  };
}

export function getRedactionStats(store: any, workspace: string, botId: string): RedactionStats {
  const saved = store.setting(workspace, 'redactionStats:' + botId, null);
  if (!saved || typeof saved !== 'object') {
    return { totalRedacted: 0, requestCount: 0, uniqueValues: 0, byType: {}, lastAt: null };
  }
  return {
    totalRedacted: Number(saved.totalRedacted) || 0,
    requestCount: Number(saved.requestCount) || 0,
    uniqueValues: Number(saved.uniqueValues) || 0,
    byType: saved.byType && typeof saved.byType === 'object' ? saved.byType : {},
    lastAt: saved.lastAt || null,
  };
}

export function recordRedactionStats(
  store: any,
  workspace: string,
  botId: string,
  count: number,
  byType: Record<string, number>,
  uniqueAdded = 0,
) {
  if (count <= 0) return;
  const cur = getRedactionStats(store, workspace, botId);
  const merged: Record<string, number> = { ...cur.byType };
  for (const [k, v] of Object.entries(byType)) {
    merged[k] = (Number(merged[k]) || 0) + (Number(v) || 0);
  }
  store.setSetting(workspace, 'redactionStats:' + botId, {
    totalRedacted: cur.totalRedacted + count,
    requestCount: cur.requestCount + 1,
    uniqueValues: cur.uniqueValues + uniqueAdded,
    byType: merged,
    lastAt: now(),
  });
}

export function maskSecretValue(value: string): string {
  const s = String(value || '');
  if (s.length <= 4) return '••••';
  return `${s.slice(0, 2)}••••${s.slice(-2)}`;
}

export function serializeRedactionForClient(config: RedactionConfig, stats: RedactionStats) {
  return {
    enabled: config.enabled,
    rules: config.rules,
    customSecrets: config.customSecrets.map((item) => ({
      id: item.id,
      label: item.label,
      masked: maskSecretValue(item.value),
      created: item.created,
    })),
    stats,
  };
}

export function updateRedactionConfig(store: any, workspace: string, botId: string, body: any) {
  const cur = getRedactionConfig(store, workspace, botId);
  const next: RedactionConfig = {
    enabled: typeof body?.enabled === 'boolean' ? body.enabled : cur.enabled,
    rules: {
      email: typeof body?.rules?.email === 'boolean' ? body.rules.email : cur.rules.email,
      phone: typeof body?.rules?.phone === 'boolean' ? body.rules.phone : cur.rules.phone,
      apiKey: typeof body?.rules?.apiKey === 'boolean' ? body.rules.apiKey : cur.rules.apiKey,
      custom: typeof body?.rules?.custom === 'boolean' ? body.rules.custom : cur.rules.custom,
    },
    customSecrets: [...cur.customSecrets],
  };
  if (body?.addSecret && typeof body.addSecret === 'object') {
    const label = String(body.addSecret.label || '').trim().slice(0, 60);
    const value = String(body.addSecret.value || '').trim().slice(0, 500);
    if (!label || value.length < 3) throw Error('敏感项名称不能为空，且内容至少 3 个字符');
    if (next.customSecrets.length >= 30) throw Error('单个 Bot 最多保存 30 条自定义脱敏条目');
    next.customSecrets.unshift({ id: id(), label, value, created: now() });
  }
  if (typeof body?.removeSecretId === 'string' && body.removeSecretId) {
    next.customSecrets = next.customSecrets.filter((item) => item.id !== body.removeSecretId);
  }
  store.setSetting(workspace, 'redaction:' + botId, next);
  return serializeRedactionForClient(next, getRedactionStats(store, workspace, botId));
}

function shortTag(prefix: string, raw: string): string {
  const digest = createHash('sha256').update(prefix + ':' + raw).digest('hex').slice(0, 8);
  return `{{${prefix}_${digest}}}`;
}

export function createRedactionSession(config: RedactionConfig) {
  const placeholderToReal = new Map<string, string>();
  const realToPlaceholder = new Map<string, string>();

  function register(prefix: string, raw: string): { token: string; isNew: boolean } {
    const existing = realToPlaceholder.get(raw);
    if (existing) return { token: existing, isNew: false };
    const token = shortTag(prefix, raw);
    realToPlaceholder.set(raw, token);
    placeholderToReal.set(token, raw);
    return { token, isNew: true };
  }

  function redact(input: string) {
    if (!config.enabled || !input) return { text: input, count: 0, uniqueAdded: 0, byType: {} as Record<string, number> };
    let text = input;
    let count = 0;
    let uniqueAdded = 0;
    const byType: Record<string, number> = {};

    const bump = (type: string, isNew: boolean) => {
      count += 1;
      if (isNew) uniqueAdded += 1;
      byType[type] = (byType[type] || 0) + 1;
    };

    if (config.rules.custom && config.customSecrets.length) {
      const sorted = [...config.customSecrets]
        .filter((s) => s.value && s.value.length >= 3)
        .sort((a, b) => b.value.length - a.value.length);
      for (const secret of sorted) {
        if (!text.includes(secret.value)) continue;
        const { token, isNew } = register('SECRET', secret.value);
        const parts = text.split(secret.value);
        const hits = parts.length - 1;
        if (hits > 0) {
          text = parts.join(token);
          for (let i = 0; i < hits; i++) bump('custom', i === 0 && isNew);
        }
      }
    }

    if (config.rules.apiKey) {
      text = text.replace(
        /\b(sk-[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|AIza[0-9A-Za-z_-]{20,}|xox[baprs]-[0-9A-Za-z-]{16,})\b/g,
        (match) => {
          const { token, isNew } = register('TOKEN', match);
          bump('apiKey', isNew);
          return token;
        },
      );
    }

    if (config.rules.email) {
      text = text.replace(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, (match) => {
        const { token, isNew } = register('EMAIL', match);
        bump('email', isNew);
        return token;
      });
    }

    if (config.rules.phone) {
      text = text.replace(/(?<![0-9A-Za-z])(1[3-9]\d{9})(?![0-9A-Za-z])/g, (match) => {
        const { token, isNew } = register('PHONE', match);
        bump('phone', isNew);
        return token;
      });
    }

    return { text, count, uniqueAdded, byType };
  }

  function restore(input: string): string {
    if (!input || placeholderToReal.size === 0) return input;
    return input.replace(/\{\{(EMAIL|PHONE|TOKEN|SECRET)_[a-f0-9]{8}\}\}/g, (match) => {
      return placeholderToReal.get(match) ?? match;
    });
  }

  return { redact, restore };
}
