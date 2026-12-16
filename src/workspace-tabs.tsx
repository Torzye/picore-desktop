import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, ArrowUpRight, Files, FileText, Globe, Maximize2, Minimize2, Plus, RotateCw, ScanLine, X } from 'lucide-react';
import { ArtifactPreview } from './artifact-preview';
import { IconButton } from './ui';
import { RegionEditor, RegionSurface } from './region-review';
import './workspace-tabs.css';

const attachments = { id: 'attachments', title: '附件', kind: 'list' };
const tabId = (id) => 'workspace-tab-' + id;
const panelId = (id) => 'workspace-tab-panel-' + id;

function websiteAddress(value) {
  const input = value.trim();
  const url = new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(input) ? input : `https://${input}`);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw Error();
  return url;
}

function WebsiteTab({ active, onSiteTitle, onAsk }) {
  const [input, setInput] = useState('');
  const [addressHistory, setAddressHistory] = useState({ entries: [], index: -1 });
  const url = addressHistory.entries[addressHistory.index] || '';
  const [revision, setRevision] = useState(0);
  const [error, setError] = useState('');
  const [selecting, setSelecting] = useState(false);
  const [inline, setInline] = useState<any>(null);
  const [notes, setNotes] = useState<any[]>([]);
  const [notesOpen, setNotesOpen] = useState(false);
  const address = useRef<any>(null);
  useEffect(() => {
    address.current?.focus();
  }, []);
  useEffect(() => {
    try { setNotes(JSON.parse(sessionStorage.getItem('website-notes:' + url)) || []); }
    catch { setNotes([]); }
  }, [url]);
  const resetSelection = () => { setSelecting(false); setInline(null); };
  const changeAddress = (target) => {
    setInput(target.href);
    setRevision((value) => value + 1);
    setError('');
    resetSelection();
    onSiteTitle(target.hostname);
  };
  const navigate = (event) => {
    event.preventDefault();
    try {
      if (!input.trim()) return;
      const target = websiteAddress(input);
      if (target.href !== url) setAddressHistory(({ entries, index }) => ({
        entries: [...entries.slice(0, index + 1), target.href], index: index + 1,
      }));
      changeAddress(target);
    } catch {
      setError('请输入有效的 HTTP 或 HTTPS 网址。');
    }
  };
  const move = (delta) => {
    const index = addressHistory.index + delta;
    changeAddress(new URL(addressHistory.entries[index]));
    setAddressHistory({ ...addressHistory, index });
  };
  const save = (body, excerpt) => {
    const next = [...notes, { anchor: inline.anchor, body, excerpt }];
    try {
      sessionStorage.setItem('website-notes:' + url, JSON.stringify(next));
      setNotes(next);
      resetSelection();
    } catch {
      setError('当前浏览会话无法保存网页批注。');
    }
  };
  return (
    <>
      <form className="website-address" onSubmit={navigate}>
        <IconButton label="返回上一个输入的网址" disabled={addressHistory.index <= 0} onClick={() => move(-1)}><ArrowLeft size={15} /></IconButton>
        <IconButton label="前往下一个输入的网址" disabled={addressHistory.index >= addressHistory.entries.length - 1} onClick={() => move(1)}><ArrowRight size={15} /></IconButton>
        <IconButton label="重新加载网页" disabled={!url} onClick={() => { resetSelection(); setRevision((value) => value + 1); }}>
          <RotateCw size={15} />
        </IconButton>
        <input ref={address} type="text" inputMode="url" autoCapitalize="none" spellCheck={false}
          aria-label="网站地址" placeholder="输入网址，例如 example.com" value={input}
          onChange={(event) => { setInput(event.target.value); setError(''); }} />
        {url && <button className="button website-select" type="button" aria-pressed={selecting}
          aria-label={selecting ? '取消框选' : '框选网页'}
          onClick={() => { setInline(null); setSelecting(!selecting); }}><ScanLine size={15} /><span>{selecting ? '取消框选' : '框选网页'}</span></button>}
        {!url && <button className="button" type="submit">打开</button>}
        {url && <a className="icon-button" href={url} target="_blank" rel="noopener noreferrer"
          aria-label="在外部浏览器打开" title="在外部浏览器打开"><ArrowUpRight size={17} /></a>}
      </form>
      {error && <p className="website-error" role="alert">{error}</p>}
      {url ? <>
        {selecting && <p className="selection-instruction">拖动框选网页区域</p>}
        <RegionSurface className="website-surface" enabled={selecting} anchor={inline?.anchor} onAnchor={(anchor, point) => {
          setInline({ anchor, point }); setSelecting(false);
        }}>
          <iframe key={revision} className="workspace-website" src={url} title={url}
            onLoad={resetSelection} sandbox="allow-scripts allow-forms" referrerPolicy="no-referrer" />
        </RegionSurface>
        <div className="website-footer">
          <button className="text-button" type="button" aria-expanded={notesOpen} onClick={() => setNotesOpen(!notesOpen)}>网页批注 {notes.length}</button>
          {onAsk && <button className="text-button" type="button" onClick={() => { setSelecting(false); setInline({}); }}>询问当前网页</button>}
        </div>
        {notesOpen && <ul className="review-notes website-notes">
          {notes.map((note, index) => <li key={index}>
            {note.excerpt && <blockquote>{note.excerpt}</blockquote>}<p>{note.body}</p>
            {onAsk && <button className="text-button" onClick={() => onAsk({ url, ...note })}>引用到对话</button>}
          </li>)}
          {!notes.length && <li>此网址还没有批注</li>}
        </ul>}
        {active && inline && <RegionEditor title={inline.anchor ? '网页选区批注' : '询问当前网页'}
          context={new URL(url).hostname} point={inline.point} offerExcerpt onClose={resetSelection} onSave={save}
          onAsk={onAsk && ((body, excerpt) => { onAsk({ url, anchor: inline.anchor, body, excerpt }); resetSelection(); })} />}
      </> : (
        <div className="review-empty"><Globe size={24} /><p>输入网址打开网页</p></div>
      )}
    </>
  );
}

