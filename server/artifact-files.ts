import fs from 'node:fs';
import path from 'node:path';
import { id, now } from './store.ts';
import { isCliEngine } from '../shared/cli-providers.ts';
import { sandboxEnabled, sandboxOutputDirectory, sandboxWorkspace } from './coding-sandbox.ts';

export const dshDeliveryFolder = 'deliverables';
export const codingDirectory = (store, turn) => sandboxEnabled()
  ? sandboxWorkspace(store, turn)
  : path.join(store.directory, 'coding-workspaces', turn.bot_id);

export const listedArtifact = `NOT EXISTS (
  SELECT 1 FROM settings s
  WHERE f.artifact_id IS NOT NULL AND s.workspace=a.workspace
    AND s.key='artifactDelivery:' || a.turn_id
    AND NOT EXISTS (SELECT 1 FROM json_each(s.value) WHERE value=a.id)
)`;

// The output directory belongs to a single turn, even when CLI sessions share a cwd.
export function outputDirectory(store, turn) {
  if (turn.engine === 'pi' && (turn.workspace === 'local' || sandboxEnabled()))
    return sandboxEnabled()
      ? sandboxOutputDirectory(store, turn)
      : path.join(codingDirectory(store, turn), 'outputs', turn.id);
  if (turn.engine === 'codex') {
    return path.join(store.directory, 'workspaces', turn.bot_id, 'outputs', turn.id);
  }
  if (isCliEngine(turn.engine)) {
    return path.join(store.directory, 'external-cli', turn.engine, 'outputs', turn.id);
  }
  return null;
}

export function deliveryDirectory(store, turn) {
  const directory = outputDirectory(store, turn);
  return turn.engine === 'dsh' ? path.join(directory, dshDeliveryFolder) : directory;
}

function within(root, target) {
  const relative = path.relative(root, target);
  return relative && relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative);
}

export function localArtifactPath(store, relativePath) {
  try {
    const root = fs.realpathSync(store.directory);
    const expected = path.resolve(root, relativePath);
    if (!within(root, expected)) return null;
    const actual = fs.realpathSync(expected);
    if (path.relative(expected, actual)) return null;
    const stats = fs.statSync(actual);
    return stats.isFile() && stats.nlink === 1 ? actual : null;
  } catch {
    return null;
  }
}

export function collectOutputFiles(store, directory) {
  const entries = [];
  if (!directory) return entries;
  const root = fs.realpathSync(store.directory);
  const target = path.resolve(root, path.relative(store.directory, directory));
  if (!within(root, target)) return entries;

  function visit(folder) {
    try {
      if (path.relative(folder, fs.realpathSync(folder))) return;
      for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
        if (entry.name.startsWith('.')) continue;
        const filename = path.join(folder, entry.name);
        if (entry.isDirectory()) visit(filename);
        else if (entry.isFile()) {
          const relativePath = path.relative(root, filename);
          if (localArtifactPath(store, relativePath)) entries.push({ filename: entry.name, relativePath });
        }
      }
    } catch {
      // A directory can be removed while a run is finishing.
    }
  }
  visit(target);
  return entries;
}

export function saveOutputFiles(store, turn, files) {
  for (const file of files) {
    if (store.get('SELECT artifact_id FROM artifact_files WHERE relative_path=?', file.relativePath))
      continue;
    const resource = id();
    store.run(
      'INSERT INTO artifacts VALUES(?,?,?,?,?,?,?,?)',
      resource, turn.workspace, turn.bot_id, turn.id, file.filename, '', 'application/octet-stream', now(),
    );
    store.run('INSERT INTO artifact_files VALUES(?,?)', resource, file.relativePath);
  }
}
