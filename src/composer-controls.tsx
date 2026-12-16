import React, { useEffect, useRef, useState } from 'react';
import { ArrowUp, Check, ChevronDown, Hand, LoaderCircle, Mic, ShieldAlert, ShieldCheck, Square } from 'lucide-react';
import { piComposerModes, piPermissionModes } from '../shared/pi-permissions.ts';

const tokens = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 });
const approvalIcons = { strict: Hand, supervised: ShieldCheck, 'workspace-auto': ShieldAlert };

export function ApprovalLevel({ mode, disabled, onChange }) {
  const [open, setOpen] = useState(false);
  const container = useRef<any>(null);
  const trigger = useRef<any>(null);
  useEffect(() => {
    if (!open) return;
    const dismiss = (event) => {
      if (event.type === 'pointerdown' && container.current?.contains(event.target)) return;
      if (event.type === 'keydown' && event.key !== 'Escape') return;
      setOpen(false);
      if (event.type === 'keydown') trigger.current?.focus();
    };
    document.addEventListener('pointerdown', dismiss);
    document.addEventListener('keydown', dismiss);
    return () => {
      document.removeEventListener('pointerdown', dismiss);
      document.removeEventListener('keydown', dismiss);
    };
  }, [open]);
  const label = piPermissionModes[mode] || piPermissionModes.supervised;
  const CurrentIcon = approvalIcons[mode] || ShieldCheck;
  return (
    <div className="composer-approval" ref={container}>
      <button type="button" ref={trigger} className="composer-approval-trigger" disabled={disabled}
        aria-expanded={open && !disabled} aria-label={`权限审批：${label}`} title={label}
        onClick={() => setOpen(!open)}>
        <CurrentIcon size={15} aria-hidden="true" />
        <span>{label}</span>
        <ChevronDown size={12} />
      </button>
      {open && !disabled && (
        <div className="composer-approval-panel" role="group" aria-label="直连 API 审批级别">
          {piComposerModes.map(({ id, detail }) => {
            const Icon = approvalIcons[id];
            return (
              <button type="button" key={id} data-level={id} aria-pressed={id === mode} onClick={() => {
                setOpen(false);
                trigger.current?.focus();
                if (id !== mode) onChange(id);
              }}>
                <Icon className="composer-approval-option-icon" size={16} aria-hidden="true" />
                <span><strong>{piPermissionModes[id]}</strong><small>{detail}</small></span>
                {id === mode && <Check size={15} aria-hidden="true" />}
              </button>
            );
          })}
          <p>本机命令、日常浏览器和外部应用仍需审批。</p>
        </div>
      )}
    </div>
  );
}
const budgetLabels = { catalog: '模型目录', documented: '厂商规格', configured: '连接配置', estimated: '默认估算' };

