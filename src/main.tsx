import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  PanelLeft,
  Pencil,
  List,
  Plus,
  Search,
  Inbox,
  Clock3,
  Library,
  Settings as SettingsIcon,
  Smartphone,
  Monitor,
  ChevronDown,
  ChevronRight,
  ArrowUp,
  Paperclip,
  MessageSquare,
  PanelRight,
  FileText,
  Users,
  ArrowUpRight,
  Check,
  Copy,
  Download,
  Menu,
  X,
  LoaderCircle,
  ShieldCheck,
  RefreshCw,
  Sun,
  Moon,
  ChevronsUpDown,
} from 'lucide-react';
import { api, post, watchEvents, newSendId } from './api';
import {
  completionSoundEnabled,
  completionSoundPreference,
  playTaskCompletion,
  previewCompletionSound,
  unlockCompletionSound,
} from './completion-sound';
import {
  Avatar,
  ChiefCrown,
  botColor,
  IconButton,
  Modal,
  Markdown,
  Process,
  Approval,
  time,
  statusName,
} from './ui';
import { ExternalAppsModal, McpConnectModal, BotForm, Settings, Library as LibraryPage, InboxPage } from './panels';
import {
  Sidebar,
  BotEditor,
  ProductPanel,
  AssetLibrary,
  PublishedView,
  Automations,
} from './workspace';
import { TeamMap } from './team-map';
import { CustomizationsPage } from './customizations-page';
import { WorkspaceTabs, PanelResizeHandle } from './workspace-tabs';
import './styles.css';
import './workspace.css';
import './models.css';
import './composer-controls.css';
import './trajectory.css';
import { ApprovalLevel, ContextCapacity, VoicePill, SlingSend } from './composer-controls';
import { Trajectory } from './trajectory';
import { ModelPicker } from './models';
import { groupPostId, mentionMembers, mentionStart } from '../shared/group-mentions.ts';
import { dshProtocolError, firstDshProtocolMarker } from '../shared/dsh-protocol.ts';

const QUICK_STARTER_PROMPTS = [
  {
    tag: 'Coding · 本地执行',
    title: '编写 Python 脚本清洗数据并导出 CSV',
    prompt:
      '请在工作区用 write 创建 raw.csv（含表头 item,amount 与 5 行数据：A,12 / B,-3 / A,8 / C,15 / B,7），再用 bash 跑一段 Python3 脚本按 item 升序汇总并输出 totals.csv 到当前任务的导出目录，最后用 read 核对结果并提示我查看产物。',
  },
  {
    tag: 'Coding · 网页构建',
    title: '编写可在线预览与导出的交互式网页应用',
    prompt:
      '请使用 app_create 为我构建一个高颜值、带实时计分板与重新开始按钮的单文件 HTML「经典贪吃蛇」小游戏（纯原生 HTML/CSS/JS，不依赖外部资源），生成后让我直接在线预览并导出。',
  },
  {
    tag: '多智能体并行',
    title: '派生 2 个临时子智能体对比架构',
    prompt:
      '请自主派生 2 个临时匿名子智能体并行分析：一个从性能与运维角度、一个从安全与并发边界角度，对比 SQLite WAL 与 MySQL+Redis 在轻量 AI Agent 工作台中的取舍，最后汇总成一份 Markdown 决策建议表。',
  },
  {
    tag: 'Plan-and-Execute',
    title: '任务计划拆解与执行闭环',
    prompt:
      '请先用任务计划工具（update_plan）拆解步骤，为我制定一份「AI Agent 生产落地关键检查清单」，涵盖上下文管理、工具权限、沙箱隔离与轨迹评测四个维度，完成后把全部计划项标为完成。',
  },
  {
    tag: '人工审批闭环',
    title: '触发写操作审批并生成文档',
    prompt:
      '请帮我撰写一份简明的「PiCore 本地工作台评测纪要」，并调用 artifact_create 保存为文档草稿，让我直观体验写操作如何触发人工审批挂起与批准执行闭环。',
  },
  {
    tag: '分层记忆管控',
    title: '沉淀长期偏好与跨轮召回',
    prompt:
      '请调用记忆保存工具记住我的长期偏好：以后所有技术对比报告统一使用 Markdown 表格输出、费用金额保留两位小数，并在结尾给出一条可执行建议。',
  },
  {
    tag: '简报与资料沉淀',
    title: '生成结构化周报简报并导出文档',
    prompt:
      '请帮我撰写一份「2026 AI Agent 工程化与 Harness 架构简报」（包含核心趋势、关键方案对比表与 3 条可执行建议），并调用 artifact_create 保存为 Markdown 简报文档供我在线预览与导出。',
  },
  {
    tag: '自动化 / 定时任务',
    title: '自动创建每日定时巡检与简报任务',
    prompt:
      '请先用 update_plan 拆解步骤，再直接调用 routine_create 为我创建一条每天执行一次（interval_minutes: 1440）的「每日工作巡检与简报汇总」定时自动化任务，创建完成后告诉我可以在左侧「自动化/定时」栏里查看。',
  },
];

