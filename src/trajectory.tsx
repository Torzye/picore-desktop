import React, { useEffect, useMemo, useState } from 'react';
import { Clock3, Layers3, Search, Workflow, X } from 'lucide-react';
import { IconButton, toolName } from './ui';
import { overlapsTimeline, timelineLayout } from './trajectory-timeline.ts';
import { TrajectoryViewport } from './trajectory-viewport';

const label = { input: '用户', context: '上下文', model: '助手', tool: '工具', system: '状态' };
const planStatusLabel = { pending: '待办', in_progress: '进行中', completed: '已完成' };
const eventName = {
  'turn.queued': '加入队列',
  'turn.started': '开始运行',
  'turn.steered': '用户中途插话',
  'turn.completed': '完成运行',
  'turn.failed': '运行失败',
  'turn.cancelled': '取消运行',
  'turn.paused': '暂停运行',
  'driver.receipt': '引擎回执',
  'permissions.snapshot': '本轮权限',
  'context.compacted': '上下文已整理',
  'context.recalled': '跨会话召回',
  'memory.extracted': '已提炼私有记忆',
  'approval.required': '请求审批',
  'approval.resolved': '审批处理完成',
  'approval.auto_granted': '按授权范围自动放行',
  'privacy.redacted': '本地隐私脱敏',
};
const short = (v) => (typeof v === 'string' ? v : v == null ? '' : JSON.stringify(v));
const formatTime = (t) =>
  new Date(t).toLocaleTimeString('zh-CN', {
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
const elapsed = (from, to) =>
  to == null
    ? '进行中'
    : to - from < 1000
      ? Math.max(0, to - from) + ' ms'
      : ((to - from) / 1000).toFixed(1) + ' s';

export function traceRecords(chat) {
  const rows = [],
    streams = new Map(),
    pending = new Map(),
    completed = new Map();
  const turns = new Map((chat.turns || []).map((t) => [t.id, t]));
  for (const m of chat.messages) {
    if (m.role === 'assistant') {
      completed.set(m.turn_id, m);
      continue;
    }
    rows.push({
      id: m.id,
      turn: m.turn_id,
      kind: m.role === 'system' ? 'system' : 'input',
      title: m.role === 'system' ? '团队协作' : '',
      text: m.content,
      start: m.created,
      end: m.created,
    });
  }
  for (const e of chat.events) {
    const p = e.payload || {};
    const nativeItem = ['agentMessage', 'reasoning'].includes(p.item?.type) ? p.item : null;
    if (
      p.streamKind === 'assistant_text' ||
      e.kind === 'model.started' ||
      e.kind === 'model.finished' ||
      nativeItem
    ) {
      const key = e.turn_id + ':' + (p.itemId || nativeItem?.id || 'assistant');
      let row = streams.get(key);
      if (!row) {
        row = {
          id: key,
          turn: e.turn_id,
          kind: 'model',
          title: nativeItem?.type === 'reasoning' ? '推理' : '',
          start: e.created,
          end: e.created,
          text: '',
        };
        streams.set(key, row);
        rows.push(row);
      }
      if (e.kind === 'item.completed' && nativeItem?.type === 'agentMessage' && nativeItem.text)
        row.text = nativeItem.text;
      if (p.streamKind === 'assistant_text') {
        row.text = e.kind === 'content.snapshot' ? p.text || '' : row.text + (p.text || '');
      }
      row.end = e.created;
      continue;
    }
    if (e.kind.startsWith('context.')) {
      rows.push({
        id: 'event:' + e.seq,
        turn: e.turn_id,
        kind: 'context',
        title:
          e.kind === 'context.injected'
            ? '工作区上下文'
            : e.kind === 'context.usage'
              ? '上下文用量'
              : eventName[e.kind] || '上下文更新',
        text:
          p.text ||
          (e.kind === 'context.usage' ? p.used + ' / ' + (p.contextWindow || '—') + ' 标记'
            : e.kind === 'context.recalled' ? `${p.notes.length} 条记忆 · ${p.passages.length} 段旧对话` : ''),
        start: e.created,
        end: e.created,
        details: e.kind === 'context.injected' ? null : p,
      });
      continue;
    }
    if (e.kind === 'subagent.start' || e.kind === 'subagent.end') {
      const group = e.turn_id + ':subagent';
      const key = e.turn_id + ':sub:' + p.subagentId;
      if (e.kind === 'subagent.start') {
        const row = {
          id: 'sub:' + e.seq,
          turn: e.turn_id,
          kind: 'tool',
          title: `子智能体 · ${p.role || p.subagentId}`,
          start: e.created,
          args: { workspaceMode: p.workspaceMode, prompt: p.prompt },
          call: key,
        };
        const waiting = pending.get(group) || [];
        waiting.push(row);
        pending.set(group, waiting);
        rows.push(row);
      } else {
        const waiting = pending.get(group) || [];
        const idx = waiting.findIndex((row) => row.call === key);
        const result = {
          status: p.status,
          elapsedMs: p.elapsedMs,
          toolCallCount: p.toolCallCount,
          ...(p.changedFiles?.length ? { changedFiles: p.changedFiles } : {}),
          ...(p.error ? { error: p.error } : {}),
        };
        if (idx >= 0) {
          const [row] = waiting.splice(idx, 1);
          Object.assign(row, { end: e.created, result });
        } else {
          rows.push({
            id: 'sub:' + e.seq,
            turn: e.turn_id,
            kind: 'tool',
            title: `子智能体 · ${p.role || p.subagentId}`,
            start: e.created,
            end: e.created,
            result,
          });
        }
      }
      continue;
    }
    if (e.kind === 'tool.start' || e.kind === 'tool.end') {
      if (p.name === 'update_plan' && e.kind === 'tool.end' && p.result?.saved) {
        const plan = p.result.plan;
        rows.push({
          id: 'plan:' + e.seq,
          turn: e.turn_id,
          kind: 'system',
          title: '任务计划',
          text: plan.map(({ step, status }) => `[${planStatusLabel[status]}] ${step}`).join('\n'),
          start: e.created,
          end: e.created,
        });
        continue;
      }
      if (p.name === 'update_plan' && e.kind === 'tool.start') continue;
      const group = e.turn_id + ':' + p.name;
      const key = p.callId ? e.turn_id + ':' + p.callId : null;
      if (e.kind === 'tool.start') {
        const row = {
          id: 'tool:' + e.seq,
          turn: e.turn_id,
          kind: 'tool',
          title: toolName[p.name] || p.name,
          start: e.created,
          args: p.args,
          call: key,
        };
        const waiting = pending.get(group) || [];
        waiting.push(row);
        pending.set(group, waiting);
        rows.push(row);
      } else {
        const waiting = pending.get(group) || [];
        const idx = key ? waiting.findIndex((row) => row.call === key) : waiting.length ? 0 : -1;
        if (idx >= 0) {
          const [row] = waiting.splice(idx, 1);
          Object.assign(row, { end: e.created, result: p.result });
        } else
          rows.push({
            id: 'tool:' + e.seq,
            turn: e.turn_id,
            kind: 'tool',
            title: toolName[p.name] || p.name,
            start: e.created,
            end: e.created,
            result: p.result,
          });
      }
      continue;
    }
    if (eventName[e.kind] || e.kind === 'status')
      rows.push({
        id: 'event:' + e.seq,
        turn: e.turn_id,
        kind: 'system',
        title: eventName[e.kind] || '运行状态',
        text: (e.kind !== 'turn.completed' && p.text) || p.error || '',
        start: e.created,
        end: e.created,
        details: p,
      });
  }
  for (const [turn, m] of completed) {
    const final = [...streams.values()].find(
      (r) => r.turn === turn && r.text.trim() === m.content.trim(),
    );
    if (!final)
      rows.push({
        id: m.id,
        turn,
        kind: 'model',
        title: '',
        text: m.content,
        start: m.created,
        end: m.created,
      });
  }
  for (const row of rows) {
    if (row.kind === 'tool' && row.end == null && turns.get(row.turn)?.finished)
      row.incomplete = true;
  }
  return rows.sort((a, b) => a.start - b.start);
}

function groupTurns(records, turns) {
  const groups = new Map();
  const turnNumbers = new Map(turns.map((turn, i) => [turn.id, i + 1]));
  for (const row of records) {
    const id = turnNumbers.has(row.turn) ? row.turn : row.id;
    if (!groups.has(id)) groups.set(id, { id, number: turnNumbers.get(id), rows: [] });
    groups.get(id).rows.push(row);
  }
  return [...groups.values()];
}

function ledgerEntries(rows, hideCalls) {
  if (!hideCalls) return rows;
  const entries = [];
  for (const row of rows) {
    const last = entries.at(-1);
    if (row.kind !== 'tool') entries.push(row);
    else if (last?.calls) last.calls.push(row);
    else entries.push({ id: 'calls:' + row.id, calls: [row] });
  }
  return entries;
}

export function Trajectory({ chat, onSourceThread }) {
  const [query, setQuery] = useState('');
  const [laneFilter, setLaneFilter] = useState<any>(null);
  const [equalSteps, setEqualSteps] = useState(false);
  const [collapseTurns, setCollapseTurns] = useState(false);
  const [hideCalls, setHideCalls] = useState(false);
  const [selected, setSelected] = useState<any>(null);
  const [range, setRange] = useState<any>(null);
  const [limit, setLimit] = useState(100);
  const records = useMemo(() => traceRecords(chat), [chat.messages, chat.events, chat.turns]);
  const marks = useMemo(() => timelineLayout(records, equalSteps), [records, equalSteps]);
  const groups = useMemo(() => groupTurns(records, chat.turns || []), [records, chat.turns]);
  const needle = query.trim().toLowerCase();
  const matches = (row) => {
    if (laneFilter && !laneFilter.kinds.includes(row.kind)) return false;
    return (
      !needle ||
      [label[row.kind], row.title, row.text, short(row.args), short(row.result)].some((value) =>
        value?.toLowerCase().includes(needle),
      )
    );
  };
  const matchingRows = records.filter(matches);
  const visible = new Set(matchingRows.slice(-limit).map((row) => row.id));
  const inspected = records.find((row) => row.id === selected);
  const rangeIds = useMemo(
    () =>
      range &&
      new Set(marks.filter((mark) => overlapsTimeline(mark, range)).map(({ row }) => row.id)),
    [marks, range],
  );
  const rangeClass = (rows) =>
    rangeIds && !rows.some((row) => rangeIds.has(row.id)) ? ' trace-outside-range' : '';

  useEffect(() => {
    if (!selected) return;
    const close = (e) => {
      if (e.key === 'Escape') setSelected(null);
    };
    document.addEventListener('keydown', close);
    return () => document.removeEventListener('keydown', close);
  }, [selected]);

  function jump(row) {
    setLaneFilter(null);
    setQuery('');
    setLimit(records.length);
    setSelected(row.id);
    requestAnimationFrame(() => {
      const target =
        document.getElementById('trace-' + row.id) ||
        document.getElementById('trace-turn-' + row.turn);
      target?.scrollIntoView({ block: 'nearest' });
    });
  }

  function selectRange(next) {
    setRange(next);
    if (!next) return;
    const first = marks.find((mark) => matches(mark.row) && overlapsTimeline(mark, next));
    if (!first) return;
    setLimit(records.length);
    requestAnimationFrame(() => {
      const target =
        document.getElementById('trace-' + first.row.id) ||
        document.getElementById('trace-turn-' + first.row.turn);
      target?.scrollIntoView({ block: 'nearest' });
    });
  }

  function renderRow(row) {
    return (
      <button
        key={row.id}
        type="button"
        id={'trace-' + row.id}
        className={'trajectory-row' + (selected === row.id ? ' active' : '') + rangeClass([row])}
        onClick={() => setSelected(selected === row.id ? null : row.id)}
      >
        <time>{formatTime(row.start)}</time>
        <span className={'trace-type ' + row.kind}>{label[row.kind]}</span>
        {row.title && <strong>{row.title}</strong>}
        <span className="trace-preview">
          {row.text || short(row.args)}
          {row.result !== undefined && (
            <>
              {row.args !== undefined && <span className="trace-result-arrow"> → </span>}
              {short(row.result)}
            </>
          )}
        </span>
        {row.kind === 'tool' && (
          <small>{row.incomplete ? '未记录结果' : elapsed(row.start, row.end)}</small>
        )}
      </button>
    );
  }

  return (
    <section className="trajectory" aria-label="会话轨迹">
      <div className="trajectory-toolbar">
        <div className="trajectory-switches" role="group" aria-label="轨迹显示">
          <button
            type="button"
            aria-pressed={equalSteps}
            title="切换为等宽步骤"
            onClick={() => {
              setEqualSteps(!equalSteps);
              setRange(null);
            }}
          >
            <Clock3 size={13} />
            时长
          </button>
          <button
            type="button"
            aria-pressed={collapseTurns}
            title="折叠每一轮详情"
            onClick={() => setCollapseTurns(!collapseTurns)}
          >
            <Layers3 size={13} />
            轮次
          </button>
          <button
            type="button"
            aria-pressed={hideCalls}
            title="收起工具调用详情"
            onClick={() => setHideCalls(!hideCalls)}
          >
            <Workflow size={13} />
            调用
          </button>
        </div>
        <label className="trajectory-search">
          <Search size={14} />
          <input
            aria-label="搜索轨迹"
            placeholder="搜索轨迹"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setLimit(100);
            }}
          />
        </label>
      </div>
      {marks.length > 0 && (
        <TrajectoryViewport
          key={equalSteps ? 'steps' : 'duration'}
          marks={marks}
          range={range}
          onRangeChange={selectRange}
          onJump={jump}
          markLabel={(row) => (row.title || label[row.kind]) + ' · ' + formatTime(row.start)}
          laneFilter={laneFilter}
          onLaneChange={setLaneFilter}
        />
      )}
      <span className="sr-only" aria-live="polite">
        {rangeIds && '已选中 ' + rangeIds.size + ' 条轨迹'}
      </span>
      <div className="trajectory-body">
        <div className="trajectory-ledger">
          {!matchingRows.length && (
            <p className="trajectory-empty">
              {records.length ? '没有匹配的记录' : '这段对话还没有轨迹记录'}
            </p>
          )}
          {matchingRows.length > limit && (
            <button className="trajectory-older" onClick={() => setLimit(limit + 100)}>
              显示更早的记录
            </button>
          )}
          {groups.map((group) => {
            const rows = group.rows.filter((row) => visible.has(row.id));
            if (!rows.length) return null;
            const first = group.rows.find((row) => row.kind === 'input') || rows[0];
            const callCount = group.rows.filter((row) => row.kind === 'tool').length;
            const stepCount = group.rows.length - callCount - 1;
            return (
              <div className="trace-turn-group" key={group.id} id={'trace-turn-' + group.id}>
                {group.number && <div className="trajectory-turn">第 {group.number} 轮</div>}
                {group.number && collapseTurns ? (
                  <>
                    {renderRow(first)}
                    {(stepCount > 0 || callCount > 0) && (
                      <div className={'trace-call-summary' + rangeClass(group.rows)}>
                        … {stepCount} 个步骤 · {callCount} 个工具调用
                      </div>
                    )}
                  </>
                ) : (
                  ledgerEntries(rows, hideCalls).map((entry) =>
                    entry.calls ? (
                      <div
                        className={'trace-call-summary' + rangeClass(entry.calls)}
                        key={entry.id}
                      >
                        … {entry.calls.length} 个工具调用 ·{' '}
                        {[...new Set(entry.calls.map((call) => call.title))].join('、')}
                      </div>
                    ) : (
                      renderRow(entry)
                    ),
                  )
                )}
              </div>
            );
          })}
        </div>
        {inspected && (
          <aside className="trace-inspector">
            <header>
              <strong>{inspected.title || label[inspected.kind]}</strong>
              <IconButton label="关闭记录详情" onClick={() => setSelected(null)}>
                <X size={15} />
              </IconButton>
            </header>
            <p className="muted">
              {formatTime(inspected.start)}
              {inspected.kind === 'tool' &&
                ' · ' +
                  (inspected.incomplete ? '未记录结果' : elapsed(inspected.start, inspected.end))}
            </p>
            {inspected.text && <pre>{inspected.text}</pre>}
            {inspected.args !== undefined && (
              <>
                <h4>输入参数</h4>
                <pre>{JSON.stringify(inspected.args, null, 2)}</pre>
              </>
            )}
            {inspected.result !== undefined && (
              <>
                <h4>返回结果</h4>
                <pre>{JSON.stringify(inspected.result, null, 2)}</pre>
              </>
            )}
            {inspected.title === '跨会话召回' && (
              <ul className="trace-recall-sources">
                {[...inspected.details.notes, ...inspected.details.passages].map((source) => (
                  <li key={source.memory_id || source.message_id}>
                    {source.thread_id && onSourceThread
                      ? <button type="button" className="text-button" onClick={() => onSourceThread(source.thread_id)}>{source.title}</button>
                      : <strong>{source.title}</strong>}
                    {source.created && <small className="muted"> · {new Date(source.created).toLocaleDateString('zh-CN')}</small>}
                    <p>{source.content}</p>
                  </li>
                ))}
              </ul>
            )}
            {inspected.details && inspected.title !== '跨会话召回' && (
              <>
                <h4>事件数据</h4>
                <pre>{JSON.stringify(inspected.details, null, 2)}</pre>
              </>
            )}
          </aside>
        )}
      </div>
    </section>
  );
}
