import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const onWindows = process.platform === 'win32';
const isElectron = Boolean((process.versions as Record<string, string | undefined>).electron);

function existingFile(candidate: string | undefined): string | null {
  if (!candidate || !path.isAbsolute(candidate)) return null;
  try {
    return fs.statSync(candidate).isFile() ? candidate : null;
  } catch {
    return null;
  }
}

/**
 * Resolve a real host Node.js binary when running inside packaged Electron
 * (where `process.execPath` points to `PiCore.exe` rather than `node.exe`).
 */
export function resolveNodeBinary(): string {
  if (!isElectron) return process.execPath;

  const exeName = onWindows ? 'node.exe' : 'node';
  const candidates: Array<string | undefined> = [
    process.env.PICORE_NODE_BIN,
    ...(process.env.PATH || '')
      .split(path.delimiter)
      .filter(Boolean)
      .map((dir) => path.join(dir, exeName)),
  ];

  if (onWindows) {
    candidates.push(
      process.env.NVM_SYMLINK ? path.join(process.env.NVM_SYMLINK, 'node.exe') : undefined,
      'C:\\Program Files\\nodejs\\node.exe',
      'C:\\Program Files (x86)\\nodejs\\node.exe',
      process.env.LOCALAPPDATA
        ? path.join(process.env.LOCALAPPDATA, 'Programs', 'nodejs', 'node.exe')
        : undefined,
      path.join(os.homedir(), 'scoop', 'apps', 'nodejs', 'current', 'node.exe'),
      path.join(os.homedir(), 'scoop', 'apps', 'nodejs-lts', 'current', 'node.exe'),
    );
  } else {
    candidates.push('/usr/local/bin/node', '/opt/homebrew/bin/node', '/usr/bin/node');
  }

  for (const candidate of candidates) {
    const hit = existingFile(candidate);
    if (hit) return hit;
  }

  // Fallback to Electron's embedded Node runtime (callers must pair with nodeSpawnEnv).
  return process.execPath;
}

/**
 * Resolve host `npm-cli.js` across `PICORE_NPM_CLI`, host Node installation,
 * PATH directories, and standard Windows/macOS/Linux locations.
 */
export function resolveNpmCli(): string | null {
  const nodeBin = resolveNodeBinary();
  const nodeDir = path.dirname(nodeBin);
  const pathDirs = (process.env.PATH || '').split(path.delimiter).filter(Boolean);

  const candidates: Array<string | undefined> = [
    process.env.PICORE_NPM_CLI,
    path.join(nodeDir, 'node_modules', 'npm', 'bin', 'npm-cli.js'),
    path.resolve(nodeDir, '../lib/node_modules/npm/bin/npm-cli.js'),
    ...pathDirs.flatMap((dir) => [
      path.join(dir, 'node_modules', 'npm', 'bin', 'npm-cli.js'),
      path.resolve(dir, '../lib/node_modules/npm/bin/npm-cli.js'),
    ]),
  ];

  if (onWindows) {
    candidates.push(
      process.env.NVM_SYMLINK
        ? path.join(process.env.NVM_SYMLINK, 'node_modules', 'npm', 'bin', 'npm-cli.js')
        : undefined,
      'C:\\Program Files\\nodejs\\node_modules\\npm\\bin\\npm-cli.js',
      'C:\\Program Files (x86)\\nodejs\\node_modules\\npm\\bin\\npm-cli.js',
      process.env.APPDATA
        ? path.join(process.env.APPDATA, 'npm', 'node_modules', 'npm', 'bin', 'npm-cli.js')
        : undefined,
      process.env.LOCALAPPDATA
        ? path.join(process.env.LOCALAPPDATA, 'Programs', 'nodejs', 'node_modules', 'npm', 'bin', 'npm-cli.js')
        : undefined,
    );
  } else {
    candidates.push(
      '/usr/share/nodejs/npm/bin/npm-cli.js',
      '/usr/local/lib/node_modules/npm/bin/npm-cli.js',
      '/opt/homebrew/lib/node_modules/npm/bin/npm-cli.js',
    );
  }

  for (const candidate of candidates) {
    const hit = existingFile(candidate);
    if (hit) return hit;
  }
  return null;
}

/**
 * Ensure `ELECTRON_RUN_AS_NODE=1` is set if we ever fall back to spawning Electron's own executable.
 */
export function nodeSpawnEnv(
  binary: string,
  baseEnv: Record<string, string | undefined> = process.env,
): Record<string, string | undefined> {
  if (isElectron && binary === process.execPath) {
    return { ...baseEnv, ELECTRON_RUN_AS_NODE: '1' };
  }
  return baseEnv;
}
