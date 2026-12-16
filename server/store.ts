import { DatabaseSync } from 'node:sqlite';
import { randomUUID, randomBytes, createHash, createCipheriv, createDecipheriv } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
export const id = () => randomUUID();
export const now = () => Date.now();
export const hash = (text) => createHash('sha256').update(text).digest('hex');
export const json = (value) => JSON.stringify(value);
export const parse = (value, fallback = null) => {
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
};

export function openStore(directory) {
  fs.mkdirSync(directory, { recursive: true });
  const db = new DatabaseSync(path.join(directory, 'picore.db'));
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA recursive_triggers=ON; PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS workspaces (id TEXT PRIMARY KEY,name TEXT,created INTEGER);
    CREATE TABLE IF NOT EXISTS devices (id TEXT PRIMARY KEY,workspace TEXT,token_hash TEXT UNIQUE,name TEXT,role TEXT,created INTEGER,last_seen INTEGER,revoked INTEGER DEFAULT 0);
    CREATE TABLE IF NOT EXISTS pairings (token_hash TEXT PRIMARY KEY,workspace TEXT,expires INTEGER,used INTEGER DEFAULT 0);
    CREATE TABLE IF NOT EXISTS bots (id TEXT PRIMARY KEY,workspace TEXT,name TEXT,role TEXT,color TEXT,avatar TEXT,instructions TEXT,engine TEXT DEFAULT 'unconfigured',permissions TEXT DEFAULT '{}',created INTEGER);
    CREATE TABLE IF NOT EXISTS threads (id TEXT PRIMARY KEY,workspace TEXT,bot_id TEXT REFERENCES bots(id),title TEXT,native_id TEXT,created INTEGER,updated INTEGER);
    CREATE TABLE IF NOT EXISTS chat_groups (id TEXT PRIMARY KEY,workspace TEXT NOT NULL,title TEXT NOT NULL,created INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS chat_group_members (group_id TEXT NOT NULL REFERENCES chat_groups(id),thread_id TEXT NOT NULL UNIQUE REFERENCES threads(id),position INTEGER NOT NULL,PRIMARY KEY(group_id,position));
    CREATE INDEX IF NOT EXISTS chat_groups_workspace ON chat_groups(workspace,created);
    CREATE TABLE IF NOT EXISTS turns (id TEXT PRIMARY KEY,workspace TEXT,thread_id TEXT REFERENCES threads(id),bot_id TEXT,send_id TEXT,input TEXT,engine TEXT,status TEXT,root_id TEXT,parent_id TEXT,native_turn_id TEXT,error TEXT,started INTEGER,finished INTEGER,created INTEGER,UNIQUE(workspace,send_id));
    CREATE INDEX IF NOT EXISTS turn_queue ON turns(status,created);
    CREATE TABLE IF NOT EXISTS messages (id TEXT PRIMARY KEY,workspace TEXT,thread_id TEXT,turn_id TEXT,role TEXT,content TEXT,created INTEGER);
    CREATE INDEX IF NOT EXISTS messages_thread ON messages(thread_id,workspace);
    CREATE TABLE IF NOT EXISTS events (seq INTEGER PRIMARY KEY AUTOINCREMENT,workspace TEXT,thread_id TEXT,turn_id TEXT,kind TEXT,payload TEXT,created INTEGER);
    CREATE INDEX IF NOT EXISTS event_workspace ON events(workspace,seq);
    CREATE TABLE IF NOT EXISTS approvals (id TEXT PRIMARY KEY,workspace TEXT,turn_id TEXT,tool TEXT,args TEXT,status TEXT,created INTEGER,resolved INTEGER,UNIQUE(turn_id,id));
    CREATE TABLE IF NOT EXISTS effects (id TEXT PRIMARY KEY,workspace TEXT,tool TEXT,result TEXT,created INTEGER);
    CREATE TABLE IF NOT EXISTS memories (id TEXT PRIMARY KEY,workspace TEXT,scope TEXT,bot_id TEXT,title TEXT,content TEXT,updated INTEGER,version INTEGER DEFAULT 1);
    CREATE TABLE IF NOT EXISTS artifacts (id TEXT PRIMARY KEY,workspace TEXT,bot_id TEXT,turn_id TEXT,title TEXT,content TEXT,mime TEXT,created INTEGER);
    CREATE TABLE IF NOT EXISTS artifact_files (artifact_id TEXT PRIMARY KEY REFERENCES artifacts(id) ON DELETE CASCADE,relative_path TEXT NOT NULL UNIQUE);
    CREATE TABLE IF NOT EXISTS artifact_annotations (id TEXT PRIMARY KEY,artifact_id TEXT NOT NULL REFERENCES artifacts(id) ON DELETE CASCADE,device_id TEXT NOT NULL,version TEXT NOT NULL,anchor TEXT NOT NULL,body TEXT NOT NULL,created INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS artifact_annotations_artifact ON artifact_annotations(artifact_id,created);
    CREATE TABLE IF NOT EXISTS inbox (id TEXT PRIMARY KEY,workspace TEXT,bot_id TEXT,turn_id TEXT,title TEXT,content TEXT,read INTEGER DEFAULT 0,created INTEGER);
    CREATE TABLE IF NOT EXISTS routines (id TEXT PRIMARY KEY,workspace TEXT,bot_id TEXT,title TEXT,prompt TEXT,interval_minutes INTEGER,next_run INTEGER,enabled INTEGER DEFAULT 1,created INTEGER);
    CREATE TABLE IF NOT EXISTS settings (workspace TEXT,key TEXT,value TEXT,PRIMARY KEY(workspace,key));
    CREATE TABLE IF NOT EXISTS native_threads (thread_id TEXT,engine TEXT,native_id TEXT,PRIMARY KEY(thread_id,engine));
    CREATE TABLE IF NOT EXISTS bot_folders (id TEXT PRIMARY KEY,workspace TEXT,bot_id TEXT,name TEXT);
    CREATE TABLE IF NOT EXISTS avatars (bot_id TEXT PRIMARY KEY,workspace TEXT,mime TEXT,bytes BLOB);
    CREATE TABLE IF NOT EXISTS publications (id TEXT PRIMARY KEY,workspace TEXT,artifact_id TEXT UNIQUE,created INTEGER);
    CREATE TABLE IF NOT EXISTS turn_models (turn_id TEXT PRIMARY KEY,selection TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS task_reports (turn_id TEXT PRIMARY KEY,delivered INTEGER DEFAULT 0);
    CREATE TABLE IF NOT EXISTS turn_plans (turn_id TEXT PRIMARY KEY REFERENCES turns(id) ON DELETE CASCADE,steps TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS memory_capture (thread_id TEXT PRIMARY KEY REFERENCES threads(id) ON DELETE CASCADE,through_turn INTEGER NOT NULL DEFAULT 0,retry_at INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS memory_origins (memory_id TEXT PRIMARY KEY REFERENCES memories(id) ON DELETE CASCADE,thread_id TEXT NOT NULL,turn_id TEXT NOT NULL,message_id TEXT NOT NULL,kind TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS mem0_index (generation TEXT NOT NULL,memory_id TEXT NOT NULL,bot_id TEXT NOT NULL,remote_id TEXT,version INTEGER NOT NULL,PRIMARY KEY(generation,memory_id),UNIQUE(generation,remote_id));
    CREATE TABLE IF NOT EXISTS mem0_staging (generation TEXT NOT NULL,run_id TEXT NOT NULL,PRIMARY KEY(generation,run_id));
  `);
  db.exec("UPDATE bots SET engine='unconfigured' WHERE engine='demo'");
  const keyFile = path.join(directory, 'secret.key');
  if (!fs.existsSync(keyFile)) fs.writeFileSync(keyFile, randomBytes(32), { mode: 0o600 });
  const key = fs.readFileSync(keyFile);
  const all = (sql: string, ...params: any[]): any[] => db.prepare(sql).all(...params);
  const get = (sql: string, ...params: any[]): any => db.prepare(sql).get(...params);
  const run = (sql: string, ...params: any[]): any => db.prepare(sql).run(...params);
  const approvalColumns = new Set(all('PRAGMA table_info(approvals)').map(({ name }) => name));
  if (!approvalColumns.has('options')) db.exec('ALTER TABLE approvals ADD COLUMN options TEXT');
  if (!approvalColumns.has('decision')) db.exec('ALTER TABLE approvals ADD COLUMN decision TEXT');
  function transaction(fn) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const value = fn();
      db.exec('COMMIT');
      return value;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }
  for (const [table, columns] of [['messages', ['content']], ['memories', ['title', 'content']]]) {
    const index = table + '_recall';
    if (get("SELECT name FROM sqlite_master WHERE type='table' AND name=?", index)) continue;
    const fields = columns.join(',');
    const old = columns.map((column) => 'old.' + column).join(',');
    const updated = columns.map((column) => 'new.' + column).join(',');
    transaction(() => db.exec(`
      CREATE VIRTUAL TABLE ${index} USING fts5(${fields},content='${table}',content_rowid='rowid',tokenize='trigram');
      INSERT INTO ${index}(${index}) VALUES('rebuild');
      CREATE TRIGGER ${index}_insert AFTER INSERT ON ${table} BEGIN
        INSERT INTO ${index}(rowid,${fields}) VALUES(new.rowid,${updated});
      END;
      CREATE TRIGGER ${index}_delete AFTER DELETE ON ${table} BEGIN
        INSERT INTO ${index}(${index},rowid,${fields}) VALUES('delete',old.rowid,${old});
      END;
      CREATE TRIGGER ${index}_update AFTER UPDATE ON ${table} BEGIN
        INSERT INTO ${index}(${index},rowid,${fields}) VALUES('delete',old.rowid,${old});
        INSERT INTO ${index}(rowid,${fields}) VALUES(new.rowid,${updated});
      END;
    `));
  }
  function setting(workspace, name, fallback = null) {
    return parse(
      get('SELECT value FROM settings WHERE workspace=? AND key=?', workspace, name)?.value,
      fallback,
    );
  }
  function setSetting(workspace, name, value) {
    run(
      'INSERT INTO settings VALUES(?,?,?) ON CONFLICT(workspace,key) DO UPDATE SET value=excluded.value',
      workspace,
      name,
      json(value),
    );
  }
  function encrypt(secret) {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    return Buffer.concat([
      iv,
      cipher.update(secret, 'utf8'),
      cipher.final(),
      cipher.getAuthTag(),
    ]).toString('base64');
  }
  function decrypt(secret) {
    if (!secret) return '';
    const b = Buffer.from(secret, 'base64');
    const cipher = createDecipheriv('aes-256-gcm', key, b.subarray(0, 12));
    cipher.setAuthTag(b.subarray(-16));
    return Buffer.concat([cipher.update(b.subarray(12, -16)), cipher.final()]).toString('utf8');
  }
  function createThread(workspace, botId, title = '新的对话') {
    const thread = {
      id: id(),
      workspace,
      bot_id: botId,
      title,
      native_id: null,
      created: now(),
      updated: now(),
    };
    run('INSERT INTO threads VALUES(?,?,?,?,?,?,?)', ...Object.values(thread));
    return thread;
  }
  function createBot(workspace, fields) {
    const bot = {
      id: id(),
      workspace,
      name: fields.name,
      role: fields.role || '我的助手',
      color: fields.color || 'green',
      avatar: fields.avatar || 'orbit',
      instructions:
        fields.instructions || '帮助用户完成任务。使用中文回答，清楚说明事实、结果和限制。',
      engine: fields.engine || 'unconfigured',
      permissions: json(fields.permissions || {}),
      created: now(),
    };
    run('INSERT INTO bots VALUES(?,?,?,?,?,?,?,?,?,?)', ...Object.values(bot));
    createThread(workspace, bot.id, `与 ${bot.name} 的对话`);
    return bot;
  }
  function createWorkspace(workspace = id(), name = '我的工作区') {
    if (get('SELECT id FROM workspaces WHERE id=?', workspace)) return workspace;
    transaction(() => {
      run('INSERT INTO workspaces VALUES(?,?,?)', workspace, name, now());
      createBot(workspace, {
        name: 'Mini',
        role: '个人助理 · 团队协调',
        color: 'gray',
        avatar: 'pi',
        instructions:
          '你是 PiCore 的主助理 Mini。理解用户目标，善用记忆和工具，可把研究和写作分派给团队成员。仅把持久偏好写入用户画像；事实进长期记忆；团队资料进共享记忆。不要编造工具结果。',
      });
      createBot(workspace, {
        name: 'Scout',
        role: '研究与信息整理',
        color: 'red',
        avatar: 'compass',
        instructions:
          '你是 Scout，负责研究和信息整理。区分事实与推测；没有搜索工具时明确说明不能实时上网。',
      });
      createBot(workspace, {
        name: 'Quill',
        role: '写作与内容创作',
        color: 'blue',
        avatar: 'feather',
        instructions:
          '你是 Quill，负责写作、润色和文档创作。使用 artifact_create 保存用户需要的成果。',
      });
    });
    return workspace;
  }
  createWorkspace('local');
  if (!setting('local', 'daylightSeedV2', false)) {
    transaction(() => {
      for (const [avatar, oldColor, color] of [
        ['pi', 'green', 'gray'],
        ['compass', 'blue', 'red'],
        ['feather', 'purple', 'blue'],
      ]) {
        run(
          "UPDATE bots SET color=? WHERE avatar=? AND color=? AND NOT EXISTS(SELECT 1 FROM settings WHERE settings.workspace=bots.workspace AND key='profile:'||bots.id)",
          color,
          avatar,
          oldColor,
        );
      }
      setSetting('local', 'daylightSeedV2', true);
    });
  }
  return {
    db,
    all,
    get,
    run,
    transaction,
    setting,
    setSetting,
    encrypt,
    decrypt,
    createThread,
    createBot,
    createWorkspace,
    directory,
  };
}