function EmptyChatStarters({
  demo,
  isGuest,
  onPick,
  disabled,
}: {
  demo?: any;
  isGuest?: boolean;
  onPick: (prompt: string) => void;
  disabled?: boolean;
}) {
  return (
    <div className="starter-wrap">
      {isGuest && demo?.enabled && (
        <div className="demo-quota-pill">
          <span>
            内置 <strong>{demo.model}</strong> 演示已就绪
          </span>
          <span>·</span>
          <span>
            演示额度已用 ¥{Number(demo.spentCny ?? 0).toFixed(2)} / ¥{Number(demo.limitCny ?? 10).toFixed(0)}
          </span>
          {typeof demo.guestDailyUsed === 'number' && (
            <>
              <span>·</span>
              <span>
                今日访客 {demo.guestDailyUsed}/{demo.guestDailyLimit} 轮
              </span>
            </>
          )}
        </div>
      )}
      <div className="starter-grid">
        {QUICK_STARTER_PROMPTS.map((item) => (
          <button
            key={item.title}
            type="button"
            className="starter-card"
            disabled={disabled}
            onClick={() => onPick(item.prompt)}
          >
            <span className="starter-tag">{item.tag}</span>
            <strong>{item.title}</strong>
            <span className="starter-desc">{item.prompt}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

function App() {
  const [state, setState] = useState(),
    [threadId, setThreadId] = useState(''),
    [chat, setChat] = useState({ messages: [], events: [] }),
    [page, setPage] = useState('chat'),
    [modal, setModal] = useState<any>(null),
    [detail, setDetail] = useState(false),
    [reviewOpen, setReviewOpen] = useState(false),
    [tabsExpanded, setTabsExpanded] = useState(false),
    [tabState, setTabState] = useState({ active: 'attachments', tabs: [] }),
    [sidebarWidth, setSidebarWidth] = useState(() => Number(localStorage.getItem('picore-sidebar-width')) || 280),
    [tabsWidth, setTabsWidth] = useState(() => Number(localStorage.getItem('picore-tabs-width')) || 0),
    [reviewQuote, setReviewQuote] = useState<any>(null),
    [sideOpen, setSideOpen] = useState(localStorage.getItem('picore-sidebar') !== 'closed'),
    [routineMode, setRoutineMode] = useState('list'),
    [routineBot, setRoutineBot] = useState<any>(null),
    [theme, setThemeState] = useState(localStorage.getItem('picore-theme') || 'light'),
    [completionSound, setCompletionSound] = useState(completionSoundEnabled),
    [connected, setConnected] = useState(false),
    [toast, setToast] = useState(''),
    [mobileOpen, setMobileOpen] = useState(false),
    [error, setError] = useState('');
  const selected = useRef(''),
    groupThreads = useRef<any>(null),
    chatRequest = useRef(0),
    appliedChatRequest = useRef(0),
    reloadTimer = useRef<any>(undefined),
    toastTimer = useRef<any>(undefined),
    nextWebTab = useRef(0);
  const notify = (message) => {
    setToast(message);
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(''), 6000);
  };
  const setTheme = (value) => {
    setThemeState(value);
    localStorage.setItem('picore-theme', value);
  };
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);
  useEffect(() => {
    const unlockSound = (event) => {
      if (event.isTrusted && completionSoundEnabled()) void unlockCompletionSound();
    };
    const syncSound = (event) => {
      if (event.key === completionSoundPreference || event.key === null)
        setCompletionSound(completionSoundEnabled());
    };
    window.addEventListener('click', unlockSound, true);
    window.addEventListener('keydown', unlockSound, true);
    window.addEventListener('storage', syncSound);
    return () => {
      window.removeEventListener('click', unlockSound, true);
      window.removeEventListener('keydown', unlockSound, true);
      window.removeEventListener('storage', syncSound);
    };
  }, []);
  const refresh = async () => {
    const [data, ui, modelOptions] = await Promise.all([
      api('/state'),
      api('/workspace-ui'),
      api('/model-options'),
    ]);
    data.modelOptions = modelOptions;
    data.ui = ui;
    data.bots = data.bots.map((bot) => ({ ...bot, profile: ui.profiles[bot.id] || {} }));
    setState(data);
    return data;
  };
  const loadChat = async (tid) => {
    const members = groupThreads.current;
    const request = ++chatRequest.current;
    const value = await api(members ? `/groups/${tid}` : `/threads/${tid}`);
    if (selected.current === tid && request > appliedChatRequest.current) {
      appliedChatRequest.current = request;
      setChat((current) => {
        const events = new Map(value.events.map((event) => [event.seq, event]));
        for (const event of current.events) {
          if ((members?.has(event.thread_id) || event.thread_id === tid) && !events.has(event.seq))
            events.set(event.seq, event);
        }
        return { ...value, events: [...events.values()].sort((a, b) => a.seq - b.seq) };
      });
    }
  };
  const chooseThread = (tid, group = null) => {
    if (selected.current !== tid) {
      setChat({ messages: [], events: [] });
    }
    groupThreads.current = group ? new Set(group.members.map((member) => member.id)) : null;
    selected.current = tid;
    setThreadId(tid);
    setPage(group ? 'group' : 'chat');
    if (group) setDetail(false);
    setMobileOpen(false);
    localStorage.setItem('picore-thread', tid);
    loadChat(tid).catch((e) => notify(e.message));
  };
  const chooseGroup = (group) => chooseThread(group.id, group);
  const act = async (fn) => {
    try {
      await fn();
      await refresh();
      if (selected.current) await loadChat(selected.current);
      return true;
    } catch (e) {
      notify(e.message);
      return false;
    }
  };
  useEffect(() => {
    const controller = new AbortController();
    let timer;
    async function init() {
      try {
        const pair = new URLSearchParams(location.hash.slice(1)).get('pair');
        if (pair) {
          history.replaceState(null, '', location.pathname + location.search);
          try {
            await post('/pair/claim', {
              token: pair,
              name: /Mobile|Android|iPhone/i.test(navigator.userAgent) ? '我的手机' : '配对浏览器',
            });
            notify('配对成功，已加入同一个工作区。');
          } catch (error) {
            await post('/session');
            notify(error.message);
          }
        } else await post('/session');
        const data = await refresh();
        const saved = localStorage.getItem('picore-thread');
        const first =
          data.threads.find((t) => t.id === saved) ||
          data.threads.find((t) => t.id === data.ui.main[data.ui.chief || data.bots[0]?.id]);
        const group = data.groups?.find((item) => item.id === saved);
        if (group) chooseGroup(group);
        else if (first) chooseThread(first.id);
        let observed = data;
        void watchEvents(
          data.latestSeq,
          (event) => {
            if (event.kind === 'turn.completed') void playTaskCompletion(event).catch(() => {});
            const inCurrentChat =
              event.thread_id === selected.current || groupThreads.current?.has(event.thread_id);
            if (
              (event.kind === 'turn.completed' || event.kind === 'turn.failed') &&
              !inCurrentChat &&
              event.thread_id
            ) {
              void api('/threads/' + event.thread_id + '/meta', {
                method: 'PATCH',
                body: { unread: true },
              })
                .then(() => refresh())
                .then((value) => {
                  if (value) observed = value;
                })
                .catch(() => {});
            }
            if (event.kind === 'turn.completed' && inCurrentChat) {
              const botId = (
                observed.threads.find((t) => t.id === event.thread_id) ||
                observed.groups
                  ?.flatMap((group) => group.members)
                  .find((t) => t.id === event.thread_id)
              )?.bot_id;
              const profile = observed.ui.profiles[botId];
              if (profile?.notifications) notify('Bot 已完成回复');
              if (
                profile?.speak &&
                event.payload.text &&
                document.visibilityState === 'visible' &&
                window.speechSynthesis
              ) {
                const speech = new SpeechSynthesisUtterance(event.payload.text.slice(0, 4000));
                speech.voice =
                  window.speechSynthesis.getVoices().find((v) => v.voiceURI === profile.voice) ||
                  null;
                speech.lang = 'zh-CN';
                window.speechSynthesis.speak(speech);
              }
            }
            if (inCurrentChat)
              setChat((current) =>
                current.events.some((e) => e.seq === event.seq)
                  ? current
                  : { ...current, events: [...current.events, event] },
              );
            if (!event.kind.startsWith('content.') && !reloadTimer.current) {
              reloadTimer.current = setTimeout(() => {
                reloadTimer.current = null;
                refresh()
                  .then((value) => {
                    observed = value;
                  })
                  .catch(() => {});
                if (selected.current) loadChat(selected.current).catch(() => {});
              }, 120);
            }
          },
          (online) => {
            setConnected(online);
            if (online && selected.current) loadChat(selected.current).catch(() => {});
          },
          controller.signal,
        );
        timer = setInterval(() => refresh().catch(() => {}), 30000);
      } catch (e) {
        setError(e.message);
      }
    }
    void init();
    return () => {
      controller.abort();
      clearInterval(timer);
      clearTimeout(reloadTimer.current);
      reloadTimer.current = null;
    };
  }, []);
  const group = state?.groups?.find((item) => item.id === threadId);
  const pendingChat = (chat.turns || []).some((turn) =>
    ['queued', 'running', 'waiting_approval'].includes(turn.status),
  );
  useEffect(() => {
    if (!threadId || !pendingChat || !['chat', 'group'].includes(page)) return;
    let active = true;
    let timeout;
    const poll = async () => {
      try {
        await loadChat(threadId);
      } catch {
        // Keep polling until the run ends or the user switches views.
      } finally {
        if (active) timeout = setTimeout(poll, 1400);
      }
    };
    timeout = setTimeout(poll, 1400);
    return () => {
      active = false;
      clearTimeout(timeout);
    };
  }, [threadId, pendingChat, page]);
  const thread =
    group?.members.find((member) => member.bot_id === state.ui.chief) ||
    group?.members[0] ||
    state?.threads.find((t) => t.id === threadId);
  const bot = state?.bots.find((b) => b.id === thread?.bot_id) || state?.bots[0];
  const chooseBot = (b) => {
    const t = state.ui.main[b.id];
    if (t) chooseThread(t);
    else void newThread(b);
  };
  const newThread = async (target = bot, folderId) => {
    return act(async () => {
      const t = await post('/threads', { botId: target.id, folderId });
      chooseThread(t.id);
    });
  };
  const newGroup = (botIds) => act(async () => chooseGroup(await post('/groups', { botIds })));
  const removeGroup = (id) =>
    act(async () => {
      await api('/groups/' + id, { method: 'DELETE' });
      if (selected.current === id) {
        const first = state.ui.main[state.ui.chief] || state.threads[0]?.id;
        if (first) chooseThread(first);
        else {
          selected.current = '';
          groupThreads.current = null;
          setThreadId('');
          setPage('inbox');
          localStorage.removeItem('picore-thread');
        }
      }
    });
  const onControl = (turnId, action) => act(() => post(`/turns/${turnId}/${action}`));
  const navigate = (target) => {
    setPage(target === 'chat' && group ? 'group' : target);
    if (target === 'routines') {
      setRoutineMode('list');
      setRoutineBot(null);
    }
    setMobileOpen(false);
  };
  if (!state)
    return (
      <div className="boot">
        <img
          className="brand-mark-img"
          src="/picore-tab-icon.png"
          alt="PiCore"
          width="52"
          height="52"
        />
        {error ? (
          <>
            <h2>暂时无法连接 PiCore</h2>
            <p>{error}</p>
            <button className="button" onClick={() => location.reload()}>
              重新连接
            </button>
          </>
        ) : (
          <>
            <LoaderCircle size={22} className="spin" />
            <p>正在打开你的工作区</p>
          </>
        )}
      </div>
    );
  const editingBot = detail?.botId ? state.bots.find((b) => b.id === detail.botId) : bot;
  const editBot = (target, section = 'identity') => {
    setReviewOpen(false);
    setDetail({ kind: 'edit', botId: target.id, section });
  };
  const artifact = (file) => {
    setDetail((current) => current?.kind === 'edit' ? false : current);
    setReviewOpen(true);
    if (file) openTab({ id: file.id, title: file.title, kind: 'file' });
  };
  const openTab = (tab) => setTabState(({ tabs }) => ({
    active: tab.id,
    tabs: tabs.some((item) => item.id === tab.id) ? tabs : [...tabs, tab],
  }));
  const selectTab = (active) => setTabState((current) => ({ ...current, active }));
  const closeTab = (id) => setTabState(({ tabs, active }) => ({
    active: active === id ? tabs[tabs.findIndex((tab) => tab.id === id) - 1]?.id ?? 'attachments' : active,
    tabs: tabs.filter((tab) => tab.id !== id),
  }));
  const newWebTab = () => openTab({ id: `website-${++nextWebTab.current}`, title: '新标签页', kind: 'web' });
  const resizeSidebar = (width) => setSidebarWidth(width);
  const resizeTabs = (width) => setTabsWidth(width);
  const showSidebar = (sideOpen && !(page === 'routines' && routineMode === 'calendar')) || mobileOpen;
  const reviewThreads = new Set(group ? group.members.map((member) => member.id) : [threadId]);
  const reviewFiles = state.artifacts.filter((file) => reviewThreads.has(file.thread_id));
  const reviewFile = state.artifacts.find((file) => file.id === tabState.active);
  const publishable = reviewFile?.mime === 'text/html' &&
    !state.ui.published.some((entry) => entry.artifact_id === reviewFile.id);
  const reviewGroup = state.groups.find((item) => item.members.some((member) => member.id === reviewFile?.thread_id));
  const canQuote = reviewGroup || state.threads.some((item) => item.id === reviewFile?.thread_id);
  const draftReview = (target, block) => {
    const saved = sessionStorage.getItem('draft:' + target) || '';
    const draft = saved ? saved + '\n\n' + block : block;
    if (draft.length > 20000) return notify('对话草稿过长，请先缩短草稿。');
    sessionStorage.setItem('draft:' + target, draft);
    setTabsExpanded(false);
    setReviewQuote({ target, draft });
    return true;
  };
  const quoteReview = (file, note) => {
    const target = reviewGroup?.id || file.thread_id;
    const mention = reviewGroup && mentionMembers(
      reviewGroup.members.map((member) => state.bots.find((candidate) => candidate.id === member.bot_id)).filter(Boolean),
    ).find((member) => member.id === file.bot_id)?.alias;
    const escapeMention = (value) => reviewGroup ? value.replaceAll('@', '＠') : value;
    const region = note.anchor.kind === 'region' ? '\n位置：第 ' + note.anchor.page + ' 页的标记区域' : '';
    const excerpt = note.anchor.quote ? '\n引用原文：' + escapeMention(note.anchor.quote) : '';
    const block = `${mention ? '@' + mention + ' ' : ''}关于附件《${escapeMention(file.title)}》的${note.question ? '问题' : '批注'}：${region}${excerpt}\n${escapeMention(note.body)}`;
    if (!draftReview(target, block)) return;
    if (reviewGroup) chooseGroup(reviewGroup);
    else chooseThread(target);
  };
  const askWebsite = threadId ? ({ url, anchor, excerpt, body }) => {
    const safeText = (value) => group ? value.replaceAll('@', '＠') : value;
    const position = anchor ? `\n框选位置（可见区域百分比）：左 ${Math.round(anchor.x * 100)}%，上 ${Math.round(anchor.y * 100)}%，宽 ${Math.round(anchor.width * 100)}%，高 ${Math.round(anchor.height * 100)}%。` : '';
    const text = excerpt ? '\n引用原文：' + safeText(excerpt) : '';
    if (draftReview(threadId, `关于网页 ${safeText(url)} 的问题：${position}${text}\n${safeText(body)}`) && !['chat', 'group'].includes(page)) {
      setPage(group ? 'group' : 'chat');
    }
  } : undefined;
  const activeSelection = state.modelOptions.selections[thread?.id]?.active;
  const activeBot = activeSelection ? { ...bot, engine: activeSelection.engine } : bot;
  const enginePicker = (
    <ModelPicker
      bot={bot}
      thread={thread}
      state={state}
      act={act}
      onSettings={(tab) => setModal({ type: 'settings', tab })}
    />
  );
  return (
    <div className="app-shell workspace-v2">
      <header className="window-bar">
        <IconButton
          label={sideOpen ? '收起侧栏' : '展开侧栏'}
          onClick={() => {
            localStorage.setItem('picore-sidebar', sideOpen ? 'closed' : 'open');
            setSideOpen(!sideOpen);
          }}
        >
          <PanelLeft size={15} />
        </IconButton>
        <div className="workspace-label">
          <Monitor size={12} />
          {state.device.role === 'guest' ? '访客工作区' : '这台电脑'}
          <span
            title={connected ? '已连接' : '正在重连'}
            className={'connection-dot ' + (connected ? 'online' : '')}
          />
        </div>
        <div className="window-actions">
          {Object.entries(state.localControl || {}).filter(([, control]) => control.active).map(([kind]) => (
            <button type="button" className="local-control-stop" key={kind}
              onClick={() => act(() => post('/local-control/' + kind + '/stop'))}>
              {kind === 'browser' ? '停止浏览器' : '停止桌面'}
            </button>
          ))}
          <IconButton
            label={theme === 'light' ? '切换深色' : '切换浅色'}
            onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')}
          >
            {theme === 'light' ? <Moon size={15} /> : <Sun size={15} />}
          </IconButton>
          <IconButton label="设置" onClick={() => setModal({ type: 'settings' })}>
            <SettingsIcon size={15} />
          </IconButton>
        </div>
      </header>
      <div className={'workspace' + (reviewOpen && tabsExpanded ? ' workspace-tabs-expanded' : '')} style={{
        '--sidebar-width': `${sidebarWidth}px`,
        '--visible-sidebar-width': showSidebar ? 'var(--sidebar-width-clamped)' : '0px',
        '--tabs-width': tabsWidth ? `${tabsWidth}px` : undefined,
      }}>
        {showSidebar && (<>
          <Sidebar
            state={state}
            bot={bot}
            thread={thread}
            page={page}
            mobileOpen={mobileOpen}
            closeMobile={() => setMobileOpen(false)}
            chooseBot={chooseBot}
            chooseThread={chooseThread}
            newThread={newThread}
            newGroup={newGroup}
            chooseGroup={chooseGroup}
            removeGroup={removeGroup}
            group={group}
            navigate={navigate}
            openModal={setModal}
            editBot={(b) => {
              chooseBot(b);
              editBot(b);
            }}
            act={act}
            notify={notify}
          />
          <PanelResizeHandle side="left" width={sidebarWidth} onResize={resizeSidebar} storageKey="picore-sidebar-width" />
        </>)}
        <main className="main-area">
          <div className="mobile-header">
            <IconButton label="打开导航" onClick={() => setMobileOpen(true)}>
              <Menu size={20} />
            </IconButton>
            <span>PiCore</span>
            <IconButton label="移动端配对" onClick={() => setModal({ type: 'settings', tab: 'mobile' })}>
              <Smartphone size={18} />
            </IconButton>
          </div>
          {['chat', 'group'].includes(page) && bot ? (
            <>
              <header className="chat-header">
                <button
                  className="chat-activity-trigger"
                  aria-pressed={detail?.kind === 'trajectory'}
                  onClick={() =>
                    setDetail(detail?.kind === 'trajectory' ? false : { kind: 'trajectory' })
                  }
                >
                  <List size={14} />
                  轨迹
                </button>
                <div className="chat-identity">
                  {group ? (
                    <span className="bot-heading group-heading">
                      <Users size={16} /> <span>{group.title}</span>
                    </span>
                  ) : (
                    <BotHeading key={bot.id} bot={bot} chief={bot.id === state.ui.chief}
                      onRename={(name) => act(() => api('/bots/' + bot.id, {
                        method: 'PATCH', body: { name },
                      }))}
                    />
                  )}
                  <span className="chat-header-role">
                    {group ? `${group.members.length} 位成员` : bot.role.split('·')[0]}
                  </span>
                </div>
                <div className="header-right">
                  <IconButton label="移动端配对" onClick={() => setModal({ type: 'settings', tab: 'mobile' })}>
                    <Smartphone size={17} />
                  </IconButton>
                  <IconButton label="新建对话" onClick={() => newThread()}>
                    <Plus size={18} />
                  </IconButton>
                  <IconButton
                    label={reviewOpen ? '收起标签页' : '打开标签页'}
                    aria-pressed={reviewOpen}
                    onClick={() => {
                      if (reviewOpen) { setReviewOpen(false); setTabsExpanded(false); }
                      else artifact(null);
                    }}
                  >
                    <PanelRight size={17} />
                  </IconButton>
                </div>
              </header>
              {group?.description && detail?.kind !== 'trajectory' && (
                <div className="group-description">{group.description}</div>
              )}
              {detail?.kind === 'trajectory' && <Trajectory key={threadId} chat={chat}
                onSourceThread={(id) => { setDetail(false); chooseThread(id); }} />}
              <Chat
                trajectoryOpen={detail?.kind === 'trajectory'}
                bot={activeBot}
                thread={thread}
                group={group}
                state={state}
                chat={chat}
                act={act}
                notify={notify}
                onControl={onControl}
                onArtifact={artifact}
                reviewQuote={reviewQuote}
                onReviewQuoteConsumed={() => setReviewQuote(null)}
                enginePicker={enginePicker}
                activeSelection={activeSelection}
              />
            </>
          ) : page === 'customizations' ? (
            <CustomizationsPage
              state={state}
              act={act}
              onOpenMcpModal={() => setModal({ type: 'mcp' })}
            />
          ) : page === 'library' ? (
            <LibraryPage
              state={state}
              act={act}
              openArtifact={artifact}
            />
          ) : page === 'inbox' ? (
            <InboxPage state={state} act={act} onThread={chooseThread} />
          ) : page === 'routines' ? (
            <Automations
              state={state}
              act={act}
              onBack={() => navigate('chat')}
              onThread={chooseThread}
              mode={routineMode}
              setMode={setRoutineMode}
              botId={routineBot}
            />
          ) : page === 'map' ? (
            <TeamMap
              state={state}
              act={act}
              notify={notify}
              onBack={() => navigate('chat')}
              onChat={chooseBot}
              onThread={chooseThread}
              onBot={(b) => {
                chooseBot(b);
                editBot(b, 'overview');
              }}
            />
          ) : page === 'published' ? (
            <AssetLibrary
              state={state}
              act={act}
              onBack={() => navigate('chat')}
              onArtifact={artifact}
            />
          ) : null}
        </main>
        {(reviewOpen || tabState.tabs.length > 0) && (<>
          {reviewOpen && <PanelResizeHandle side="right" width={tabsWidth} onResize={resizeTabs} storageKey="picore-tabs-width" />}
          <WorkspaceTabs
            open={reviewOpen}
            expanded={tabsExpanded}
            onExpand={() => setTabsExpanded(!tabsExpanded)}
            onAskWebsite={askWebsite}
            {...tabState}
            onTab={selectTab}
            onCloseTab={closeTab}
            onNewTab={newWebTab}
            onSiteTitle={(id, title) => setTabState((current) => ({
              ...current, tabs: current.tabs.map((tab) => tab.id === id ? { ...tab, title } : tab),
            }))}
            file={reviewFile}
            files={page === 'published' || page === 'library' ? state.artifacts : reviewFiles}
            onSelect={artifact}
            onClose={() => { setReviewOpen(false); setTabsExpanded(false); }}
            canPublish={publishable}
            onPublish={(file) => act(() => post('/publications', { artifactId: file.id }))}
            onQuote={canQuote ? quoteReview : null}
          />
        </>)}
        {detail?.kind === 'edit' && page === 'chat' && editingBot && (
          <BotEditor
            key={editingBot.id + detail.section}
            bot={editingBot}
            state={state}
            initial={detail.section}
            act={act}
            onClose={() => setDetail(false)}
            onArtifact={artifact}
            onThread={chooseThread}
            changeEngine={(engine) =>
              act(() => api('/bots/' + editingBot.id, { method: 'PATCH', body: { engine } }))
            }
            onSetup={(tab) => setModal(tab === 'mcp' ? { type: 'mcp' } : { type: 'settings', tab })}
            navigate={(target) => {
              navigate(target);
              if (target === 'routines') setRoutineBot(editingBot.id);
            }}
          />
        )}
      </div>
      {modal?.type === 'product' && <ProductPanel tab={modal.tab} onClose={() => setModal(null)} />}
      {modal?.type === 'apps' && (
        <ExternalAppsModal state={state} act={act} onClose={() => setModal(null)} />
      )}
      {modal?.type === 'mcp' && (
        <McpConnectModal state={state} act={act} onClose={() => setModal(null)} />
      )}
      {modal?.type === 'settings' && (
        <Settings
          state={state}
          act={act}
          onClose={() => setModal(null)}
          openArtifact={(file) => {
            setModal(null);
            artifact(file);
          }}
          theme={theme}
          setTheme={setTheme}
          completionSound={completionSound}
          onCompletionSoundChange={(enabled) => {
            localStorage.setItem(completionSoundPreference, enabled ? 'on' : 'off');
            setCompletionSound(enabled);
            if (enabled) void unlockCompletionSound();
          }}
          onCompletionSoundPreview={async () => {
            if (!(await previewCompletionSound())) notify('当前浏览器未能播放提示音');
          }}
          initial={modal.tab}
        />
      )}{' '}
      {['create-bot', 'edit-bot'].includes(modal?.type) && (
        <BotForm
          bot={modal.bot}
          onClose={() => setModal(null)}
          onSave={async (fields) => {
            const ok = await act(() =>
              modal.bot
                ? api(`/bots/${modal.bot.id}`, { method: 'PATCH', body: fields })
                : post('/bots', fields),
            );
            if (ok) setModal(null);
          }}
        />
      )}
      {toast && (
        <div className="toast" role="status">
          <span>{toast}</span>
          <IconButton label="关闭提示" onClick={() => setToast('')}>
            <X size={15} />
          </IconButton>
        </div>
      )}
    </div>
  );
}

function BotHeading({ bot, chief, onRename }) {
  const [name, setName] = useState<any>(null);
  const [saving, setSaving] = useState(false);
  const input = useRef<any>(null);
  const button = useRef<any>(null);
  const editing = name !== null;

  useEffect(() => {
    if (editing) {
      input.current?.focus();
      input.current?.select();
    }
  }, [editing]);

  function finish(returnFocus) {
    setName(null);
    if (returnFocus) requestAnimationFrame(() => button.current?.focus());
  }

  async function save(returnFocus) {
    if (!editing || saving) return;
    const next = name.trim();
    if (!next || next === bot.name) {
      finish(returnFocus);
      return;
    }
    setSaving(true);
    try {
      if (await onRename(next)) finish(returnFocus);
      else if (returnFocus) requestAnimationFrame(() => input.current?.focus());
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="bot-heading">
      <Avatar bot={bot} size={25} />
      {editing ? (
        <input ref={input} className="bot-heading-name-input" aria-label="Bot 名称"
          maxLength={40} value={name} readOnly={saving} onChange={(event) => setName(event.target.value)}
          onBlur={(event) => {
            if (event.relatedTarget !== button.current) void save(false);
          }}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return;
            if (event.key === 'Enter' || event.key === 'Escape') event.preventDefault();
            if (event.key === 'Enter') void save(true);
            if (event.key === 'Escape' && !saving) finish(true);
          }}
        />
      ) : <span className="bot-heading-name" title={bot.name}>{bot.name}</span>}
      <button ref={button} type="button" className="bot-heading-edit" disabled={saving}
        aria-label={editing ? '保存 Bot 名称' : '编辑 Bot 名称'}
        title={editing ? '保存 Bot 名称' : '编辑 Bot 名称'}
        onClick={() => editing ? void save(true) : setName(bot.name)}>
        {editing ? <Check size={13} /> : <Pencil size={12} />}
      </button>
      {chief && (
        <span className="chief-tag" title="总协调机器人">
          <ChiefCrown size={16} aria-label="总协调机器人" />
        </span>
      )}
    </div>
  );
}

function Chat({
  bot,
  thread,
  group,
  state,
  chat,
  act,
  notify,
  onControl,
  onArtifact,
  enginePicker,
  trajectoryOpen,
  activeSelection,
  reviewQuote,
  onReviewQuoteConsumed,
}) {
  const [draft, setDraft] = useState(''),
    [sending, setSending] = useState(false),
    [attachments, setAttachments] = useState<any[]>([]),
    [copyId, setCopyId] = useState(''),
    [mentionRange, setMentionRange] = useState<any>(null),
    [mentionIndex, setMentionIndex] = useState(0),
    [sendMode, setSendMode] = useState<'steer' | 'queue'>('steer');
  const scroll = useRef(),
    textarea = useRef(),
    fileInput = useRef(),
    stick = useRef(true),
    pending = useRef<any>(null);
  const turns = (
    (group ? chat.group?.id === group.id : chat.thread?.id === thread?.id) && chat.turns
      ? chat.turns
      : state.turns.filter((t) =>
          group
            ? group.members.some((member) => member.id === t.thread_id)
            : t.thread_id === thread?.id,
        )
  )
    .slice()
    .sort((a, b) => a.created - b.created);
  const running = turns.filter((t) => ['running', 'waiting_approval'].includes(t.status));
  const active = group
    ? running.length === 1
      ? running[0]
      : null
    : running.find((t) => t.thread_id === thread?.id);
  const draftId = group?.id || thread?.id;
  useEffect(() => {
    setDraft(sessionStorage.getItem(`draft:${draftId}`) || '');
    setAttachments([]);
    setMentionRange(null);
    stick.current = true;
  }, [draftId]);
  useEffect(() => {
    if (reviewQuote?.target !== draftId || !reviewQuote) return;
    setDraft(reviewQuote.draft);
    setMentionRange(null);
    textarea.current?.focus();
    onReviewQuoteConsumed();
  }, [draftId, reviewQuote]);
  useEffect(() => {
    if (stick.current && scroll.current) scroll.current.scrollTop = scroll.current.scrollHeight;
  }, [chat.events.length, chat.messages.length, active?.status]);
  const send = async (text = draft) => {
    if (!text.trim() || sending || !thread) return;
    const content =
      text.trim() +
      attachments
        .map((a) => `\n\n<attachment name="${a.name}">\n${a.text}\n</attachment>`)
        .join('');
    const pendingKey = `pending:${draftId}`;
    try {
      pending.current = JSON.parse(sessionStorage.getItem(pendingKey));
    } catch {
      pending.current = null;
    }
    if (!pending.current || pending.current.text !== content)
      pending.current = { text: content, sendId: newSendId() };
    sessionStorage.setItem(pendingKey, JSON.stringify(pending.current));
    setSending(true);
    setMentionRange(null);
    let skipped;
    const canSteerNow = !group && active?.status === 'running' && bot?.engine === 'pi';
    const ok = await act(async () => {
      if (group) {
        const result = await post(`/groups/${group.id}/messages`, pending.current);
        skipped = result.skipped;
      } else {
        await post(`/threads/${thread.id}/messages`, {
          ...pending.current,
          mode: canSteerNow ? sendMode : 'queue',
        });
      }
    });
    if (ok) {
      sessionStorage.removeItem(pendingKey);
      pending.current = null;
      setDraft('');
      setAttachments([]);
      sessionStorage.removeItem(`draft:${draftId}`);
      stick.current = true;
      textarea.current?.focus();
      if (skipped?.length) notify(skipped.join('；'));
    }
    setSending(false);
  };
  const members = group
    ? mentionMembers(
        group.members
          .map((member) => state.bots.find((candidate) => candidate.id === member.bot_id))
          .filter(Boolean),
      )
    : [];
  const matchingMentions = mentionRange
    ? [
        { id: 'everyone', alias: 'everyone', role: `此群聊中有 ${members.length} 位 Bot` },
        ...members,
      ].filter((member) => member.alias.toLowerCase().startsWith(mentionRange.query.toLowerCase()))
    : [];
  const suggestionsOpen = matchingMentions.length > 0;
  const activeMention = Math.min(mentionIndex, matchingMentions.length - 1);
  function updateDraft(value) {
    setDraft(value);
    if (draftId) sessionStorage.setItem(`draft:${draftId}`, value);
  }
  function updateMention(value, cursor) {
    if (!group) return;
    const range = mentionStart(value, cursor);
    setMentionRange(range);
    setMentionIndex(0);
  }
  function insertMention(member) {
    const token = '@' + member.alias;
    const suffix = draft.slice(mentionRange.end);
    const inserted = token + (suffix.startsWith(' ') ? '' : ' ');
    const cursor = mentionRange.start + token.length + 1;
    updateDraft(draft.slice(0, mentionRange.start) + inserted + suffix);
    setMentionRange(null);
    requestAnimationFrame(() => {
      textarea.current?.focus();
      textarea.current?.setSelectionRange(cursor, cursor);
    });
  }
  const attach = async (e) => {
    for (const file of e.target.files || []) {
      if (file.size > 32000) {
        notify('第一版支持 32 KB 以内的 Markdown / 文本资料');
        continue;
      }
      if (!/\.(txt|md|csv|json)$/i.test(file.name)) {
        notify('请选择 .txt、.md、.csv 或 .json 文本文件');
        continue;
      }
      setAttachments((prev) => [...prev, { name: file.name, text: '' }]);
      const text = await file.text();
      setAttachments((prev) =>
        prev.map((a) => (a.name === file.name ? { name: file.name, text } : a)),
      );
    }
    e.target.value = '';
  };
  const contextEngine = activeSelection?.engine || bot.engine;
  const configuredConnection =
    state.modelOptions.api.find((c) => c.id === activeSelection?.provider) ||
    state.modelOptions.api.find((c) => c.configured);
  const modelKey = activeSelection?.model || (contextEngine === 'pi' ? configuredConnection?.model : '');
  const configuredBudget = contextEngine === 'pi' && configuredConnection?.budgets?.[modelKey];
  const reportedContext = [...chat.events]
    .reverse()
    .find(
      (e) =>
        e.thread_id === thread?.id &&
        e.kind === 'context.usage' &&
        e.payload.engine === contextEngine &&
        (contextEngine !== 'pi' || !configuredBudget ||
          (e.payload.provider === configuredConnection.id &&
            e.payload.contextWindow === configuredBudget.contextWindow &&
            e.payload.budget?.inputBudget === configuredBudget.inputBudget &&
            e.payload.budget?.outputTokens === configuredBudget.outputTokens)) &&
        (!modelKey || modelKey === e.payload.model),
    )?.payload;
  const contextUsage =
    reportedContext ||
    (configuredBudget
      ? { contextWindow: configuredBudget.contextWindow, budget: configuredBudget }
      : null);
  const messageGroups = chat.messages.filter((m) => m.role !== 'assistant');
  const visiblePosts = new Set();
  return (
    <div
      className={'chat ' + (trajectoryOpen ? 'only-composer' : '')}
      style={{ '--bot-accent': botColor(bot) }}
    >
      <div
        className="chat-scroll"
        ref={scroll}
        onScroll={() => {
          const el = scroll.current;
          stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 100;
        }}
      >
        <div className="conversation">
          {(group || messageGroups.length > 0) && (
            <div className="date-divider">
              {new Date(thread?.created || Date.now()).toLocaleDateString('zh-CN', {
                month: 'long',
                day: 'numeric',
              })}
            </div>
          )}
          {!messageGroups.length && group ? (
            <p className="group-empty">发起群聊，输入 @ 可提及群成员。</p>
          ) : !messageGroups.length ? (
            (chat.thread?.id === thread?.id || thread?.has_messages === 0) && (
              <section className="chat-empty" aria-label="开始对话">
                <Avatar bot={bot} size={60} />
                <h2>{bot.name}</h2>
                <p>点选下方快捷体验场景，或直接输入你的问题开始对话。</p>
                <EmptyChatStarters
                  demo={state?.demo}
                  isGuest={state?.workspace?.id !== 'local'}
                  disabled={sending}
                  onPick={(prompt) => void send(prompt)}
                />
              </section>
            )
          ) : (
            messageGroups.map((message) => {
              const turn = turns.find((t) => t.id === message.turn_id),
                events = chat.events.filter((e) => e.turn_id === message.turn_id),
                answer = chat.messages.find(
                  (m) => m.turn_id === message.turn_id && m.role === 'assistant',
                );
              const partials = new Map();
              for (const e of events) {
                const p = e.payload;
                if (p.streamKind === 'assistant_text') {
                  const key = p.itemId || 'answer';
                  partials.set(
                    key,
                    e.kind === 'content.snapshot'
                      ? p.text
                      : (partials.get(key) || '') + (p.text || ''),
                  );
                }
              }
              const streaming = [...partials.values()].at(-1) || '';
              const rawAnswer = answer?.content || streaming;
              const protocolStart = turn?.engine === 'dsh' ? firstDshProtocolMarker(rawAnswer) : -1;
              const reply = protocolStart === -1 ? rawAnswer : rawAnswer.slice(0, protocolStart).trimEnd();
              const approvals = state.approvals.filter((a) => a.turn_id === message.turn_id);
              const files = state.artifacts.filter((a) => a.turn_id === message.turn_id);
              const author = group ? state.bots.find((b) => b.id === turn?.bot_id) || bot : bot;
              const postId = group && groupPostId(turn?.send_id);
              const showMessage = !postId || !visiblePosts.has(postId);
              if (postId) visiblePosts.add(postId);
              const sameTurnMessages = messageGroups.filter((m) => m.turn_id === message.turn_id);
              const isSteerMsg = sameTurnMessages.length > 1 && sameTurnMessages[0]?.id !== message.id;
              const showAssistant = !!turn && sameTurnMessages[sameTurnMessages.length - 1]?.id === message.id;
              return (
                <div className="turn" key={message.id}>
                  {showMessage && (
                    <div
                      className={`message ${message.role === 'system' ? 'system-message' : 'user-message'}`}
                    >
                      <div
                        className="message-bubble"
                        style={group ? { '--bot-accent': botColor(author) } : undefined}
                      >
                        {message.role === 'system' && (
                          <span className="system-label">
                            <Users size={12} />
                            团队协作
                          </span>
                        )}
                        {isSteerMsg && (
                          <span className="steer-label">中途插话</span>
                        )}
                        <ChatMessageText
                          content={message.content}
                          collapsible={message.role === 'user'}
                        />
                      </div>
                      <time>{time(message.created)}</time>
                    </div>
                  )}
                  {showAssistant && (
                    <div className="assistant-message">
                      <Avatar bot={author} size={28} />
                      <div className="assistant-content">
                        <div className="assistant-name">{author.name}</div>
                        <Process turn={turn} events={events} onControl={onControl} />
                        {reply.trim() && (
                          <div className="answer-bubble">
                            <Markdown>{reply}</Markdown>
                          </div>
                        )}
                        {protocolStart !== -1 && <p className="danger">{dshProtocolError}</p>}
                        {files.map((file) => (
                          <button
                            className="artifact-chip"
                            key={file.id}
                            onClick={() => onArtifact(file)}
                          >
                            <FileText size={21} />
                            <span>
                              <strong>{file.title}</strong>
                              <small>
                                {file.mime === 'text/html' ? '网页应用' :
                                  /\.pdf$/i.test(file.title) ? 'PDF 文档' :
                                    file.mime === 'text/markdown' || /\.md$/i.test(file.title) ? 'Markdown 文档' : '附件'} · 已保存
                              </small>
                            </span>
                            <ArrowUpRight size={17} />
                          </button>
                        ))}
                        {answer && reply.trim() && (
                          <div className="answer-actions">
                            <time>{time(answer.created)}</time>
                            <IconButton
                              label="复制回答"
                              onClick={async () => {
                                try {
                                  await navigator.clipboard.writeText(reply);
                                  setCopyId(answer.id);
                                  setTimeout(() => setCopyId(''), 2000);
                                } catch {
                                  notify('浏览器无法访问剪贴板，请选择文字复制');
                                }
                              }}
                            >
                              {copyId === answer.id ? <Check size={13} /> : <Copy size={13} />}
                            </IconButton>
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
      <div className="composer-dock">
        {!group && active?.status === 'running' && bot?.engine === 'pi' && (
          <div className="steer-bar" role="group" aria-label="运行中发送模式">
            <div className="steer-toggle">
              <button
                type="button"
                className={sendMode === 'steer' ? 'active' : ''}
                onClick={() => setSendMode('steer')}
              >
                插话纠偏
              </button>
              <button
                type="button"
                className={sendMode === 'queue' ? 'active' : ''}
                onClick={() => setSendMode('queue')}
              >
                排队等待
              </button>
            </div>
            <span className="steer-hint">
              {sendMode === 'steer'
                ? '无需排队 · 工具间隙无感注入，纯文本生成时即时转向'
                : '排入队列 · 等待当前任务完全结束后自动执行'}
            </span>
          </div>
        )}
        {turns.some((t) => t.status === 'queued') && (
          <div className="queue-notice">
            <Clock3 size={13} /> 后续消息已排队，将在当前运行结束后继续
          </div>
        )}
        {(() => {
          const turnIds = new Set(turns.map((t) => t.id));
          const dockApprovals = state.approvals.filter((a) => turnIds.has(a.turn_id));
          const activeApproval = dockApprovals[0];
          if (activeApproval) {
            return (
              <Approval
                key={activeApproval.id}
                approval={activeApproval}
                queueIndex={0}
                queueTotal={dockApprovals.length}
                canAllow={!activeApproval.hostOnly || state.device.role === 'owner'}
                onDecision={(approvalId, decision, answer) =>
                  act(() =>
                    post(
                      `/approvals/${approvalId}`,
                      answer !== undefined ? { decision, answer } : { decision },
                    ),
                  )
                }
              />
            );
          }
          return (
            <div className={'composer-shell' + (group ? ' group-composer' : '')}>
          {suggestionsOpen && (
            <div
              className="mention-list"
              id="group-mentions"
              role="listbox"
              aria-label="提及群成员"
            >
              {matchingMentions.map((member, index) => (
                <button
                  key={member.id}
                  id={`group-mention-${index}`}
                  type="button"
                  tabIndex={-1}
                  role="option"
                  aria-selected={index === activeMention}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => insertMention(member)}
                >
                  {member.id === 'everyone' ? (
                    <Users size={17} />
                  ) : (
                    <Avatar bot={member} size={27} />
                  )}
                  <span>
                    <strong>{member.alias}</strong>
                    {member.role && <small>{member.role}</small>}
                  </span>
                </button>
              ))}
            </div>
          )}
          {attachments.length > 0 && (
            <div className="attachments">
              {attachments.map((a, i) => (
                <span key={i}>
                  <FileText size={13} />
                  {a.name}
                  <button
                    aria-label="移除附件"
                    onClick={() => setAttachments((prev) => prev.filter((_, j) => i !== j))}
                  >
                    <X size={12} />
                  </button>
                </span>
              ))}
            </div>
          )}
          <textarea
            ref={textarea}
            aria-label={group ? '发送群消息' : `发送消息给 ${bot.name}`}
            aria-autocomplete={group ? 'list' : undefined}
            aria-controls={suggestionsOpen ? 'group-mentions' : undefined}
            aria-activedescendant={suggestionsOpen ? `group-mention-${activeMention}` : undefined}
            rows={2}
            placeholder={
              group
                ? `在 ${group.title} 中发起对话，输入 @ 提及成员`
                : active?.status === 'running' && bot?.engine === 'pi'
                  ? sendMode === 'steer'
                    ? '输入补充或纠偏指令，回车立即插话…'
                    : '输入后续消息，将在当前任务结束后执行…'
                  : `给 ${bot.name} 发消息`
            }
            value={draft}
            onChange={(e) => {
              updateDraft(e.target.value);
              updateMention(e.target.value, e.target.selectionStart);
            }}
            onClick={(e) => updateMention(e.currentTarget.value, e.currentTarget.selectionStart)}
            onBlur={() => setMentionRange(null)}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return;
              if (suggestionsOpen && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
                e.preventDefault();
                const direction = e.key === 'ArrowDown' ? 1 : -1;
                const next =
                  (activeMention + direction + matchingMentions.length) % matchingMentions.length;
                setMentionIndex(next);
                document
                  .getElementById(`group-mention-${next}`)
                  ?.scrollIntoView({ block: 'nearest' });
              } else if (suggestionsOpen && (e.key === 'Enter' || e.key === 'Tab') && !e.shiftKey) {
                e.preventDefault();
                insertMention(matchingMentions[activeMention]);
              } else if (suggestionsOpen && e.key === 'Escape') {
                e.preventDefault();
                setMentionRange(null);
              } else if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                send();
              }
            }}
          />
          <div className="composer-toolbar">
            <div>
              <IconButton label="添加文本附件" onClick={() => fileInput.current.click()}>
                <Plus size={20} />
              </IconButton>
              <input
                ref={fileInput}
                type="file"
                multiple
                hidden
                accept=".txt,.md,.json,.csv"
                onChange={attach}
              />
              {!group && enginePicker}
            </div>
            <div>
              {!group && contextEngine === 'pi' && (
                <ApprovalLevel mode={bot.piPermission}
                  disabled={sending || !!active}
                  onChange={(piPermission) => act(() => api('/bots/' + bot.id, {
                    method: 'PATCH', body: { piPermission },
                  }))}
                />
              )}
              {!group && (
                <ContextCapacity
                  usage={contextUsage}
                  onCompact={
                    bot.engine === 'pi' && thread
                      ? () => act(() => post('/threads/' + thread.id + '/compact'))
                      : null
                  }
                />
              )}
              <VoicePill
                key={thread?.id}
                disabled={!thread || sending}
                notify={notify}
                onText={(text) => {
                  if (!text || !thread) return;
                  setDraft((prior) => {
                    const next = prior ? prior + ' ' + text : text;
                    sessionStorage.setItem(`draft:${draftId}`, next);
                    return next;
                  });
                  textarea.current?.focus();
                }}
              />
              <SlingSend
                disabled={!draft.trim() || !thread}
                busy={sending}
                onSend={() => send()}
                onPause={active && !draft.trim() ? () => onControl(active.id, 'pause') : null}
              />
            </div>
          </div>
        </div>
          );
        })()}
      </div>
    </div>
  );
}
function ChatMessageText({ content, collapsible }) {
  const [open, setOpen] = useState(false);
  if (!collapsible || content.length < 900) return <Markdown>{content}</Markdown>;
  return (
    <>
      <Markdown>{open ? content : content.slice(0, 750) + '…'}</Markdown>
      <button className="long-message-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? '收起' : '显示全文'}
      </button>
    </>
  );
}
const publication = new URLSearchParams(location.search).get('published');
if (navigator.userAgent.includes('Electron')) {
  document.documentElement.classList.add('electron-app');
}
createRoot(document.getElementById('root')).render(
  publication ? <PublishedView publication={publication} /> : <App />,
);
