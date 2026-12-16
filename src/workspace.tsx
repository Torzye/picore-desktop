import React, { useState, useEffect, useRef } from 'react';
import {
  AlertCircle,
  Archive,
  ArrowLeft,
  ArrowUpRight,
  Bell,
  BookOpen,
  Brain,
  CalendarCheck,
  CalendarClock,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clipboard,
  Clock3,
  Code2,
  Coins,
  Copy,
  EyeOff,
  Download,
  File,
  FileSpreadsheet,
  FileText,
  Folder,
  FolderPlus,
  Globe,
  HelpCircle,
  History,
  Image,
  ImagePlus,
  LayoutGrid,
  Library,
  LifeBuoy,
  Link,
  List,
  LoaderCircle,
  Lock,
  Megaphone,
  MessageSquarePlus,
  Mic,
  Monitor,
  MoreHorizontal,
  Network,
  Pause,
  Pencil,
  Pin,
  Play,
  Plus,
  Presentation,
  Search,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Star,
  Trash2,
  User,
  UserRoundPlus,
  Users,
  X,
  Zap,
  Cpu,
  CreditCard,
} from 'lucide-react';
import { api, post } from './api';
import {
  Avatar,
  ChiefCrown,
  IconButton,
  Modal,
  Markdown,
  statusName,
  engineName,
  toolName,
  time,
} from './ui';
import {
  legacyExpressions,
  mascotBodies,
  mascotExpressions,
  mascotFace,
} from '../shared/mascots.ts';
import { MascotArtwork } from './mascot-art';
import { departmentName } from '../shared/team-map.ts';
import { cliPermissionOptions } from '../shared/cli-permissions.ts';
import { piPermissionModes } from '../shared/pi-permissions.ts';

const cliPermissionLabels = {
  default: '默认设置',
  'read-only': '只读',
  'workspace-write': '工作区写入',
  'danger-full-access': '完全访问（无沙箱）',
};

const expressionOptions = { ...mascotExpressions, ...legacyExpressions };

const patch = (url, body) => api(url, { method: 'PATCH', body });
const remove = (url) => api(url, { method: 'DELETE' });
const shortDate = (ms) =>
  new Date(ms).toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric' });
const longDate = (ms) => new Date(ms).toLocaleString('zh-CN', { hour12: false });
const avatarColors = [
  'green',
  'blue',
  'red',
  'orange',
  'purple',
  'cyan',
  'pink',
  'yellow',
  'teal',
  'coral',
  'gray',
  'silver',
];
const bodies = [
  'pointer',
  'drop',
  'shield',
  'diamond',
  'star',
  'cloud',
  'ghost',
  'comet',
  'leaf',
  'spark',
  'moon',
  'rocket',
];

function Entry({ icon: Icon, label, sub, onClick, danger }) {
  return (
    <button type="button" className={danger ? 'danger' : ''} onClick={onClick}>
      <Icon size={15} />
      <span>
        {label}
        {sub && <small>{sub}</small>}
      </span>
    </button>
  );
}
function FormDialog({ target, onClose, save }) {
  const [value, setValue] = useState(target.value || '');
  return (
    <Modal title={target.title} onClose={onClose}>
      <form
        className="form"
        onSubmit={async (e) => {
          e.preventDefault();
          if (await save(value)) onClose();
        }}
      >
        <label>
          {target.label || '名称'}
          {target.multiline ? (
            <textarea
              rows={4}
              maxLength={1000}
              value={value}
              onChange={(e) => setValue(e.target.value)}
            />
          ) : (
            <input
              autoComplete="off"
              required
              maxLength={100}
              value={value}
              onChange={(e) => setValue(e.target.value)}
            />
          )}
        </label>
        <div className="form-actions">
          <button type="button" className="button" onClick={onClose}>
            取消
          </button>
          <button className="button primary">保存</button>
        </div>
      </form>
    </Modal>
  );
}

const threadStatusRank: Record<string, number> = {
  question: 7,
  approval: 6,
  running: 5,
  queued: 4,
  unread: 3,
  failed: 2,
  paused: 1,
};

function getThreadStatus(threadId: string, state: any): string | null {
  const turns = (state.turns || []).filter((turn: any) => turn.thread_id === threadId);
  const pending = (state.approvals || []).filter((a: any) =>
    turns.some((turn: any) => turn.id === a.turn_id),
  );
  if (pending.some((a: any) => a.tool === 'ask_user')) return 'question';
  if (pending.length > 0 || turns.some((turn: any) => turn.status === 'waiting_approval'))
    return 'approval';
  if (turns.some((turn: any) => turn.status === 'running')) return 'running';
  if (turns.some((turn: any) => turn.status === 'queued')) return 'queued';
  if (state.ui?.threads?.[threadId]?.unread) return 'unread';
  const latest = turns[0];
  if (latest && (latest.status === 'failed' || latest.status === 'interrupted')) return 'failed';
  if (latest && latest.status === 'paused') return 'paused';
  return null;
}

function ThreadStatusBadge({ status }: { status: string | null }) {
  if (!status) return null;
  const meta: Record<string, { label: string; icon: React.ReactNode }> = {
    running: { label: '正在执行', icon: <LoaderCircle size={13} className="spin" /> },
    approval: { label: '等待审批确认', icon: <ShieldAlert size={13} /> },
    question: { label: '等待你的回复', icon: <HelpCircle size={13} /> },
    queued: { label: '排队等待中', icon: <Clock3 size={13} /> },
    unread: { label: '已完成 · 未读', icon: <span className="thread-status-dot" /> },
    failed: { label: '执行未完成', icon: <AlertCircle size={13} /> },
    paused: { label: '已暂停', icon: <Pause size={12} /> },
  };
  const item = meta[status];
  if (!item) return null;
  return (
    <i className={`thread-status ${status}`} title={item.label} aria-label={item.label}>
      {item.icon}
    </i>
  );
}

