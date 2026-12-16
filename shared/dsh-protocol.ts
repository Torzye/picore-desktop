const protocolMarker = /<\s*\/?\s*[|｜][|｜\s]*DSML\s*[|｜]/i;
const unfinishedMarker = /^<\/?(?:\|+(?:D(?:S(?:M(?:L)?)?)?)?)?$/i;

export const dshProtocolError = 'DSH 把工具调用标记写进了回复正文，本轮未完成。请重试，实际执行以工具轨迹和附件为准。';

export function firstDshProtocolMarker(text) {
  return text.search(protocolMarker);
}

export function createDshTextFilter() {
  let tail = '';
  let blocked = false;
  return {
    push(chunk) {
      if (blocked || typeof chunk !== 'string') return '';
      const text = tail + chunk;
      const start = firstDshProtocolMarker(text);
      tail = '';
      if (start !== -1) {
        blocked = true;
        return text.slice(0, start);
      }
      const bracket = text.lastIndexOf('<');
      if (bracket !== -1) {
        const suffix = text.slice(bracket);
        if (unfinishedMarker.test(suffix.replaceAll('｜', '|').replace(/\s/g, ''))) {
          tail = suffix;
          return text.slice(0, bracket);
        }
      }
      return text;
    },
    finish() {
      if (blocked || /[|｜]\s*DSML/i.test(tail)) throw Error(dshProtocolError);
      return tail;
    },
  };
}
