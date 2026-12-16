import React, { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  ChevronDown,
  ChevronRight,
  Check,
  LoaderCircle,
  FileText,
  Database,
  Users,
  Search,
  Clock3,
  ShieldCheck,
  HelpCircle,
  ArrowUpRight,
  Square,
  Compass,
  Feather,
} from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { mascotBodies, mascotExpressions, mascotFace } from '../shared/mascots.ts';
import { MascotArtwork } from './mascot-art';
import { cliProviders } from '../shared/cli-providers.ts';
export function ChiefCrown({ size = 14, className, 'aria-label': label }) {
  return <img src="/picore-chief.svg" className={className} width={size} height={size}
    alt={label || ''} style={{ flexShrink: 0, verticalAlign: 'middle' }} />;
}
export const engineName = {
  unconfigured: '未设置模型',
  pi: 'Pi Durable',
  ...Object.fromEntries(Object.entries(cliProviders).map(([id, provider]) => [id, provider.name])),
};
export const scopeName = {
  profile: '用户画像',
  longterm: '长期记忆',
  private: 'Bot 私有',
  shared: '团队共享',
};
export const statusName = {
  queued: '排队中',
  running: '正在工作',
  waiting_approval: '等待你确认',
  completed: '已完成',
  failed: '未完成',
  paused: '已暂停',
  interrupted: '等待恢复',
  cancelled: '已取消',
};
export const toolName = {
  read: '读取工作区文件',
  write: '写入工作区文件',
  edit: '编辑工作区文件',
  bash: '运行 Bash 命令',
  update_plan: '更新任务计划',
  ask_user: '向你提问',
  plugin_install: '安装扩展插件',
  skill_install: '安装全局技能',
  mcp_connect: '接入 MCP 服务器',
  local_browser_open_url: '在本机浏览器打开网页',
  local_browser_snapshot: '读取本机浏览器页面',
  local_browser_navigate: '在本机浏览器切换网址',
  local_browser_click: '点击网页元素',
  local_browser_type: '在网页中输入文字',
  local_browser_fill_form: '填写网页表单',
  local_browser_select_option: '在网页选择选项',
  local_browser_press_key: '在浏览器中按键',
  local_browser_take_screenshot: '截取浏览器画面',
  local_browser_tabs: '查看或切换浏览器标签页',
  local_desktop_ax: '查看或操作 Windows 窗口控件',
  local_desktop_gui: '查看桌面或使用键鼠',
  local_desktop_list_apps: '查找 Windows 应用',
  local_desktop_launch_app: '打开 Windows 应用',
  local_desktop_list_windows: '查看 Windows 窗口列表',
  local_desktop_get_window_state: '读取窗口内容',
  local_desktop_get_desktop_state: '查看 Windows 桌面',
  local_desktop_bring_to_front: '将窗口切换到前台',
  local_desktop_click: '点击 Windows 控件',
  local_desktop_double_click: '双击 Windows 控件',
  local_desktop_drag: '拖动 Windows 控件',
  local_desktop_type_text: '在 Windows 窗口中输入文字',
  local_desktop_press_key: '在 Windows 窗口中按键',
  local_desktop_hotkey: '在 Windows 窗口中使用快捷键',
  local_desktop_scroll: '滚动 Windows 窗口',
  dsh_read: 'DSH · 读取任务文件',
  dsh_write: 'DSH · 写入或编辑任务文件',
  memory_search: '读取相关记忆',
  memory_save: '保存记忆',
  artifact_create: '保存文档',
  app_create: '保存网页应用',
  team_list: '查看团队成员',
  delegate_task: '分派任务',
  run_subagents: '并行派生临时子智能体',
  routine_create: '创建定时自动化任务',
  session_search: '检索历史对话',
  current_time: '读取当前时间',
};
export const time = (t) =>
  new Date(t).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
export const botPalette = {
  gray: '#606773',
  green: '#008b52',
  blue: '#0662c9',
  red: '#bd3d50',
  orange: '#aa5716',
  purple: '#7249ae',
  cyan: '#08778d',
  pink: '#ac3569',
  yellow: '#886419',
  teal: '#087968',
  coral: '#b84942',
  silver: '#707985',
};
export const botColor = (bot) => botPalette[bot?.color] || botPalette.gray;

