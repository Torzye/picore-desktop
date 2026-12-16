export async function api(path, options = {}) {
  const response = await fetch(`/api${path}`, {
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    ...options,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  const data = await response.json();
  if (!response.ok) throw Error(data.error || `请求失败 ${response.status}`);
  return data;
}
export const post = (path, body = {}) => api(path, { method: 'POST', body });
// randomUUID is unavailable on ordinary LAN HTTP pages; getRandomValues works there.
export function newSendId() {
  if (globalThis.crypto.randomUUID) return globalThis.crypto.randomUUID();
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}
export async function watchEvents(after, onEvent, onStatus, signal) {
  let cursor = after;
  while (!signal.aborted) {
    try {
      const response = await fetch(`/api/events?after=${cursor}`, {
        signal,
        credentials: 'same-origin',
      });
      if (!response.ok) throw Error('连接中断');
      onStatus(true);
      const reader = response.body.getReader(),
        decoder = new TextDecoder();
      let buffer = '';
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let boundary;
        while ((boundary = buffer.indexOf('\n\n')) >= 0) {
          const block = buffer.slice(0, boundary);
          buffer = buffer.slice(boundary + 2);
          const data = block.split('\n').find((l) => l.startsWith('data: '));
          if (data) {
            const event = JSON.parse(data.slice(6));
            cursor = event.seq;
            onEvent(event);
          }
        }
      }
    } catch (error) {
      if (signal.aborted) return;
    }
    onStatus(false);
    await new Promise((resolve) => {
      const timer = setTimeout(resolve, 1800);
      signal.addEventListener(
        'abort',
        () => {
          clearTimeout(timer);
          resolve();
        },
        { once: true },
      );
    });
  }
}