export function Sidebar({
  state,
  bot,
  thread,
  page,
  mobileOpen,
  closeMobile,
  chooseBot,
  chooseThread,
  newThread,
  newGroup,
  chooseGroup,
  removeGroup,
  group,
  navigate,
  openModal,
  editBot,
  act,
  notify,
}) {
  const [query, setQuery] = useState(''),
    [fold, setFold] = useState<any>({}),
    [full, setFull] = useState<any>({}),
    [selection, setSelection] = useState<any>(null),
    [checked, setChecked] = useState<any[]>([]),
    [menu, setMenu] = useState<any>(null),
    [toolsOpen, setToolsOpen] = useState(true),
    [botsOpen, setBotsOpen] = useState(true),
    [foldedDepartments, setFoldedDepartments] = useState<any[]>([]),
    [memberDepartment, setMemberDepartment] = useState<any>(null),
    [groupsOpen, setGroupsOpen] = useState(true),
    [dialog, setDialog] = useState<any>(null),
    [archived, setArchived] = useState(false);
  useEffect(() => {
    const esc = (e) => {
      if (e.key === 'Escape') setMenu(null);
    };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, []);
  const openMenu = (event, type, item) => {
    event.preventDefault();
    event.stopPropagation();
    const r = event.currentTarget.getBoundingClientRect(),
      x = event.type === 'contextmenu' ? event.clientX : r.left,
      y = event.type === 'contextmenu' ? event.clientY : r.bottom;
    setMenu({
      type,
      item,
      left: Math.max(6, Math.min(x, innerWidth - 244)),
      top: Math.max(
        8,
        Math.min(
          y,
          innerHeight -
            (type === 'bot' ? 555 : type === 'thread' ? 330 : type === 'group' ? 165 : 380),
        ),
      ),
    });
  };
  const run = (fn) => {
    setMenu(null);
    return act(fn);
  };
  const bp = (b, body) => patch('/bots/' + b.id + '/profile', body);
  const tp = (t, body) => patch('/threads/' + t.id + '/meta', body);
  const bots = [...state.bots].sort(
    (a, b) =>
      Number(b.id === state.ui.chief) - Number(a.id === state.ui.chief) ||
      Number(!!b.profile.pinned) - Number(!!a.profile.pinned),
  );
  const q = query.toLowerCase().trim();
  const groups = (state.groups || []).filter(
    (item) =>
      !q ||
      item.title.toLowerCase().includes(q) ||
      bots.some(
        (b) =>
          item.members.some((member) => member.bot_id === b.id) && b.name.toLowerCase().includes(q),
      ),
  );
  const unread = state.inbox.filter((i) => !i.read).length;
  const chatHistory = state.threads.filter((thread) => thread.has_messages !== 0);
  const filtered = bots.filter(
    (b) =>
      (archived || !b.profile.hidden) &&
      (!q ||
        [b.name, b.role, b.profile.department].some((x) => x?.toLowerCase().includes(q)) ||
        chatHistory.some((t) => t.bot_id === b.id && t.title.toLowerCase().includes(q))),
  );
  const generalBots = filtered.filter((b) => departmentName(b.profile) === '常规');
  const departmentRows = [
    ...new Set([
      ...(state.ui.departments || []),
      ...bots.filter((b) => archived || !b.profile.hidden).map((b) => departmentName(b.profile)),
    ]),
  ]
    .filter((name) => name !== '常规')
    .map((name) => ({
      name,
      members: filtered.filter((b) => departmentName(b.profile) === name),
    }))
    .filter(({ name, members }) => !q || members.length || name.toLowerCase().includes(q));
  const renderBot = (b) => {
    const lead = b.id === state.ui.chief,
      open = fold[b.id] ?? (lead || b.id === bot?.id || !!q);
    const threads = chatHistory
      .filter(
        (t) =>
          t.bot_id === b.id &&
          (archived || (!state.ui.threads[t.id]?.archived && !state.ui.threads[t.id]?.trashed)),
      )
      .sort(
        (a, z) =>
          Number(z.id === state.ui.main[b.id]) - Number(a.id === state.ui.main[b.id]) ||
          Number(!!state.ui.threads[z.id]?.pinned) - Number(!!state.ui.threads[a.id]?.pinned) ||
          z.updated - a.updated,
      );
    const visible = full[b.id] || selection === b.id || q ? threads : threads.slice(0, 3);
    return (
      <div className="bot-group" key={b.id}>
        <div
          className={'tree-bot ' + (page === 'chat' && b.id === bot?.id ? 'selected' : '')}
          onContextMenu={(e) => openMenu(e, 'bot', b)}
        >
          <IconButton
            label={(open ? '收起' : '展开') + b.name + '的对话'}
            aria-expanded={open}
            onClick={() => setFold({ ...fold, [b.id]: !open })}
          >
            {open ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
          </IconButton>
          <button
            className="tree-identity"
            onClick={() => {
              chooseBot(b);
              setFold({ ...fold, [b.id]: true });
            }}
          >
            <Avatar bot={b} size={29} />
            <span>
              {b.name}
              {lead && <ChiefCrown size={14} className="chief" aria-label="总协调 Bot" />}
              {(b.profile.paused || state.ui.holdAll) && <Pause size={12} />}
            </span>
            {!lead && <small>{b.role}</small>}
            {!open &&
              (() => {
                const topStatus = threads.reduce<string | null>((best, t) => {
                  const st = getThreadStatus(t.id, state);
                  if (!st) return best;
                  if (!best || (threadStatusRank[st] || 0) > (threadStatusRank[best] || 0)) return st;
                  return best;
                }, null);
                return topStatus ? (
                  <ThreadStatusBadge status={topStatus} />
                ) : (
                  b.profile.unread && <i className="unread-dot" />
                );
              })()}
            {open && b.profile.unread && <i className="unread-dot" />}
          </button>
          <IconButton
            label={b.name + '菜单'}
            className="tree-more"
            onClick={(e) => openMenu(e, 'bot', b)}
          >
            <MoreHorizontal size={16} />
          </IconButton>
        </div>
        {open && threads.length > 0 && (
          <div className="tree-threads">
            {visible.map((t) => {
              const meta = state.ui.threads[t.id] || {};
              const main = t.id === state.ui.main[b.id];
              return (
                <div
                  key={t.id}
                  onContextMenu={(e) => openMenu(e, 'thread', t)}
                  className={
                    'tree-thread ' + (thread?.id === t.id && page === 'chat' ? 'selected' : '')
                  }
                >
                  {selection === b.id && (
                    <input
                      type="checkbox"
                      aria-label={'选择 ' + t.title}
                      checked={checked.includes(t.id)}
                      onChange={(e) =>
                        setChecked(
                          e.target.checked ? [...checked, t.id] : checked.filter((x) => x !== t.id),
                        )
                      }
                    />
                  )}
                  <button
                    title={t.title}
                    onClick={() => {
                      chooseThread(t.id);
                      if (meta.unread) act(() => tp(t, { unread: false }));
                    }}
                  >
                    {meta.folderId && (
                      <Folder
                        size={12}
                        aria-label={
                          state.ui.folders.find((f) => f.id === meta.folderId)?.name || '文件夹'
                        }
                      />
                    )}
                    <span>{t.title}</span>
                    {main && (
                      <small className="main-thread">
                        <Star size={12} fill="currentColor" /> Main
                      </small>
                    )}
                    {meta.archived && <Archive size={13} />}
                    {meta.trashed && <Trash2 size={13} />}
                    <ThreadStatusBadge status={getThreadStatus(t.id, state)} />
                    <time>{shortDate(t.updated)}</time>
                  </button>
                </div>
              );
            })}
            <div className="tree-controls">
              {selection === b.id ? (
                <>
                  <button
                    disabled={!checked.length}
                    onClick={() =>
                      run(() =>
                        post('/bots/' + b.id + '/threads-state', {
                          action: archived ? 'restore' : 'archive',
                          ids: checked,
                        }),
                      ).then(() => {
                        setSelection(null);
                        setChecked([]);
                      })
                    }
                  >
                    {archived ? '恢复所选' : '归档所选'}
                  </button>
                  <button
                    onClick={() => {
                      setSelection(null);
                      setChecked([]);
                    }}
                  >
                    取消
                  </button>
                </>
              ) : (
                <>
                  <button onClick={() => setFull({ ...full, [b.id]: !full[b.id] })}>
                    {full[b.id] ? '收起对话' : '显示全部 ' + threads.length + ' 个对话'}
                  </button>
                  <button
                    onClick={() => {
                      setSelection(b.id);
                      setChecked([]);
                    }}
                  >
                    选择对话
                  </button>
                </>
              )}
            </div>
          </div>
        )}
      </div>
    );
  };
  const b = menu?.item;
  const closeMenu = () => setMenu(null);
  return (
    <>
      {mobileOpen && <div className="sidebar-overlay" onClick={closeMobile} />}
      <aside className={'sidebar work-sidebar ' + (mobileOpen ? 'mobile-open' : '')}>
        <div className="sidebar-top">
          <img
            className="sidebar-wordmark"
            src="/picore-wordmark.png"
            width="93"
            height="31"
            alt="PiCore"
          />
          <div className="flex-1" />
          <CreatePopover
            bots={bots.filter((b) => !b.profile.hidden)}
            onBot={async () => {
              const created = await act(() => post('/bots', { random: true }));
              if (created) {
                setQuery('');
                setBotsOpen(true);
              }
              return created;
            }}
            onThread={async (target) => {
              const created = await newThread(target);
              if (created) {
                setQuery('');
                setBotsOpen(true);
                setFold((current) => ({ ...current, [target.id]: true }));
              }
              return created;
            }}
            onGroup={async (ids) => {
              const created = await newGroup(ids);
              if (created) {
                setQuery('');
                setGroupsOpen(true);
              }
              return created;
            }}
          />
          <IconButton label="关闭导航" className="mobile-only" onClick={closeMobile}>
            <X size={18} />
          </IconButton>
        </div>
        <label className="sidebar-search">
          <Search size={15} />
          <input
            aria-label="搜索 Bot 或对话"
            placeholder="搜索"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <div className="tree-scroll">
          <button
            className={'inbox-nav ' + (page === 'inbox' ? 'selected' : '')}
            onClick={() => navigate('inbox')}
          >
            <span className="inbox-envelope-icon" aria-hidden="true">
              <span className="inbox-envelope">
                !
                <span className="inbox-envelope-flap" />
              </span>
            </span>
            收件箱{unread > 0 && <b>{unread}</b>}
          </button>
          {generalBots.filter((b) => b.id === state.ui.chief).map(renderBot)}
          {groups.length > 0 && (
            <>
              <button
                className="sidebar-label"
                aria-expanded={groupsOpen}
                onClick={() => setGroupsOpen(!groupsOpen)}
              >
                群组 {groupsOpen ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
              </button>
              {groupsOpen &&
                groups.map((item) => (
                  <div
                    key={item.id}
                    className={
                      'sidebar-group-row ' +
                      (page === 'group' && group?.id === item.id ? 'selected' : '')
                    }
                    onContextMenu={(event) => openMenu(event, 'group', item)}
                  >
                    <button
                      type="button"
                      className="side-tool sidebar-group"
                      onClick={() => chooseGroup(item)}
                      title={item.title}
                    >
                      <Users size={16} aria-hidden="true" />
                      <span>{item.title}</span>
                    </button>
                    <IconButton
                      label={item.title + '群聊菜单'}
                      className="group-row-menu"
                      aria-haspopup="menu"
                      onClick={(event) => openMenu(event, 'group', item)}
                    >
                      <MoreHorizontal size={15} />
                    </IconButton>
                  </div>
                ))}
            </>
          )}
          <button
            className="sidebar-label"
            aria-expanded={botsOpen}
            onClick={() => setBotsOpen(!botsOpen)}
          >
            Bots {botsOpen ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
          </button>
          {botsOpen && generalBots.filter((b) => b.id !== state.ui.chief).map(renderBot)}
          {departmentRows.map(({ name, members }) => {
            const open = !!q || !foldedDepartments.includes(name);
            return (
              <section key={name} className="sidebar-department" aria-label={name}>
                <button
                  type="button"
                  className="sidebar-label"
                  aria-expanded={open}
                  onClick={() =>
                    setFoldedDepartments((current) =>
                      current.includes(name)
                        ? current.filter((item) => item !== name)
                        : [...current, name],
                    )
                  }
                >
                  <span>{name}</span>{' '}
                  {open ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                </button>
                {open && (
                  <>
                    {members.map(renderBot)}
                    <button
                      type="button"
                      className="sidebar-department-members"
                      onClick={() => setMemberDepartment(name)}
                    >
                      <Plus size={14} /> 添加或移除 Bot
                    </button>
                  </>
                )}
              </section>
            );
          })}
        </div>
        <div className="sidebar-tools">
          <button
            className="sidebar-label"
            aria-expanded={toolsOpen}
            onClick={() => setToolsOpen(!toolsOpen)}
          >
              功能 <ChevronDown size={12} />
          </button>
          {toolsOpen &&
            [
              ['routines', CalendarCheck, '自动化/定时'],
              ['map', Network, '团队地图'],
              ['published', LayoutGrid, '资料空间'],
              ['customizations', Sparkles, '自定义'],
            ].map(([key, Icon, label]) => (
              <button
                className={'side-tool ' + (page === key ? 'selected' : '')}
                key={key}
                onClick={() => navigate(key)}
              >
                <Icon size={16} />
                {label}
              </button>
            ))}
        </div>
        <div className="sidebar-person">
          <button onClick={(e) => openMenu(e, 'person')}>
            <span className="person-avatar">{state.ui.person.name[0]}</span>
            {state.ui.person.name}
          </button>
          <IconButton
            label="外部应用连接"
            onClick={() => openModal({ type: 'apps' })}
          >
            <Link size={16} />
          </IconButton>
        </div>
      </aside>
      {menu && (
        <>
          <div className="workspace-menu-scrim" onClick={closeMenu} />
          <div className="workspace-menu" role="menu" style={{ left: menu.left, top: menu.top }}>
            {menu.type === 'group' && (
              <>
                <Entry
                  icon={Pencil}
                  label="重命名群组聊天"
                  onClick={() => {
                    closeMenu();
                    setDialog({
                      title: '重命名群组聊天',
                      value: b.title,
                      save: (title) => patch('/groups/' + b.id, { title }),
                    });
                  }}
                />
                <Entry
                  icon={List}
                  label="设置描述"
                  onClick={() => {
                    closeMenu();
                    setDialog({
                      title: '设置群聊描述',
                      label: '描述',
                      value: b.description,
                      multiline: true,
                      save: (description) => patch('/groups/' + b.id, { description }),
                    });
                  }}
                />
                <Entry
                  icon={Clipboard}
                  label="复制对话 ID"
                  onClick={async () => {
                    closeMenu();
                    try {
                      await navigator.clipboard.writeText(b.id);
                      notify('已复制对话 ID');
                    } catch {
                      notify(b.id);
                    }
                  }}
                />
                <Entry
                  icon={Trash2}
                  label="删除群组聊天"
                  danger
                  onClick={() => {
                    closeMenu();
                    setDialog({ type: 'delete-group', title: '删除群组聊天', group: b });
                  }}
                />
              </>
            )}
            {menu.type === 'person' && (
              <>
                <Entry
                  icon={User}
                  label={state.ui.person.name}
                  sub="本地个人资料"
                  onClick={() => {
                    closeMenu();
                    setDialog({
                      title: '个人资料',
                      value: state.ui.person.name,
                      save: (v) => patch('/me', { name: v }),
                    });
                  }}
                />
                <Entry
                  icon={Smartphone}
                  label="设备"
                  sub={state.devices.length + ' 台已连接'}
                  onClick={() => {
                    closeMenu();
                    openModal({ type: 'settings', tab: 'mobile' });
                  }}
                />
                <Entry
                  icon={Settings}
                  label="设置"
                  onClick={() => {
                    closeMenu();
                    openModal({ type: 'settings' });
                  }}
                />
                <hr />
                <Entry
                  icon={Megaphone}
                  label="公告"
                  onClick={() => {
                    closeMenu();
                    openModal({ type: 'product', tab: 'news' });
                  }}
                />
                <Entry
                  icon={LifeBuoy}
                  label="帮助与版本"
                  onClick={() => {
                    closeMenu();
                    openModal({ type: 'product', tab: 'help' });
                  }}
                />
                <Entry
                  icon={Archive}
                  label={archived ? '隐藏归档和隐藏项' : '显示归档和隐藏项'}
                  onClick={() => {
                    setArchived(!archived);
                    closeMenu();
                  }}
                />
              </>
            )}
            {menu.type === 'bot' && (
              <>
                <Entry
                  icon={Pencil}
                  label="新建对话"
                  onClick={() => {
                    closeMenu();
                    newThread(b);
                  }}
                />
                <Entry
                  icon={Folder}
                  label="在文件夹中创建对话…"
                  onClick={() => {
                    closeMenu();
                    setDialog({ type: 'folder', bot: b, title: '在文件夹中创建对话' });
                  }}
                />
                <Entry
                  icon={FolderPlus}
                  label="添加文件夹"
                  onClick={() => {
                    closeMenu();
                    setDialog({
                      title: '添加文件夹',
                      save: (name) => post('/bots/' + b.id + '/folders', { name }),
                    });
                  }}
                />
                <Entry
                  icon={Trash2}
                  label="删除所有对话…"
                  danger
                  onClick={() => {
                    closeMenu();
                    setDialog({
                      type: 'archive',
                      bot: b,
                      title: '删除 ' + b.name + ' 的全部对话？',
                    });
                  }}
                />
                <hr />
                <Entry
                  icon={Pin}
                  label={b.profile.pinned ? '取消置顶' : '置顶'}
                  onClick={() => run(() => bp(b, { pinned: !b.profile.pinned }))}
                />
                <Entry
                  icon={ChiefCrown}
                  label={b.id === state.ui.chief ? '取消总协调机器人' : '设为总协调机器人'}
                  onClick={() => run(() => bp(b, { chief: b.id !== state.ui.chief }))}
                />
                <Entry
                  icon={FolderPlus}
                  label="移至部门"
                  onClick={() => {
                    closeMenu();
                    setDialog({
                      title: '移至部门',
                      label: '部门名称',
                      value: b.profile.department,
                      save: (department) => bp(b, { department }),
                    });
                  }}
                />
                <Entry
                  icon={Bell}
                  label={b.profile.unread ? '取消未读标记' : '标记为未读'}
                  onClick={() => run(() => bp(b, { unread: !b.profile.unread }))}
                />
                <Entry
                  icon={Check}
                  label="将所有对话标为已读"
                  onClick={() =>
                    run(async () => {
                      await post('/bots/' + b.id + '/threads-state', { action: 'read' });
                      await bp(b, { unread: false });
                    })
                  }
                />
                <hr />
                <Entry
                  icon={Pencil}
                  label="编辑资料"
                  onClick={() => {
                    closeMenu();
                    editBot(b);
                  }}
                />
                <Entry
                  icon={Copy}
                  label="复制 Bot"
                  onClick={() => run(() => post('/bots/' + b.id + '/duplicate'))}
                />
                <Entry
                  icon={b.profile.paused ? Play : Pause}
                  label={b.profile.paused ? '继续此 Bot' : '暂停此 Bot'}
                  onClick={() =>
                    run(() => patch('/bots/' + b.id + '/hold', { paused: !b.profile.paused }))
                  }
                />
                <Entry
                  icon={state.ui.holdAll ? Play : Pause}
                  label={state.ui.holdAll ? '继续全部 Bot' : '暂停全部 Bot'}
                  onClick={() => run(() => patch('/holds', { paused: !state.ui.holdAll }))}
                />
                <Entry
                  icon={Clipboard}
                  label="复制主会话 ID"
                  onClick={async () => {
                    closeMenu();
                    const id = state.ui.main[b.id];
                    if (!id) return notify('暂无主会话');
                    try {
                      await navigator.clipboard.writeText(id);
                      notify('已复制对话 ID');
                    } catch {
                      notify(id);
                    }
                  }}
                />
                <Entry
                  icon={EyeOff}
                  label={b.profile.hidden ? '在侧栏显示' : '从侧栏隐藏'}
                  onClick={() => run(() => bp(b, { hidden: !b.profile.hidden }))}
                />
              </>
            )}
            {menu.type === 'thread' && (
              <>
                <Entry
                  icon={Pencil}
                  label="重命名对话"
                  onClick={() => {
                    closeMenu();
                    setDialog({
                      title: '重命名对话',
                      value: b.title,
                      save: (title) => tp(b, { title }),
                    });
                  }}
                />
                <Entry
                  icon={Folder}
                  label="移动到文件夹"
                  onClick={() => {
                    closeMenu();
                    setDialog({ type: 'move-folder', thread: b, title: '移动对话到文件夹' });
                  }}
                />
                <Entry
                  icon={Star}
                  label="设为主会话"
                  onClick={() => run(() => tp(b, { main: true }))}
                />
                <Entry
                  icon={Pin}
                  label={state.ui.threads[b.id]?.pinned ? '取消置顶' : '置顶对话'}
                  onClick={() => run(() => tp(b, { pinned: !state.ui.threads[b.id]?.pinned }))}
                />
                <Entry
                  icon={Bell}
                  label="切换未读标记"
                  onClick={() => run(() => tp(b, { unread: !state.ui.threads[b.id]?.unread }))}
                />
                <Entry
                  icon={Archive}
                  label={state.ui.threads[b.id]?.archived ? '恢复对话' : '归档对话'}
                  onClick={() => run(() => tp(b, { archived: !state.ui.threads[b.id]?.archived }))}
                />
                <Entry
                  icon={Trash2}
                  label={state.ui.threads[b.id]?.trashed ? '从回收站恢复' : '删除对话'}
                  danger={!state.ui.threads[b.id]?.trashed}
                  onClick={() =>
                    run(() => tp(b, { trashed: !state.ui.threads[b.id]?.trashed, archived: false }))
                  }
                />
                <Entry
                  icon={Clipboard}
                  label="复制对话 ID"
                  onClick={async () => {
                    closeMenu();
                    try {
                      await navigator.clipboard.writeText(b.id);
                      notify('已复制对话 ID');
                    } catch {
                      notify(b.id);
                    }
                  }}
                />
              </>
            )}
          </div>
        </>
      )}
      {memberDepartment && (
        <DepartmentMembersDialog
          name={memberDepartment}
          bots={bots.filter((b) => archived || !b.profile.hidden)}
          onClose={() => setMemberDepartment(null)}
          act={act}
        />
      )}
      {dialog &&
        (!dialog.type ? (
          <FormDialog
            target={dialog}
            onClose={() => setDialog(null)}
            save={(v) => act(() => dialog.save(v))}
          />
        ) : (
          <Modal title={dialog.title} onClose={() => setDialog(null)}>
            <div className="form padded">
              {dialog.type === 'delete-group' ? (
                <>
                  <p>删除「{dialog.group.title}」后，它将从群组列表移除。</p>
                  <div className="form-actions">
                    <button type="button" className="button" onClick={() => setDialog(null)}>
                      取消
                    </button>
                    <button
                      type="button"
                      className="button danger"
                      onClick={async (event) => {
                        const button = event.currentTarget;
                        button.disabled = true;
                        if (await removeGroup(dialog.group.id)) setDialog(null);
                        else button.disabled = false;
                      }}
                    >
                      删除群聊
                    </button>
                  </div>
                </>
              ) : dialog.type === 'move-folder' ? (
                <>
                  {[
                    { id: null, name: '从文件夹移出' },
                    ...state.ui.folders.filter((f) => f.bot_id === dialog.thread.bot_id),
                  ].map((f) => (
                    <button
                      key={f.id || 'none'}
                      className="button"
                      onClick={() =>
                        act(() => tp(dialog.thread, { folderId: f.id })).then(
                          (ok) => ok && setDialog(null),
                        )
                      }
                    >
                      <Folder size={15} />
                      {f.name}
                    </button>
                  ))}
                </>
              ) : dialog.type === 'folder' ? (
                state.ui.folders.filter((f) => f.bot_id === dialog.bot.id).length ? (
                  state.ui.folders
                    .filter((f) => f.bot_id === dialog.bot.id)
                    .map((f) => (
                      <button
                        key={f.id}
                        className="button"
                        onClick={() => {
                          newThread(dialog.bot, f.id);
                          setDialog(null);
                        }}
                      >
                        <Folder size={15} />
                        {f.name}
                      </button>
                    ))
                ) : (
                  <p>请先通过 Bot 菜单添加文件夹。</p>
                )
              ) : (
                <>
                  <p>对话会移入回收站，可通过个人菜单中的「显示归档和隐藏项」恢复。</p>
                  <button
                    className="button primary"
                    onClick={() =>
                      run(() =>
                        post('/bots/' + dialog.bot.id + '/threads-state', { action: 'trash' }),
                      ).then((ok) => ok && setDialog(null))
                    }
                  >
                    移入回收站
                  </button>
                </>
              )}
            </div>
          </Modal>
        ))}
    </>
  );
}

function DepartmentMembersDialog({ name, bots, onClose, act }) {
  const [original] = useState(() =>
    bots.filter((b) => departmentName(b.profile) === name).map((b) => b.id),
  );
  const [selected, setSelected] = useState(original);
  const [busy, setBusy] = useState(false);
  const added = selected.filter((id) => !original.includes(id));
  const removed = original.filter((id) => !selected.includes(id));
  return (
    <Modal title={name + ' · 成员'} onClose={onClose}>
      <form
        className="form"
        onSubmit={async (event) => {
          event.preventDefault();
          if (busy || (!added.length && !removed.length)) return;
          setBusy(true);
          try {
            if (await act(() => patch('/team-map/departments/members', { name, added, removed })))
              onClose();
          } finally {
            setBusy(false);
          }
        }}
      >
        <p className="muted">勾选 Bot 移入本部门，取消勾选会将该成员移回「常规」。</p>
        <div className="sidebar-create-list department-member-list">
          {bots.map((b) => (
            <label key={b.id}>
              <input
                type="checkbox"
                checked={selected.includes(b.id)}
                disabled={busy}
                onChange={(event) =>
                  setSelected((ids) =>
                    event.target.checked ? [...ids, b.id] : ids.filter((id) => id !== b.id),
                  )
                }
              />
              <Avatar bot={b} size={24} />
              <span>{b.name}</span>
              <small>{departmentName(b.profile)}</small>
            </label>
          ))}
        </div>
        <div className="form-actions">
          <button type="button" className="button" onClick={onClose}>
            取消
          </button>
          <button
            type="submit"
            className="button primary"
            disabled={busy || (!added.length && !removed.length)}
          >
            保存成员
          </button>
        </div>
      </form>
    </Modal>
  );
}

function CreatePopover({ bots, onBot, onThread, onGroup }) {
  const [stage, setStage] = useState('');
  const [members, setMembers] = useState<any[]>([]);
  const [busy, setBusy] = useState(false);
  const trigger = useRef<any>(null);
  const panel = useRef<any>(null);
  const close = () => {
    setStage('');
    setMembers([]);
    trigger.current?.focus();
  };
  useEffect(() => {
    if (stage) panel.current?.querySelector('button')?.focus();
  }, [stage]);
  const submit = async (action) => {
    if (busy) return;
    setBusy(true);
    try {
      if (await action()) close();
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="sidebar-create">
      <IconButton
        label="新建"
        ref={trigger}
        aria-haspopup="dialog"
        aria-expanded={!!stage}
        onClick={() => (stage ? close() : setStage('menu'))}
      >
        <Plus size={17} />
      </IconButton>
      {stage && (
        <>
          <div className="workspace-menu-scrim" onClick={close} />
          <div
            className="workspace-menu sidebar-create-panel"
            role="dialog"
            aria-label={stage === 'chat' ? '新建聊天' : stage === 'group' ? '新建群聊' : '新建'}
            ref={panel}
            onKeyDown={(event) => {
              if (event.key === 'Escape') {
                event.stopPropagation();
                close();
              }
            }}
            onBlur={(event) => {
              if (
                event.relatedTarget &&
                !event.currentTarget.contains(event.relatedTarget) &&
                event.relatedTarget !== trigger.current
              ) {
                setStage('');
                setMembers([]);
              }
            }}
          >
            {stage === 'menu' ? (
              <>
                <button type="button" disabled={busy} onClick={() => setStage('chat')}>
                  <MessageSquarePlus size={16} /> 新建聊天
                </button>
                <button type="button" disabled={busy} onClick={() => submit(onBot)}>
                  <UserRoundPlus size={16} /> 新建 Bot
                </button>
                <button type="button" disabled={busy} onClick={() => setStage('group')}>
                  <Users size={16} /> 新建群聊
                </button>
              </>
            ) : (
              <>
                <div className="sidebar-create-heading">
                  <IconButton
                    label="返回新建菜单"
                    onClick={() => {
                      setMembers([]);
                      setStage('menu');
                    }}
                    disabled={busy}
                  >
                    <ArrowLeft size={15} />
                  </IconButton>
                  <strong>{stage === 'chat' ? '选择聊天的 Bot' : '选择群聊成员'}</strong>
                </div>
                <div className="sidebar-create-list">
                  {!bots.length && <p>暂无可选 Bot</p>}
                  {bots.map((b) =>
                    stage === 'chat' ? (
                      <button
                        type="button"
                        key={b.id}
                        disabled={busy}
                        onClick={() => submit(() => onThread(b))}
                      >
                        <Avatar bot={b} size={24} /> <span>{b.name}</span>
                      </button>
                    ) : (
                      <label key={b.id}>
                        <input
                          type="checkbox"
                          checked={members.includes(b.id)}
                          disabled={busy}
                          onChange={(event) =>
                            setMembers((ids) =>
                              event.target.checked
                                ? [...ids, b.id]
                                : ids.filter((id) => id !== b.id),
                            )
                          }
                        />
                        <Avatar bot={b} size={24} /> <span>{b.name}</span>
                      </label>
                    ),
                  )}
                </div>
                {stage === 'group' && (
                  <div className="sidebar-create-footer">
                    <span>已选 {members.length} 位</span>
                    <button
                      type="button"
                      className="button primary small"
                      disabled={busy || !members.length}
                      onClick={() => submit(() => onGroup(members))}
                    >
                      创建群聊
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        </>
      )}
    </div>
  );
}

function usageLines(record) {
  if (record.reportedBy === 'codex') {
    const u = record.usage.total || {};
    return [
      ['输入', u.inputTokens],
      ['输出', u.outputTokens],
      ['缓存读取', u.cachedInputTokens],
      ['推理', u.reasoningOutputTokens],
      ['上下文窗口', record.contextWindow],
    ];
  }
  const rows = Object.values(record.usage?.models || {});
  const total = (key) => rows.reduce((sum, u) => sum + (Number(u[key]) || 0), 0);
  return [
    ['输入', total('input')],
    ['输出', total('output')],
    ['缓存读取', total('cacheRead')],
    ['上下文窗口', record.contextWindow],
  ];
}
const sections = [
  ['identity', User, '身份'],
  ['soul', Sparkles, '人设指令'],
  ['skills', BookOpen, '技能'],
  ['memory', Brain, '记忆'],
  ['library', Library, '资料库'],
  ['routines', CalendarClock, '例行任务'],
  ['access', Network, '工具与访问'],
  ['privacy', Lock, '隐私脱敏'],
  ['usage', Coins, '用量'],
];

function ImageSettings({ state, act, onClose }) {
  const [form, setForm] = useState({ ...state.ui.image, apiKey: '' });
  return (
    <Modal title="图片生成设置" onClose={onClose}>
      <form
        className="form"
        onSubmit={async (e) => {
          e.preventDefault();
          if (await act(() => post('/settings/image', form))) onClose();
        }}
      >
        {['baseUrl', 'model', 'apiKey'].map((key, i) => (
          <label key={key}>
            {['API 地址', '模型', 'API Key'][i]}
            <input
              type={i === 2 ? 'password' : 'text'}
              required={i < 2 || !form.configured}
              value={form[key]}
              onChange={(e) => setForm({ ...form, [key]: e.target.value })}
            />
          </label>
        ))}
        <small className="muted">使用兼容 Images API 的提供方，生成结果需返回 b64_json。</small>
        <button className="button primary">保存图片设置</button>
      </form>
    </Modal>
  );
}

export function BotEditor({
  bot,
  state,
  act,
  onClose,
  onArtifact,
  onThread,
  changeEngine,
  onSetup,
  navigate,
  initial = 'identity',
  events = [],
}) {
  const validSection = (s: string) => (sections.some(([k]) => k === s) ? s : 'identity');
  const [section, setSection] = useState(() => validSection(initial)),
    [stats, setStats] = useState<any>(null),
    [statsError, setStatsError] = useState(''),
    [redaction, setRedaction] = useState<any>(null),
    [secretLabel, setSecretLabel] = useState(''),
    [secretValue, setSecretValue] = useState(''),
    [memTitle, setMemTitle] = useState(''),
    [memContent, setMemContent] = useState(''),
    [cmdName, setCmdName] = useState(''),
    [cmdDesc, setCmdDesc] = useState(''),
    [cmdPrompt, setCmdPrompt] = useState(''),
    [name, setName] = useState(bot.name),
    [role, setRole] = useState(bot.role),
    [soul, setSoul] = useState(bot.instructions),
    [editSkill, setEditSkill] = useState<any>(null),
    [imageSettings, setImageSettings] = useState(false),
    [direction, setDirection] = useState(''),
    [generating, setGenerating] = useState(false),
    [showBodies, setShowBodies] = useState(false);
  const { profile } = bot;
  const saveProfile = (body) => act(() => patch('/bots/' + bot.id + '/profile', body));
  const saveBot = (body) => act(() => patch('/bots/' + bot.id, body));
  const saveRedaction = async (body) => {
    const res = await act(() => patch('/bots/' + bot.id + '/redaction', body));
    if (res) setRedaction(res);
    return res;
  };
  const refreshKey = state.latestSeq;
  useEffect(() => {
    setSection(validSection(initial));
  }, [initial, bot.id]);
  useEffect(() => {
    setName(bot.name);
    setRole(bot.role);
    setSoul(bot.instructions);
  }, [bot.id, bot.name, bot.role, bot.instructions]);
  useEffect(() => {
    let live = true;
    api('/bots/' + bot.id + '/overview')
      .then((data) => {
        if (live) {
          setStats(data);
          setStatsError('');
        }
      })
      .catch((error) => {
        if (live) setStatsError(error.message);
      });
    api('/bots/' + bot.id + '/redaction')
      .then((data) => {
        if (live) setRedaction(data);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [bot.id, refreshKey]);
  const files = state.artifacts.filter((a) => a.bot_id === bot.id),
    routines = state.routines.filter((r) => r.bot_id === bot.id),
    skills = profile.skills || [],
    commands = profile.commands || [],
    botMemories = (state.memories || []).filter(
      (m: any) => m.bot_id === bot.id || ['profile', 'longterm', 'shared'].includes(m.scope),
    );
  const empty = (label) => <p className="muted">{label}</p>;
  const updateSkills = async (next) => {
    if (await saveProfile({ skills: next })) setEditSkill(null);
  };
  const upload = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    await act(async () => {
      if (file.size > 10 * 1024 * 1024) throw Error('图片最大 10 MB');
      const image = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result).split(',')[1]);
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });
      await api('/bots/' + bot.id + '/avatar', { method: 'PUT', body: { image } });
    });
  };
  function content(key) {
    switch (key) {
      case 'overview':
        return (
          <>
            <p>{bot.role}</p>
            <dl className="facts">
              <dt>引擎</dt>
              <dd>{engineName[bot.engine]}</dd>
              <dt>对话</dt>
              <dd>{state.threads.filter((t) => t.bot_id === bot.id && t.has_messages !== 0).length}</dd>
              <dt>自动化</dt>
              <dd>{routines.length}</dd>
              <dt>角色</dt>
              <dd>{state.ui.chief === bot.id ? '总协调机器人' : '机器人'}</dd>
            </dl>
          </>
        );
      case 'identity':
        return (
          <>
            <div className="identity-card">
              <div className="identity-top">
                头像
                <button onClick={() => act(() => remove('/bots/' + bot.id + '/avatar'))}>
                  重置吉祥物
                </button>
              </div>
              <div className="identity-avatar">
                <Avatar bot={bot} size={116} />
              </div>
              <label className="identity-upload">
                <ImagePlus size={15} />
                上传图片
                <input
                  type="file"
                  aria-label="上传头像"
                  accept="image/png,image/jpeg,image/gif,image/webp"
                  onChange={upload}
                />
              </label>
              <small>PNG、JPEG、GIF 或 WebP · 最大 10 MB</small>
              {profile.avatarVersion && (
                <button
                  type="button"
                  className="identity-action"
                  onClick={() =>
                    saveProfile({
                      avatarSource: profile.avatarSource === 'mascot' ? 'image' : 'mascot',
                    })
                  }
                >
                  {profile.avatarSource === 'mascot' ? '使用已保存图片' : '使用搭配头像'}
                </button>
              )}
              <label className="field-title">轮廓</label>
              <div className="mascot-grid mascot-grid-featured" role="group" aria-label="轮廓">
                {Object.entries(mascotBodies).map(([body, label]) => {
                  const active = profile.avatarSource !== 'image' && profile.body === body;
                  return (
                    <button
                      key={body}
                      type="button"
                      className={active ? 'active' : ''}
                      aria-pressed={active}
                      onClick={() => saveProfile({ body })}
                    >
                      <MascotArtwork body={body} />
                      <span>{label}</span>
                    </button>
                  );
                })}
              </div>
              <label className="field-title">面部特征</label>
              <div className="segmented stretch" role="group" aria-label="面部颜色">
                {['white', 'black'].map((value, i) => (
                  <button
                    key={value}
                    type="button"
                    className={mascotFace(profile.face, profile.body) === value ? 'active' : ''}
                    aria-pressed={mascotFace(profile.face, profile.body) === value}
                    onClick={() => saveProfile({ face: value })}
                  >
                    {['白色', '黑色'][i]}
                  </button>
                ))}
              </div>
              <label className="field-title">表情</label>
              <div className="mascot-grid mascot-grid-featured" role="group" aria-label="表情">
                {Object.entries(expressionOptions).map(([expression, label]) => {
                  const active = (profile.expression || 'neutral') === expression;
                  return (
                    <button
                      key={expression}
                      type="button"
                      className={active ? 'active' : ''}
                      aria-pressed={active}
                      onClick={() => saveProfile({ expression })}
                    >
                      <MascotArtwork expression={expression} faceOnly />
                      <span>{label}</span>
                    </button>
                  );
                })}
              </div>
              <label className="field-title">颜色</label>
              <div className="avatar-colors">
                {avatarColors.map((color, i) => (
                  <button
                    key={color}
                    aria-label={
                      [
                        '绿色',
                        '蓝色',
                        '红色',
                        '橙色',
                        '紫色',
                        '青色',
                        '粉色',
                        '黄色',
                        '墨绿',
                        '珊瑚色',
                        '灰色',
                        '银色',
                      ][i]
                    }
                    data-color={color}
                    className={bot.color === color ? 'active' : ''}
                    onClick={() => saveProfile({ color })}
                  />
                ))}
              </div>
              <button className="identity-action" onClick={() => setShowBodies(!showBodies)}>
                <LayoutGrid size={15} />
                吉祥物图库 {showBodies ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
              </button>
              {showBodies && (
                <div className="mascot-grid">
                  {bodies.map((body, i) => (
                    <button
                      key={body}
                      aria-label={
                        [
                          '指针',
                          '水滴',
                          '盾牌',
                          '菱形',
                          '星星',
                          '云朵',
                          '幽灵',
                          '彗星',
                          '叶子',
                          '闪光',
                          '月亮',
                          '火箭',
                        ][i]
                      }
                      className={(profile.body || 'pointer') === body ? 'active' : ''}
                      onClick={() => saveProfile({ body, shape: 'mascot' })}
                    >
                      <Avatar
                        bot={{
                          ...bot,
                          profile: { ...profile, avatarVersion: null, body, shape: 'mascot' },
                        }}
                        size={36}
                      />
                    </button>
                  ))}
                </div>
              )}
              <div className="avatar-ai">
                <p>
                  <Sparkles size={15} />用 AI 生成
                </p>
                {!state.ui.image.configured ? (
                  <button className="text-button" onClick={() => setImageSettings(true)}>
                    打开图片设置
                  </button>
                ) : (
                  <>
                    <textarea
                      className="plain-input"
                      aria-label="生成方向"
                      placeholder="描述你想要的吉祥物"
                      rows={2}
                      value={direction}
                      onChange={(e) => setDirection(e.target.value)}
                    />
                    <button
                      className="button"
                      disabled={generating || state.device.role !== 'owner'}
                      onClick={async () => {
                        setGenerating(true);
                        await act(() =>
                          post('/bots/' + bot.id + '/avatar/generate', { prompt: direction }),
                        );
                        setGenerating(false);
                      }}
                    >
                      {generating ? '生成中…' : '生成头像'}
                    </button>{' '}
                    <button className="text-button" onClick={() => setImageSettings(true)}>
                      图片设置
                    </button>
                  </>
                )}
              </div>
            </div>
            <form
              className="form profile-form"
              onSubmit={(e) => {
                e.preventDefault();
                saveBot({ name, role });
              }}
            >
              <label>
                名称
                <input
                  required
                  maxLength={40}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </label>
              <label>
                简介
                <input maxLength={80} value={role} onChange={(e) => setRole(e.target.value)} />
              </label>
              <button className="button primary self-start">保存身份</button>
            </form>
          </>
        );
      case 'soul':
        return (
          <div className="inspector-stack">
            <form
              className="inspector-card form"
              onSubmit={(e) => {
                e.preventDefault();
                saveBot({ instructions: soul });
              }}
            >
              <div className="inspector-card-head">
                <strong>长期系统指令</strong>
                <small className="muted">{soul.length} / 12,000</small>
              </div>
              <p className="muted">定义该 Bot 的角色定位、工作原则与硬性红线，每轮对话自动注入上下文。</p>
              <textarea
                rows={9}
                required
                value={soul}
                maxLength={12000}
                onChange={(e) => setSoul(e.target.value)}
              />
              <button className="button primary self-start">保存指令</button>
            </form>
            <div className="inspector-card">
              <div className="inspector-card-head">
                <strong>回复风格</strong>
              </div>
              <div className="style-choice-list">
                {[
                  ['default', '默认完整答复', '结构清晰、完整呈现分析与产物，由模型自行组织排版'],
                  ['conversational', '简短对话式', '精炼平实、重点先行，适合快速往返协作与追问'],
                ].map(([val, title, desc]) => {
                  const active = (profile.replyStyle || 'default') === val;
                  return (
                    <button
                      type="button"
                      key={val}
                      className={'style-choice' + (active ? ' active' : '')}
                      onClick={() => saveProfile({ replyStyle: val })}
                    >
                      <span className="style-choice-dot" />
                      <span>
                        <strong>{title}</strong>
                        <small>{desc}</small>
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        );
      case 'skills':
        return (
          <div className="inspector-stack">
            <div className="inspector-card">
              <div className="inspector-card-head">
                <strong>已装载技能（{skills.length}）</strong>
                <button
                  type="button"
                  className="button"
                  onClick={() =>
                    setEditSkill({ title: '', body: '', enabled: true, index: skills.length })
                  }
                >
                  <Plus size={14} /> 添加技能
                </button>
              </div>
              {skills.length ? (
                <div className="inspector-list">
                  {skills.map((skill, index) => (
                    <div className="editor-row" key={index}>
                      <input
                        type="checkbox"
                        aria-label={'启用 ' + skill.title}
                        checked={skill.enabled}
                        onChange={(e) =>
                          updateSkills(
                            skills.map((s, i) => (i === index ? { ...s, enabled: e.target.checked } : s)),
                          )
                        }
                      />
                      <button onClick={() => setEditSkill({ ...skill, index })}>{skill.title}</button>
                      <IconButton
                        label="移除技能"
                        onClick={() => updateSkills(skills.filter((_, i) => i !== index))}
                      >
                        <Trash2 size={14} />
                      </IconButton>
                    </div>
                  ))}
                </div>
              ) : (
                empty('尚未添加自定义技能。点击右上角「添加技能」为该 Bot 扩展专属能力。')
              )}
            </div>
            <div className="inspector-card">
              <div className="inspector-card-head">
                <strong>自定义快捷命令</strong>
                <small className="muted">{commands.length} 条</small>
              </div>
              <p className="muted">为高频任务创建 `/name` 快捷命令模板，用 `{`{input}`}` 代表后续输入内容。</p>
              {commands.length > 0 && (
                <div className="inspector-list">
                  {commands.map((cmd: any, idx: number) => (
                    <div className="editor-row" key={idx}>
                      <span className="cmd-pill">/{cmd.name}</span>
                      <span className="cmd-desc">{cmd.desc || cmd.prompt}</span>
                      <IconButton
                        label="删除命令"
                        onClick={() =>
                          saveProfile({ commands: commands.filter((_: any, i: number) => i !== idx) })
                        }
                      >
                        <Trash2 size={14} />
                      </IconButton>
                    </div>
                  ))}
                </div>
              )}
              <form
                className="form"
                onSubmit={async (e) => {
                  e.preventDefault();
                  const clean = cmdName.replace(/^\/+/, '').trim().slice(0, 32);
                  if (!clean || !cmdPrompt.trim()) return;
                  const next = [
                    ...commands,
                    { name: clean, desc: cmdDesc.trim().slice(0, 80), prompt: cmdPrompt.trim().slice(0, 2000) },
                  ];
                  if (await saveProfile({ commands: next })) {
                    setCmdName('');
                    setCmdDesc('');
                    setCmdPrompt('');
                  }
                }}
              >
                <div className="inline-two">
                  <input
                    placeholder="/name"
                    value={cmdName}
                    onChange={(e) => setCmdName(e.target.value)}
                  />
                  <input
                    placeholder="一句话说明用途"
                    value={cmdDesc}
                    onChange={(e) => setCmdDesc(e.target.value)}
                  />
                </div>
                <textarea
                  rows={3}
                  placeholder="机器人应该做什么。用 {input} 表示命令后面输入的文本。"
                  value={cmdPrompt}
                  onChange={(e) => setCmdPrompt(e.target.value)}
                />
                <button className="button self-start" disabled={!cmdName.trim() || !cmdPrompt.trim()}>
                  保存命令
                </button>
              </form>
            </div>
          </div>
        );
      case 'memory':
        return (
          <div className="inspector-stack">
            <div className="inspector-card">
              <div className="inspector-card-head">
                <strong>记忆机制</strong>
              </div>
              <label className="toggle-row">
                <span>
                  <strong>自动提炼长期记忆</strong>
                  <small>每轮对话结束后自动抽取稳定偏好、项目事实与决策写入 SQLite 记忆库</small>
                </span>
                <input
                  type="checkbox"
                  checked={bot.memoryCapture !== false}
                  onChange={(e) => saveBot({ memoryCapture: e.target.checked })}
                />
              </label>
            </div>
            <div className="inspector-card">
              <div className="inspector-card-head">
                <strong>新增长期记忆</strong>
              </div>
              <form
                className="form"
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!memTitle.trim() || !memContent.trim()) return;
                  const ok = await act(() =>
                    post('/memories', {
                      scope: 'private',
                      botId: bot.id,
                      title: memTitle.trim(),
                      content: memContent.trim(),
                    }),
                  );
                  if (ok) {
                    setMemTitle('');
                    setMemContent('');
                  }
                }}
              >
                <input
                  placeholder="记忆标题（例如：代码输出规范）"
                  value={memTitle}
                  onChange={(e) => setMemTitle(e.target.value)}
                />
                <textarea
                  rows={3}
                  placeholder="写下希望该 Bot 长期记住的规则、偏好或背景事实…"
                  value={memContent}
                  onChange={(e) => setMemContent(e.target.value)}
                />
                <button
                  className="button primary self-start"
                  disabled={!memTitle.trim() || !memContent.trim()}
                >
                  写入记忆
                </button>
              </form>
            </div>
            <div className="inspector-card">
              <div className="inspector-card-head">
                <strong>已生效记忆（{botMemories.length}）</strong>
              </div>
              {botMemories.length ? (
                <div className="inspector-list">
                  {botMemories.slice(0, 20).map((m: any) => (
                    <div className="memory-item-card" key={m.id}>
                      <div className="memory-item-head">
                        <strong>{m.title}</strong>
                        <span className="inspector-pill">{m.scope}</span>
                      </div>
                      <p>{String(m.content || '').slice(0, 140)}</p>
                    </div>
                  ))}
                </div>
              ) : (
                empty('暂无已保存的长期记忆，对话中让 Bot 记住偏好或直接在上方添加。')
              )}
            </div>
          </div>
        );
      case 'library':
        return (
          <div className="inspector-stack">
            <div className="inspector-card">
              <div className="inspector-card-head">
                <strong>交付物与文件（{files.length}）</strong>
              </div>
              {files.length ? (
                <div className="inspector-list">
                  {files.map((f) => (
                    <button className="editor-row note-row" key={f.id} onClick={() => onArtifact(f)}>
                      <FileText size={16} />
                      <span>{f.title}</span>
                      <span className="inspector-pill">
                        {f.mime === 'text/html' ? '网页应用' : '文档'}
                      </span>
                      <ArrowUpRight size={14} />
                    </button>
                  ))}
                </div>
              ) : (
                empty('此 Bot 生成的文档、代码与网页应用会出现在这里。')
              )}
            </div>
          </div>
        );
      case 'routines':
        return (
          <div className="inspector-stack">
            <div className="inspector-card">
              <div className="inspector-card-head">
                <strong>例行任务（{routines.length}）</strong>
                <button type="button" className="button primary" onClick={() => navigate('routines')}>
                  <Plus size={14} /> 管理计划
                </button>
              </div>
              {routines.length ? (
                <div className="inspector-list">
                  {routines.map((r) => (
                    <div className="routine-mini-card" key={r.id}>
                      <div className="routine-mini-head">
                        <strong>{r.title}</strong>
                        <span className={'inspector-pill ' + (r.enabled ? 'ok' : '')}>
                          {r.enabled ? '已开启' : '已停用'}
                        </span>
                      </div>
                      <small className="muted">
                        每 {r.interval_minutes} 分钟 · 下次执行 {r.enabled ? shortDate(r.next_run) : '—'}
                      </small>
                    </div>
                  ))}
                </div>
              ) : (
                empty('该 Bot 还没有定时任务，可点击右上角创建或在聊天中直接让 Bot 调用 routine_create 创建。')
              )}
            </div>
          </div>
        );
      case 'access':
        return (
          <div className="inspector-stack">
            <div className="inspector-card">
              <div className="inspector-card-head">
                <strong>运行环境与连接</strong>
              </div>
              <dl className="facts">
                <dt>当前工作区</dt>
                <dd>{state.workspace.name}</dd>
                <dt>MCP 工具连接</dt>
                <dd>{stats?.access.mcp.length || 0} 个服务器</dd>
              </dl>
              <button type="button" className="button self-start" onClick={() => onSetup('mcp')}>
                管理 MCP 服务器
              </button>
            </div>
            <div className="inspector-card">
              <div className="inspector-card-head">
                <strong>工具开关与审批策略</strong>
              </div>
              <p className="muted">控制各内置工具的默认行为；直连 API 全局审批强度可在输入框右下角随时一键切换。</p>
              <div className="inspector-list">
                {Object.entries(bot.permissions)
                  .filter(([name]) => name !== 'update_plan')
                  .map(([name, value]) => (
                    <label className="permission-row" key={name}>
                      <span>{toolName[name] || name}</span>
                      <select
                        aria-label={(toolName[name] || name) + '权限'}
                        disabled={state.workspace.id !== 'local' && !['read', 'write', 'edit', 'bash', 'app_create', 'artifact_create', 'memory_save', 'routine_create', 'run_subagents', 'delegate_task', 'ask_user'].includes(name)}
                        value={value as string}
                        onChange={(e) =>
                          saveBot({ permissions: { ...bot.permissions, [name]: e.target.value } })
                        }
                      >
                        <option value="allow">允许</option>
                        <option value="ask">询问</option>
                        <option value="deny">拒绝</option>
                      </select>
                    </label>
                  ))}
              </div>
            </div>
          </div>
        );
      case 'privacy': {
        const rd = redaction || {
          enabled: true,
          rules: { email: true, phone: true, apiKey: true, custom: true },
          customSecrets: [],
          stats: { totalRedacted: 0, requestCount: 0, uniqueValues: 0, byType: {} },
        };
        return (
          <div className="inspector-stack">
            <div className="inspector-card privacy-hero">
              <div className="inspector-card-head">
                <strong>本地隐私脱敏网关</strong>
                <label className="mini-switch">
                  <input
                    type="checkbox"
                    checked={!!rd.enabled}
                    onChange={(e) => saveRedaction({ enabled: e.target.checked })}
                  />
                  <span>{rd.enabled ? '已开启' : '已关闭'}</span>
                </label>
              </div>
              <p className="muted">
                借鉴 Magpie 脱敏思路：敏感信息在离开 PiCore 发往外部大模型 API 之前，会在本地自动替换为临时编码（如 <code>{'{{EMAIL_a1b2c3d4}}'}</code>），云端模型永远看不到真实内容；回复返回后再由本地无感还原。
              </p>
              <div className="metric-grid">
                <div className="metric-tile">
                  <strong>{rd.stats?.totalRedacted || 0}</strong>
                  <span>累计脱敏处</span>
                </div>
                <div className="metric-tile">
                  <strong>{rd.stats?.requestCount || 0}</strong>
                  <span>已保护请求</span>
                </div>
                <div className="metric-tile">
                  <strong>{rd.stats?.uniqueValues || 0}</strong>
                  <span>保护独立值</span>
                </div>
              </div>
            </div>
            <div className="inspector-card">
              <div className="inspector-card-head">
                <strong>自动脱敏规则</strong>
              </div>
              <div className="inspector-list">
                {[
                  ['email', '电子邮箱地址', '自动识别并替换为 {{EMAIL_xxxx}}'],
                  ['phone', '手机号码', '自动识别 11 位手机号并替换为 {{PHONE_xxxx}}'],
                  ['apiKey', 'API Key 与 Token', '自动拦截 sk- / ghp_ / AIza 等常见密钥'],
                  ['custom', '自定义敏感词保险箱', '匹配下方录入的密码、账号与内部机密'],
                ].map(([key, title, desc]) => (
                  <label className="toggle-row" key={key}>
                    <span>
                      <strong>{title}</strong>
                      <small>{desc}</small>
                    </span>
                    <input
                      type="checkbox"
                      checked={!!rd.rules?.[key]}
                      disabled={!rd.enabled}
                      onChange={(e) =>
                        saveRedaction({ rules: { ...rd.rules, [key]: e.target.checked } })
                      }
                    />
                  </label>
                ))}
              </div>
            </div>
            <div className="inspector-card">
              <div className="inspector-card-head">
                <strong>自定义敏感词保险箱（{rd.customSecrets?.length || 0}）</strong>
              </div>
              <p className="muted">录入密码、内部域名或测试账号后，仅保存在本机/当前工作区，发给模型前自动脱敏。</p>
              {rd.customSecrets?.length > 0 && (
                <div className="inspector-list">
                  {rd.customSecrets.map((item: any) => (
                    <div className="editor-row" key={item.id}>
                      <Lock size={14} />
                      <span>{item.label}</span>
                      <code className="secret-mask">{item.masked}</code>
                      <IconButton
                        label="移除敏感项"
                        onClick={() => saveRedaction({ removeSecretId: item.id })}
                      >
                        <Trash2 size={14} />
                      </IconButton>
                    </div>
                  ))}
                </div>
              )}
              <form
                className="form"
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!secretLabel.trim() || secretValue.trim().length < 3) return;
                  const res = await saveRedaction({
                    addSecret: { label: secretLabel.trim(), value: secretValue.trim() },
                  });
                  if (res) {
                    setSecretLabel('');
                    setSecretValue('');
                  }
                }}
              >
                <div className="inline-two">
                  <input
                    placeholder="名称（如：测试密码）"
                    value={secretLabel}
                    onChange={(e) => setSecretLabel(e.target.value)}
                  />
                  <input
                    type="password"
                    placeholder="要保护的真实内容"
                    value={secretValue}
                    onChange={(e) => setSecretValue(e.target.value)}
                  />
                </div>
                <button
                  className="button self-start"
                  disabled={!secretLabel.trim() || secretValue.trim().length < 3}
                >
                  添加到保险箱
                </button>
              </form>
            </div>
          </div>
        );
      }
      case 'usage': {
        const usageList = stats?.usage || [];
        let totalIn = 0,
          totalOut = 0;
        for (const u of usageList) {
          for (const [lbl, n] of usageLines(u.payload)) {
            if (lbl === '输入' && Number.isFinite(n)) totalIn += n;
            if (lbl === '输出' && Number.isFinite(n)) totalOut += n;
          }
        }
        const totalTokens = totalIn + totalOut;
        const estCny = ((totalIn / 1e6) * 2 + (totalOut / 1e6) * 8).toFixed(3);
        return (
          <div className="inspector-stack">
            <div className="inspector-card">
              <div className="inspector-card-head">
                <strong>用量概览</strong>
              </div>
              <div className="metric-grid">
                <div className="metric-tile">
                  <strong>{stats?.runs?.length || 0}</strong>
                  <span>总轮次</span>
                </div>
                <div className="metric-tile">
                  <strong>{totalTokens >= 1000 ? (totalTokens / 1000).toFixed(1) + 'K' : totalTokens}</strong>
                  <span>累计 Token</span>
                </div>
                <div className="metric-tile">
                  <strong>¥{estCny}</strong>
                  <span>估算费用</span>
                </div>
              </div>
            </div>
            <div className="inspector-card">
              <div className="inspector-card-head">
                <strong>会话用量明细</strong>
              </div>
              {statsError
                ? empty(statsError)
                : usageList.length
                  ? usageList.map((u) => (
                      <details key={u.thread_id + u.engine} className="usage-detail-row">
                        <summary>
                          {engineName[u.engine]} · {longDate(u.created)}
                        </summary>
                        <dl className="facts">
                          {usageLines(u.payload)
                            .filter(([, n]) => Number.isFinite(n))
                            .map(([label, n]) => (
                              <React.Fragment key={label}>
                                <dt>{label}</dt>
                                <dd>{n.toLocaleString('zh-CN')} tokens</dd>
                              </React.Fragment>
                            ))}
                        </dl>
                      </details>
                    ))
                  : empty(stats ? '暂无模型用量记录。' : '加载中…')}
            </div>
          </div>
        );
      }
      default:
        return null;
    }
  }
  return (
    <aside className="bot-inspector picore-studio">
      <header className="studio-head">
        <div className="studio-head-info">
          <Avatar bot={bot} size={32} />
          <div>
            <strong>{bot.name}</strong>
            <small>{bot.role || '智能助手'}</small>
          </div>
        </div>
        <IconButton label="关闭编辑资料" onClick={onClose}>
          <X size={17} />
        </IconButton>
      </header>
      <nav className="studio-tabs" aria-label="Bot 配置板块">
        {sections.map(([key, Icon, label]) => (
          <button
            type="button"
            key={key}
            className={'studio-tab' + (section === key ? ' active' : '')}
            aria-current={section === key ? 'page' : undefined}
            onClick={() => setSection(key)}
          >
            <Icon size={13} />
            <span>{label}</span>
          </button>
        ))}
      </nav>
      <div className="inspector-scroll studio-body">
        <div className={'inspector-content ' + section}>{content(section)}</div>
      </div>
      {imageSettings && (
        <ImageSettings state={state} act={act} onClose={() => setImageSettings(false)} />
      )}
      {editSkill && (
        <Modal title="技能指令" onClose={() => setEditSkill(null)}>
          <form
            className="form"
            onSubmit={(e) => {
              e.preventDefault();
              const { index, ...skill } = editSkill;
              const next = [...skills];
              next[index] = skill;
              updateSkills(next);
            }}
          >
            <label>
              名称
              <input
                required
                value={editSkill.title}
                onChange={(e) => setEditSkill({ ...editSkill, title: e.target.value })}
              />
            </label>
            <label>
              指令
              <textarea
                required
                rows={6}
                value={editSkill.body}
                onChange={(e) => setEditSkill({ ...editSkill, body: e.target.value })}
              />
            </label>
            <button className="button primary">保存技能</button>
          </form>
        </Modal>
      )}
    </aside>
  );
}

export function ProductPanel({ tab, onClose }) {
  const [data, setData] = useState(),
    [error, setError] = useState('');
  useEffect(() => {
    api('/product')
      .then(setData)
      .catch((e) => setError(e.message));
  }, []);
  return (
    <Modal title={{ plan: '方案和账单', news: '公告', help: '帮助与版本' }[tab]} onClose={onClose}>
      <div className="padded product-info">
        {error ||
          (!data ? (
            <p>加载中…</p>
          ) : tab === 'plan' ? (
            <>
              <h3>{data.plan}</h3>
              <p>费用由你连接的模型或 CLI 提供方结算。</p>
              <p>当前服务：{data.hosting}</p>
            </>
          ) : tab === 'news' ? (
            data.announcements.map((a) => (
              <article key={a.title}>
                <h3>{a.title}</h3>
                <p>{a.text}</p>
              </article>
            ))
          ) : (
            <>
              <h3>PiCore {data.version}</h3>
              <p>{data.updates}。</p>
              <p>在设置中连接模型，在设备页为手机配对，或通过 Bot 菜单编辑资料。</p>
              <button className="button" onClick={() => location.reload()}>
                重新加载网页
              </button>
            </>
          ))}
      </div>
    </Modal>
  );
}

export function HtmlAppFrame({ file }) {
  // Keep author code in an opaque-origin iframe, with no external subresources or form targets.
  const policy =
    "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; connect-src 'none'; base-uri 'none'; form-action 'none'";
  const source =
    '<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="' +
    policy +
    '"><meta name="viewport" content="width=device-width, initial-scale=1">' +
    file.content.replace(/^\s*<!doctype[^>]*>/i, '');
  return (
    <iframe
      className="html-app-frame"
      title={file.title}
      sandbox="allow-scripts"
      referrerPolicy="no-referrer"
      srcDoc={source}
    />
  );
}

const assetCategories = [
  { id: 'all', label: '全部', icon: LayoutGrid },
  { id: 'page', label: '页面', icon: Code2, extensions: /\.(html?|xhtml|mhtml)$/i },
  { id: 'slides', label: '幻灯片', icon: Presentation, extensions: /\.(pptx?|ppsx?|odp|key)$/i },
  { id: 'sheet', label: '电子表格', icon: FileSpreadsheet, extensions: /\.(xlsx?|xlsm|ods|csv|tsv|numbers)$/i },
  { id: 'document', label: '文档', icon: FileText, extensions: /\.(docx?|docm|odt|pdf|md|txt|rtf|pages|epub)$/i },
  { id: 'image', label: '图像', icon: Image, extensions: /\.(png|jpe?g|webp|gif|svg|avif|tiff?|ico|bmp|heic)$/i },
  { id: 'site', label: '站点', icon: Globe },
  { id: 'other', label: '其他文件', icon: File },
];

function assetCategory(file) {
  if (file.mime === 'text/html') return assetCategories[1];
  if (file.mime === 'text/markdown') return assetCategories[4];
  return assetCategories.find((category) => category.extensions?.test(file.title)) ?? assetCategories.at(-1);
}

export function AssetLibrary({ state, act, onBack, onArtifact }) {
  const [category, setCategory] = useState('all');
  const [query, setQuery] = useState('');
  const [availability, setAvailability] = useState<any>({});
  const hasLocalFiles = state.artifacts.some((file) => file.local_file);
  useEffect(() => {
    if (!hasLocalFiles) return;
    const controller = new AbortController();
    let pending = false;
    async function refresh() {
      if (document.hidden || pending) return;
      pending = true;
      try {
        const status = await api('/artifacts/availability', { signal: controller.signal });
        if (!controller.signal.aborted) setAvailability(status);
      } catch {
        // Keep the last confirmed state during a temporary disconnect.
      } finally {
        pending = false;
      }
    }
    refresh();
    const timer = setInterval(refresh, 5000);
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('focus', refresh);
    return () => {
      controller.abort();
      clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('focus', refresh);
    };
  }, [hasLocalFiles]);

  const bots = new Map(state.bots.map((bot) => [bot.id, bot]));
  const publications = new Map(state.ui.published.map((site) => [site.artifact_id, site]));
  const term = query.trim().toLowerCase();
  const entries = state.artifacts.map((file) => ({
    file,
    bot: bots.get(file.bot_id),
    type: assetCategory(file),
    site: publications.get(file.id),
  })).filter(({ file, bot, type, site }) =>
    (category === 'all' || (category === 'site' ? !!site : type.id === category)) &&
    (!term || [file.title, bot?.name, type.label].some((value) => value?.toLowerCase().includes(term))),
  );
  const activeCategory = assetCategories.find((type) => type.id === category);
  return (
    <>
      <PageHeader title="资料空间" onBack={onBack} />
      <div className="workspace-page asset-library">
        <div className="asset-library-toolbar">
          <div className="asset-categories" role="group" aria-label="附件类别">
            {assetCategories.map((type) => (
              <button
                type="button"
                key={type.id}
                aria-pressed={category === type.id}
                onClick={() => setCategory(type.id)}
              >
                {type.label}
              </button>
            ))}
          </div>
          <label className="asset-search">
            <Search size={15} aria-hidden="true" />
            <input type="search" aria-label="搜索附件或 Bot" placeholder="搜索附件或 Bot" value={query} onChange={(e) => setQuery(e.target.value)} />
          </label>
        </div>
        {entries.length ? (
          <ul className="asset-list" aria-label={activeCategory.label + '附件'}>
            {entries.map(({ file, bot, type, site }) => {
              const missing = file.local_file && (availability[file.id] ?? file.available) === false;
              const shownType = category === 'site' ? activeCategory : type;
              const Icon = shownType.icon;
              const download = `/api/artifacts/${file.id}/download`;
              return (
                <li className="asset-row" key={file.id}>
                  <span className={`asset-type asset-type-${shownType.id}`}><Icon size={19} aria-hidden="true" /></span>
                  <div className="asset-details">
                    <strong title={file.title}>{file.title}</strong>
                    <small>
                      {shownType.label} · {shortDate(file.created)}
                      {missing && <span className="asset-missing">链接/文件已失效</span>}
                    </small>
                  </div>
                  <span className="asset-author">
                    {bot && <Avatar bot={bot} size={20} />}
                    <span>{bot?.name ?? '已移除的 Bot'}</span>
                  </span>
                  <div className="asset-actions">
                    {!!missing && <button className="button" onClick={() => onArtifact(file)}>查看批注</button>}
                    {!missing && (category === 'site' ? (
                      <>
                        <a className="button" href={'?published=' + site.id} target="_blank" rel="noreferrer">
                          打开站点 <ArrowUpRight size={14} />
                        </a>
                        <button className="text-button" onClick={() => act(() => remove('/publications/' + site.id))}>
                          取消发布
                        </button>
                      </>
                    ) : (
                      <>
                        <button className="button" onClick={() => onArtifact(file)}>预览</button>
                        <a className="button" href={download} aria-label={`下载 ${file.title}`}>
                          <Download size={15} aria-hidden="true" /> 下载
                        </a>
                      </>
                    ))}
                  </div>
                </li>
              );
            })}
          </ul>
        ) : (
          <div className="published-empty">
            <span><activeCategory.icon size={21} aria-hidden="true" /></span>
            <h3>{term ? '没有匹配的附件' : category === 'all' ? '还没有附件' : `还没有${activeCategory.label}`}</h3>
            {!term && (category === 'all' || category === 'site') && (
              <p>{category === 'site' ? '在页面预览中发布网页后，站点会出现在这里。' : 'Bot 保存或交付的附件会出现在这里。'}</p>
              )}
          </div>
        )}
      </div>
    </>
  );
}

export function PublishedView({ publication }) {
  const [value, setValue] = useState<any>(null),
    [error, setError] = useState('');
  useEffect(() => {
    post('/session')
      .then(() => api('/publications/' + publication))
      .then(setValue)
      .catch((e) => setError(e.message));
  }, [publication]);
  return (
    <main className={'published-view ' + (value?.mime === 'text/html' ? 'published-web-app' : '')}>
      <a className="text-link" href={location.pathname}>
        <ArrowLeft size={16} />
        PiCore
      </a>
      {error ? (
        <p>{error}</p>
      ) : value ? (
        value.mime === 'text/html' ? (
          <HtmlAppFrame file={value} />
        ) : (
          <>
            <h1>{value.title}</h1>
            <Markdown>{value.content}</Markdown>
          </>
        )
      ) : (
        <p>加载中…</p>
      )}
    </main>
  );
}
export function PageHeader({ title, onBack, children }) {
  return (
    <header className="workspace-page-header">
      <IconButton label="返回聊天" onClick={onBack}>
        <ArrowLeft size={18} />
      </IconButton>
      <h1>{title}</h1>
      <div>{children}</div>
    </header>
  );
}

const minute = 60000,
  hour = 60 * minute,
  day = 24 * hour;
const midnight = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const offsetDay = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const weekStart = (d) => offsetDay(d, -((d.getDay() + 6) % 7));
const inputDate = (ms) => {
  const d = new Date(ms);
  return new Date(ms - d.getTimezoneOffset() * minute).toISOString().slice(0, 16);
};
const dateKey = (d) => [d.getFullYear(), d.getMonth() + 1, d.getDate()].join('-');
const intervalLabel = (n) =>
  ({ 0: '仅执行一次', 1: '每分钟', 60: '每小时', 1440: '每天', 10080: '每周' })[n] ||
  '每 ' + n + ' 分钟';
const weekday = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];

export function Automations({ state, act, onBack, onThread, mode, setMode, botId }) {
  const [focus, setFocus] = useState(() => midnight(new Date())),
    [month, setMonth] = useState(() => new Date()),
    [range, setRange] = useState('week'),
    [editing, setEditing] = useState<any>(null),
    [runs, setRuns] = useState<any[]>([]),
    [runsError, setRunsError] = useState(''),
    [botSearch, setBotSearch] = useState('');
  const now = Date.now();
  const calendar = mode === 'calendar';
  function newAt(when = now + 3600000, id = botId || state.ui.chief || state.bots[0]?.id) {
    setEditing({
      bot_id: id,
      title: '',
      prompt: '',
      interval_minutes: 1440,
      next_run: when,
      enabled: 1,
    });
  }
  const [wake, setWake] = useState<any>(null);
  useEffect(() => {
    api('/routines/wake')
      .then(setWake)
      .catch(() => {});
  }, [state.latestSeq]);
  const selectedId = editing?.id;
  useEffect(() => {
    let live = true;
    setRuns([]);
    setRunsError('');
    if (selectedId)
      api('/routines/' + selectedId + '/runs')
        .then((data) => {
          if (live) setRuns(data);
        })
        .catch((e) => {
          if (live) setRunsError(e.message);
        });
    return () => {
      live = false;
    };
  }, [selectedId, state.latestSeq]);
  const start = range === 'week' ? weekStart(focus) : focus;
  const dates = Array.from({ length: range === 'week' ? 7 : 1 }, (_, i) => offsetDay(start, i));
  const end = offsetDay(start, dates.length);
  const items = state.routines.filter((r) => !botId || r.bot_id === botId);
  const occurrences = items.flatMap((r) => {
    if (!r.enabled) return [];
    const step = r.interval_minutes * minute;
    if (!step) return r.next_run >= +start && r.next_run < +end ? [{ r, at: r.next_run }] : [];
    const first = r.next_run + Math.ceil((+start - r.next_run) / step) * step;
    const from = Math.max(first, r.created);
    const aligned = first + Math.max(0, Math.ceil((from - first) / step)) * step;
    const stride = step * Math.max(1, Math.ceil((30 * minute) / step));
    return Array.from({ length: Math.max(0, Math.ceil((+end - aligned) / stride)) }, (_, i) => ({
      r,
      at: aligned + i * stride,
    }));
  });
  const selectDate = (d) => {
    setFocus(midnight(d));
    setMonth(d);
  };
  const monthFirst = new Date(month.getFullYear(), month.getMonth(), 1),
    monthGrid = weekStart(monthFirst);
  const marker = (e, d, h, bot) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const mins =
      Math.floor(Math.max(0, Math.min(0.99, (e.clientY - rect.top) / rect.height)) * 4) * 15;
    const at = new Date(d);
    at.setHours(h, mins, 0, 0);
    newAt(+at, bot || undefined);
  };
  const setField = (k, v) => setEditing({ ...editing, [k]: v });
  return (
    <div className="automation-page">
      <PageHeader title="自动化/定时" onBack={onBack}>
        <div className="segmented">
          <button className={!calendar ? 'active' : ''} onClick={() => setMode('list')}>
            列表
          </button>
          <button className={calendar ? 'active' : ''} onClick={() => setMode('calendar')}>
            日历
          </button>
        </div>
        <button className="button primary" onClick={() => newAt()}>
          <Plus size={16} />
          新建
        </button>
      </PageHeader>
      {!calendar ? (
        <div className="routine-list-v2">
          {items.length ? (
            items.map((r) => (
              <div className="routine-card" key={r.id}>
                <i className={'routine-dot ' + (r.enabled ? 'on' : '')} />
                <button className="routine-open" onClick={() => setEditing({ ...r })}>
                  <strong>{r.title}</strong>
                  <span>
                    {intervalLabel(r.interval_minutes)} ·{' '}
                    {state.bots.find((b) => b.id === r.bot_id)?.name} · {r.prompt}
                  </span>
                  <small>{r.enabled ? '已开启 · 下次 ' + longDate(r.next_run) : '已停用'}</small>
                </button>
                <button
                  role="switch"
                  aria-label={r.title}
                  aria-checked={!!r.enabled}
                  className={'switch ' + (r.enabled ? 'on' : '')}
                  onClick={() => act(() => patch('/routines/' + r.id, { enabled: !r.enabled }))}
                >
                  <span />
                </button>
              </div>
            ))
          ) : (
            <div className="page-empty">
              <Zap size={27} />
              <p>暂无自动化任务</p>
              <button className="text-button" onClick={() => newAt()}>
                安排第一个任务
              </button>
            </div>
          )}
          <div className="routine-host-note">
            <Monitor size={14} />
            <span>
              {wake?.supported
                ? '为计划执行的自动化让这台电脑保持唤醒'
                : '宿主在线时运行，到期任务会在恢复后补跑一次。'}
              {wake?.enabled && (
                <small>{wake.error || (wake.active ? '保持唤醒已生效' : '启用自动化后生效')}</small>
              )}
            </span>
            {wake?.supported && (
              <button
                role="switch"
                aria-label="保持电脑唤醒"
                aria-checked={wake.enabled}
                disabled={state.device.role !== 'owner'}
                className={'switch ' + (wake.enabled ? 'on' : '')}
                onClick={() =>
                  act(async () =>
                    setWake(await patch('/routines/wake', { enabled: !wake.enabled })),
                  )
                }
              >
                <span />
              </button>
            )}
          </div>
        </div>
      ) : (
        <>
          <div className="calendar-nav">
            <IconButton
              label="上一段时间"
              onClick={() => selectDate(offsetDay(focus, -dates.length))}
            >
              <ChevronLeft size={17} />
            </IconButton>
            <IconButton
              label="下一段时间"
              onClick={() => selectDate(offsetDay(focus, dates.length))}
            >
              <ChevronRight size={17} />
            </IconButton>
            <strong>
              {start.toLocaleDateString('zh-CN')}
              {dates.length > 1 ? ' – ' + dates.at(-1).toLocaleDateString('zh-CN') : ''}
            </strong>
            <button className="button small" onClick={() => selectDate(new Date())}>
              今天
            </button>
            <div className="flex-1" />
            <div className="segmented">
              <button className={range === 'day' ? 'active' : ''} onClick={() => setRange('day')}>
                日
              </button>
              <button className={range === 'week' ? 'active' : ''} onClick={() => setRange('week')}>
                周
              </button>
            </div>
          </div>
          <div className="calendar-layout">
            <aside className="cal-side">
              <div className="mini-head">
                <strong>
                  {month.getFullYear()}年{month.getMonth() + 1}月
                </strong>
                <IconButton
                  label="上个月"
                  onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))}
                >
                  <ChevronLeft size={14} />
                </IconButton>
                <IconButton
                  label="下个月"
                  onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))}
                >
                  <ChevronRight size={14} />
                </IconButton>
              </div>
              <div className="mini-cal">
                {weekday.map((x) => (
                  <small key={x}>{x.slice(1)}</small>
                ))}
                {Array.from({ length: 42 }, (_, i) => offsetDay(monthGrid, i)).map((d) => (
                  <button
                    key={dateKey(d)}
                    onClick={() => selectDate(d)}
                    className={
                      (dateKey(d) === dateKey(focus) ? 'selected ' : '') +
                      (d.getMonth() !== month.getMonth() ? 'out' : '')
                    }
                  >
                    {d.getDate()}
                  </button>
                ))}
              </div>
              <div className="cal-bot-list">
                <strong>我的机器人</strong>
                <label className="inspector-search">
                  <Search size={14} />
                  <input
                    placeholder="搜索机器人"
                    value={botSearch}
                    onChange={(e) => setBotSearch(e.target.value)}
                  />
                </label>
                {state.bots
                  .filter((b) => b.name.toLowerCase().includes(botSearch.toLowerCase()))
                  .map((b) => (
                    <button
                      draggable
                      onDragStart={(e) => e.dataTransfer.setData('text/plain', b.id)}
                      key={b.id}
                      onClick={() => newAt(+focus + 9 * hour, b.id)}
                    >
                      <Avatar bot={b} size={30} />
                      <span>
                        {b.name}
                        <small>{b.role}</small>
                      </span>
                    </button>
                  ))}
              </div>
            </aside>
            <div className="calendar-scroll">
              <div className="cal-grid" style={{ '--columns': dates.length }}>
                <div className="cal-timezone">
                  {
                    new Intl.DateTimeFormat('en', { timeZoneName: 'shortOffset' })
                      .formatToParts(focus)
                      .find((p) => p.type === 'timeZoneName')?.value
                  }
                </div>
                {dates.map((d) => (
                  <div
                    className={'cal-date ' + (dateKey(d) === dateKey(new Date()) ? 'today' : '')}
                    key={+d}
                  >
                    <small>{weekday[(d.getDay() + 6) % 7]}</small>
                    <b>{d.getDate()}</b>
                  </div>
                ))}
                {Array.from({ length: 24 }, (_, h) => (
                  <React.Fragment key={h}>
                    <div className="cal-hour">{h}时</div>
                    {dates.map((d) => (
                      <div
                        className="cal-cell"
                        key={+d}
                        onDragOver={(e) => e.preventDefault()}
                        onDrop={(e) => {
                          e.preventDefault();
                          const id = e.dataTransfer.getData('text/plain');
                          if (state.bots.some((b) => b.id === id)) marker(e, d, h, id);
                        }}
                      >
                        <button
                          className="cal-slot"
                          aria-label={'在 ' + shortDate(d) + ' ' + h + ' 时安排任务'}
                          onClick={(e) => marker(e, d, h)}
                        />
                        {occurrences
                          .filter((o) => {
                            const dt = new Date(o.at);
                            return dateKey(dt) === dateKey(d) && dt.getHours() === h;
                          })
                          .slice(0, 3)
                          .map((o) => (
                            <button
                              key={o.r.id + o.at}
                              title={o.r.title + ' · ' + time(o.at)}
                              className="cal-event"
                              style={{ top: (new Date(o.at).getMinutes() / 60) * 100 + '%' }}
                              onClick={() => setEditing({ ...o.r })}
                            >
                              <span>{o.r.title}</span>
                              <small>{time(o.at)}</small>
                            </button>
                          ))}
                      </div>
                    ))}
                  </React.Fragment>
                ))}
              </div>
            </div>
          </div>
        </>
      )}
      {editing && (
        <Modal title={editing.id ? '编辑自动化' : '新建自动化'} onClose={() => setEditing(null)}>
          <form
            className="form"
            onSubmit={async (e) => {
              e.preventDefault();
              const body = {
                title: editing.title,
                prompt: editing.prompt,
                botId: editing.bot_id,
                intervalMinutes: editing.interval_minutes,
                startsAt: editing.next_run,
                enabled: !!editing.enabled,
              };
              if (
                await act(() =>
                  editing.id ? patch('/routines/' + editing.id, body) : post('/routines', body),
                )
              )
                setEditing(null);
            }}
          >
            <label>
              名称
              <input
                required
                maxLength={100}
                value={editing.title}
                onChange={(e) => setField('title', e.target.value)}
              />
            </label>
            <label>
              执行机器人
              <select value={editing.bot_id} onChange={(e) => setField('bot_id', e.target.value)}>
                {state.bots.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </label>
            <div className="schedule-fields">
              <label>
                开始时间
                <input
                  type="datetime-local"
                  required
                  value={inputDate(editing.next_run)}
                  onChange={(e) => {
                    const v = +new Date(e.target.value);
                    if (Number.isFinite(v)) setField('next_run', v);
                  }}
                />
              </label>
              <label>
                重复
                <select
                  value={editing.interval_minutes}
                  onChange={(e) => setField('interval_minutes', Number(e.target.value))}
                >
                  {[...new Set([0, 1, 60, 1440, 10080, editing.interval_minutes])].map((n) => (
                    <option key={n} value={n}>
                      {intervalLabel(n)}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <label>
              任务内容
              <textarea
                required
                maxLength={10000}
                rows={4}
                value={editing.prompt}
                onChange={(e) => setField('prompt', e.target.value)}
              />
            </label>
            {editing.id && (
              <>
                <div className="inline-actions">
                  <button
                    type="button"
                    className="button"
                    onClick={() =>
                      act(async () => {
                        const turn = await post('/routines/' + editing.id + '/run');
                        setEditing(null);
                        onThread(turn.thread_id);
                      })
                    }
                  >
                    <Play size={14} />
                    立即运行
                  </button>
                  <button
                    type="button"
                    className="button danger"
                    onClick={() =>
                      act(() => remove('/routines/' + editing.id)).then(
                        (ok) => ok && setEditing(null),
                      )
                    }
                  >
                    <Trash2 size={14} />
                    删除自动化
                  </button>
                </div>
                <div className="run-list">
                  <strong>运行记录</strong>
                  {runsError ||
                    (!runs.length ? (
                      <p className="muted">暂无运行记录</p>
                    ) : (
                      runs.map((r) => (
                        <button
                          type="button"
                          key={r.id}
                          onClick={() => {
                            setEditing(null);
                            onThread(r.thread_id);
                          }}
                        >
                          {longDate(r.created)} · {statusName[r.status]} <ArrowUpRight size={13} />
                        </button>
                      ))
                    ))}
                </div>
              </>
            )}
            <button className="button primary">保存自动化</button>
          </form>
        </Modal>
      )}
    </div>
  );
}
