import fs from 'node:fs/promises';
import path from 'node:path';
import { hash, id, json, now, parse } from './store.ts';
import { localArtifactPath } from './artifact-files.ts';

const previewLimit = 32 * 1024 * 1024;
const formats = {
  '.html': 'html',
  '.htm': 'html',
  '.md': 'markdown',
  '.txt': 'text',
  '.json': 'text',
  '.xml': 'text',
  '.yaml': 'text',
  '.yml': 'text',
  '.log': 'text',
  '.css': 'text',
  '.js': 'text',
  '.sql': 'text',
  '.patch': 'text',
  '.svg': 'text',
  '.csv': 'csv',
  '.tsv': 'tsv',
  '.pdf': 'pdf',
  '.png': 'png',
  '.jpg': 'jpeg',
  '.jpeg': 'jpeg',
  '.gif': 'gif',
  '.webp': 'webp',
  '.bmp': 'bmp',
  '.avif': 'avif',
  '.ico': 'x-icon',
  '.docx': 'docx',
  '.pptx': 'pptx',
  '.xlsx': 'xlsx',
};
const raster = new Set(['png', 'jpeg', 'gif', 'webp', 'bmp', 'avif', 'x-icon']);

async function readPreview(store, artifact) {
  const file = store.get(
    'SELECT relative_path FROM artifact_files WHERE artifact_id=?',
    artifact.id,
  );
  if (!file) {
    const bytes = Buffer.from(artifact.content || '');
    const format =
      artifact.mime === 'text/html'
        ? 'html'
        : artifact.mime === 'text/markdown'
          ? 'markdown'
          : ['csv', 'tsv'].includes(formats[path.extname(artifact.title).toLowerCase()])
            ? formats[path.extname(artifact.title).toLowerCase()]
            : 'text';
    return { bytes, version: hash(bytes), format };
  }
  const filename = localArtifactPath(store, file.relative_path);
  if (!filename) return null;
  const format = formats[path.extname(artifact.title).toLowerCase()] || 'unsupported';
  let fd;
  try {
    fd = await fs.open(filename, 'r');
    const stats = await fd.stat({ bigint: true });
    if (!stats.isFile() || stats.nlink !== 1n) return null;
    const metadataVersion = hash(
      [stats.dev, stats.ino, stats.size, stats.mtimeNs, stats.ctimeNs].join(':'),
    );
    if (stats.size > BigInt(previewLimit) || format === 'unsupported')
      return { bytes: Buffer.alloc(0), version: metadataVersion, format: 'unsupported' };
    const buffer = Buffer.alloc(Number(stats.size));
    let offset = 0;
    while (offset < buffer.length) {
      const { bytesRead } = await fd.read(buffer, offset, buffer.length - offset, offset);
      if (!bytesRead) break;
      offset += bytesRead;
    }
    const bytes = buffer.subarray(0, offset);
    return { bytes, version: hash(bytes), format };
  } catch (error) {
    if (['ENOENT', 'ENOTDIR'].includes(error.code)) return null;
    throw error;
  } finally {
    await fd?.close();
  }
}

function validateAnchor(anchor, format) {
  if (anchor?.kind === 'file') return { kind: 'file' };
  if (
    anchor?.kind === 'text' &&
    ['markdown', 'text', 'docx', 'pptx', 'xlsx', 'csv', 'tsv'].includes(format)
  ) {
    const { start, end, quote } = anchor;
    if (
      Number.isSafeInteger(start) &&
      start >= 0 &&
      Number.isSafeInteger(end) &&
      end > start &&
      end - start <= 600 &&
      typeof quote === 'string' &&
      quote.trim() &&
      quote.length === end - start
    )
      return { kind: 'text', start, end, quote };
  }
  if (anchor?.kind === 'region' && (format === 'pdf' || raster.has(format))) {
    const { page, x, y, width, height } = anchor;
    if (
      Number.isSafeInteger(page) &&
      page >= 1 &&
      page <= 100000 &&
      (format === 'pdf' || page === 1) &&
      [x, y, width, height].every((value) => Number.isFinite(value) && value >= 0 && value <= 1) &&
      x + width <= 1.000001 &&
      y + height <= 1.000001
    )
      return { kind: 'region', page, x, y, width, height,
        ...(format === 'pdf' && typeof anchor.quote === 'string' && anchor.quote.trim() ? { quote: anchor.quote.slice(0, 600) } : {}) };
  }
  throw Error('批注位置无效，请重新选取');
}

export function artifactReviewRoutes(app, { store, owned }) {
  const missing = (res) => res.status(410).json({ error: '链接/文件已失效' });

  app.get('/api/artifacts/:id/preview', async (req, res) => {
    const artifact = owned('artifacts', req, req.params.id);
    const preview = await readPreview(store, artifact);
    if (!preview) return missing(res);
    res
      .set({
        'Cache-Control': 'no-store',
        'Content-Type': 'application/octet-stream',
        'Content-Disposition': 'attachment',
        'X-Content-Type-Options': 'nosniff',
        'X-PiCore-Artifact-Version': preview.version,
        'X-PiCore-Artifact-Format': preview.format,
      })
      .send(preview.bytes);
  });

  app.get('/api/artifacts/:id/annotations', (req, res) => {
    const artifact = owned('artifacts', req, req.params.id);
    const rows = store.all(
      `SELECT a.*, d.name AS author FROM artifact_annotations a
       LEFT JOIN devices d ON d.id=a.device_id WHERE a.artifact_id=? ORDER BY a.created,a.rowid`,
      artifact.id,
    );
    res.set('Cache-Control', 'no-store').json(
      rows.map(({ device_id, ...row }) => ({
        ...row,
        anchor: parse(row.anchor),
        mine: device_id === req.device.id,
      })),
    );
  });

  app.post('/api/artifacts/:id/annotations', async (req, res) => {
    const artifact = owned('artifacts', req, req.params.id);
    const body = typeof req.body?.body === 'string' ? req.body.body.trim() : '';
    if (!body || body.length > 2000) throw Error('请输入 1 至 2000 字的批注');
    if (!/^[a-f0-9]{64}$/.test(req.body.version || '')) throw Error('附件版本无效');
    const preview = await readPreview(store, artifact);
    if (!preview) return missing(res);
    if (preview.version !== req.body.version)
      return res.status(409).json({ error: '附件已更新，请重新打开预览后添加批注' });
    const anchor = validateAnchor(req.body.anchor, preview.format);
    const annotation = {
      id: id(),
      artifact_id: artifact.id,
      version: preview.version,
      anchor,
      body,
      created: now(),
      author: req.device.name,
      mine: true,
    };
    store.run(
      'INSERT INTO artifact_annotations VALUES(?,?,?,?,?,?,?)',
      annotation.id,
      artifact.id,
      req.device.id,
      annotation.version,
      json(anchor),
      body,
      annotation.created,
    );
    res.status(201).json(annotation);
  });
}
