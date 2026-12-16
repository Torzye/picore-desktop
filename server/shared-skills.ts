import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export function discoverSharedSkills(home = os.homedir()) {
  const catalog = new Map();
  for (const source of ['codex', 'agents', 'dsh']) {
    const directory = path.join(home, '.' + source, 'skills');
    if (!fs.statSync(directory, { throwIfNoEntry: false })?.isDirectory()) continue;
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      if (!entry.isDirectory() || !/^[\w-]+$/.test(entry.name)) continue;
      const root = path.join(directory, entry.name);
      const skill = fs.lstatSync(path.join(root, 'SKILL.md'), { throwIfNoEntry: false });
      if (skill?.isFile()) catalog.set(`${source}/${entry.name}`, root);
    }
  }
  return catalog;
}

export function readSharedSkill(catalog, id, file = 'SKILL.md') {
  const root = catalog?.get(id);
  if (!root) throw Error('未找到该共享技能');
  const parts = file.split('/');
  if (!parts.every((part) => /^[\p{L}\p{N}_-][\p{L}\p{N}_ .-]*$/u.test(part) && !part.endsWith('.') && !part.endsWith(' ')) ||
      !/\.(md|txt|json|ya?ml|toml|csv|py|js|mjs|ts|ps1|sh|css|html)$/i.test(file))
    throw Error('请输入技能目录内的相对文本文件路径');
  let target = root;
  for (const part of parts) {
    target = path.join(target, part);
    const entry = fs.lstatSync(target, { throwIfNoEntry: false });
    if (!entry || entry.isSymbolicLink()) throw Error('未找到技能文件');
  }
  const real = fs.realpathSync(target);
  const relative = path.relative(fs.realpathSync(root), real);
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) throw Error('文件超出技能目录');
  const stat = fs.statSync(real);
  if (!stat.isFile() || stat.size > 80000) throw Error('只支持读取 80 KB 以内的文本技能文件');
  return { skill: id, file, content: fs.readFileSync(real, 'utf8') };
}
