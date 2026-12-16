import { parse } from './store.ts';

// These IDs are generated for work initiated by the harness rather than a private chat message.
export const directTurn = (alias) => `${alias}.parent_id IS NULL AND
  ${alias}.send_id NOT LIKE 'routine:%' AND ${alias}.send_id NOT LIKE 'manual:%' AND
  ${alias}.send_id NOT LIKE 'group:%' AND ${alias}.send_id NOT LIKE 'map:%' AND
  ${alias}.send_id NOT LIKE 'return:%'`;

export const privateThread = (alias) => `NOT EXISTS
  (SELECT 1 FROM chat_group_members WHERE thread_id=${alias}.id)
  AND NOT EXISTS (SELECT 1 FROM settings s WHERE s.workspace=${alias}.workspace
    AND s.key='thread:' || ${alias}.id AND json_extract(s.value,'$.trashed')=1)`;

export const visibleMemory = (alias) => `NOT EXISTS (
  SELECT 1 FROM memory_origins AS origin LEFT JOIN threads AS source ON source.id=origin.thread_id
  WHERE origin.memory_id=${alias}.id AND (
    source.id IS NULL OR NOT (${privateThread('source')})
    OR NOT EXISTS (SELECT 1 FROM messages WHERE id=origin.message_id)
  )
)`;

export function canRecall(store, turn) {
  return turn.workspace === 'local' && turn.engine === 'pi' && !turn.parent_id &&
    !/^(?:group|map|routine|manual|return):/.test(turn.send_id || '') &&
    !!store.get(`SELECT id FROM threads t WHERE id=? AND workspace=? AND ${privateThread('t')}`, turn.thread_id, turn.workspace) &&
    parse(store.get("SELECT permissions FROM bots WHERE id=? AND workspace=?", turn.bot_id, turn.workspace)?.permissions, {}).session_search !== 'deny';
}

const common = new Set(['上次', '之前', '请问', '为什么', '这个', '那个', '怎么', '如何', '我们', '一下',
  '帮我', '你好', '谢谢', 'the', 'that', 'about', 'what', 'from', 'with', 'please', 'earlier']);
const segmenter = new Intl.Segmenter('zh', { granularity: 'word' });

function queryTerms(text, exact) {
  const clean = text.normalize('NFKC').trim().slice(0, 600);
  if (exact) return clean ? [clean] : [];
  const latin = clean.match(/[a-z\d][a-z\d_.-]+/gi) || [];
  const words = [...segmenter.segment(clean)].filter(({ isWordLike, segment }) =>
    isWordLike && /\p{Script=Han}/u.test(segment)).map(({ segment }) => segment);
  return [...new Set([...latin, ...words].map((word) => word.toLowerCase()))]
    .filter((word) => word.length >= 2 && !common.has(word)).slice(0, 12);
}

const fts = (terms) => terms.filter((term) => Array.from(term).length >= 3)
  .map((term) => '"' + term.replaceAll('"', '""') + '"').join(' OR ');

