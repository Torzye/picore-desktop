import { createExternalCliManager } from './drivers/external.ts';
import { modelRoutes } from './model-options.ts';
import { assertGuestQuota, assertGuestWorkspaceCreateQuota, getDemoBudgetStatus } from './demo-guard.ts';
import {
  getRedactionConfig,
  getRedactionStats,
  serializeRedactionForClient,
  updateRedactionConfig,
} from './redaction.ts';
import {
  getWorkspaceCustomizations,
  installPlugin,
  installSkill,
  isPrivateMcpHost,
  toggleOrDeletePlugin,
  toggleOrDeleteSkill,
} from './customizations.ts';
import { sandboxEnabled } from './coding-sandbox.ts';
import { listedArtifact, localArtifactPath } from './artifact-files.ts';
import { artifactReviewRoutes } from './artifact-review.ts';
import { createCliManager } from './cli-manager.ts';
import { createWakeController } from './routine-wake.ts';
import { workspaceFeatures } from './workspace-ui.ts';
import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { randomBytes, randomInt } from 'node:crypto';
import { mascotBodies, mascotExpressions } from '../shared/mascots.ts';
import { groupRecipients, mentionMembers } from '../shared/group-mentions.ts';
import QRCode from 'qrcode';
import { openStore, id, now, hash, json, parse } from './store.ts';
import { Runtime } from './runtime.ts';
import { modelConfig } from './pi-driver.ts';
import { defaultPolicy, toolDefinitions } from './tools.ts';
import { cliPermissionOptions } from '../shared/cli-permissions.ts';
import { piPermissionMode, piPermissionModes } from '../shared/pi-permissions.ts';
import { memoryCaptureEnabled } from './memory-capture.ts';
import { integrations, isExternalTool, isHostedMcpTool } from '../shared/integrations.ts';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const botNames = [
  '小满',
  '阿岚',
  '星野',
  '松果',
  '白露',
  '小麦',
  '青禾',
  '北辰',
  '云杉',
  '南风',
  '青柠',
  '春分',
  '海盐',
  '知夏',
  '阿栗',
  '月芽',
  '小池',
  '竹影',
  '晴川',
  '山雀',
];
const mascotColors = ['green', 'blue', 'red', 'orange', 'purple', 'cyan', 'pink', 'teal'];
const pick = (items) => items[randomInt(items.length)];
export function createApp({
  directory = path.join(root, '.picore'),
  port = 4318,
  publicDemo = false,
  previewHost = false,
  publicOrigin = process.env.PICORE_PUBLIC_ORIGIN,
  externalCliInstaller,
  distDir = path.join(root, 'dist'),
} = {}) {
  const store = openStore(directory),
    runtime = new Runtime(store),
    app = express();
  const wake = createWakeController(store, () => runtime.change('local'));
  const wakeTimer = setInterval(() => wake.sync(), 2500);
  wakeTimer.unref();
  app.disable('x-powered-by');
  const smallBody = express.json({ limit: '300kb' });
  const imageBody = express.json({ limit: '14mb' });
  app.use((req, res, next) =>
    (/^\/api\/bots\/[^/]+\/avatar$/.test(req.path) && req.method === 'PUT' ? imageBody : smallBody)(
      req,
      res,
      next,
    ),
  );
  const attempts = new Map();
  const rate = (req, key, limit = 60) => {
    const bucket = `${req.socket.remoteAddress}:${key}`;
    const old = attempts.get(bucket);
    const entry = old && old.until > now() ? old : { count: 0, until: now() + 60000 };
    entry.count++;
    attempts.set(bucket, entry);
    if (entry.count > limit) throw Error('请求太频繁，请稍后重试');
  };
  const mcpConfig = store.setting('local', 'mcp');
  if (mcpConfig?.url)
    runtime.mcp
      .connect('local', mcpConfig.url)
      .then(() => runtime.change('local'))
      .catch(() => {});
  const cleanup = setInterval(() => {
    for (const [key, v] of attempts) if (v.until < now()) attempts.delete(key);
    store.run('DELETE FROM pairings WHERE expires<?', now());
  }, 60000);
  cleanup.unref();
  const local = (req) =>
    !publicDemo &&
    ['localhost', '127.0.0.1', '[::1]'].includes(req.hostname) &&
    ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress);
  const pairingOrigin = (() => {
    if (!publicOrigin) return null;
    try {
      const url = new URL(publicOrigin);
      if (['https:', 'http:'].includes(url.protocol) && !url.username && !url.password
        && url.pathname === '/' && !url.search && !url.hash) return url;
    } catch {
      return null;
    }
    return null;
  })();
  app.use('/api', (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    res.set('X-Content-Type-Options', 'nosniff');
    if (req.headers.origin) {
      let origin;
      try {
        origin = new URL(req.headers.origin);
      } catch {
        return res.status(403).json({ error: '来源无效' });
      }
      const host = req.headers.host?.split(':')[0];
      if (origin.hostname !== host) return res.status(403).json({ error: '来源不匹配' });
    }
    if (req.headers['sec-fetch-site'] === 'cross-site')
      return res.status(403).json({ error: '不接受跨站请求' });
    next();
  });
  app.get('/api/host/launcher', (req, res) => {
    if (!local(req) || req.get('X-PiCore-Launcher') !== '1') return res.sendStatus(404);
    res.json({
      installation: hash(path.resolve(directory).toLowerCase()),
      pid: process.pid,
      startedAt: Math.floor(Date.now() - process.uptime() * 1000),
      previewHost,
      busy: runtime.active.size > 0 || !!store.get(
        "SELECT 1 FROM turns WHERE status IN ('queued','running','waiting_approval') LIMIT 1",
      ),
    });
  });
  const tokenFrom = (req) => {
    const cookie = req.headers.cookie
      ?.split(';')
      .map((x) => x.trim())
      .find((x) => x.startsWith('picore_session='));
    return cookie?.slice(15);
  };
  const issue = (res, workspace, name, role) => {
    const token = randomBytes(32).toString('hex'),
      deviceId = id();
    store.run(
      'INSERT INTO devices VALUES(?,?,?,?,?,?,?,0)',
      deviceId,
      workspace,
      hash(token),
      name,
      role,
      now(),
      now(),
    );
    res.cookie('picore_session', token, {
      httpOnly: true,
      sameSite: 'strict',
      secure: process.env.PICORE_SECURE_COOKIE === '1',
      maxAge: 30 * 86400000,
      path: '/',
    });
    return store.get('SELECT id,workspace,name,role FROM devices WHERE id=?', deviceId);
  };
  app.post('/api/session', (req, res) => {
    rate(req, 'session', 20);
    const token = tokenFrom(req);
    let device =
      token && store.get('SELECT * FROM devices WHERE token_hash=? AND revoked=0', hash(token));
    if (!device) {
      const isLocal = local(req);
      if (!isLocal) assertGuestWorkspaceCreateQuota(req);
      device = issue(
        res,
        isLocal ? 'local' : store.createWorkspace(undefined, '访客工作区'),
        isLocal ? '此电脑' : '浏览器访客',
        isLocal ? 'owner' : 'guest',
      );
    }
    res.json({ id: device.id, workspace: device.workspace, name: device.name, role: device.role });
  });
  app.post('/api/pair/claim', (req, res) => {
    rate(req, 'pair', 6);
    const token = String(req.body.token || '');
    const previous = tokenFrom(req);
    const device = store.transaction(() => {
      const pair = store.get(
        'SELECT * FROM pairings WHERE token_hash=? AND used=0 AND expires>?',
        hash(token), now(),
      );
      if (!pair) return null;
      const current = previous && store.get(
        'SELECT * FROM devices WHERE token_hash=? AND revoked=0', hash(previous),
      );
      if (current?.role === 'owner' || current?.workspace === pair.workspace)
        throw Error('请在另一台设备上打开配对链接。');
      store.run('UPDATE pairings SET used=1 WHERE token_hash=?', hash(token));
      if (current) store.run('UPDATE devices SET revoked=1 WHERE id=?', current.id);
      return issue(res, pair.workspace, String(req.body.name || '我的手机').slice(0, 60), 'paired');
    });
    if (!device)
      return res.status(400).json({ error: '配对链接已失效或已使用，请在发起设备上重新生成。' });
    runtime.change(device.workspace);
    res.json(device);
  });
  app.use('/api', (req, res, next) => {
    const token = tokenFrom(req);
    const device =
      token && store.get('SELECT * FROM devices WHERE token_hash=? AND revoked=0', hash(token));
    if (!device) return res.status(401).json({ error: '连接已失效，请重新打开或配对。' });
    store.run('UPDATE devices SET last_seen=? WHERE id=?', now(), device.id);
    req.device = device;
    req.workspace = device.workspace;
    next();
  });
  const owner = (req) => {
    if (req.device.role !== 'owner' || !local(req))
      throw Error('此操作只能在宿主电脑的本地页面中完成');
  };
  const canManagePairing = (req) =>
    (req.device.role === 'owner' && local(req)) ||
    (req.device.role === 'guest' && req.workspace !== 'local');
  const pairingAccess = (req) => {
    if (!canManagePairing(req)) throw Error('请在最初连接此工作区的设备上管理配对。');
  };
  const groupDetails = (workspace, groupId) => store.setting(workspace, 'group:' + groupId, {});
  const owned = (table, req, recordId) => {
    const row = store.get(
      `SELECT * FROM ${table} WHERE id=? AND workspace=?`,
      recordId,
      req.workspace,
    );
    if (!row) throw Error('内容不存在或没有访问权限');
    const groupId =
      table === 'chat_groups'
        ? row.id
        : table === 'threads'
          ? store.get('SELECT group_id FROM chat_group_members WHERE thread_id=?', row.id)?.group_id
          : null;
    if (groupId && groupDetails(req.workspace, groupId).deleted) throw Error('群聊已删除');
    return row;
  };
  const text = (value, max = 20000) => {
    if (typeof value !== 'string' || !value.trim() || value.length > max)
      throw Error(`请输入 1–${max} 个字符`);
    return value.trim();
  };
  const cli = createCliManager(store);
  const externalCli = createExternalCliManager(store, { install: externalCliInstaller });
  modelRoutes(app, { store, runtime, owned, text, owner, cli, externalCli, rate });
  workspaceFeatures(app, { store, runtime, owned, text, owner, rate });
  app.get('/api/routines/wake', (req, res) =>
    res.json(
      req.workspace === 'local'
        ? wake.status()
        : { supported: false, enabled: false, active: false },
    ),
  );
  app.patch('/api/routines/wake', (req, res) => {
    owner(req);
    if (!wake.status().supported) throw Error('当前宿主不支持保持唤醒');
    wake.set(req.body.enabled === true);
    runtime.change(req.workspace);
    res.json(wake.status());
  });
  app.get('/api/state', (req, res) => {
    const w = req.workspace;
    const config = modelConfig(store, w);
    const { apiKey, ...model } = config;
    res.json({
      workspace: store.get('SELECT * FROM workspaces WHERE id=?', w),
      device: { id: req.device.id, name: req.device.name, role: req.device.role },
      mem0: w === 'local' ? runtime.mem0.status() : undefined,
      bots: store.all('SELECT * FROM bots WHERE workspace=? ORDER BY created', w).map((b) => ({
        ...b,
        permissions: {
          ...defaultPolicy,
          ...Object.fromEntries(runtime.mcp.list(w).map((t) => [t.name, 'ask'])),
          ...Object.fromEntries(Object.entries(parse(b.permissions, {}))
            .filter(([name]) => !['dsh_read', 'dsh_write'].includes(name))),
        },
        cliPermissions: w === 'local' ? store.setting(w, 'cliPermission:' + b.id, {}) : {},
        piPermission: piPermissionMode(store, w, b.id),
        memoryCapture: memoryCaptureEnabled(store, w, b.id),
      })),
      threads: store.all(
        `SELECT t.*, EXISTS (
           SELECT 1 FROM messages m WHERE m.thread_id=t.id AND m.workspace=t.workspace
         ) AS has_messages FROM threads t
         WHERE t.workspace=? AND t.id NOT IN (SELECT thread_id FROM chat_group_members)
         ORDER BY t.updated DESC`,
        w,
      ),
      groups: store
        .all('SELECT * FROM chat_groups WHERE workspace=? ORDER BY created DESC', w)
        .map((group) => ({ ...group, ...groupDetails(w, group.id) }))
        .filter((group) => !group.deleted)
        .map((group) => ({ ...group, members: groupMembers(w, group.id) })),
      turns: store.all('SELECT * FROM turns WHERE workspace=? ORDER BY created DESC LIMIT 120', w),
      memories: store.all(`SELECT m.*, o.thread_id AS source_thread_id,o.message_id AS source_message_id
        FROM memories m LEFT JOIN memory_origins o ON o.memory_id=m.id WHERE m.workspace=? ORDER BY m.updated DESC`, w),
      artifacts: store
        .all(
          `SELECT a.*, f.relative_path, t.thread_id FROM artifacts a
           LEFT JOIN artifact_files f ON f.artifact_id=a.id
           LEFT JOIN turns t ON t.id=a.turn_id AND t.workspace=a.workspace
           WHERE a.workspace=? AND ${listedArtifact} ORDER BY a.created DESC`,
          w,
        )
        .map(({ relative_path, ...file }) => relative_path
          ? { ...file, local_file: true, available: !!localArtifactPath(store, relative_path) }
          : file),
      inbox: store.all('SELECT * FROM inbox WHERE workspace=? ORDER BY created DESC LIMIT 100', w),
      routines: store.all('SELECT * FROM routines WHERE workspace=? ORDER BY created DESC', w),
      customizations: getWorkspaceCustomizations(store, w),
      approvals: store
        .all(`SELECT a.*, t.engine FROM approvals a JOIN turns t ON t.id=a.turn_id AND t.workspace=a.workspace
              WHERE a.workspace=? AND a.status='pending' ORDER BY a.created`, w)
        .map(({ engine, ...a }) => ({ ...a, args: parse(a.args), options: parse(a.options, ['accept', 'decline']),
          hostOnly: isHostedMcpTool(a.tool) || (engine === 'pi' && (isExternalTool(a.tool) || (a.tool === 'bash' && !sandboxEnabled()))),
          sandboxed: a.tool === 'bash' && sandboxEnabled(),
        })),
      devices: store.all(
        'SELECT id,name,role,created,last_seen,revoked FROM devices WHERE workspace=? AND revoked=0 ORDER BY created',
        w,
      ),
      pairing: {
        canManage: canManagePairing(req),
        mode: pairingOrigin?.protocol === 'https:' ? 'https' : local(req) ? 'lan' : 'unavailable',
      },
      model: { ...model, configured: !!apiKey },
      codex: {
        ...store.setting(w, 'codex', {}),
        home: w === 'local' ? path.join(directory, 'codex-home') : undefined,
      },
      mcp: runtime.mcp.list(w),
      localControl: req.device.role === 'owner' && local(req) ? runtime.localControl.state() : null,
      integrations: req.device.role === 'owner' && local(req) ? runtime.integrations.state(w) : null,
      latestSeq: Number(
        store.get('SELECT MAX(seq) AS seq FROM events WHERE workspace=?', w)?.seq || 0,
      ),
      policy: defaultPolicy,
      publicDemo,
      demo: getDemoBudgetStatus(store, w),
    });
  });
  app.get('/api/threads/:id', (req, res) => {
    const thread = owned('threads', req, req.params.id);
    res.json({
      thread,
      turns: store.all(
        'SELECT * FROM turns WHERE thread_id=? AND workspace=? ORDER BY created',
        thread.id,
        req.workspace,
      ),
      messages: store.all(
        'SELECT * FROM messages WHERE thread_id=? AND workspace=? ORDER BY created',
        thread.id,
        req.workspace,
      ),
      events: store
        .all(
          'SELECT * FROM events WHERE thread_id=? AND workspace=? ORDER BY seq DESC LIMIT 3000',
          thread.id,
          req.workspace,
        )
        .reverse()
        .map((e) => ({ ...e, payload: parse(e.payload) })),
    });
  });
  app.post('/api/threads', (req, res) => {
    owned('bots', req, req.body.botId);
    const folder = req.body.folderId ? owned('bot_folders', req, req.body.folderId) : null;
    if (folder && folder.bot_id !== req.body.botId) throw Error('该文件夹属于另一 Bot');
    const thread = store.createThread(req.workspace, req.body.botId);
    if (folder) store.setSetting(req.workspace, 'thread:' + thread.id, { folderId: folder.id });
    runtime.change(req.workspace);
    res.json(thread);
  });
  const groupMembers = (workspace, groupId) =>
    store.all(
      `SELECT t.* FROM chat_group_members m JOIN threads t ON t.id=m.thread_id
      WHERE m.group_id=? AND t.workspace=? ORDER BY m.position`,
      groupId,
      workspace,
    );
  app.post('/api/groups', (req, res) => {
    rate(req, 'group-create', 20);
    const { botIds } = req.body || {};
    if (
      !Array.isArray(botIds) ||
      !botIds.length ||
      botIds.length > 20 ||
      botIds.some((botId) => typeof botId !== 'string') ||
      new Set(botIds).size !== botIds.length
    )
      throw Error('请选择 1 至 20 位不同的 Bot');
    const bots = botIds.map((botId) => owned('bots', req, botId));
    const title =
      bots
        .slice(0, 2)
        .map((bot) => bot.name)
        .join('、') +
      (bots.length > 2 ? `等 ${bots.length} 位 Bot` : bots.length === 1 ? '的群聊' : '');
    const group = { id: id(), workspace: req.workspace, title, created: now() };
    const members = store.transaction(() => {
      store.run('INSERT INTO chat_groups VALUES(?,?,?,?)', ...Object.values(group));
      return bots.map((bot, position) => {
        const thread = store.createThread(req.workspace, bot.id, title);
        store.run('INSERT INTO chat_group_members VALUES(?,?,?)', group.id, thread.id, position);
        return thread;
      });
    });
    runtime.change(req.workspace);
    res.status(201).json({ ...group, members });
  });
  app.get('/api/groups/:id', (req, res) => {
    const group = owned('chat_groups', req, req.params.id);
    const members = groupMembers(req.workspace, group.id);
    const inGroup = 'thread_id IN (SELECT thread_id FROM chat_group_members WHERE group_id=?)';
    res.json({
      group: { ...group, ...groupDetails(req.workspace, group.id), members },
      turns: store.all(
        `SELECT * FROM turns WHERE workspace=? AND ${inGroup} ORDER BY created,rowid`,
        req.workspace,
        group.id,
      ),
      messages: store.all(
        `SELECT * FROM messages WHERE workspace=? AND ${inGroup} ORDER BY created,rowid`,
        req.workspace,
        group.id,
      ),
      events: store
        .all(
          `SELECT * FROM events WHERE workspace=? AND ${inGroup} ORDER BY seq DESC LIMIT 3000`,
          req.workspace,
          group.id,
        )
        .reverse()
        .map((event) => ({ ...event, payload: parse(event.payload) })),
    });
  });
  app.patch('/api/groups/:id', (req, res) => {
    const group = owned('chat_groups', req, req.params.id);
    const { title, description } = req.body || {};
    const name = title === undefined ? group.title : text(title, 100);
    if (description !== undefined && (typeof description !== 'string' || description.length > 1000))
      throw Error('群聊描述最多 1000 个字符');
    store.transaction(() => {
      if (title !== undefined)
        store.run('UPDATE chat_groups SET title=? WHERE id=?', name, group.id);
      if (description !== undefined)
        store.setSetting(req.workspace, 'group:' + group.id, { description: description.trim() });
    });
    runtime.change(req.workspace);
    res.json({ ...group, title: name, ...groupDetails(req.workspace, group.id) });
  });
  app.delete('/api/groups/:id', (req, res) => {
    const group = owned('chat_groups', req, req.params.id);
    const pending = store.get(
      `SELECT 1 FROM turns JOIN chat_group_members ON chat_group_members.thread_id=turns.thread_id
      WHERE group_id=? AND turns.workspace=? AND turns.status IN ('queued','running','waiting_approval','paused','interrupted') LIMIT 1`,
      group.id,
      req.workspace,
    );
    if (pending) throw Error('请先完成或取消群聊中尚未结束的任务');
    store.setSetting(req.workspace, 'group:' + group.id, {
      ...groupDetails(req.workspace, group.id),
      deleted: true,
    });
    runtime.change(req.workspace);
    res.json({ ok: true });
  });
  app.post('/api/groups/:id/messages', (req, res) => {
    rate(req, 'message', 30);
    const group = owned('chat_groups', req, req.params.id);
    const input = text(req.body.text, 50000);
    const sendId = text(req.body.sendId, 160);
    const members = mentionMembers(
      groupMembers(req.workspace, group.id).map((thread) => ({
        id: thread.bot_id,
        threadId: thread.id,
        name: store.get('SELECT name FROM bots WHERE id=?', thread.bot_id).name,
      })),
    );
    const prefix = 'group:' + group.id + ':' + hash(sendId) + ':';
    const existing = store.all(
      'SELECT * FROM turns WHERE workspace=? AND send_id>=? AND send_id<? ORDER BY created,rowid',
      req.workspace,
      prefix,
      prefix.slice(0, -1) + ';',
    );
    if (existing.length) {
      if (existing.some((turn) => turn.input !== input)) throw Error('sendId 已用于另一条消息');
      return res.status(202).json({ turns: existing, skipped: [] });
    }
    const { recipients, hasMention } = groupRecipients(
      input.split('\n\n<attachment name=')[0],
      members,
    );
    const chief = store.setting(
      req.workspace,
      'chief',
      store.get(
        'SELECT id FROM bots WHERE workspace=? ORDER BY created,rowid LIMIT 1',
        req.workspace,
      )?.id,
    );
    const defaultMember = members.find((member) => member.id === (req.body.botId || chief));
    if (!recipients.length && (hasMention || (req.body.botId && !defaultMember)))
      throw Error('未找到要联系的群成员，请输入 @ 并从列表中选择。');
    const targets = recipients.length ? recipients : [defaultMember || members[0]];
    const turns = [],
      skipped = [];
    for (const member of targets) {
      try {
        turns.push(
          runtime.enqueue(req.workspace, member.threadId, {
            text: input,
            sendId: prefix + member.id,
            requireApiKey: true,
          }),
        );
      } catch (error) {
        const reason =
          error.message === '请先为此对话选择已连接的模型'
            ? '请在该 Bot 的私聊中设置已连接的默认模型。'
            : error.message;
        skipped.push(`${member.name}：${reason}`);
      }
    }
    if (!turns.length) throw Error(skipped.join('；'));
    res.status(202).json({ turns, skipped });
  });
  app.post('/api/threads/:id/messages', (req, res) => {
    rate(req, 'message', 30);
    assertGuestQuota(store, req.workspace, req);
    owned('threads', req, req.params.id);
    const payload = {
      text: text(req.body.text, 50000),
      sendId: text(req.body.sendId, 160),
      enableLocalControl: req.device.role === 'owner' && local(req),
    };
    const turn =
      req.body.mode === 'steer'
        ? runtime.steer(req.workspace, req.params.id, payload)
        : runtime.enqueue(req.workspace, req.params.id, payload);
    res.status(202).json(turn);
  });
  app.post('/api/threads/:id/compact', async (req, res) => {
    res.json(await runtime.compact(req.workspace, req.params.id));
  });
  app.post('/api/turns/:id/:action', (req, res) => {
    if (!['pause', 'resume', 'cancel'].includes(req.params.action)) throw Error('无效操作');
    runtime.control(req.workspace, req.params.id, req.params.action);
    res.json({ ok: true });
  });
  app.post('/api/approvals/:id', (req, res) => {
    const decision = req.body.decision ?? (typeof req.body.allow === 'boolean' ? (req.body.allow ? 'accept' : 'decline') : null);
    if (!['accept', 'acceptForTurn', 'acceptForSession', 'decline', 'cancel', 'answer'].includes(decision)) throw Error('审批决定无效');
    const approval = store.get(`SELECT a.tool,t.engine FROM approvals a JOIN turns t ON t.id=a.turn_id
      WHERE a.id=? AND a.workspace=? AND t.workspace=a.workspace`, req.params.id, req.workspace);
    if (decision === 'answer') {
      if (!approval || approval.tool !== 'ask_user') throw Error('当前审批不支持回答提交');
      const answer = String(req.body.answer || '').trim();
      if (!answer) throw Error('请先选择或输入回答内容');
      runtime.decide(req.workspace, req.params.id, decision, answer);
      return res.json({ ok: true });
    }
    if (['accept', 'acceptForTurn', 'acceptForSession'].includes(decision) && approval && (isHostedMcpTool(approval.tool) ||
        (approval.engine === 'pi' && (isExternalTool(approval.tool) || (approval.tool === 'bash' && !sandboxEnabled()))))) owner(req);
    runtime.decide(req.workspace, req.params.id, decision);
    res.json({ ok: true });
  });
  app.post('/api/bots', (req, res) => {
    if (store.get('SELECT count(*) AS n FROM bots WHERE workspace=?', req.workspace).n >= 20)
      throw Error('一个工作区最多 20 个 Bot');
    const random = req.body?.random === true;
    const names = random
      ? new Set(
          store
            .all('SELECT name FROM bots WHERE workspace=?', req.workspace)
            .map((bot) => bot.name),
        )
      : null;
    const fields = {
      ...req.body,
      name: random ? pick(botNames.filter((name) => !names.has(name))) : text(req.body?.name, 40),
      color: random ? pick(mascotColors) : req.body.color,
      instructions: text(req.body?.instructions || '帮助用户完成任务。', 12000),
      engine: 'unconfigured',
    };
    const bot = store.transaction(() => {
      const created = store.createBot(req.workspace, fields);
      if (random)
        store.setSetting(req.workspace, 'profile:' + created.id, {
          body: pick(Object.keys(mascotBodies)),
          expression: pick(Object.keys(mascotExpressions)),
          avatarSource: 'mascot',
        });
      return created;
    });
    runtime.change(req.workspace);
    res.json(bot);
  });
  app.patch('/api/bots/:id', (req, res) => {
    const bot = owned('bots', req, req.params.id);
    if (
      store.get(
        "SELECT id FROM turns WHERE bot_id=? AND status IN ('running','waiting_approval','queued')",
        bot.id,
      )
    )
      throw Error('请先完成或暂停该 Bot 的当前任务');
    const b = req.body;
    const permittedEngines = ['unconfigured', 'pi', 'codex'];
    if (req.workspace === 'local')
      permittedEngines.push(
        ...externalCli
          .list()
          .filter((p) => p.usable)
          .map((p) => p.id),
      );
    if (b.engine && !permittedEngines.includes(b.engine)) throw Error('引擎无效或未连接');
    if (b.engine && !['unconfigured', 'pi'].includes(b.engine) && req.workspace !== 'local')
      throw Error('访客工作区无法调用宿主引擎');
    if (b.permissions) {
      owner(req);
      for (const [name, value] of Object.entries(b.permissions))
        if (
          (!['dsh_read', 'dsh_write'].includes(name) &&
            ![...toolDefinitions, ...runtime.mcp.list(req.workspace)].some((t) => t.name === name)) ||
          !['allow', 'ask', 'deny'].includes(value)
        )
          throw Error('权限配置无效');
    }
    if (b.piPermission !== undefined) {
      if (typeof b.piPermission !== 'string' || !Object.hasOwn(piPermissionModes, b.piPermission))
        throw Error('直连 API 权限档位无效');
    }
    let permissions = b.permissions ? json(b.permissions) : bot.permissions;
    if (b.piTaskPlan !== undefined) {
      if (typeof b.piTaskPlan !== 'boolean') throw Error('直连 API 任务计划设置无效');
      permissions = json({ ...parse(permissions, {}), update_plan: b.piTaskPlan ? 'allow' : 'deny' });
    }
    if (b.memoryCapture !== undefined) {
      if (typeof b.memoryCapture !== 'boolean') throw Error('记忆提炼设置无效');
    }
    if (b.cliPermission !== undefined) {
      owner(req);
      const { engine, mode } = b.cliPermission || {};
      if (req.workspace !== 'local' || !Object.hasOwn(cliPermissionOptions, engine) ||
          !cliPermissionOptions[engine].includes(mode)) throw Error('引擎权限配置无效');
      const setting = 'cliPermission:' + bot.id;
      store.setSetting(req.workspace, setting, { ...store.setting(req.workspace, setting, {}), [engine]: mode });
    }
    store.run(
      'UPDATE bots SET name=?,role=?,instructions=?,engine=?,permissions=?,color=? WHERE id=?',
      b.name ? text(b.name, 40) : bot.name,
      b.role ? text(b.role, 80) : bot.role,
      b.instructions ? text(b.instructions, 12000) : bot.instructions,
      b.engine || bot.engine,
      permissions,
      b.color || bot.color,
      bot.id,
    );
    if (b.piPermission !== undefined)
      store.setSetting(req.workspace, 'piPermission:' + bot.id, b.piPermission);
    if (b.memoryCapture !== undefined)
      store.setSetting(req.workspace, 'memoryCapture:' + bot.id, b.memoryCapture);
    if (b.engine && b.engine !== bot.engine)
      store.setSetting(req.workspace, 'botModel:' + bot.id, null);
    runtime.change(req.workspace);
    res.json({ ok: true });
  });
  app.get('/api/bots/:id/redaction', (req, res) => {
    owned('bots', req, req.params.id);
    const config = getRedactionConfig(store, req.workspace, req.params.id);
    const stats = getRedactionStats(store, req.workspace, req.params.id);
    res.json(serializeRedactionForClient(config, stats));
  });
  app.patch('/api/bots/:id/redaction', (req, res) => {
    owned('bots', req, req.params.id);
    const result = updateRedactionConfig(store, req.workspace, req.params.id, req.body || {});
    runtime.change(req.workspace);
    res.json(result);
  });
  app.post('/api/customizations/plugins', (req, res) => {
    const plugin = installPlugin(store, req.workspace, req.body || {});
    runtime.change(req.workspace);
    res.status(201).json(plugin);
  });
  app.patch('/api/customizations/plugins/:id', (req, res) => {
    toggleOrDeletePlugin(store, req.workspace, req.params.id, 'toggle', req.body?.enabled);
    runtime.change(req.workspace);
    res.json({ ok: true });
  });
  app.delete('/api/customizations/plugins/:id', (req, res) => {
    toggleOrDeletePlugin(store, req.workspace, req.params.id, 'delete');
    runtime.change(req.workspace);
    res.json({ ok: true });
  });
  app.post('/api/customizations/skills', (req, res) => {
    const skill = installSkill(store, req.workspace, req.body || {});
    runtime.change(req.workspace);
    res.status(201).json(skill);
  });
  app.patch('/api/customizations/skills/:id', (req, res) => {
    toggleOrDeleteSkill(store, req.workspace, req.params.id, 'toggle', req.body?.enabled);
    runtime.change(req.workspace);
    res.json({ ok: true });
  });
  app.delete('/api/customizations/skills/:id', (req, res) => {
    toggleOrDeleteSkill(store, req.workspace, req.params.id, 'delete');
    runtime.change(req.workspace);
    res.json({ ok: true });
  });
  app.patch('/api/memory-settings', (req, res) => {
    owner(req);
    if (req.workspace !== 'local') throw Error('请在宿主工作区管理 Mem0');
    const { enabled, config } = req.body || {};
    if (config && typeof config === 'object') {
      runtime.mem0.updateConfig(config);
    }
    if (typeof enabled === 'boolean') {
      runtime.mem0.reload();
      if (enabled && !runtime.mem0.configured) throw Error('请先完善 Mem0 提炼与向量模型配置');
      store.setSetting(req.workspace, 'mem0Enabled', enabled);
    } else if (!config) {
      throw Error('Mem0 参数无效');
    }
    runtime.change(req.workspace);
    res.json(runtime.mem0.status());
  });

  app.post('/api/memories', (req, res) => {
    const b = req.body;
    if (!['profile', 'longterm', 'private', 'shared'].includes(b.scope))
      throw Error('记忆分区无效');
    if (b.scope === 'private') owned('bots', req, b.botId);
    store.run(
      'INSERT INTO memories VALUES(?,?,?,?,?,?,?,1)',
      id(),
      req.workspace,
      b.scope,
      b.scope === 'private' ? b.botId : null,
      text(b.title, 100),
      text(b.content, 30000),
      now(),
    );
    runtime.change(req.workspace);
    res.json({ ok: true });
  });
  app.patch('/api/memories/:id', (req, res) => {
    const m = owned('memories', req, req.params.id);
    if (req.body.version !== m.version)
      return res.status(409).json({ error: '这条记忆已经被更新，请刷新后再修改' });
    store.run(
      'UPDATE memories SET title=?,content=?,updated=?,version=version+1 WHERE id=?',
      text(req.body.title, 100),
      text(req.body.content, 30000),
      now(),
      m.id,
    );
    runtime.change(req.workspace);
    res.json({ ok: true });
  });
  app.delete('/api/memories/:id', (req, res) => {
    owned('memories', req, req.params.id);
    store.run('DELETE FROM memories WHERE id=?', req.params.id);
    runtime.change(req.workspace);
    res.json({ ok: true });
  });
  app.get('/api/sounds/task-completed', (req, res, next) => {
    if (req.workspace !== 'local') return res.sendStatus(404);
    const filename = path.join(store.directory, 'codex-notification.wav');
    if (!fs.existsSync(filename)) return res.sendStatus(404);
    res.type('audio/wav').sendFile(path.resolve(filename), { dotfiles: 'allow', maxAge: '1h', acceptRanges: false }, (error) => {
      if (error) next(error);
    });
  });
  artifactReviewRoutes(app, { store, owned });
  app.get('/api/artifacts/availability', (req, res) => {
    const files = store.all(
      `SELECT f.* FROM artifact_files f JOIN artifacts a ON a.id=f.artifact_id
       WHERE a.workspace=? AND ${listedArtifact}`,
      req.workspace,
    );
    res.set('Cache-Control', 'no-store').json(
      Object.fromEntries(files.map((f) => [f.artifact_id, !!localArtifactPath(store, f.relative_path)])),
    );
  });
  app.get('/api/artifacts/:id/download', (req, res, next) => {
    const a = owned('artifacts', req, req.params.id);
    const file = store.get('SELECT relative_path FROM artifact_files WHERE artifact_id=?', a.id);
    if (file) {
      const filename = localArtifactPath(store, file.relative_path);
      if (!filename) return res.status(410).json({ error: '链接/文件已失效' });
      res.set('X-Content-Type-Options', 'nosniff');
      return res.download(filename, a.title, { dotfiles: 'allow', cacheControl: false, lastModified: false, acceptRanges: false }, (error) => {
        if (!error) return;
        if (!res.headersSent && ['ENOENT', 'ENOTDIR'].includes(error.code)) {
          res.removeHeader('Content-Disposition');
          return res.status(410).json({ error: '链接/文件已失效' });
        }
        next(error);
      });
    }
    const extension = a.mime === 'text/html' ? '.html' : a.mime === 'text/markdown' ? '.md' : '';
    const title = a.title.toLowerCase().endsWith(extension) ? a.title : a.title + extension;
    res.set('Content-Type', 'text/plain; charset=utf-8');
    res.set(
      'Content-Disposition',
      `attachment; filename*=UTF-8''${encodeURIComponent(title)}`,
    );
    res.send(a.content);
  });
  app.patch('/api/inbox/:id', (req, res) => {
    owned('inbox', req, req.params.id);
    store.run('UPDATE inbox SET read=1 WHERE id=?', req.params.id);
    runtime.change(req.workspace);
    res.json({ ok: true });
  });
  const routineFields = (req, prior) => {
    const b = req.body,
      botId = b.botId ?? prior?.bot_id;
    owned('bots', req, botId);
    const interval = Number(b.intervalMinutes ?? prior?.interval_minutes);
    if (!Number.isInteger(interval) || interval < 0 || interval > 525600)
      throw Error('执行间隔无效');
    const next = Number(b.startsAt ?? prior?.next_run ?? now() + interval * 60000);
    if (!Number.isSafeInteger(next) || next <= 0) throw Error('开始时间无效');
    const enabled = Number(b.enabled ?? prior?.enabled ?? true);
    if (![0, 1].includes(enabled)) throw Error('状态无效');
    return [
      botId,
      text(b.title ?? prior?.title, 100),
      text(b.prompt ?? prior?.prompt, 10000),
      interval,
      next,
      enabled,
    ];
  };
  app.post('/api/routines', (req, res) => {
    store.run(
      'INSERT INTO routines VALUES(?,?,?,?,?,?,?,?,?)',
      id(),
      req.workspace,
      ...routineFields(req),
      now(),
    );
    runtime.change(req.workspace);
    res.json({ ok: true });
  });
  app.patch('/api/routines/:id', (req, res) => {
    const prior = owned('routines', req, req.params.id);
    store.run(
      'UPDATE routines SET bot_id=?,title=?,prompt=?,interval_minutes=?,next_run=?,enabled=? WHERE id=?',
      ...routineFields(req, prior),
      prior.id,
    );
    runtime.change(req.workspace);
    res.json({ ok: true });
  });
  app.get('/api/routines/:id/runs', (req, res) => {
    const routine = owned('routines', req, req.params.id);
    res.json(
      store.all(
        'SELECT * FROM turns WHERE workspace=? AND (send_id LIKE ? OR send_id LIKE ?) ORDER BY created DESC LIMIT 50',
        req.workspace,
        'routine:' + routine.id + ':%',
        'manual:' + routine.id + ':%',
      ),
    );
  });
  app.post('/api/routines/:id/run', (req, res) => {
    const routine = owned('routines', req, req.params.id);
    if (runtime.held(req.workspace, routine.bot_id)) throw Error('Bot 已暂停');
    const thread = store.createThread(req.workspace, routine.bot_id, '自动化 · ' + routine.title);
    res.json(
      runtime.enqueue(req.workspace, thread.id, {
        text: routine.prompt,
        sendId: 'manual:' + routine.id + ':' + id(),
      }),
    );
  });
  app.delete('/api/routines/:id', (req, res) => {
    owned('routines', req, req.params.id);
    store.run('DELETE FROM routines WHERE id=?', req.params.id);
    runtime.change(req.workspace);
    res.json({ ok: true });
  });
  app.post('/api/settings/model', (req, res) => {
    owner(req);
    const b = req.body;
    if (!['openai-completions', 'openai-responses', 'anthropic-messages'].includes(b.api))
      throw Error('模型协议无效');
    const url = new URL(b.baseUrl);
    if (!['https:', 'http:'].includes(url.protocol)) throw Error('API 地址无效');
    const cw = Number(b.contextWindow || 128000),
      mt = Number(b.maxTokens || 8192);
    if (
      !Number.isInteger(cw) ||
      cw < 8192 ||
      cw > 2000000 ||
      !Number.isInteger(mt) ||
      mt < 256 ||
      mt > cw / 2
    )
      throw Error('上下文窗口或输出上限无效');
    const old = store.setting(req.workspace, 'model', {});
    store.setSetting(req.workspace, 'model', {
      api: b.api,
      baseUrl: b.baseUrl,
      model: text(b.model, 120),
      contextWindow: cw,
      maxTokens: mt,
      reasoning: !!b.reasoning,
      key: b.apiKey ? store.encrypt(text(b.apiKey, 4000)) : old.key,
    });
    runtime.change(req.workspace);
    res.json({ ok: true });
  });
  app.post('/api/settings/codex', (req, res) => {
    owner(req);
    store.setSetting(req.workspace, 'codex', {
      ...store.setting(req.workspace, 'codex', {}),
      enabled: !!req.body.enabled,
      model: String(req.body.model || '').slice(0, 100),
    });
    runtime.change(req.workspace);
    res.json({ ok: true });
  });
  app.post('/api/local-control/:kind/stop', async (req, res) => {
    owner(req);
    rate(req, 'local-control', 30);
    const { kind } = req.params;
    if (!['browser', 'desktop'].includes(kind)) throw Error('本机工具无效');
    await runtime.localControl.stop(kind);
    runtime.change(req.workspace);
    res.json({ ok: true });
  });
  app.post('/api/settings/mcp', async (req, res) => {
    const url = text(req.body.url, 2000).trim();
    if (req.workspace !== 'local') {
      if (!/^https:\/\//i.test(url)) {
        throw Error('公网体验版仅支持接入 https:// 开头的远程 Streamable HTTP MCP 服务；本地 http:// 或 stdio MCP 请使用桌面版。');
      }
      if (isPrivateMcpHost(url)) {
        throw Error('公网体验版禁止接入本机或内网地址的 MCP 服务（SSRF 安全防护）。');
      }
      const existing = runtime.mcp.list(req.workspace) || [];
      const endpoints = new Set(existing.map((t: any) => t.endpoint));
      if (!endpoints.has(url) && endpoints.size >= 5) {
        throw Error('公网体验版每个访客工作区最多接入 5 个远程 MCP 服务。');
      }
    } else {
      owner(req);
    }
    const tools = await runtime.mcp.connect(req.workspace, url);
    store.setSetting(req.workspace, 'mcp', { url });
    runtime.change(req.workspace);
    res.json({ tools });
  });
  app.post('/api/settings/integrations/key', async (req, res) => {
    owner(req);
    rate(req, 'integrations-key', 12);
    const key = text(req.body.apiKey, 4000).trim();
    if (!key) throw Error('请输入 Composio 项目 API Key');
    await runtime.integrations.configure(req.workspace, key);
    runtime.change(req.workspace);
    res.json({ ok: true });
  });
  app.post('/api/settings/integrations/:app/:action', async (req, res) => {
    owner(req);
    rate(req, 'integrations-action', 50);
    const { app, action } = req.params;
    if (!Object.hasOwn(integrations, app)) throw Error('找不到应用');
    const registry = runtime.integrations;
    let result = { ok: true };
    if (action === 'connect') result = await registry.connect(req.workspace, app,
      req.body.authConfigId ? text(req.body.authConfigId, 120) : undefined);
    else if (action === 'refresh') await registry.refresh(req.workspace, app);
    else if (action === 'disconnect') await registry.disconnect(req.workspace, app);
    else if (action === 'bots') {
      const bots = req.body.botIds;
      if (!Array.isArray(bots) || bots.length > 20 || bots.some((value) => typeof value !== 'string'))
        throw Error('Bot 授权列表无效');
      for (const botId of bots) owned('bots', req, botId);
      registry.setBots(req.workspace, app, [...new Set(bots)]);
    } else throw Error('应用操作无效');
    runtime.change(req.workspace);
    res.json(result);
  });
  app.post('/api/pair', async (req, res) => {
    pairingAccess(req);
    if (!local(req) && pairingOrigin?.protocol !== 'https:')
      throw Error('服务器尚未配置移动端配对所需的 HTTPS 地址。');
    rate(req, 'create-pair', 10);
    const token = randomBytes(24).toString('hex');
    const interfaces = Object.values(os.networkInterfaces())
      .flat()
      .filter((n) => n && !n.internal && n.family === 'IPv4');
    const host = interfaces[0]?.address || '127.0.0.1';
    const origin = pairingOrigin?.origin || `http://${host}:${port}`;
    const url = `${origin}/#pair=${token}`;
    const qr = await QRCode.toDataURL(url, { width: 240, margin: 2, errorCorrectionLevel: 'M' });
    const serverTime = now();
    const expires = serverTime + 300000;
    store.run('INSERT INTO pairings VALUES(?,?,?,0)', hash(token), req.workspace, expires);
    res.json({ url, qr, expires, serverTime });
  });
  app.delete('/api/devices/:id', (req, res) => {
    pairingAccess(req);
    const device = owned('devices', req, req.params.id);
    if (device.role !== 'paired') throw Error('只可撤销通过扫码加入的设备。');
    store.run('UPDATE devices SET revoked=1 WHERE id=?', device.id);
    runtime.change(req.workspace);
    res.json({ ok: true });
  });
  app.get('/api/events', (req, res) => {
    const workspace = req.workspace;
    let cursor = Number(req.query.after || req.headers['last-event-id'] || 0);
    if (!Number.isSafeInteger(cursor) || cursor < 0) cursor = 0;
    res.set({
      'Content-Type': 'text/event-stream',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    res.flushHeaders();
    res.write(': connected\n\n');
    const write = (e) => {
      if (e.workspace !== workspace || e.seq <= cursor) return;
      if (store.get('SELECT revoked FROM devices WHERE id=?', req.device.id)?.revoked) {
        res.end();
        return;
      }
      cursor = e.seq;
      res.write(`id: ${e.seq}\ndata: ${json(e)}\n\n`);
    };
    while (true) {
      const batch = store.all(
        'SELECT * FROM events WHERE workspace=? AND seq>? ORDER BY seq LIMIT 1000',
        workspace,
        cursor,
      );
      for (const e of batch) write({ ...e, payload: parse(e.payload) });
      if (batch.length < 1000) break;
    }
    runtime.bus.on('event', write);
    const heartbeat = setInterval(() => {
      if (store.get('SELECT revoked FROM devices WHERE id=?', req.device.id)?.revoked) {
        res.end();
        return;
      }
      res.write(': heartbeat\n\n');
    }, 10000);
    res.on('close', () => {
      clearInterval(heartbeat);
      runtime.bus.off('event', write);
    });
  });
  if (fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get('/{*path}', (req, res) => res.sendFile(path.join(distDir, 'index.html')));
  } else
    app.get('/', (req, res) =>
      res.send(
        'PiCore 后端已启动。开发界面：http://localhost:5188。手机配对前请先运行 npm run build。',
      ),
    );
  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    res.status(error.status || 400).json({ error: error.message });
  });
  return {
    app,
    store,
    runtime,
    close: async () => {
      clearInterval(cleanup);
      clearInterval(wakeTimer);
      wake.close();
      await runtime.close();
      store.db.close();
    },
  };
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PICORE_PORT || 4318);
  const instance = createApp({
    port,
    directory: process.env.PICORE_DATA_DIR || path.join(root, '.picore'),
    publicDemo: process.env.PICORE_PUBLIC_DEMO === '1',
    previewHost: process.env.PICORE_PREVIEW_HOST === '1',
  });
  const server = instance.app.listen(port, process.env.PICORE_HOST || '0.0.0.0', () =>
    console.log(`PiCore 已启动 http://localhost:${port}`),
  );
  const close = async () => {
    server.close();
    await instance.close();
    process.exit(0);
  };
  process.once('SIGINT', close);
  process.once('SIGTERM', close);
}
