export function separatedRows(text, separator) {
  const rows = [];
  let row = [],
    field = '',
    quoted = false;
  for (let i = 0; i < text.length && rows.length < 501; i++) {
    const ch = text[i];
    if (ch === '"' && quoted && text[i + 1] === '"') {
      field += '"';
      i++;
    } else if (ch === '"' && (quoted || !field)) {
      quoted = !quoted;
    } else if (!quoted && (ch === separator || ch === '\r' || ch === '\n')) {
      row.push(field);
      field = '';
      if (ch !== separator) {
        rows.push(row);
        row = [];
        if (ch === '\r' && text[i + 1] === '\n') i++;
      }
    } else {
      field += ch;
    }
  }
  if (field || row.length) rows.push([...row, field]);
  return rows;
}

const elements = (node, name) => [...node.getElementsByTagNameNS('*', name)];
const textNodes = (node) =>
  elements(node, 't')
    .map((part) => part.textContent)
    .join('');

export async function readOfficePreview(format, bytes) {
  const { unzipSync } = await import('fflate');
  let expanded = 0;
  const files = unzipSync(new Uint8Array(bytes), {
    filter({ name, originalSize }) {
      const wanted =
        format === 'docx'
          ? name === 'word/document.xml'
          : format === 'pptx'
            ? /^ppt\/slides\/slide\d+\.xml$/.test(name)
            : /^xl\/(sharedStrings\.xml|worksheets\/sheet\d+\.xml)$/.test(name);
      if (!wanted) return false;
      expanded += originalSize;
      if (expanded > 20 * 1024 * 1024) throw Error('附件内容过大，请下载查看');
      return true;
    },
  });
  const parser = new DOMParser();
  const parse = (name) =>
    parser.parseFromString(new TextDecoder().decode(files[name]), 'application/xml');
  const ordered = (pattern) =>
    Object.keys(files)
      .filter((name) => pattern.test(name))
      .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
  if (format === 'docx' && files['word/document.xml'])
    return { paragraphs: elements(parse('word/document.xml'), 'p').map(textNodes) };
  if (format === 'pptx') {
    const slides = ordered(/\/slide\d+\.xml$/).map((name) => ({
      name: '第 ' + name.match(/(\d+)\.xml$/)[1] + ' 页',
      paragraphs: elements(parse(name), 'p').map(textNodes).filter(Boolean),
    }));
    if (slides.length) return { slides };
  }
  if (format === 'xlsx') {
    const strings = files['xl/sharedStrings.xml']
      ? elements(parse('xl/sharedStrings.xml'), 'si').map(textNodes)
      : [];
    const sheets = ordered(/\/sheet\d+\.xml$/).map((name) => ({
      name: '工作表 ' + name.match(/(\d+)\.xml$/)[1],
      rows: elements(parse(name), 'row')
        .slice(0, 501)
        .map((row) => {
          const result = [];
          for (const cell of elements(row, 'c')) {
            const letters = cell.getAttribute('r')?.match(/^[A-Z]+/)?.[0];
            const column = letters
              ? [...letters].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1
              : result.length;
            if (column >= 50) continue;
            const value = elements(cell, 'v')[0]?.textContent;
            const kind = cell.getAttribute('t');
            result[column] =
              kind === 's'
                ? strings[Number(value)] || ''
                : kind === 'inlineStr'
                  ? textNodes(cell)
                  : (value ?? '');
          }
          return Array.from(result, (value) => value ?? '');
        }),
    }));
    if (sheets.length) return { sheets };
  }
  throw Error('此附件无法解析，请下载查看');
}