export function Avatar({ bot, size = 38 }) {
  const profile = bot?.profile || {};
  const hasImage = profile.avatarVersion && profile.avatarSource !== 'mascot';
  const shape = hasImage ? profile.shape || 'mascot' : 'mascot';
  const body =
    profile.body ||
    (bot?.avatar === 'compass' ? 'orbit' : bot?.avatar === 'feather' ? 'core' : 'mochi');
  const expression =
    profile.expression ||
    (bot?.avatar === 'compass' ? 'curious' : bot?.avatar === 'feather' ? 'sparkle' : 'smile');
  const face = mascotFace(profile.face, body);
  const usesNewBody = Object.hasOwn(mascotBodies, body);
  const usesNewFace = Object.hasOwn(mascotExpressions, expression);
  return (
    <span
      aria-hidden="true"
      className={'bot-avatar shape-' + shape}
      style={{
        width: size,
        height: size,
        '--mascot-color': botColor(bot),
        '--art-ink': bot?.color && bot.color !== 'gray' ? botColor(bot) : '#121212',
        '--face': face === 'black' ? '#121212' : '#fff',
        '--mascot-pupil': botColor(bot),
      }}
    >
      {hasImage ? (
        <img alt="" src={'/api/bots/' + bot.id + '/avatar?v=' + profile.avatarVersion} />
      ) : usesNewBody ? (
        <MascotArtwork body={body} expression={expression} face={face} />
      ) : (
        <span className={'mascot-body body-' + body + ' expression-' + expression}>
          {usesNewFace ? (
            <MascotArtwork expression={expression} face={face} />
          ) : (
            <>
              <i />
              <i />
              <b />
            </>
          )}
        </span>
      )}
    </span>
  );
}
export function IconButton({ label, children, onClick, className = '', ...props }) {
  return (
    <button
      type="button"
      className={`icon-button ${className}`}
      title={label}
      aria-label={label}
      onClick={onClick}
      {...props}
    >
      {children}
    </button>
  );
}
export function Markdown({ children }) {
  return (
    <div className="markdown">
      <ReactMarkdown remarkPlugins={[remarkGfm]}>{children || ''}</ReactMarkdown>
    </div>
  );
}
export function Modal({ title, children, onClose, wide = false, className = '' }) {
  const ref = useRef();
  useEffect(() => {
    const previous = document.activeElement;
    const focusable = () =>
      Array.from(
        ref.current?.querySelectorAll('button,input,textarea,select,a[href],summary') || [],
      ).filter((x) => !x.disabled && x.closest('[aria-modal="true"]') === ref.current && x.getClientRects().length);
    focusable()[0]?.focus();
    const onKey = (e) => {
      const dialogs = document.querySelectorAll('[aria-modal="true"]');
      if (dialogs[dialogs.length - 1] !== ref.current) return;
      if (e.key === 'Escape') onClose();
      if (e.key === 'Tab') {
        const list = focusable();
        if (e.shiftKey && document.activeElement === list[0]) {
          e.preventDefault();
          list.at(-1)?.focus();
        } else if (!e.shiftKey && document.activeElement === list.at(-1)) {
          e.preventDefault();
          list[0]?.focus();
        }
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      previous?.focus();
    };
  }, []);
  return createPortal(
    <div
      className="modal-scrim"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <section
        className={`modal ${wide ? 'wide' : ''} ${className}`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        ref={ref}
      >
        <header>
          <h2>{title}</h2>
          <IconButton label="关闭" onClick={onClose}>
            <X size={19} />
          </IconButton>
        </header>
        {children}
      </section>
    </div>,
    document.body,
  );
}
export function Empty({ icon: Icon = FileText, title, children }) {
  return (
    <div className="empty">
      <Icon size={30} strokeWidth={1.3} />
      <h3>{title}</h3>
      <p>{children}</p>
    </div>
  );
}
const categoryActionLabel: Record<string, string> = {
  explore: '已探索文件',
  edit: '已编辑文件',
  command: '已执行命令',
  subagent: '已调用子智能体',
  other: '已调用工具',
};

function inferToolCategory(name: string): string {
  const n = String(name || '').toLowerCase();
  if (/^(read|grep|glob|find|list|search|session_search|memory_search|team_list|shared_skill_read|background_browser_)/.test(n)) return 'explore';
  if (/^(write|edit|artifact_create|app_create|memory_save|routine_create|skill_install|plugin_install)/.test(n)) return 'edit';
  if (/^(bash|shell|exec|run|command|mcp_connect)/.test(n)) return 'command';
  if (n.includes('subagent') || n.includes('delegate')) return 'subagent';
  return 'other';
}

function formatDuration(sec: number): string {
  if (sec < 60) return `${sec}s`;
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return s > 0 ? `${m}m ${s}s` : `${m}m`;
}

export function Process({ turn, events, onControl }) {
  const live = ['running', 'queued', 'waiting_approval'].includes(turn.status);
  const [open, setOpen] = useState(live),
    [planOpen, setPlanOpen] = useState(live),
    [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({}),
    [showReasoning, setShowReasoning] = useState(false),
    [clock, setClock] = useState(Date.now());
  const wasLive = useRef(live);
  useEffect(() => {
    if (wasLive.current && !live) {
      setOpen(false);
      setPlanOpen(false);
      setShowReasoning(false);
    }
    if (!wasLive.current && live) {
      setOpen(true);
      setPlanOpen(true);
    }
    wasLive.current = live;
  }, [live]);
  useEffect(() => {
    if (!live) return;
    const timer = setInterval(() => setClock(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [live]);
  const seconds = Math.max(
    1,
    Math.round(((turn.finished || clock) - (turn.started || turn.created)) / 1000),
  );

  // Extract plan steps, reasoning blocks, and interleaved timeline blocks (tool groups, milestones, stage text)
  const reasoning = new Map<string, string>();
  const assistantByItem = new Map<string, { text: string; firstSeq: number }>();
  const endedCalls = new Set<string>();
  let planSteps: Array<{ step: string; status: string }> = [];

  for (const e of events) {
    const p = e.payload || {};
    if (e.kind === 'tool.end' && p.callId) endedCalls.add(p.callId);
    if (e.kind === 'plan.updated' && Array.isArray(p.steps) && p.steps.length) {
      planSteps = p.steps;
    } else if (e.kind === 'tool.start' && p.name === 'update_plan' && Array.isArray(p.args?.plan)) {
      planSteps = p.args.plan;
    }
    if (
      (e.kind === 'content.delta' || e.kind === 'content.snapshot') &&
      p.streamKind === 'reasoning_text'
    ) {
      const key = String(p.itemId || 'reasoning');
      reasoning.set(
        key,
        e.kind === 'content.snapshot' ? p.text : (reasoning.get(key) || '') + p.text,
      );
    }
    if (
      (e.kind === 'content.delta' || e.kind === 'content.snapshot') &&
      p.streamKind === 'assistant_text'
    ) {
      const key = String(p.itemId || 'answer');
      const prev = assistantByItem.get(key);
      const nextText = e.kind === 'content.snapshot' ? p.text : (prev?.text || '') + p.text;
      assistantByItem.set(key, { text: nextText, firstSeq: prev ? prev.firstSeq : e.seq });
    }
  }

  // Last assistant item is rendered as the main final reply bubble in main.tsx; earlier items are intermediate stage updates!
  const assistantKeys = [...assistantByItem.keys()];
  const finalAssistantKey = assistantKeys[assistantKeys.length - 1];

  type TimelineItem =
    | { kind: 'tools'; id: string; items: Array<{ id: number; name: string; label: string; category: string; detail?: string; done: boolean }> }
    | { kind: 'milestone'; id: number; text: string; detail?: string }
    | { kind: 'stage_text'; id: string; text: string };

  const timeline: TimelineItem[] = [];
  const emittedTextKeys = new Set<string>();

  const pushTool = (e: any) => {
    const p = e.payload || {};
    if (p.name === 'update_plan') return; // Plan updates are shown in the dedicated Plan Checklist pill!
    const category = p.category || inferToolCategory(p.name);
    const detail =
      p.summary ||
      p.args?.title ||
      p.args?.path ||
      p.args?.slug ||
      p.args?.name ||
      (typeof p.args?.command === 'string' ? p.args.command.slice(0, 56) : '') ||
      '';
    const entry = {
      id: e.seq,
      name: p.name,
      label: toolName[p.name] || p.name,
      category,
      detail: detail ? String(detail) : undefined,
      done: p.callId ? endedCalls.has(p.callId) : !live,
    };
    const last = timeline[timeline.length - 1];
    if (last && last.kind === 'tools') {
      last.items.push(entry);
    } else {
      timeline.push({ kind: 'tools', id: `tg-${e.seq}`, items: [entry] });
    }
  };

  for (const e of events) {
    const p = e.payload || {};
    if (e.kind === 'tool.start') {
      pushTool(e);
    } else if (e.kind === 'subagent.end') {
      timeline.push({
        kind: 'milestone',
        id: e.seq,
        text: `子智能体任务已完成${p.role ? ` · ${p.role}` : ''}`,
      });
    } else if (e.kind === 'privacy.redacted') {
      timeline.push({
        kind: 'milestone',
        id: e.seq,
        text: `本地隐私脱敏已保护 ${p.count || 1} 处敏感信息`,
      });
    } else if (e.kind === 'turn.steered') {
      timeline.push({
        kind: 'milestone',
        id: e.seq,
        text: '已接收用户中途插话，正在调整方向',
      });
    } else if (e.kind === 'context.compacted') {
      timeline.push({
        kind: 'milestone',
        id: e.seq,
        text: '已自动压缩历史上下文',
      });
    } else if (
      (e.kind === 'content.snapshot' || e.kind === 'content.delta') &&
      p.streamKind === 'assistant_text'
    ) {
      const key = String(p.itemId || 'answer');
      if (key !== finalAssistantKey && !emittedTextKeys.has(key)) {
        const text = (assistantByItem.get(key)?.text || '').trim();
        if (text) {
          emittedTextKeys.add(key);
          timeline.push({ kind: 'stage_text', id: `st-${key}`, text });
        }
      }
    }
  }

  const reasoningBlocks = [...reasoning.values()].filter((v) => v && v.trim());
  const totalReasoningChars = reasoningBlocks.reduce((sum, s) => sum + s.length, 0);
  const latestReasoningLine = reasoningBlocks.length
    ? reasoningBlocks[reasoningBlocks.length - 1]
        .trim()
        .split(/\r?\n/)
        .filter((l) => l.trim())
        .slice(-1)[0] || ''
    : '';

  const completedPlanCount = planSteps.filter((s) => s.status === 'completed').length;
  const allPlanDone = planSteps.length > 0 && completedPlanCount === planSteps.length;

  const headingLabel = live
    ? turn.status === 'queued'
      ? '排队等待中'
      : turn.status === 'waiting_approval'
        ? `等待确认 · ${formatDuration(seconds)}`
        : `总耗时 ${formatDuration(seconds)}`
    : `总耗时 ${formatDuration(seconds)}`;

  const hasStageText = timeline.some((item) => item.kind === 'stage_text');

  return (
    <div className={`process ag-timeline ${live ? 'live' : ''}`}>
      <div className="timeline-topbar">
        <button className="process-heading" onClick={() => setOpen(!open)} aria-expanded={open}>
          {live ? (
            <LoaderCircle size={14} className="spin" />
          ) : turn.status === 'completed' ? (
            <Check size={14} />
          ) : (
            <Square size={12} />
          )}
          <span>{headingLabel}</span>
          {open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
        </button>

        {planSteps.length > 0 && (
          <button
            type="button"
            className={'plan-pill' + (allPlanDone ? ' done' : '') + (planOpen ? ' active' : '')}
            aria-expanded={planOpen}
            onClick={() => setPlanOpen((v) => !v)}
          >
            {allPlanDone ? (
              <Check size={12} />
            ) : (
              <LoaderCircle size={12} className={live ? 'spin' : ''} />
            )}
            <span>
              {completedPlanCount}/{planSteps.length} 步
            </span>
          </button>
        )}
      </div>

      {planSteps.length > 0 && planOpen && (
        <div className="timeline-plan-card" role="region" aria-label="任务规划清单">
          {planSteps.map((s, idx) => (
            <div className={`plan-step-row ${s.status}`} key={idx}>
              <span className="plan-step-icon" aria-hidden="true">
                {s.status === 'completed' ? (
                  <Check size={12} />
                ) : s.status === 'in_progress' ? (
                  <i className="plan-active-bars" />
                ) : (
                  <i className="plan-pending-ring" />
                )}
              </span>
              <span className="plan-step-text">{s.step}</span>
            </div>
          ))}
        </div>
      )}

      {(open || hasStageText) && (
        <div className="timeline-stream">
          {timeline.map((block) => {
            if (block.kind === 'stage_text') {
              return (
                <div className="timeline-stage-text" key={block.id}>
                  <Markdown>{block.text}</Markdown>
                </div>
              );
            }
            if (!open) return null;
            if (block.kind === 'milestone') {
              return (
                <div className="timeline-milestone" key={block.id}>
                  <span>{block.text}</span>
                </div>
              );
            }
            const cats = [...new Set(block.items.map((it) => it.category))];
            const summaryTitle = cats.map((c) => categoryActionLabel[c] || '已调用工具').join('、');
            const isGroupOpen = !!expandedGroups[block.id];
            const hasRunning = block.items.some((it) => !it.done);
            return (
              <div className="timeline-tool-group" key={block.id}>
                <button
                  type="button"
                  className="timeline-tool-summary"
                  aria-expanded={isGroupOpen}
                  onClick={() =>
                    setExpandedGroups((prev) => ({ ...prev, [block.id]: !prev[block.id] }))
                  }
                >
                  {hasRunning && <LoaderCircle size={12} className="spin" />}
                  <span>{summaryTitle}</span>
                  <small className="timeline-group-count">({block.items.length})</small>
                  {isGroupOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                </button>
                {isGroupOpen && (
                  <div className="process-steps">
                    {block.items.map((a) => (
                      <div className={'process-action' + (a.done ? ' done' : ' running')} key={a.id}>
                        <span className="step-dot" />
                        <span className="step-label">{a.label}</span>
                        {a.detail && <code className="step-detail">{a.detail}</code>}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}

          {open && totalReasoningChars > 0 && (
            <div className="reasoning-drawer">
              <button
                type="button"
                className="reasoning-toggle"
                aria-expanded={showReasoning}
                onClick={() => setShowReasoning((v) => !v)}
              >
                {showReasoning ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                <span className="reasoning-toggle-title">
                  {live ? '思考过程' : '查看思维过程'}（
                  {totalReasoningChars >= 1000
                    ? `${(totalReasoningChars / 1000).toFixed(1)}K 字`
                    : `${totalReasoningChars} 字`}
                  ）
                </span>
                {!showReasoning && latestReasoningLine && (
                  <span className="reasoning-snippet">{latestReasoningLine}</span>
                )}
              </button>
              {showReasoning && (
                <div className="reasoning-scroll">
                  {reasoningBlocks.map((value, idx) => (
                    <div className="reasoning-text" key={idx}>
                      {value}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {open && !timeline.length && !totalReasoningChars && (
            <p className="process-wait">正在等待引擎返回进度…</p>
          )}
        </div>
      )}

      {['failed', 'paused', 'interrupted'].includes(turn.status) && (
        <div className="run-error">
          <span>{turn.error || statusName[turn.status]}</span>
          {turn.status !== 'failed' && (
            <button onClick={() => onControl(turn.id, 'resume')}>
              继续任务 <ArrowUpRight size={13} />
            </button>
          )}
          <button onClick={() => onControl(turn.id, 'cancel')}>结束任务</button>
        </div>
      )}
    </div>
  );
}
export function Approval({ approval, onDecision, canAllow = true, queueIndex = 0, queueTotal = 1 }) {
  const [pending, setPending] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [showFullPreview, setShowFullPreview] = useState(false);
  const [selectedOption, setSelectedOption] = useState('');
  const [customAnswer, setCustomAnswer] = useState('');
  const menuId = useId();
  const trigger = useRef<any>(null);
  const firstOption = useRef<any>(null);
  useEffect(() => {
    setShowFullPreview(false);
    setSelectedOption('');
    setCustomAnswer('');
    setExpanded(false);
  }, [approval.id]);
  useEffect(() => {
    if (expanded) firstOption.current?.focus();
  }, [expanded]);

  const isQuestion = approval.tool === 'ask_user';
  if (isQuestion) {
    const questionText = String(approval.args?.question || '请补充你的选择或要求');
    const choices: string[] = Array.isArray(approval.args?.options)
      ? approval.args.options.map((v: any) => String(v || '').trim()).filter(Boolean)
      : [];
    const finalAnswer = customAnswer.trim() || selectedOption;
    async function submitQuestion(decision: 'answer' | 'cancel', explicitAnswer?: string) {
      setPending(true);
      try {
        if (decision === 'answer') {
          const answer = (explicitAnswer ?? finalAnswer).trim();
          if (!answer) return;
          await onDecision(approval.id, 'answer', answer);
        } else {
          await onDecision(approval.id, 'cancel');
        }
      } finally {
        setPending(false);
      }
    }
    return (
      <div className="approval approval-dock approval-question" role="region" aria-label="需要你的回复">
        <div className="approval-dock-head">
          <div className="approval-dock-title">
            <span className="approval-badge question" aria-hidden="true">
              <HelpCircle size={15} />
            </span>
            <strong>需要你的回复</strong>
            <span className="approval-tool-pill">交互提问</span>
          </div>
          {queueTotal > 1 && (
            <span className="approval-queue-pill">
              {queueIndex + 1} / {queueTotal}
            </span>
          )}
        </div>
        <div className="approval-dock-body">
          <p className="approval-question-text">{questionText}</p>
          {choices.length > 0 && (
            <div className="approval-question-options" role="radiogroup" aria-label="快捷选项">
              {choices.map((item, idx) => {
                const active = !customAnswer.trim() && selectedOption === item;
                return (
                  <button
                    key={idx}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    className={'approval-option-row' + (active ? ' active' : '')}
                    disabled={pending}
                    onClick={() => {
                      setCustomAnswer('');
                      setSelectedOption(item);
                    }}
                    onDoubleClick={() => submitQuestion('answer', item)}
                  >
                    <span className="approval-option-num">{idx + 1}</span>
                    <span className="approval-option-label">{item}</span>
                    {active && <Check size={14} className="approval-option-check" />}
                  </button>
                );
              })}
            </div>
          )}
          <div className="approval-custom-row">
            <input
              type="text"
              value={customAnswer}
              disabled={pending}
              placeholder={choices.length > 0 ? '其他：直接输入你的自定义回答…' : '输入你的回答，按 Enter 发送…'}
              onChange={(e) => {
                setCustomAnswer(e.target.value);
                if (e.target.value.trim()) setSelectedOption('');
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && finalAnswer) {
                  e.preventDefault();
                  submitQuestion('answer');
                }
              }}
            />
          </div>
        </div>
        <div className="approval-dock-foot">
          <span className="approval-dock-hint">
            {choices.length > 0 ? '点击选项后确认，或直接输入自定义内容' : '提交后将继续执行当前任务'}
          </span>
          <div className="approval-actions">
            <button
              type="button"
              className="button"
              disabled={pending}
              onClick={() => submitQuestion('cancel')}
            >
              跳过
            </button>
            <button
              type="button"
              className="button primary"
              disabled={pending || !finalAnswer}
              onClick={() => submitQuestion('answer')}
            >
              发送回答
            </button>
          </div>
        </div>
      </div>
    );
  }

  const localControl = {
    local_browser_task_access: '本机浏览器',
    local_desktop_task_access: 'Windows 桌面',
  }[approval.tool];
  const { firstTool, firstArgs, scope, target } = localControl ? approval.args : {};
  const { availableDecisions, _scopeLabel, _risk, ...args } = approval.args || {};
  const details = Object.entries(localControl ? firstArgs || {} : args);
  const previewText = details
    .map(
      ([k, v]) =>
        `${{ scope: '分区', title: '标题', content: '内容', task: '任务', bot_id: '接收 Bot', path: '任务文件', operation: '操作', command: '命令', description: '说明', workspace: '工作区' }[k] || k}：${k === 'scope' ? scopeName[v] || v : typeof v === 'string' ? v : JSON.stringify(v)}`,
    )
    .join('\n');
  const isLongPreview = previewText.length > 360 || previewText.split('\n').length > 6;
  const isSandboxedBash =
    approval.tool === 'bash' &&
    (approval.sandboxed || String(approval.args?.workspace || '').includes('sandbox-work'));
  const isHighRisk = _risk === 'high';
  const toolLabel = toolName[localControl ? firstTool : approval.tool] || firstTool || approval.tool;
  const labels = {
    decline: '拒绝',
    cancel: '取消',
    accept: scope === 'observe' ? '允许本轮查看' : '允许一次',
    acceptForTurn: '允许本轮',
    acceptForSession: '允许本会话',
  };
  const options = approval.options || ['accept', 'decline'];
  const allowOptions = ['accept', 'acceptForTurn', 'acceptForSession'].filter((option) =>
    options.includes(option),
  );
  const primaryOption = allowOptions[0];
  async function choose(option) {
    if (option.startsWith('accept') && !canAllow) return;
    setExpanded(false);
    setPending(true);
    try { await onDecision(approval.id, option); }
    finally { setPending(false); }
  }
  return (
    <div
      className={'approval approval-dock' + (isHighRisk ? ' high-risk' : '')}
      role="region"
      aria-label="需要你的确认"
    >
      <div className="approval-dock-head">
        <div className="approval-dock-title">
          <span className={'approval-badge' + (isHighRisk ? ' danger' : '')} aria-hidden="true">
            <ShieldCheck size={15} />
          </span>
          <strong>{localControl ? `${localControl}需要你的确认` : '这一步需要你的确认'}</strong>
          <span className="approval-tool-pill">{toolLabel}</span>
          {isSandboxedBash && <span className="approval-env-pill">云端 bwrap 沙箱</span>}
          {_scopeLabel && (
            <span className={'approval-scope-pill' + (isHighRisk ? ' danger' : '')}>
              {_scopeLabel}
            </span>
          )}
        </div>
        {queueTotal > 1 && (
          <span className="approval-queue-pill">
            {queueIndex + 1} / {queueTotal}
          </span>
        )}
      </div>
      <div className="approval-dock-body">
        {scope === 'observe' && <p className="approval-desc">本轮可继续查看。需要操作内容时会另行确认。</p>}
        {approval.tool === 'bash' && (
          <p className="approval-desc">
            {isSandboxedBash
              ? '命令将在独立隔离的云端 bwrap 沙箱中执行（无外网访问，工作目录与进程严格隔离）。'
              : '命令将在宿主电脑上执行。工作目录是起点，命令拥有宿主用户的访问权限。'}
          </p>
        )}
        {target && options.includes('acceptForSession') && (
          <p className="approval-desc">会话授权仅适用于再次打开 {target}，可随时停止。</p>
        )}
        {details.length > 0 && (
          <div className="approval-preview-wrap">
            <pre className={showFullPreview ? 'expanded' : ''}>{previewText}</pre>
            {isLongPreview && (
              <button
                type="button"
                className="approval-preview-toggle"
                onClick={() => setShowFullPreview((v) => !v)}
              >
                {showFullPreview ? '收起' : '展开全部'}
              </button>
            )}
          </div>
        )}
      </div>
      <div className="approval-dock-foot">
        <span className="approval-dock-hint">
          {!canAllow
            ? '请在宿主电脑上批准此工具调用'
            : isSandboxedBash
              ? '隔离沙箱 · 产物可直接导出'
              : '确认后将继续当前执行'}
        </span>
        <div className="approval-actions">
          {['decline', 'cancel'].filter((option) => options.includes(option)).map((option) => (
            <button
              type="button"
              key={option}
              className="button"
              disabled={pending}
              onClick={() => choose(option)}
            >
              {labels[option]}
            </button>
          ))}
          {primaryOption && (
            <div
              className="approval-split"
              onBlur={(event) => {
                if (!event.currentTarget.contains(event.relatedTarget)) setExpanded(false);
              }}
              onKeyDown={(event) => {
                if (!expanded || event.key !== 'Escape') return;
                event.preventDefault();
                event.stopPropagation();
                setExpanded(false);
                trigger.current?.focus();
              }}
            >
              <button className="button primary approval-allow" type="button"
                disabled={pending || !canAllow} onClick={() => choose(primaryOption)}>
                {labels[primaryOption]}
              </button>
              {allowOptions.length > 1 && (
                <button className="button primary approval-expand" type="button" ref={trigger}
                  aria-label="授权选项" aria-expanded={expanded} aria-controls={menuId}
                  disabled={pending || !canAllow} onClick={() => setExpanded(!expanded)}>
                  <ChevronDown size={15} aria-hidden="true" />
                </button>
              )}
              {allowOptions.length > 1 && (
                <div id={menuId} className="approval-options" role="group" aria-label="授权选项" hidden={!expanded}>
                  {allowOptions.map((option, index) => (
                    <button type="button" key={option} ref={index === 0 ? firstOption : null}
                      disabled={pending || !canAllow} onClick={() => choose(option)}>
                      {labels[option]}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