export function redactMemoryText(text) {
  return text
    .replace(/-----BEGIN [^-\n]*PRIVATE KEY-----[\s\S]*?-----END [^-\n]*PRIVATE KEY-----/g, '[已省略密钥]')
    .replace(/\b(?:sk-[\w-]{12,}|gh[pousr]_[\w-]{12,}|github_pat_[\w-]{12,}|Bearer\s+[\w.+/=-]{8,})/gi, '[已省略凭据]')
    .replace(/((?:api[_ -]?key|password|access[_ -]?token|secret|密码|密钥)[\s"'\x60]*[:=：]\s*["'\x60]?)[^\s"',，;\x60]+/gi, '$1[已省略]');
}

function excerpt(value, terms, max) {
  const text = redactMemoryText(value).replace(/\s+/g, ' ').trim();
  const lower = text.toLowerCase();
  const hit = terms.map((term) => lower.indexOf(term.toLowerCase())).filter((at) => at >= 0).sort((a, b) => a - b)[0];
  const start = Math.max(0, (hit ?? 0) - 80);
  return (start ? '…' : '') + text.slice(start, start + max) + (start + max < text.length ? '…' : '');
}

export function searchHistory(store, turn, query, { automatic = false } = {}) {
  const terms = queryTerms(query, !automatic);
  if (!terms.length) return [];
  const match = fts(terms);
  const base = `
    SELECT m.id AS message_id, m.thread_id, m.turn_id, m.role,m.content,m.created,t.title
    FROM messages m JOIN threads t ON t.id=m.thread_id AND t.workspace=m.workspace
    JOIN turns task ON task.id=m.turn_id AND task.thread_id=t.id
    WHERE m.workspace=? AND t.bot_id=? AND ${privateThread('t')} AND ${directTurn('task')}
      AND task.status='completed' AND m.role IN ('user','assistant')`;
  const exclude = automatic ? ' AND t.id<>?' : '';
  const scope = [turn.workspace, turn.bot_id, ...(automatic ? [turn.thread_id] : [])];
  const indexed = match ? store.all(base + exclude + `
    AND m.rowid IN (SELECT rowid FROM messages_recall WHERE messages_recall MATCH ?)
    ORDER BY m.created DESC LIMIT 100`, ...scope, match) : [];
  const shortTerms = terms.filter((term) => Array.from(term).length < 3);
  const recent = store.all(base + exclude + ' ORDER BY m.created DESC LIMIT 240', ...scope);
  const candidates = new Map(indexed.map((item) => [item.message_id, item]));
  for (const item of recent) {
    if (terms.some((term) => item.title.toLowerCase().includes(term.toLowerCase())) ||
        shortTerms.some((term) => item.content.toLowerCase().includes(term.toLowerCase())))
      candidates.set(item.message_id, item);
  }
  const ranked = [...candidates.values()].map((item) => {
    const title = item.title.toLowerCase(), content = item.content.toLowerCase();
    return { item, score: terms.reduce((score, term) => score +
      (title.includes(term.toLowerCase()) ? 3 : 0) + (content.includes(term.toLowerCase()) ? 1 : 0), 0) };
  }).filter(({ score }) => score >= (automatic && terms.length > 3 ? 2 : 1))
    .sort((a, b) => b.score - a.score || b.item.created - a.item.created);
  const seen = new Set();
  return ranked.filter(({ item }) => {
    if (!automatic) return true;
    if (seen.has(item.thread_id)) return false;
    seen.add(item.thread_id);
    return true;
  }).slice(0, automatic ? 2 : 12).map(({ item }) => ({
    ...item, title: redactMemoryText(item.title), content: excerpt(item.content, terms, automatic ? 650 : 2600),
  }));
}

export function recallForTurn(store, turn) {
  if (!canRecall(store, turn)) return null;
  const terms = queryTerms(turn.input, false);
  if (!terms.length) return null;
  const match = fts(terms);
  const notes = store.all(`
    SELECT m.*, o.thread_id,o.turn_id,o.message_id FROM memories m
    LEFT JOIN memory_origins o ON o.memory_id=m.id
    WHERE m.workspace=? AND (m.scope<>'private' OR m.bot_id=?) AND ${visibleMemory('m')}
    AND (m.rowid IN (SELECT rowid FROM memories_recall WHERE memories_recall MATCH ?)
      OR m.rowid IN (SELECT rowid FROM memories WHERE workspace=? AND (scope<>'private' OR bot_id=?) ORDER BY updated DESC LIMIT 100))
    ORDER BY updated DESC LIMIT 200`, turn.workspace, turn.bot_id, match || '""', turn.workspace, turn.bot_id)
    .map((item) => ({
      item, score: terms.reduce((score, term) => score +
        (item.title.toLowerCase().includes(term) ? 3 : 0) + (item.content.toLowerCase().includes(term) ? 1 : 0), 0),
    })).filter(({ score }) => score >= (terms.length > 3 ? 2 : 1))
    .sort((a, b) => b.score - a.score || b.item.updated - a.item.updated).slice(0, 3)
    .map(({ item }) => ({
      memory_id: item.id, thread_id: item.thread_id, turn_id: item.turn_id, message_id: item.message_id,
      title: redactMemoryText(item.title), content: excerpt(item.content, terms, 420), created: item.updated,
    }));
  const passages = searchHistory(store, turn, turn.input, { automatic: true });
  return notes.length || passages.length ? { notes, passages } : null;
}
