import React, { useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  MessageCircle,
  Minus,
  Plus,
  Users,
} from 'lucide-react';
import { newSendId, post } from './api';
import { Avatar, ChiefCrown, IconButton, Modal, engineName } from './ui';
import { ProviderMark } from './models';
import { mentionStart } from '../shared/group-mentions.ts';
import { mapDirectory, mapTargets } from '../shared/team-map.ts';
import './team-map.css';

const firstView = { x: 28, y: 34, zoom: 1 };

function BotCard({ bot, state, marked, chief, onBot, onChat }) {
  const selection = state.modelOptions.selections[state.ui.main[bot.id]]?.active;
  const engine = selection?.engine || bot.engine;
  const options = state.modelOptions;
  const connection =
    options.api.find((item) => item.id === selection?.provider) ||
    options.api.find((item) => item.configured);
  const cli =
    engine === 'codex' ? options.cli : options.externalCli.find((item) => item.id === engine);
  const model =
    selection?.model ||
    (engine === 'pi' ? connection?.model : cli?.models?.find((item) => item.isDefault)?.name);
  const label = model || engineName[engine] || '未设置模型';
  return (
    <article className={'team-card' + (marked ? ' targeted' : '')}>
      <button type="button" className="team-card-profile" onClick={() => onBot(bot)}>
        <Avatar bot={bot} size={38} />
        <span>
          <strong>
            {bot.name} {chief && <ChiefCrown className="chief" size={14} aria-label="总协调 Bot" />}
          </strong>
          <small>{bot.role}</small>
        </span>
      </button>
      <footer>
        <IconButton label={'打开与 ' + bot.name + ' 的对话'} onClick={() => onChat(bot)}>
          <MessageCircle size={14} />
        </IconButton>
        <span title={label}>
          {engine !== 'unconfigured' && (
            <ProviderMark engine={engine} connection={connection} size={14} />
          )}
          <span>{label}</span>
        </span>
      </footer>
    </article>
  );
}

