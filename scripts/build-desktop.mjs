import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
process.chdir(root);

console.log('[desktop] 1/2 Building frontend bundle (vite build)...');
execSync('npm run build', { stdio: 'inherit' });

console.log('[desktop] 2/2 Bundling Electron main + embedded PiCore server...');
fs.mkdirSync(path.join(root, 'dist-desktop'), { recursive: true });

const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const externalDeps = [
  'electron',
  'node:*',
  ...Object.keys(pkg.dependencies || {}),
];

await esbuild.build({
  entryPoints: [path.join(root, 'desktop', 'main.ts')],
  outfile: path.join(root, 'dist-desktop', 'main.mjs'),
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node22',
  sourcemap: false,
  external: externalDeps,
});

console.log('[desktop] Done -> dist-desktop/main.mjs');
