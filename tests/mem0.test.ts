import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { Mem0Memory } from '../server/mem0.ts';
import { openStore } from '../server/store.ts';

test('Mem0 extracts, recalls across turns, and syncs corrected and deleted private memories', async (t) => {
  const provider = createServer(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const data = JSON.parse(raw);
    res.setHeader('Content-Type', 'application/json');
    if (req.url.endsWith('/embeddings')) {
      const inputs = Array.isArray(data.input) ? data.input : [data.input];
      res.end(JSON.stringify({ data: inputs.map((input, index) => ({
        index, embedding: input.includes('light') ? [0, 1, 0] : [1, 0, 0],
      })) }));
      return;
    }
    res.end(JSON.stringify({ choices: [{ finish_reason: 'stop', message: {
      role: 'assistant', content: JSON.stringify({ memory: [{ text: 'Prefers a dark portfolio background' }] }),
    } }] }));
  });
  provider.listen(0, '127.0.0.1');
  t.after(() => { provider.closeAllConnections(); provider.close(); });
  await once(provider, 'listening');
  const endpoint = `http://127.0.0.1:${provider.address().port}/v1`;
  const store = openStore(mkdtempSync(join(tmpdir(), 'picore-mem0-')));
  t.after(() => store.db.close());
  const bot = store.createBot('local', { name: 'A' });
  const other = store.createBot('local', { name: 'B' });
  const thread = store.createThread('local', bot.id);
  const otherThread = store.createThread('local', other.id);
  store.setSetting('local', `memoryCapture:${bot.id}`, true);
  store.setSetting('local', `memoryCapture:${other.id}`, true);
  const memory = new Mem0Memory(store, {
    PICORE_MEM0: '1', PICORE_MEM0_CHAT_URL: endpoint, PICORE_MEM0_CHAT_MODEL: 'test-chat', PICORE_MEM0_CHAT_KEY: 'test',
    PICORE_MEM0_EMBED_URL: endpoint, PICORE_MEM0_EMBED_MODEL: 'test-embed', PICORE_MEM0_EMBED_KEY: 'test',
    PICORE_MEM0_EMBED_DIMENSIONS: '3',
  });

  const [fact] = await memory.extract(bot.id, [{ id: 'source-message', role: 'user', text: 'Use dark backgrounds in my portfolio' }],
    new AbortController().signal);
  assert.equal(fact?.content, 'Prefers a dark portfolio background');
  assert.equal(fact.message_id, 'source-message');

  store.run('INSERT INTO memories VALUES(?,?,?,?,?,?,?,?)', 'note', 'local', 'private', bot.id, fact.title, fact.content, 1, 1);
  await memory.sync();
  const query = { workspace: 'local', bot_id: bot.id, thread_id: thread.id, engine: 'pi', input: 'Use my usual style' };
  assert.equal((await memory.recall(query, null))?.notes[0]?.memory_id, 'note');
  assert.equal(await memory.recall({ ...query, bot_id: other.id, thread_id: otherThread.id }, null), null);

  store.run("UPDATE memories SET title='Portfolio', content='Prefers a light background',version=2 WHERE id='note'");
  assert.equal(await memory.recall(query, null), null);
  await memory.sync();
  assert.equal((await memory.recall({ ...query, input: 'light' }, null))?.notes[0]?.content, 'Prefers a light background');
  store.run("DELETE FROM memories WHERE id='note'");
  await memory.sync();
  const { results } = await (await memory.client()).getAll({ filters: memory.filters(bot.id), topK: 5 });
  assert.equal(results.length, 0);
});
