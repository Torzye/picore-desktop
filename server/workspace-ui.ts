import { id, now, json, hash } from './store.ts';
import { toolDefinitions } from './tools.ts';
import { legacyExpressions, mascotBodies, mascotExpressions } from '../shared/mascots.ts';
import { departmentName, mapDirectory, mapTargets } from '../shared/team-map.ts';

export function workspaceFeatures(app, { store, runtime, owned, text, owner, rate }) {
  const profile = (w, bot) => store.setting(w, 'profile:' + bot, {});
  const threadMeta = (w, thread) => store.setting(w, 'thread:' + thread, {});
  const departments = (w) => store.setting(w, 'mapDepartments', []);
  const patch = (w, key, data) =>
    store.setSetting(w, key, { ...store.setting(w, key, {}), ...data });
  const change = (req, res, result = { ok: true }) => {
    runtime.change(req.workspace);
    res.json(result);
  };
  const getBot = (req) => owned('bots', req, req.params.id);
  const colors = [
    'gray',
    'green',
    'blue',
    'red',
    'orange',
    'purple',
    'cyan',
    'pink',
    'yellow',
    'teal',
    'coral',
    'silver',
  ];
  const shapes = ['mascot', 'circle', 'rounded', 'square'];
  const bodies = [
    'pointer',
    'drop',
    'shield',
    'diamond',
    'star',
    'cloud',
    'ghost',
    'comet',
    'leaf',
    'spark',
    'moon',
    'rocket',
    ...Object.keys(mascotBodies),
  ];
  const imageFormat = (b) => {
    if (b.length > 10 * 1024 * 1024) throw Error('图片最大 10 MB');
    if (b.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return 'image/png';
    if (b[0] === 255 && b[1] === 216 && b[2] === 255) return 'image/jpeg';
    if (/^GIF8[79]a/.test(b.subarray(0, 6).toString())) return 'image/gif';
    if (b.subarray(0, 4).toString() === 'RIFF' && b.subarray(8, 12).toString() === 'WEBP')
      return 'image/webp';
    throw Error('请选择 PNG、JPEG、GIF 或 WebP 图片');
  };
  function saveAvatar(w, bot, bytes) {
    const mime = imageFormat(bytes);
    store.run(
      'INSERT INTO avatars VALUES(?,?,?,?) ON CONFLICT(bot_id) DO UPDATE SET mime=excluded.mime, bytes=excluded.bytes',
      bot,
      w,
      mime,
      bytes,
    );
    patch(w, 'profile:' + bot, { avatarVersion: now(), avatarSource: 'image' });
  }
  app.get('/api/workspace-ui', (req, res) => {
    const w = req.workspace;
    const bots = store.all(
      'SELECT id,created FROM bots WHERE workspace=? ORDER BY created,rowid',
      w,
    );
    const threads = store.all(
      'SELECT id,bot_id FROM threads WHERE workspace=? AND id NOT IN (SELECT thread_id FROM chat_group_members) ORDER BY created,rowid',
      w,
    );
    const main = {};
    for (const t of threads)
      if (!main[t.bot_id] && !threadMeta(w, t.id).archived && !threadMeta(w, t.id).trashed)
        main[t.bot_id] = t.id;
    for (const t of threads)
      if (threadMeta(w, t.id).main && !threadMeta(w, t.id).archived && !threadMeta(w, t.id).trashed)
        main[t.bot_id] = t.id;
    const image = store.setting(w, 'image', {});
    res.json({
      chief: store.setting(w, 'chief', bots[0]?.id),
      profiles: Object.fromEntries(bots.map((b) => [b.id, profile(w, b.id)])),
      threads: Object.fromEntries(threads.map((t) => [t.id, threadMeta(w, t.id)])),
      main,
      departments: departments(w),
      folders: store.all('SELECT * FROM bot_folders WHERE workspace=? ORDER BY name', w),
      person: store.setting(w, 'person', { name: '你' }),
      holdAll: store.setting(w, 'holdAll', false),
      published: store.all(
        `SELECT p.*,a.title,a.bot_id FROM publications p JOIN artifacts a ON p.artifact_id=a.id WHERE p.workspace=? AND a.mime='text/html' ORDER BY p.created DESC`,
        w,
      ),
      image: {
        configured: !!image.key,
        model: image.model || 'gpt-image-1',
        baseUrl: image.baseUrl || 'https://api.openai.com/v1',
      },
    });
  });
  app.patch('/api/me', (req, res) => {
    patch(req.workspace, 'person', { name: text(req.body.name, 40) });
    change(req, res);
  });
  app.get('/api/product', (req, res) =>
    res.json({
      version: '0.1.0',
      plan: '本地版',
      hosting: '当前 PiCore 服务',
      updates: '网页由当前宿主提供',
      announcements: [
        { title: '工作区与自动化', text: 'Bot 会话按成员归组，自动化增加日历和运行记录。' },
      ],
    }),
  );
  app.patch('/api/bots/:id/profile', (req, res) => {
    const bot = getBot(req);
    const b = req.body;
    const data = {};
    for (const [key, values] of Object.entries({
      shape: shapes,
      body: bodies,
      face: ['auto', 'white', 'black'],
      expression: [...Object.keys(legacyExpressions), ...Object.keys(mascotExpressions)],
      avatarSource: ['image', 'mascot'],
    })) {
      if (b[key] === undefined) continue;
      if (!values.includes(b[key])) throw Error('形象选项无效');
      data[key] = b[key];
    }
    if (
      data.avatarSource === undefined &&
      ['body', 'shape', 'face', 'expression'].some((key) => key in data)
    )
      data.avatarSource = 'mascot';
    for (const key of ['pinned', 'hidden', 'unread', 'speak', 'notifications'])
      if (typeof b[key] === 'boolean') data[key] = b[key];
    if (b.department !== undefined) data.department = String(b.department).trim().slice(0, 60);
    if (typeof b.voice === 'string') data.voice = b.voice.slice(0, 100);
    if (b.color !== undefined && !colors.includes(b.color)) throw Error('颜色无效');
    if (b.skills !== undefined) {
      if (!Array.isArray(b.skills) || b.skills.length > 12) throw Error('技能最多 12 项');
      data.skills = b.skills.map((item) => ({
        title: text(item.title, 80),
        body: text(item.body, 6000),
        enabled: item.enabled === true,
      }));
    }
    store.transaction(() => {
      if (b.color) store.run('UPDATE bots SET color=? WHERE id=?', b.color, bot.id);
      if (b.chief === true) {
        const current = store.setting(
          req.workspace,
          'chief',
          store.get(
            'SELECT id FROM bots WHERE workspace=? ORDER BY created,rowid LIMIT 1',
            req.workspace,
          )?.id,
        );
        if (current) patch(req.workspace, 'profile:' + current, { chief: false });
        store.setSetting(req.workspace, 'chief', bot.id);
        data.hidden = false;
      } else if (
        b.chief === false &&
        store.setting(
          req.workspace,
          'chief',
          store.get(
            'SELECT id FROM bots WHERE workspace=? ORDER BY created,rowid LIMIT 1',
            req.workspace,
          )?.id,
        ) === bot.id
      ) {
        store.setSetting(req.workspace, 'chief', null);
      }
      patch(req.workspace, 'profile:' + bot.id, data);
    });
    change(req, res, { profile: profile(req.workspace, bot.id) });
  });
  app.post('/api/bots/:id/duplicate', (req, res) => {
    const bot = getBot(req);
    const copy = store.createBot(req.workspace, {
      ...bot,
      name: (bot.name + ' 副本').slice(0, 40),
      permissions: {},
    });
    const source = profile(req.workspace, bot.id);
    patch(
      req.workspace,
      'profile:' + copy.id,
      Object.fromEntries(
        Object.entries(source).filter(([k]) =>
          ['shape', 'body', 'face', 'expression', 'skills', 'department'].includes(k),
        ),
      ),
    );
    change(req, res, copy);
  });
  app.patch('/api/bots/:id/hold', (req, res) => {
    const bot = getBot(req);
    const paused = req.body.paused === true;
    patch(req.workspace, 'profile:' + bot.id, { paused });
    if (paused) runtime.holdActive(req.workspace, bot.id);
    else runtime.releaseHeld(req.workspace);
    change(req, res);
  });
  app.patch('/api/holds', (req, res) => {
    const paused = req.body.paused === true;
    store.setSetting(req.workspace, 'holdAll', paused);
    if (paused) runtime.holdActive(req.workspace);
    else runtime.releaseHeld(req.workspace);
    change(req, res);
  });
  app.post('/api/bots/:id/folders', (req, res) => {
    const bot = getBot(req);
    const folder = {
      id: id(),
      workspace: req.workspace,
      bot_id: bot.id,
      name: text(req.body.name, 80),
    };
    store.run('INSERT INTO bot_folders VALUES(?,?,?,?)', ...Object.values(folder));
    change(req, res, folder);
  });
  app.patch('/api/threads/:id/meta', (req, res) => {
    const thread = owned('threads', req, req.params.id);
    const b = req.body;
    const data = {};
    if (b.title !== undefined)
      store.run('UPDATE threads SET title=? WHERE id=?', text(b.title, 100), thread.id);
    for (const key of ['archived', 'unread', 'pinned', 'trashed'])
      if (typeof b[key] === 'boolean') data[key] = b[key];
    if (b.folderId === null) data.folderId = null;
    if (b.folderId) {
      const folder = owned('bot_folders', req, b.folderId);
      if (folder.bot_id !== thread.bot_id) throw Error('该文件夹属于另一 Bot');
      data.folderId = folder.id;
    }
    if (b.main === true) {
      for (const t of store.all(
        'SELECT id FROM threads WHERE workspace=? AND bot_id=?',
        req.workspace,
        thread.bot_id,
      ))
        patch(req.workspace, 'thread:' + t.id, { main: t.id === thread.id });
      data.archived = false;
      data.trashed = false;
    }
    patch(req.workspace, 'thread:' + thread.id, data);
    change(req, res);
  });
  app.post('/api/bots/:id/threads-state', (req, res) => {
    const bot = getBot(req);
    const { action, ids } = req.body;
    if (!['archive', 'trash', 'read', 'restore'].includes(action)) throw Error('无效操作');
    const threads = store
      .all(
        'SELECT id FROM threads WHERE workspace=? AND bot_id=? AND id NOT IN (SELECT thread_id FROM chat_group_members)',
        req.workspace,
        bot.id,
      )
      .filter((t) => !Array.isArray(ids) || ids.includes(t.id));
    store.transaction(() => {
      for (const t of threads)
        patch(
          req.workspace,
          'thread:' + t.id,
          action === 'read'
            ? { unread: false }
            : { archived: action === 'archive', trashed: action === 'trash' },
        );
    });
    change(req, res);
  });
  app.put('/api/bots/:id/avatar', (req, res) => {
    const bot = getBot(req);
    const image = req.body.image;
    if (typeof image !== 'string' || image.length > 14 * 1024 * 1024 || !/^[\w+/]+=*$/.test(image))
      throw Error('图片无效');
    saveAvatar(req.workspace, bot.id, Buffer.from(image, 'base64'));
    change(req, res);
  });
  app.delete('/api/bots/:id/avatar', (req, res) => {
    const bot = getBot(req);
    store.run('DELETE FROM avatars WHERE bot_id=? AND workspace=?', bot.id, req.workspace);
    patch(req.workspace, 'profile:' + bot.id, {
      avatarVersion: null,
      shape: 'mascot',
      body: 'pointer',
      expression: 'neutral',
      face: 'auto',
    });
    change(req, res);
  });
  app.get('/api/bots/:id/avatar', (req, res) => {
    const bot = getBot(req);
    const row = store.get(
      'SELECT * FROM avatars WHERE bot_id=? AND workspace=?',
      bot.id,
      req.workspace,
    );
    if (!row) return res.sendStatus(404);
    res.type(row.mime).send(Buffer.from(row.bytes));
  });
  app.post('/api/settings/image', (req, res) => {
    owner(req);
    const previous = store.setting(req.workspace, 'image', {});
    const url = new URL(req.body.baseUrl);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password)
      throw Error('图片服务地址无效');
    store.setSetting(req.workspace, 'image', {
      baseUrl: url.href.replace(/\/$/, ''),
      model: text(req.body.model, 100),
      key: req.body.apiKey ? store.encrypt(text(req.body.apiKey, 4000)) : previous.key,
    });
    change(req, res);
  });
  app.post('/api/bots/:id/avatar/generate', async (req, res) => {
    owner(req);
    const bot = getBot(req);
    const settings = store.setting(req.workspace, 'image', {});
    if (!settings.key) throw Error('请先设置图片生成服务');
    const snapshot = profile(req.workspace, bot.id).avatarVersion;
    const direction = String(req.body.prompt || '').slice(0, 400);
    const response = await fetch(settings.baseUrl + '/images/generations', {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(120000),
      headers: {
        authorization: 'Bearer ' + store.decrypt(settings.key),
        'content-type': 'application/json',
      },
      body: json({
        model: settings.model,
        size: '1024x1024',
        prompt:
          'Create one recognizable personal assistant mascot on a flat neutral background, centered, no text. Character name: ' +
          bot.name +
          '; role: ' +
          bot.role +
          '. Art direction: ' +
          JSON.stringify(direction),
      }),
    });
    if (!response.ok) throw Error('图片服务返回 ' + response.status);
    const chunks = [];
    let length = 0;
    for await (const chunk of response.body) {
      length += chunk.length;
      if (length > 15 * 1024 * 1024) throw Error('图片服务响应超过大小限制');
      chunks.push(chunk);
    }
    const image = JSON.parse(Buffer.concat(chunks).toString('utf8')).data?.[0]?.b64_json;
    if (!image || image.length > 14 * 1024 * 1024)
      throw Error('图片服务必须返回 10 MB 内的 b64_json 图片');
    if (profile(req.workspace, bot.id).avatarVersion !== snapshot)
      throw Error('头像已变化，请重新生成');
    saveAvatar(req.workspace, bot.id, Buffer.from(image, 'base64'));
    change(req, res);
  });
  app.get('/api/bots/:id/overview', (req, res) => {
    const bot = getBot(req);
    const w = req.workspace;
    const turns = store.all(
      'SELECT id,thread_id,input,engine,status,created FROM turns WHERE bot_id=? AND workspace=? ORDER BY created DESC LIMIT 40',
      bot.id,
      w,
    );
    const usage = store.all(
      `SELECT t.thread_id,t.engine,e.payload,e.created FROM events e JOIN turns t ON t.id=e.turn_id
      WHERE t.bot_id=? AND t.workspace=? AND e.kind='usage' AND e.seq=(SELECT MAX(e2.seq) FROM events e2 JOIN turns t2 ON t2.id=e2.turn_id WHERE t2.thread_id=t.thread_id AND t2.engine=t.engine AND e2.kind='usage') ORDER BY e.created DESC`,
      bot.id,
      w,
    );
    res.json({
      runs: turns,
      usage: usage.map((u) => ({ ...u, payload: JSON.parse(u.payload) })),
      access: {
        privateBot: bot.name,
        model: bot.engine,
        mcp: runtime.mcp.list(w).map((t) => t.name),
        nativeTools: toolDefinitions.map((t) => t.name),
      },
      delegation: store.all(
        `SELECT p.bot_id AS source,t.bot_id AS target, COUNT(*) AS count FROM turns t JOIN turns p ON p.id=t.parent_id
        WHERE t.workspace=? AND p.workspace=? AND t.send_id NOT LIKE 'return:%' GROUP BY p.bot_id,t.bot_id`,
        w,
        w,
      ),
    });
  });
  app.get('/api/team-map', (req, res) =>
    res.json(
      store.all(
        `SELECT p.bot_id AS source,t.bot_id AS target,COUNT(*) AS count FROM turns t JOIN turns p ON p.id=t.parent_id
    WHERE t.workspace=? AND p.workspace=? AND t.send_id NOT LIKE 'return:%' GROUP BY p.bot_id,t.bot_id`,
        req.workspace,
        req.workspace,
      ),
    ),
  );
  app.post('/api/team-map/departments', (req, res) => {
    const w = req.workspace;
    const name = text(req.body?.name, 60);
    const bot = req.body.botId ? owned('bots', req, req.body.botId) : null;
    if (
      name === '常规' ||
      departments(w).includes(name) ||
      store
        .all('SELECT id FROM bots WHERE workspace=?', w)
        .some(({ id }) => profile(w, id).department === name)
    )
      throw Error('该部门已存在');
    store.transaction(() => {
      store.setSetting(w, 'mapDepartments', [...departments(w), name]);
      if (bot) patch(w, 'profile:' + bot.id, { department: name });
    });
    change(req, res, { name });
  });
  app.patch('/api/team-map/departments/members', (req, res) => {
    const w = req.workspace;
    const name = text(req.body?.name, 60);
    const { added, removed } = req.body;
    const validIds = (ids) =>
      Array.isArray(ids) && ids.length <= 20 && ids.every((id) => typeof id === 'string');
    if (name === '常规' || !validIds(added) || !validIds(removed))
      throw Error('部门或成员列表无效');
    if (
      !departments(w).includes(name) &&
      !store
        .all('SELECT id FROM bots WHERE workspace=?', w)
        .some(({ id }) => departmentName(profile(w, id)) === name)
    )
      throw Error('该部门不存在');
    const addIds = new Set(added);
    const removeIds = new Set(removed);
    if ([...addIds].some((id) => removeIds.has(id))) throw Error('成员不能同时加入和移出');
    for (const id of [...addIds, ...removeIds]) owned('bots', req, id);
    store.transaction(() => {
      // Keep older departments that existed only through their Bot profiles.
      const registered = departments(w);
      if (!registered.includes(name)) store.setSetting(w, 'mapDepartments', [...registered, name]);
      for (const id of addIds) patch(w, 'profile:' + id, { department: name });
      for (const id of removeIds) {
        if (departmentName(profile(w, id)) === name) patch(w, 'profile:' + id, { department: '' });
      }
    });
    change(req, res);
  });
  app.post('/api/team-map/messages', (req, res) => {
    const w = req.workspace;
    if (w !== 'local') throw Error('访客工作区无法调用宿主引擎');
    rate?.(req, 'message', 30);
    const input = text(req.body?.text, 50000);
    const prefix = 'map:' + hash(text(req.body?.sendId, 160)) + ':';
    const existing = store.all(
      'SELECT bot_id,thread_id,input FROM turns WHERE workspace=? AND send_id>=? AND send_id<? ORDER BY created,rowid',
      w,
      prefix,
      prefix.slice(0, -1) + ';',
    );
    if (existing.length) {
      if (existing.some((turn) => turn.input !== input)) throw Error('sendId 已用于另一条消息');
      return res.status(202).json({
        deliveries: existing.map(({ bot_id, thread_id }) => ({
          botId: bot_id,
          threadId: thread_id,
        })),
        skipped: [],
      });
    }
    const bots = store
      .all('SELECT id,name FROM bots WHERE workspace=? ORDER BY created,rowid', w)
      .map((bot) => ({ ...bot, profile: profile(w, bot.id) }));
    const { names, visible } = mapDirectory(bots, departments(w));
    const targets = mapTargets(input, names);
    if (!targets.length) throw Error('请先用 @ 提及 Bot 或部门');
    const deliveries = [];
    const skipped = [];
    for (const bot of visible.filter((bot) => targets.includes(bot.id))) {
      const threads = store
        .all(
          'SELECT id FROM threads WHERE workspace=? AND bot_id=? AND id NOT IN (SELECT thread_id FROM chat_group_members) ORDER BY created,rowid',
          w,
          bot.id,
        )
        .map(({ id }) => ({ id, meta: threadMeta(w, id) }))
        .filter(({ meta }) => !meta?.archived && !meta?.trashed);
      const thread = threads.find(({ meta }) => meta?.main) || threads[0];
      try {
        if (!thread) throw Error('请先创建一个私聊');
        runtime.enqueue(w, thread.id, {
          text: input,
          sendId: prefix + bot.id,
          requireApiKey: true,
        });
        deliveries.push({ botId: bot.id, threadId: thread.id });
      } catch (error) {
        skipped.push(bot.name + '：' + error.message);
      }
    }
    if (!deliveries.length) throw Error(skipped.join('；'));
    res.status(202).json({ deliveries, skipped });
  });
  app.post('/api/publications', (req, res) => {
    const art = owned('artifacts', req, req.body.artifactId);
    if (art.mime !== 'text/html') throw Error('只能发布 Bot 保存的 HTML 网页应用');
    store.run(
      'INSERT OR IGNORE INTO publications VALUES(?,?,?,?)',
      id(),
      req.workspace,
      art.id,
      now(),
    );
    change(req, res);
  });
  app.get('/api/publications/:id', (req, res) => {
    const p = owned('publications', req, req.params.id);
    res.json(owned('artifacts', req, p.artifact_id));
  });
  app.delete('/api/publications/:id', (req, res) => {
    const p = owned('publications', req, req.params.id);
    store.run('DELETE FROM publications WHERE id=?', p.id);
    change(req, res);
  });
}
