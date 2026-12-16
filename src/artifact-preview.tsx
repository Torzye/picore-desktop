import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  ScanLine,
  MessageSquarePlus,
  RefreshCw,
  X,
} from 'lucide-react';
import { api, post } from './api';
import { IconButton, Markdown, time } from './ui';
import { HtmlAppFrame } from './workspace';
import { readOfficePreview, separatedRows } from './artifact-formats';
import { RegionEditor, RegionSurface } from './region-review';
import './artifact-preview.css';

const fileAnchor = { kind: 'file' };
const raster = new Set(['png', 'jpeg', 'gif', 'webp', 'bmp', 'avif', 'x-icon']);
const office = new Set(['docx', 'pptx', 'xlsx']);

function TablePreview({ rows }) {
  return (
    <>
      <table className="preview-table">
        <tbody>
          {rows.slice(0, 500).map((row, i) => (
            <tr key={i}>
              <th scope="row">{i + 1}</th>
              {row.slice(0, 50).map((cell, j) => (
                <td key={j}>{cell}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {(rows.length > 500 || rows.some((row) => row.length > 50)) && (
        <p className="muted">表格预览最多显示 500 行、50 列。</p>
      )}
    </>
  );
}

function OfficePreview({ format, bytes }) {
  const [data, setData] = useState<any>(null);
  const [failure, setFailure] = useState('');
  useEffect(() => {
    let active = true;
    readOfficePreview(format, bytes).then(
      (value) => {
        if (active) setData(value);
      },
      (error) => {
        if (active) setFailure(error.message);
      },
    );
    return () => {
      active = false;
    };
  }, [format, bytes]);
  if (failure) return <p role="status">{failure}</p>;
  if (!data) return <p className="muted">正在读取附件…</p>;
  const paragraphs = (lines) => lines.map((line, index) => <p key={index}>{line || '\u00a0'}</p>);
  if (data.paragraphs) return <div className="review-document">{paragraphs(data.paragraphs)}</div>;
  return (
    <div className="review-document">
      {(data.slides || data.sheets).map(({ name, rows, paragraphs: lines }) => (
        <section key={name}>
          <h3>{name}</h3>
          {rows ? <TablePreview rows={rows} /> : paragraphs(lines)}
        </section>
      ))}
    </div>
  );
}

function PdfPreview({ bytes, page, onPage, surface, zoom }) {
  const [document, setDocument] = useState<any>(null);
  const [failure, setFailure] = useState('');
  const [painted, setPainted] = useState(false);
  const canvas = useRef<any>(null);
  useEffect(() => {
    let active = true;
    let load;
    Promise.all([import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.min.mjs?url')])
      .then(([pdf, worker]) => {
        if (!active) return;
        pdf.GlobalWorkerOptions.workerSrc = worker.default;
        load = pdf.getDocument({ data: bytes.slice(0), isEvalSupported: false, useWasm: false });
        return load.promise;
      })
      .then((value) => {
        if (active && value) setDocument(value);
      })
      .catch(() => {
        if (active) setFailure('PDF 无法预览，请下载查看。');
      });
    return () => {
      active = false;
      void load?.destroy().catch(() => {});
    };
  }, [bytes]);
  useEffect(() => {
    if (!document || !canvas.current) return;
    let active = true;
    let render;
    setPainted(false);
    document
      .getPage(page)
      .then((pdfPage) => {
        if (!active) return;
        const original = pdfPage.getViewport({ scale: 1 });
        const viewport = pdfPage.getViewport({
          scale: Math.min(2, 1800 / Math.max(original.width, original.height)),
        });
        const element = canvas.current;
        element.width = Math.ceil(viewport.width);
        element.height = Math.ceil(viewport.height);
        render = pdfPage.render({ canvas: element, viewport });
        return render.promise;
      })
      .then(() => {
        if (active) setPainted(true);
      })
      .catch(() => {
        if (active) setFailure('PDF 页面无法渲染，请下载查看。');
      });
    return () => {
      active = false;
      render?.cancel();
    };
  }, [document, page]);
  if (failure) return <p role="status">{failure}</p>;
  if (!document) return <p className="muted">正在打开 PDF…</p>;
  const readRegion = async (region) => {
    const pdfPage = await document.getPage(page);
    const viewport = pdfPage.getViewport({ scale: 1 });
    const text = await pdfPage.getTextContent();
    const left = region.x * viewport.width;
    const right = left + region.width * viewport.width;
    const top = region.y * viewport.height;
    const bottom = top + region.height * viewport.height;
    return text.items.filter((item) => {
      if (!item.str) return false;
      const [x, y] = viewport.convertToViewportPoint(item.transform[4], item.transform[5]);
      return x < right && x + item.width > left && y > top && y - item.height < bottom;
    }).map((item) => item.str + (item.hasEOL ? '\n' : ' ')).join('').trim().slice(0, 600);
  };
  return (
    <>
      <div className="pdf-review-controls">
        <IconButton label="上一页" disabled={page === 1} onClick={() => onPage(page - 1)}>
          <ChevronLeft size={16} />
        </IconButton>
        <span>
          第 {page} / {document.numPages} 页
        </span>
        <IconButton
          label="下一页"
          disabled={page === document.numPages}
          onClick={() => onPage(page + 1)}
        >
          <ChevronRight size={16} />
        </IconButton>
      </div>
      <div className="pdf-document-page" style={{ width: `min(${zoom}%, ${zoom * 8.2}px)` }}>
        {surface(<canvas ref={canvas} aria-label={'PDF 第 ' + page + ' 页'} />, painted, readRegion)}
      </div>
    </>
  );
}

function ImagePreview({ bytes, format, title, surface }) {
  const [url, setUrl] = useState('');
  const [ready, setReady] = useState(false);
  const [broken, setBroken] = useState(false);
  useEffect(() => {
    const source = URL.createObjectURL(new Blob([bytes], { type: 'image/' + format }));
    setUrl(source);
    return () => URL.revokeObjectURL(source);
  }, [bytes, format]);
  if (broken) return <p>图像无法预览，请下载查看。</p>;
  return (
    url &&
    surface(
      <img src={url} alt={title} onLoad={() => setReady(true)} onError={() => setBroken(true)} />,
      ready,
    )
  );
}

function selectedText(root) {
  const selection = window.getSelection();
  if (!root || !selection?.rangeCount || selection.isCollapsed) return null;
  const range = selection.getRangeAt(0);
  if (!root.contains(range.startContainer) || !root.contains(range.endContainer)) return null;
  const prior = range.cloneRange();
  prior.selectNodeContents(root);
  prior.setEnd(range.startContainer, range.startOffset);
  const start = prior.toString().length;
  const quote = range.toString();
  return quote.trim() ? { kind: 'text', start, end: start + quote.length, quote } : null;
}

function locateText(root, { start, end, quote }) {
  if (!root || root.textContent.slice(start, end) !== quote) return false;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  let offset = 0;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const next = offset + node.length;
    if (start >= offset && start < next) range.setStart(node, start - offset);
    if (end > offset && end <= next) {
      range.setEnd(node, end - offset);
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      range.startContainer.parentElement.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      return true;
    }
    offset = next;
  }
  return false;
}

function Review({ file, canPublish, onPublish, onQuote, visible }) {
  const [preview, setPreview] = useState<any>(null);
  const [notes, setNotes] = useState<any[]>([]);
  const [previewError, setPreviewError] = useState('');
  const [noteError, setNoteError] = useState('');
  const [draft, setDraft] = useState('');
  const [anchor, setAnchor] = useState(fileAnchor);
  const [selected, setSelected] = useState<any>(null);
  const [regionMode, setRegionMode] = useState(false);
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [saving, setSaving] = useState(false);
  const [notesOpen, setNotesOpen] = useState(false);
  const [inline, setInline] = useState<any>(null);
  const [zoom, setZoom] = useState(100);
  const textRoot = useRef<any>(null);
  const editor = useRef<any>(null);
  const path = '/artifacts/' + encodeURIComponent(file.id);
  useEffect(() => {
    const controller = new AbortController();
    const options = { signal: controller.signal };
    fetch('/api' + path + '/preview', options)
      .then(async (response) => {
        if (!response.ok) throw Error((await response.json()).error);
        const format = response.headers.get('X-PiCore-Artifact-Format');
        const version = response.headers.get('X-PiCore-Artifact-Version');
        const bytes = await response.arrayBuffer();
        const text =
          raster.has(format) || office.has(format) || format === 'pdf'
            ? ''
            : new TextDecoder().decode(bytes);
        if (!controller.signal.aborted) setPreview({ format, version, bytes, text });
      })
      .catch((error) => {
        if (!controller.signal.aborted) setPreviewError(error.message || '无法加载附件');
      });
    api(path + '/annotations', options)
      .then((value) => {
        if (!controller.signal.aborted) {
          const received = new Set(value.map((note) => note.id));
          setNotes((current) => [...value, ...current.filter((note) => !received.has(note.id))]);
        }
      })
      .catch((error) => {
        if (!controller.signal.aborted) setNoteError(error.message);
      });
    return () => controller.abort();
  }, [path, revision]);
  const format = preview?.format;
  const regions = format === 'pdf' || raster.has(format);
  const textSelectable = ['markdown', 'text', 'csv', 'tsv'].includes(format) || office.has(format);
  const surface = (children, ready, readRegion) => (
    <RegionSurface
      enabled={regionMode}
      page={page}
      anchor={anchor.kind === 'region' ? anchor : selected}
      ready={ready}
      onAnchor={async (value, point) => {
        setAnchor(value);
        setSelected(null);
        setRegionMode(false);
        setInline({ point, anchor: value, resolving: !!readRegion });
        if (readRegion) {
          const quote = await readRegion(value).catch(() => '');
          setInline((current) => current?.anchor === value ? { ...current, resolving: false,
            anchor: quote ? { ...value, quote } : value } : current);
        }
      }}
    >
      {children}
    </RegionSurface>
  );
  function refreshPreview() {
    setPreview(null);
    setPreviewError('');
    setNoteError('');
    setPage(1);
    setAnchor(fileAnchor);
    setSelected(null);
    setRegionMode(false);
    setInline(null);
    setRevision(revision + 1);
  }
  function noteSelection(showError = true) {
    const value = selectedText(textRoot.current);
    if (!value || value.quote.length > 600) {
      if (showError) setNoteError('请先选取 1 至 600 字的正文');
      return;
    }
    setNoteError('');
    setAnchor(value);
    const rect = window.getSelection().getRangeAt(0).getBoundingClientRect();
    setInline({ point: { x: rect.left, y: rect.bottom }, anchor: value });
  }
  async function save(body, target) {
    if (saving || !preview || !body.trim()) return;
    setSaving(true);
    setNoteError('');
    try {
      const value = await post(path + '/annotations', {
        body,
        anchor: target,
        version: preview.version,
      });
      setNotes((prior) => [...prior, value]);
      setDraft('');
      setAnchor(fileAnchor);
      setSelected(value.anchor);
      setInline(null);
    } catch (error) {
      setNoteError(error.message);
      setNotesOpen(true);
    } finally {
      setSaving(false);
    }
  }
  return (
    <>
      <div className="review-file-bar document-toolbar">
        <strong title={file.title}>{file.title}</strong>
        {preview && (regions || textSelectable) && (
          <button type="button" className="button" aria-pressed={regions ? regionMode : undefined}
            onPointerDown={(event) => { if (textSelectable) event.preventDefault(); }}
            onClick={() => {
              if (regions) { setInline(null); setRegionMode(!regionMode); }
              else noteSelection();
            }}><ScanLine size={15} />{regionMode ? '取消框选' : regions ? '框选批注' : '批注选中文本'}</button>
        )}
        {format === 'pdf' && <select className="document-zoom" aria-label="PDF 缩放" value={zoom}
          onChange={(event) => setZoom(Number(event.target.value))}>
          {[75, 100, 125, 150, 200].map((value) => <option key={value} value={value}>{value}%</option>)}
        </select>}
        <button className="button" aria-expanded={notesOpen} onClick={() => setNotesOpen(!notesOpen)}>批注 {notes.length}</button>
        <IconButton label="刷新附件预览" onClick={refreshPreview}>
          <RefreshCw size={15} />
        </IconButton>
        {preview && (
          <a className="button" href={'/api' + path + '/download'}>
            <Download size={14} /> 下载
          </a>
        )}
        {preview && canPublish && (
          <button className="button" onClick={() => onPublish(file)}>
            发布网页
          </button>
        )}
      </div>
      <div className={'review-preview-content document-preview' + (format === 'pdf' ? ' pdf-document-preview' : '')}
        ref={textRoot} onPointerUp={() => { if (textSelectable) noteSelection(false); }}
        onKeyDown={(event) => { if (event.key === 'Escape') setRegionMode(false); }}>
        {regionMode && <p className="selection-instruction">拖动框选要批注的位置</p>}
        {previewError ? (
          <p role="status">{previewError}</p>
        ) : !preview ? (
          <p className="muted">正在加载附件…</p>
        ) : format === 'html' ? (
          <HtmlAppFrame file={{ ...file, content: preview.text }} />
        ) : format === 'markdown' ? (
          <div className="review-document">
            <Markdown>{preview.text}</Markdown>
          </div>
        ) : format === 'pdf' ? (
          <PdfPreview bytes={preview.bytes} page={page} zoom={zoom} onPage={(next) => {
            setPage(next); setInline(null); textRoot.current?.scrollTo({ top: 0 });
          }} surface={surface} />
        ) : raster.has(format) ? (
          <ImagePreview
            bytes={preview.bytes}
            format={format}
            title={file.title}
            surface={surface}
          />
        ) : office.has(format) ? (
          <OfficePreview bytes={preview.bytes} format={format} />
        ) : format === 'csv' || format === 'tsv' ? (
          <TablePreview rows={separatedRows(preview.text, format === 'csv' ? ',' : '\t')} />
        ) : format === 'text' ? (
          <pre>{preview.text}</pre>
        ) : (
          <p className="muted">此格式或文件大小超出预览范围，可下载查看或添加整份附件的批注。</p>
        )}
      </div>
      {visible && inline && <RegionEditor title="选区批注" point={inline.point}
        context={inline.anchor.quote || (format === 'pdf' ? `PDF 第 ${page} 页` : '已框选区域')}
        onClose={() => { setInline(null); setAnchor(fileAnchor); }} saving={saving || inline.resolving}
        onSave={(body) => save(body, inline.anchor)}
        onAsk={onQuote ? (body) => { onQuote(file, { anchor: inline.anchor, body, question: true }); setInline(null); } : undefined} />}
      {(!notesOpen && noteError) && <p role="alert" className="review-error">{noteError}</p>}
      {notesOpen && <section className="review-annotations" aria-label="附件批注">
        <div className="review-note-bar">
          <h3>
            批注 <small>{notes.length}</small>
          </h3>
        </div>
        {!!notes.length && (
          <ul className="review-notes">
            {notes.map((note) => {
              const current = note.version === preview?.version;
              return (
                <li key={note.id}>
                  <div className="review-note-meta">
                    <span>
                      {note.author || '工作区成员'} · {time(note.created)}
                    </span>
                    {!current && preview && <span>旧版本</span>}
                    {current && note.anchor.kind !== 'file' && (
                      <button
                        className="text-button"
                        onClick={() => {
                          if (note.anchor.kind === 'region') {
                            setAnchor(fileAnchor);
                            setPage(note.anchor.page);
                            setSelected(note.anchor);
                          } else if (!locateText(textRoot.current, note.anchor)) {
                            setNoteError('预览还未加载完成，或原文位置已变化');
                          }
                        }}
                      >
                        定位
                      </button>
                    )}
                    {onQuote && (
                      <button className="text-button" onClick={() => onQuote(file, note)}>
                        引用到对话
                      </button>
                    )}
                  </div>
                  {note.anchor.quote && <blockquote>{note.anchor.quote}</blockquote>}
                  {note.anchor.kind === 'region' && (
                    <small>
                      {format === 'pdf' ? '第 ' + note.anchor.page + ' 页 · 区域' : '图像区域'}
                    </small>
                  )}
                  <p>{note.body}</p>
                </li>
              );
            })}
          </ul>
        )}
        {noteError && (
          <p role="alert" className="review-error">
            {noteError}
          </p>
        )}
        <form onSubmit={(event) => { event.preventDefault(); void save(draft, anchor); }} className="review-note-form">
          {anchor.kind !== 'file' && (
            <div className="review-anchor">
              <span>{anchor.kind === 'text' ? anchor.quote : '已选择区域'}</span>
              <IconButton
                label="改为整份附件批注"
                onClick={() => setAnchor(fileAnchor)}
                type="button"
              >
                <X size={14} />
              </IconButton>
            </div>
          )}
          <textarea
            ref={editor}
            aria-label="输入批注"
            placeholder={anchor.kind === 'file' ? '为整份附件写批注…' : '写批注…'}
            value={draft}
            maxLength={2000}
            onChange={(event) => setDraft(event.target.value)}
            disabled={!preview}
          />
          <button className="button primary" disabled={!preview || !draft.trim() || saving}>
            <MessageSquarePlus size={15} /> {saving ? '正在保存…' : '保存批注'}
          </button>
        </form>
      </section>}
    </>
  );
}

export function ArtifactPreview({
  file,
  files,
  onSelect,
  canPublish,
  onPublish,
  onQuote,
  visible,
}) {
  return (
    <>
      {file ? (
        <Review
          key={file.id}
          file={file}
          canPublish={canPublish}
          onPublish={onPublish}
          onQuote={onQuote}
          visible={visible}
        />
      ) : files.length ? (
        <ul className="review-file-list">
          {files.map((item) => (
            <li key={item.id}>
              <button onClick={() => onSelect(item)}>
                <FileText size={17} /> <span>{item.title}</span>
                {item.available === false && <small>已失效</small>}
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <div className="review-empty">
          <FileText size={24} />
          <p>此对话还没有附件</p>
        </div>
      )}
    </>
  );
}