export function WorkspaceTabs({ open, expanded, tabs, active, onTab, onCloseTab, onNewTab, onSiteTitle, onClose, onExpand, onAskWebsite, ...preview }) {
  const items = [attachments, ...tabs];
  useEffect(() => {
    if (open) document.getElementById(tabId(active))?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [open, active]);
  const onTabKey = (event, index) => {
    const offsets = { ArrowLeft: -1, ArrowRight: 1 };
    const offset = offsets[event.key];
    if (offset || event.key === 'Home' || event.key === 'End') {
      event.preventDefault();
      const next = event.key === 'Home' ? items[0] : event.key === 'End' ? items.at(-1) :
        items[(index + offset + items.length) % items.length];
      document.getElementById(tabId(next.id))?.focus();
      onTab(next.id);
    } else if (event.key === 'Delete' && index > 0) {
      event.preventDefault();
      document.getElementById(tabId(items[index - 1].id))?.focus();
      onCloseTab(items[index].id);
    }
  };
  return (
    <aside className="artifact-review-panel workspace-tabs" aria-label="标签页" hidden={!open}>
      <header className="workspace-tab-bar">
        <div className="workspace-tab-list" role="tablist" aria-label="已打开的标签页">
          {items.map(({ id, title, kind }, index) => {
            const Icon = kind === 'web' ? Globe : kind === 'file' ? FileText : Files;
            return (
              <div className="workspace-tab" key={id} role="presentation" data-active={active === id}>
                <button type="button" role="tab" id={tabId(id)} aria-controls={panelId(id)}
                  aria-selected={active === id} tabIndex={active === id ? 0 : -1}
                  title={title} onClick={() => onTab(id)} onKeyDown={(event) => onTabKey(event, index)}>
                  <Icon size={15} /><span>{title}</span>
                </button>
                {kind !== 'list' && <IconButton label={`关闭标签页 ${title}`} tabIndex={-1} onClick={() => onCloseTab(id)}>
                  <X size={13} />
                </IconButton>}
              </div>
            );
          })}
        </div>
        <IconButton label="新建网页标签页" onClick={onNewTab}><Plus size={17} /></IconButton>
        <IconButton label={expanded ? '返回分栏' : '展开浏览工作区'} onClick={onExpand}>
          {expanded ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
        </IconButton>
        <IconButton label="收起标签页侧栏" onClick={onClose}><X size={18} /></IconButton>
      </header>
      {items.map((tab) => (
        <section key={tab.id} className="workspace-tab-content" role="tabpanel" id={panelId(tab.id)}
          aria-labelledby={tabId(tab.id)} tabIndex={0} hidden={active !== tab.id}>
          {tab.kind === 'web' ? <WebsiteTab active={open && active === tab.id} onAsk={onAskWebsite}
            onSiteTitle={(title) => onSiteTitle(tab.id, title)} /> : active === tab.id && (
            tab.kind === 'file' && !preview.file ? <div className="review-empty"><p>此附件已失效</p></div> :
              <ArtifactPreview {...preview} visible={open} file={tab.kind === 'file' ? preview.file : undefined} />
          )}
        </section>
      ))}
    </aside>
  );
}

export function PanelResizeHandle({ side, width, onResize, storageKey }) {
  const drag = useRef<any>(null);
  const left = side === 'left';
  const min = left ? 200 : 325;
  const max = left ? 440 : 900;
  const measure = (handle) => Math.round((left ? handle.previousElementSibling : handle.nextElementSibling).getBoundingClientRect().width);
  function update(handle, value, persist = false) {
    const layoutWidth = handle.parentElement.clientWidth;
    const sidebar = handle.parentElement.querySelector('.work-sidebar')?.offsetWidth || 0;
    const limit = left ? layoutWidth * .32 : layoutWidth - sidebar - 320;
    const next = Math.round(Math.max(min, Math.min(max, limit, value)));
    onResize(next);
    if (persist) localStorage.setItem(storageKey, next);
    return next;
  }
  return (
    <div className={`panel-resize panel-resize-${side}`} role="separator" tabIndex={0} aria-orientation="vertical"
      aria-label={left ? '调整左侧栏宽度' : '调整右侧栏宽度'} aria-valuemin={min} aria-valuemax={max}
      aria-valuenow={width || 430}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        const handle = event.currentTarget;
        drag.current = { start: event.clientX, width: measure(handle) };
        handle.setPointerCapture(event.pointerId);
      }}
      onPointerMove={(event) => {
        if (!drag.current) return;
        const { start, width: initial } = drag.current;
        update(event.currentTarget, initial + (event.clientX - start) * (left ? 1 : -1));
      }}
      onLostPointerCapture={(event) => {
        if (!drag.current) return;
        drag.current = null;
        update(event.currentTarget, measure(event.currentTarget), true);
      }}
      onKeyDown={(event) => {
        const delta = event.key === 'ArrowRight' ? 20 : event.key === 'ArrowLeft' ? -20 : 0;
        if (!delta) return;
        event.preventDefault();
        update(event.currentTarget, measure(event.currentTarget) + delta * (left ? 1 : -1), true);
      }}
    />
  );
}