export function ContextCapacity({ usage, onCompact }) {
  const [pinned, setPinned] = useState(false);
  const wrap = useRef<any>(null);
  useEffect(() => {
    if (!pinned) return;
    const close = (e) => {
      if (
        (e.type === 'keydown' && e.key === 'Escape') ||
        (e.type === 'pointerdown' && !wrap.current?.contains(e.target))
      )
        setPinned(false);
    };
    document.addEventListener('keydown', close);
    document.addEventListener('pointerdown', close);
    return () => {
      document.removeEventListener('keydown', close);
      document.removeEventListener('pointerdown', close);
    };
  }, [pinned]);
  const limit = usage?.contextWindow;
  const measured = Number.isFinite(usage?.used) && usage.used > 0 && limit > 0;
  const percent = measured ? Math.min(100, Math.round((usage.used / limit) * 100)) : 0;
  return (
    <div className="context-capacity" ref={wrap}>
      <button
        type="button"
        className="composer-round context-trigger"
        aria-label="上下文容量窗口"
        aria-expanded={pinned}
        aria-describedby="context-capacity-value"
        onClick={() => setPinned(!pinned)}
      >
        <svg viewBox="0 0 20 20" width="17" height="17" aria-hidden="true">
          <circle
            className="context-ring-track"
            cx="10"
            cy="10"
            r="6.5"
            fill="none"
            strokeWidth="2"
          />
          {measured && (
            <circle
              className="context-ring-fill"
              cx="10"
              cy="10"
              r="6.5"
              fill="none"
              strokeWidth="2"
              pathLength="100"
              strokeDasharray={percent + ' 100'}
              transform="rotate(-90 10 10)"
            />
          )}
        </svg>
      </button>
      <div id="context-capacity-value" className={'context-bubble ' + (pinned ? 'pinned' : '')}>
        <span>{usage?.budget ? '运行窗口' : '上下文窗口'}</span>
        {measured ? (
          <>
            <span>{percent}% 已用</span>
            <strong>
              已用 {tokens.format(usage.used)} 标记，共 {tokens.format(limit)}
            </strong>
          </>
        ) : (
          <strong>
            {limit > 0 ? '总量 ' + tokens.format(limit) + ' 标记 · 等待用量' : '等待模型回报容量'}
          </strong>
        )}
        {usage?.budget && (
          <>
            <span>输入预算 {tokens.format(usage.budget.inputBudget)} · 输出预算 {tokens.format(usage.budget.outputTokens)}</span>
            <span>总窗口 {tokens.format(usage.budget.totalWindow)} · {budgetLabels[usage.budget.source]}</span>
          </>
        )}
        {pinned && onCompact && (
          <button
            type="button"
            onClick={async () => {
              if (await onCompact()) setPinned(false);
            }}
          >
            整理上下文
          </button>
        )}
      </div>
    </div>
  );
}

