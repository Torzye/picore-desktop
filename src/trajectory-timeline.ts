export function timelineLayout(records, equalSteps) {
  const marks = records.filter((record) => record.kind !== 'system');
  if (equalSteps) {
    const step = 100 / Math.max(1, marks.length);
    return marks.map((row, index) => ({ row, left: index * step, width: step * 0.75 }));
  }

  // Concatenate active intervals; gaps between messages should not shrink both turns to dots.
  const windows = new Map();
  for (const row of records) {
    const key = row.turn || row.id;
    const window = windows.get(key);
    const end = row.end ?? row.start;
    if (window) window.end = Math.max(window.end, end);
    else windows.set(key, { start: row.start, end });
  }
  const intervals = [];
  for (const window of windows.values()) {
    const last = intervals.at(-1);
    if (last && window.start <= last.end) last.end = Math.max(last.end, window.end);
    else intervals.push({ ...window });
  }
  let duration = 0;
  for (const interval of intervals) {
    interval.offset = duration;
    duration += Math.max(1, interval.end - interval.start);
  }
  let i = 0;
  return marks.map((row) => {
    while (i < intervals.length - 1 && row.start > intervals[i].end) i++;
    const interval = intervals[i];
    const span = Math.max(1, duration);
    return {
      row,
      left: ((interval.offset + row.start - interval.start) / span) * 100,
      width: (((row.end ?? row.start) - row.start) / span) * 100,
    };
  });
}

export const fullTimeline = { start: 0, end: 100 };
const minSpan = 100 / 40;

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

export function zoomTimeline(view, factor, anchor) {
  const span = view.end - view.start;
  const nextSpan = clamp(span * factor, minSpan, 100);
  const start = clamp(view.start + (span - nextSpan) * anchor, 0, 100 - nextSpan);
  return { start, end: start + nextSpan };
}

export function panTimeline(view, fraction) {
  const span = view.end - view.start;
  const start = clamp(view.start + fraction * span, 0, 100 - span);
  return { start, end: start + span };
}

export function overlapsTimeline(mark, range) {
  return mark.left <= range.end && mark.left + mark.width >= range.start;
}