export function TeamMap({ state, onBack, onBot, onChat, onThread, act, notify }) {
  const [view, setView] = useState(firstView);
  const [dragging, setDragging] = useState(false);
  const [draft, setDraft] = useState('');
  const [range, setRange] = useState<any>(null);
  const [active, setActive] = useState(0);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState<any[]>([]);
  const [adding, setAdding] = useState(false);
  const [department, setDepartment] = useState('');
  const [initialBot, setInitialBot] = useState('');
  const input = useRef<any>(null);
  const viewport = useRef<any>(null);
  const drag = useRef<any>(null);
  const pending = useRef<any>(null);
  const { names, sections, visible } = mapDirectory(state.bots, state.ui.departments || []);
  const targets = mapTargets(draft, names);
  const matches = range
    ? [
        { id: 'everyone', alias: 'everyone', botIds: visible.map((bot) => bot.id) },
        ...names.filter((entry) => entry.department),
        ...names.filter((entry) => !entry.department),
      ].filter((entry) => entry.alias.toLowerCase().startsWith(range.query.toLowerCase()))
    : [];
  const highlight = Math.min(active, matches.length - 1);
  function zoomBy(delta) {
    setView((prev) => {
      const zoom = Math.min(1.7, Math.max(0.45, Math.round((prev.zoom + delta) * 100) / 100));
      const cx = viewport.current.clientWidth / 2;
      const cy = viewport.current.clientHeight / 2;
      return {
        zoom,
        x: cx + ((prev.x - cx) * zoom) / prev.zoom,
        y: cy + ((prev.y - cy) * zoom) / prev.zoom,
      };
    });
  }
  function panningStart(event) {
    if (event.button !== 0 || event.target.closest('button, input, textarea, summary, a')) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { x: event.clientX - view.x, y: event.clientY - view.y };
    setDragging(true);
  }
  function panningEnd() {
    drag.current = null;
    setDragging(false);
  }
  function updateRange(element) {
    setRange(mentionStart(element.value, element.selectionStart));
    setActive(0);
  }
  function pickMention(entry) {
    const prefix = draft.slice(0, range.start) + '@' + entry.alias + ' ';
    setDraft(prefix + draft.slice(range.end).replace(/^ /, ''));
    setRange(null);
    requestAnimationFrame(() => {
      input.current?.focus();
      input.current?.setSelectionRange(prefix.length, prefix.length);
    });
  }
  async function send(event) {
    event.preventDefault();
    if (busy || !targets.length) return;
    const text = draft.trim();
    if (pending.current?.text !== text) pending.current = { text, sendId: newSendId() };
    setBusy(true);
    try {
      const result = await post('/team-map/messages', pending.current);
      setSent(result.deliveries);
      pending.current = null;
      setDraft('');
      setRange(null);
      if (result.skipped.length) notify(result.skipped.join('；'));
    } catch (error) {
      notify(error.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <header className="workspace-page-header team-map-header">
        <IconButton label="返回对话" onClick={onBack}>
          <ArrowLeft size={17} />
        </IconButton>
        <div>
          <h1>团队地图</h1>
          <span>{visible.length} 位 Bot</span>
        </div>
        <button
          type="button"
          className="button small"
          onClick={() => {
            setDepartment('');
            setInitialBot('');
            setAdding(true);
          }}
        >
          <Plus size={15} /> 新建部门
        </button>
      </header>
      <div className="team-map-stage">
        <div
          className={'team-map-viewport' + (dragging ? ' dragging' : '')}
          aria-label="团队地图画布"
          ref={viewport}
          onPointerDown={panningStart}
          onPointerMove={(event) => {
            if (!drag.current) return;
            const { x, y } = drag.current;
            setView((current) => ({ ...current, x: event.clientX - x, y: event.clientY - y }));
          }}
          onPointerUp={panningEnd}
          onPointerCancel={panningEnd}
          onLostPointerCapture={panningEnd}
          style={{
            backgroundPosition: `${view.x}px ${view.y}px`,
            backgroundSize: `${20 * view.zoom}px ${20 * view.zoom}px`,
          }}
        >
          <div
            className="team-map-world"
            style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.zoom})` }}
          >
            <div className="team-map-departments">
              {sections.map((section) => {
                const chief = section.bots.find((bot) => bot.id === state.ui.chief);
                const members = section.bots.filter((bot) => bot.id !== chief?.id);
                const card = (bot) => (
                  <BotCard
                    key={bot.id}
                    bot={bot}
                    state={state}
                    chief={bot.id === chief?.id}
                    marked={targets.includes(bot.id)}
                    onBot={onBot}
                    onChat={onChat}
                  />
                );
                return (
                  <section className="team-department" key={section.name}>
                    <header>
                      <h2>{section.name}</h2>
                      <span>{section.bots.length} 位</span>
                    </header>
                    <div className="team-department-members">
                      {chief && card(chief)}
                      {chief && members.length > 0 && (
                        <ArrowRight
                          size={19}
                          className="team-chief-arrow"
                          aria-label="协调本部门成员"
                        />
                      )}
                      <div className="team-members-grid">{members.map(card)}</div>
                      {!section.bots.length && <p className="muted">暂无成员</p>}
                    </div>
                  </section>
                );
              })}
            </div>
          </div>
        </div>
        <form className="team-map-composer" onSubmit={send}>
          {sent.length > 0 && (
            <div className="team-sent" role="status">
              已发送至
              {sent.map(({ botId, threadId }) => (
                <button type="button" key={botId} onClick={() => onThread(threadId)}>
                  {state.bots.find((bot) => bot.id === botId)?.name}
                </button>
              ))}
            </div>
          )}
          <div className="team-map-input">
            {matches.length > 0 && (
              <div
                className="mention-list"
                id="map-mentions"
                role="listbox"
                aria-label="提及 Bot 或部门"
              >
                {matches.map((entry, index) => (
                  <button
                    key={entry.id}
                    id={'map-mention-' + index}
                    type="button"
                    tabIndex={-1}
                    role="option"
                    aria-selected={index === highlight}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => pickMention(entry)}
                  >
                    {entry.id === 'everyone' || entry.department ? (
                      <Users size={17} />
                    ) : (
                      <Avatar bot={entry} size={26} />
                    )}
                    <span>
                      <strong>{entry.alias}</strong>
                      <small>
                        {entry.id === 'everyone' || entry.department
                          ? `${entry.botIds.length} 位 Bot`
                          : entry.role}
                      </small>
                    </span>
                  </button>
                ))}
              </div>
            )}
            <input
              ref={input}
              value={draft}
              maxLength={50000}
              aria-label="团队地图消息"
              aria-autocomplete="list"
              aria-controls={matches.length ? 'map-mentions' : undefined}
              aria-activedescendant={matches.length ? 'map-mention-' + highlight : undefined}
              placeholder="给 Bot 发消息，输入 @ 提及 Bot、部门或 everyone"
              onChange={(event) => {
                setDraft(event.target.value);
                updateRange(event.target);
              }}
              onClick={(event) => updateRange(event.target)}
              onBlur={() => setRange(null)}
              onKeyDown={(event) => {
                if (event.nativeEvent.isComposing || !matches.length) return;
                if (event.key === 'Escape') {
                  setRange(null);
                  return;
                }
                if (event.key === 'Enter' || (event.key === 'Tab' && !event.shiftKey)) {
                  event.preventDefault();
                  pickMention(matches[highlight]);
                } else if (['ArrowDown', 'ArrowUp'].includes(event.key)) {
                  event.preventDefault();
                  const next =
                    (highlight + (event.key === 'ArrowDown' ? 1 : -1) + matches.length) %
                    matches.length;
                  setActive(next);
                  document
                    .getElementById('map-mention-' + next)
                    ?.scrollIntoView({ block: 'nearest' });
                }
              }}
            />
            <button type="submit" aria-label="发送地图消息" disabled={busy || !targets.length}>
              <ArrowUp size={17} />
            </button>
          </div>
          <small>
            {targets.length
              ? `将发送给 ${targets.length} 位 Bot，各自在自己的私聊中回复。`
              : '用 @ 选定收件人后发送'}
          </small>
        </form>
        <div className="team-map-zoom">
          <IconButton label="缩小地图" disabled={view.zoom <= 0.45} onClick={() => zoomBy(-0.15)}>
            <Minus size={15} />
          </IconButton>
          <button type="button" title="复位画布" onClick={() => setView(firstView)}>
            {Math.round(view.zoom * 100)}%
          </button>
          <IconButton label="放大地图" disabled={view.zoom >= 1.7} onClick={() => zoomBy(0.15)}>
            <Plus size={15} />
          </IconButton>
        </div>
      </div>
      {adding && (
        <Modal title="新建部门" onClose={() => setAdding(false)}>
          <form
            className="form"
            onSubmit={async (event) => {
              event.preventDefault();
              setBusy(true);
              try {
                if (
                  await act(() =>
                    post('/team-map/departments', { name: department, botId: initialBot }),
                  )
                )
                  setAdding(false);
              } finally {
                setBusy(false);
              }
            }}
          >
            <label>
              部门名称
              <input
                required
                maxLength={60}
                value={department}
                onChange={(event) => setDepartment(event.target.value)}
              />
            </label>
            <label>
              移入 Bot
              <select value={initialBot} onChange={(event) => setInitialBot(event.target.value)}>
                <option value="">暂不添加成员</option>
                {visible.map((bot) => (
                  <option key={bot.id} value={bot.id}>
                    {bot.name}
                  </option>
                ))}
              </select>
            </label>
            <div className="form-actions">
              <button type="submit" className="button primary" disabled={busy}>
                创建部门
              </button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}