const bars = 13;
export function VoicePill({ disabled, onText, notify }) {
  const session = useRef<any>(null),
    press = useRef<any>(null),
    ignoreClick = useRef(false);
  const [mode, setMode] = useState('idle'),
    [elapsed, setElapsed] = useState(0),
    [levels, setLevels] = useState(() => Array(bars).fill(0.08)),
    [cancelHint, setCancelHint] = useState(false);
  const finish = (cancel = false) => {
    const value = session.current;
    if (!value || value.ended || value.stopping) return;
    value.stopping = true;
    value.cancel = cancel;
    if (cancel) value.recognition.abort();
    else value.recognition.stop();
    setMode(cancel ? 'idle' : 'stopping');
  };
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') finish(true);
    };
    document.addEventListener('keydown', onKey);
    return () => {
      const active = session.current;
      if (active) {
        active.ended = true;
        active.cleanup();
        active.recognition.abort();
        session.current = null;
      }
      clearTimeout(press.current?.timer);
      document.removeEventListener('keydown', onKey);
    };
  }, []);
  async function drawMeter(value) {
    if (!navigator.mediaDevices?.getUserMedia) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (session.current !== value || value.ended || value.stopping) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      value.stream = stream;
      const ctx = new AudioContext();
      value.audio = ctx;
      const meter = ctx.createAnalyser();
      meter.fftSize = 256;
      ctx.createMediaStreamSource(stream).connect(meter);
      const samples = new Uint8Array(meter.fftSize);
      value.meter = setInterval(() => {
        meter.getByteTimeDomainData(samples);
        const rms = Math.sqrt(
          samples.reduce((sum, s) => sum + ((s - 128) / 128) ** 2, 0) / samples.length,
        );
        setLevels((prev) => [...prev.slice(1), Math.min(1, Math.max(0.08, rms * 4))]);
      }, 70);
    } catch {
      /* Speech recognition can still provide text on browsers without a separate waveform stream. */
    }
  }
  function start() {
    if (disabled || session.current) return false;
    const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!Recognition) {
      notify('此浏览器不支持实时听写，请使用支持语音识别的 Chrome 或 Edge。');
      return false;
    }
    const recognition = new Recognition();
    recognition.lang = 'zh-CN';
    recognition.continuous = true;
    recognition.interimResults = true;
    const value = {
      recognition,
      results: new Map(),
      ended: false,
      stopping: false,
      cancel: false,
      started: Date.now(),
      cleanup() {
        clearInterval(this.clock);
        clearInterval(this.meter);
        clearTimeout(this.deadline);
        this.stream?.getTracks().forEach((t) => t.stop());
        this.audio?.close().catch(() => {});
      },
    };
    session.current = value;
    setElapsed(0);
    setLevels(Array(bars).fill(0.08));
    setCancelHint(false);
    setMode('listening');
    recognition.onstart = () => {
      if (session.current === value && !value.ended && !value.stopping) void drawMeter(value);
    };
    recognition.onresult = (e) => {
      for (let i = e.resultIndex; i < e.results.length; i++)
        if (e.results[i].isFinal) value.results.set(i, e.results[i][0].transcript);
    };
    recognition.onerror = (e) => {
      if (value.ended || value.cancel) return;
      const messages = {
        'not-allowed': '麦克风或语音识别权限未授权。',
        'audio-capture': '没有找到可用的麦克风。',
        network: '浏览器语音识别服务连接失败。',
        'no-speech': '没有识别到语音。',
        'service-not-allowed': '此浏览器的语音识别服务不可用。',
      };
      notify(messages[e.error] || '语音识别未完成，请重试。');
    };
    recognition.onend = () => {
      if (value.ended) return;
      value.ended = true;
      value.cleanup();
      session.current = null;
      setMode('idle');
      setCancelHint(false);
      if (!value.cancel && value.results.size) onText([...value.results.values()].join('').trim());
    };
    try {
      recognition.start();
      value.clock = setInterval(
        () => setElapsed(Math.floor((Date.now() - value.started) / 1000)),
        250,
      );
      value.deadline = setTimeout(() => finish(false), 120000);
      return true;
    } catch {
      value.ended = true;
      value.cleanup();
      session.current = null;
      setMode('idle');
      notify('无法启动语音识别。');
      return false;
    }
  }
  const clock = Math.floor(elapsed / 60) + ':' + String(elapsed % 60).padStart(2, '0');
  return (
    <button
      type="button"
      aria-label={mode === 'idle' ? '语音转文字输入' : '结束语音输入'}
      aria-pressed={mode !== 'idle'}
      className={'voice-pill ' + (mode !== 'idle' ? 'active' : '')}
      disabled={disabled || mode === 'stopping'}
      title={mode === 'idle' ? '点按录音，或按住说话' : '点按结束，Esc 取消'}
      onPointerDown={(e) => {
        if (e.button !== 0 || session.current) return;
        const handle = { x: e.clientX, id: e.pointerId, held: false, timer: null };
        e.currentTarget.setPointerCapture(e.pointerId);
        handle.timer = setTimeout(() => {
          handle.held = start();
        }, 300);
        press.current = handle;
      }}
      onPointerMove={(e) => {
        const state = press.current;
        if (state?.held && state.id === e.pointerId) setCancelHint(state.x - e.clientX >= 64);
      }}
      onPointerUp={(e) => {
        const state = press.current;
        if (!state) return;
        press.current = null;
        clearTimeout(state.timer);
        if (state.held) {
          ignoreClick.current = true;
          finish(state.x - e.clientX >= 64);
          setTimeout(() => {
            ignoreClick.current = false;
          }, 0);
        }
      }}
      onPointerCancel={() => {
        clearTimeout(press.current?.timer);
        if (press.current?.held) finish(true);
        press.current = null;
      }}
      onClick={() => {
        if (ignoreClick.current) return;
        if (session.current) finish(false);
        else start();
      }}
    >
      {mode !== 'idle' && (
        <span className="voice-content" aria-hidden="true">
          {cancelHint ? (
            <span>松开取消</span>
          ) : (
            <>
              <time>{clock}</time>
              <span className="voice-wave">
                {levels.map((v, i) => (
                  <i key={i} style={{ '--level': v }} />
                ))}
              </span>
            </>
          )}
        </span>
      )}
      <span className="voice-icon">
        {mode === 'idle' ? (
          <Mic size={16} />
        ) : mode === 'stopping' ? (
          <LoaderCircle size={13} className="spin" />
        ) : (
          <Square size={11} fill="currentColor" />
        )}
      </span>
    </button>
  );
}

