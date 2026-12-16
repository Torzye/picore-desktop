import React, { useEffect, useRef, useState } from 'react';
import {
  fullTimeline,
  overlapsTimeline,
  panTimeline,
  zoomTimeline,
} from './trajectory-timeline.ts';

const lanes = [
  { id: 'input', title: '输入', kinds: ['input', 'context'] },
  { id: 'model', title: '模型', kinds: ['model'] },
  { id: 'tool', title: '工具', kinds: ['tool'] },
];
const dragThreshold = 4;
const fractionAt = (clientX, rect) => Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
const pointAt = (fraction, view) => view.start + fraction * (view.end - view.start);

export function TrajectoryViewport({
  marks,
  range,
  onRangeChange,
  onJump,
  markLabel,
  laneFilter,
  onLaneChange,
}) {
  const [view, setView] = useState(fullTimeline);
  const [draftRange, setDraftRange] = useState<any>(null);
  const [panning, setPanning] = useState(false);
  const canvas = useRef<any>(null);
  const gesture = useRef<any>(null);
  const suppressClick = useRef(false);

  useEffect(() => {
    const target = canvas.current;
    function onWheel(event) {
      if (!event.deltaY) return;
      event.preventDefault();
      if (gesture.current) return;
      const anchor = fractionAt(event.clientX, target.getBoundingClientRect());
      const scale = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 120 : 1;
      const factor = Math.exp(Math.max(-1, Math.min(1, event.deltaY * scale * 0.0025)));
      setView((current) => zoomTimeline(current, factor, anchor));
    }
    target.addEventListener('wheel', onWheel, { passive: false });
    return () => target.removeEventListener('wheel', onWheel);
  }, []);

  function startGesture(event) {
    if (gesture.current || (event.button !== 0 && event.button !== 2)) return;
    suppressClick.current = false;
    gesture.current = {
      pointerId: event.pointerId,
      button: event.button,
      x: event.clientX,
      view,
      rect: event.currentTarget.getBoundingClientRect(),
      moved: false,
    };
    if (event.button === 2) {
      // The step under the pointer can leave the viewport during a pan.
      event.currentTarget.setPointerCapture(event.pointerId);
      event.preventDefault();
      setPanning(true);
    } else {
      // Keep the step as the target of a simple left click.
      event.target.setPointerCapture(event.pointerId);
    }
  }

  function rangeAt(drag, clientX) {
    const from = pointAt(fractionAt(drag.x, drag.rect), drag.view);
    const to = pointAt(fractionAt(clientX, drag.rect), drag.view);
    return { start: Math.min(from, to), end: Math.max(from, to) };
  }

  function moveGesture(event) {
    const drag = gesture.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const dx = event.clientX - drag.x;
    if (!drag.moved && Math.abs(dx) < dragThreshold) return;
    drag.moved = true;
    if (drag.button === 2) setView(panTimeline(drag.view, -dx / drag.rect.width));
    else setDraftRange(rangeAt(drag, event.clientX));
  }

  function endGesture(event, cancelled = false) {
    const drag = gesture.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    gesture.current = null;
    setPanning(false);
    setDraftRange(null);
    if (cancelled) return;
    if (drag.button === 2) {
      if (!drag.moved) onRangeChange(null);
    } else if (drag.moved) {
      suppressClick.current = true;
      const next = rangeAt(drag, event.clientX);
      if (next.end > next.start) onRangeChange(next);
    }
  }

  function keyboard(event) {
    if (gesture.current || event.ctrlKey || event.metaKey || event.altKey) return;
    switch (event.key) {
      case '+':
      case '=':
        setView((current) => zoomTimeline(current, 0.75, 0.5));
        break;
      case '-':
        setView((current) => zoomTimeline(current, 4 / 3, 0.5));
        break;
      case 'ArrowLeft':
        setView((current) => panTimeline(current, -0.2));
        break;
      case 'ArrowRight':
        setView((current) => panTimeline(current, 0.2));
        break;
      case '0':
        setView(fullTimeline);
        break;
      case 'Escape':
        if (!range) return;
        onRangeChange(null);
        event.stopPropagation();
        break;
      default:
        return;
    }
    event.preventDefault();
  }

  const activeRange = draftRange || range;
  const span = view.end - view.start;
  const percent = (point) => ((point - view.start) / span) * 100;
  const visibleMarks = marks.filter((mark) => overlapsTimeline(mark, view));

  return (
    <div className="trajectory-overview" aria-label="轨迹时间带">
      <div className="trajectory-lanes">
        {lanes.map((lane) => (
          <button
            type="button"
            key={lane.id}
            aria-pressed={laneFilter === lane}
            onClick={() => onLaneChange(laneFilter === lane ? null : lane)}
          >
            {lane.title}
          </button>
        ))}
      </div>
      <div
        className={'trajectory-canvas' + (panning ? ' panning' : '')}
        ref={canvas}
        role="group"
        tabIndex={0}
        aria-label="时间轴，滚轮缩放，左键框选，右键拖动"
        onPointerDown={startGesture}
        onPointerMove={moveGesture}
        onPointerUp={endGesture}
        onPointerCancel={(event) => endGesture(event, true)}
        onLostPointerCapture={(event) => endGesture(event, true)}
        onContextMenu={(event) => event.preventDefault()}
        onKeyDown={keyboard}
        onClickCapture={(event) => {
          if (suppressClick.current && event.detail !== 0) event.stopPropagation();
        }}
      >
        {lanes.map((lane) => (
          <div className="trajectory-strip" key={lane.id}>
            {visibleMarks
              .filter(({ row }) => lane.kinds.includes(row.kind))
              .map((mark) => {
                const { row, left, width } = mark;
                const start = Math.max(left, view.start);
                const end = Math.min(left + width, view.end);
                const quiet = activeRange && !overlapsTimeline(mark, activeRange);
                return (
                  <button
                    type="button"
                    key={row.id}
                    className={'trace-mark ' + row.kind + (quiet ? ' trace-outside-range' : '')}
                    title={markLabel(row)}
                    aria-label={markLabel(row)}
                    style={{
                      left: 'min(' + percent(start) + '%, calc(100% - 3px))',
                      width: percent(end) - percent(start) + '%',
                    }}
                    onClick={() => onJump(row)}
                  />
                );
              })}
          </div>
        ))}
        {activeRange && activeRange.start < view.end && activeRange.end > view.start && (
          <div
            aria-hidden="true"
            className="trace-range"
            style={{
              left: percent(activeRange.start) + '%',
              width: percent(activeRange.end) - percent(activeRange.start) + '%',
            }}
          />
        )}
      </div>
    </div>
  );
}
