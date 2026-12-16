import React, { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { IconButton } from './ui';

export function RegionSurface({ children, enabled, page = 1, anchor, onAnchor, ready = true, className = '' }) {
  const origin = useRef<any>(null);
  const [drag, setDrag] = useState<any>(null);
  const point = (event) => {
    const bounds = event.currentTarget.getBoundingClientRect();
    const unit = (value) => Math.min(1, Math.max(0, value));
    return {
      x: unit((event.clientX - bounds.left) / bounds.width),
      y: unit((event.clientY - bounds.top) / bounds.height),
    };
  };
  const area = (end) => ({
    kind: 'region',
    page,
    x: Math.min(origin.current.x, end.x),
    y: Math.min(origin.current.y, end.y),
    width: Math.abs(origin.current.x - end.x),
    height: Math.abs(origin.current.y - end.y),
  });
  const mark = drag || (anchor?.kind === 'region' && anchor.page === page ? anchor : null);
  return (
    <div className={'review-region ' + className}>
      {children}
      {mark && (
        <span
          aria-hidden="true"
          className="review-region-mark"
          style={{
            left: mark.x * 100 + '%',
            top: mark.y * 100 + '%',
            width: mark.width * 100 + '%',
            height: mark.height * 100 + '%',
          }}
        />
      )}
      {enabled && ready && (
        <div
          className="review-region-target"
          onPointerDown={(event) => {
            if (event.button !== 0 || origin.current) return;
            event.currentTarget.setPointerCapture(event.pointerId);
            origin.current = point(event);
          }}
          onPointerMove={(event) => {
            if (origin.current) setDrag(area(point(event)));
          }}
          onPointerUp={(event) => {
            if (!origin.current) return;
            const selected = area(point(event));
            origin.current = null;
            setDrag(null);
            if (selected.width || selected.height) onAnchor(selected, { x: event.clientX, y: event.clientY });
          }}
          onPointerCancel={() => {
            origin.current = null;
            setDrag(null);
          }}
        />
      )}
    </div>
  );
}

export function RegionEditor({ point, title, context, onClose, onSave, onAsk, offerExcerpt = false, saving = false }) {
  const [body, setBody] = useState('');
  const [excerpt, setExcerpt] = useState('');
  const style = point ? { left: `clamp(8px, ${point.x + 12}px, 100vw - min(340px, 100vw - 16px) - 8px)`,
    top: `clamp(8px, ${point.y + 12}px, 100dvh - ${offerExcerpt ? 260 : 215}px)` } : undefined;
  return createPortal(
    <form className="region-editor" style={style} role="dialog" aria-label={title}
      onKeyDown={(event) => { if (event.key === 'Escape') { event.stopPropagation(); onClose(); } }}
      onSubmit={(event) => { event.preventDefault(); if (body.trim() && !saving) onSave(body.trim(), excerpt.trim()); }}>
      <header><strong>{title}</strong><IconButton label="关闭选区编辑" onClick={onClose}><X size={15} /></IconButton></header>
      {context && <p className="region-editor-context" title={context}>{context}</p>}
      <textarea autoFocus aria-label="选区批注或问题" placeholder="写批注或输入问题…" rows={2}
        value={body} maxLength={2000} onChange={(event) => setBody(event.target.value)} />
      {offerExcerpt && <input aria-label="网页原文摘录" placeholder="可粘贴选区原文给 Bot" value={excerpt}
        maxLength={600} onChange={(event) => setExcerpt(event.target.value)} />}
      <footer>
        <button className="button" disabled={!body.trim() || saving}>保存批注</button>
        {onAsk && <button type="button" className="button primary" disabled={!body.trim() || saving}
          onClick={() => onAsk(body.trim(), excerpt.trim())}>向 Bot 提问</button>}
      </footer>
    </form>, document.body,
  );
}