const threshold = 35,
  maxPull = 76,
  launchSpeed = 2300;
export function SlingSend({ disabled, busy, onSend, onPause }) {
  const el = useRef<any>(null),
    pointer = useRef<any>(null),
    ignoreClick = useRef(false);
  const [pull, setPull] = useState({ x: 0, y: 0 }),
    [launch, setLaunch] = useState<any>(null);
  const loaded = Math.hypot(pull.x, pull.y) >= threshold;
  const fire = (x = 0, y = 24) => {
    if (disabled || busy) return;
    const angle = Math.atan2(-y, -x),
      distance = 38 + Math.min(22, Math.hypot(x, y) * 0.25);
    const fx = Math.cos(angle) * distance,
      fy = Math.sin(angle) * distance;
    setLaunch({ x: fx, y: fy, flightMs: Math.round((distance / launchSpeed) * 1000) });
    onSend();
  };
  return (
    <div className={'sling-well ' + (loaded ? 'loaded' : '')} ref={el} aria-label="弹弓发送">
      {(pull.x !== 0 || pull.y !== 0) && (
        <svg className="sling-band" viewBox="-85 -85 170 170" aria-hidden="true">
          <path
            d={'M -9 5 L ' + pull.x + ' ' + pull.y + ' L 9 5'}
            fill="none"
            strokeWidth="1.5"
            strokeLinecap="round"
          />
        </svg>
      )}
      {launch && (
        <span
          className="sling-burst"
          aria-hidden="true"
          style={{
            '--fly-x': launch.x + 'px',
            '--fly-y': launch.y + 'px',
            '--flight-ms': launch.flightMs + 'ms',
          }}
          onAnimationEnd={(e) => {
            if (e.animationName === 'sling-particle') setLaunch(null);
          }}
        >
          {[0, 1, 2, 3, 4].map((i) => (
            <i key={i} style={{ '--particle': i }} />
          ))}
        </span>
      )}
      {onPause && !busy ? (
        <button
          type="button"
          className="icon-button pause-button"
          aria-label="暂停任务"
          onClick={onPause}
        >
          <Square size={15} fill="currentColor" />
        </button>
      ) : (
        <button
          type="button"
          aria-label="发送消息"
          className="sling-pad"
          disabled={disabled || busy}
          style={{ transform: 'translate(' + pull.x + 'px,' + pull.y + 'px)' }}
          title="点击发送，或拖动后松开发射"
          onPointerDown={(e) => {
            if (e.button !== 0) return;
            pointer.current = { id: e.pointerId, x: e.clientX, y: e.clientY, dx: 0, dy: 0 };
            e.currentTarget.setPointerCapture(e.pointerId);
          }}
          onPointerMove={(e) => {
            const p = pointer.current;
            if (!p || p.id !== e.pointerId) return;
            const x = e.clientX - p.x,
              y = e.clientY - p.y;
            const scale = Math.min(1, maxPull / (Math.hypot(x, y) || 1));
            p.dx = x * scale;
            p.dy = y * scale;
            setPull({ x: p.dx, y: p.dy });
          }}
          onPointerUp={() => {
            const p = pointer.current;
            pointer.current = null;
            setPull({ x: 0, y: 0 });
            if (p && Math.hypot(p.dx, p.dy) > 6) {
              ignoreClick.current = true;
              if (Math.hypot(p.dx, p.dy) >= threshold) fire(p.dx, p.dy);
              setTimeout(() => {
                ignoreClick.current = false;
              }, 0);
            }
          }}
          onPointerCancel={() => {
            pointer.current = null;
            setPull({ x: 0, y: 0 });
          }}
          onClick={() => {
            if (!ignoreClick.current) fire();
          }}
        >
          {busy ? (
            <LoaderCircle size={15} className="spin" />
          ) : (
            <ArrowUp size={19} strokeWidth={1.5} />
          )}
        </button>
      )}
    </div>
  );
}
