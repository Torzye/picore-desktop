import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../server/index.ts';
import {
  DEMO_PROVIDER_ID,
  assertDemoBudgetAvailable,
  assertGuestQuota,
  assertGuestWorkspaceCreateQuota,
  getDemoBudgetStatus,
  recordDemoUsage,
} from '../server/demo-guard.ts';

test('guest workspace defaults to demo-deepseek, hides API key, enforces ¥10 cap and RPM/daily quota', async () => {
  const prevKey = process.env.PICORE_DEMO_API_KEY;
  const prevBudget = process.env.PICORE_DEMO_BUDGET_CNY;
  const prevRpm = process.env.PICORE_DEMO_GUEST_RPM;
  process.env.PICORE_DEMO_API_KEY = 'sk-test-demo-never-leak';
  process.env.PICORE_DEMO_BUDGET_CNY = '10';
  process.env.PICORE_DEMO_GUEST_RPM = '3';

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'picore-demo-guard-'));
  const { app, store, close } = createApp({ directory: dir, publicDemo: true });
  const server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  const baseUrl = `http://127.0.0.1:${(server.address() as any).port}`;

  try {
    // 1. Visitor session gets isolated guest workspace + default DeepSeek demo model
    const sessRes = await fetch(baseUrl + '/api/session', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
    const cookie = (sessRes.headers.get('set-cookie') || '').split(';')[0];
    const sess = await sessRes.json();
    assert.equal(sess.role, 'guest');
    assert.notEqual(sess.workspace, 'local');

    const optRes = await fetch(baseUrl + '/api/model-options', { headers: { cookie } });
    const opts = await optRes.json();
    assert.equal(opts.cli, null);
    assert.deepEqual(opts.externalCli, []);
    assert.ok(opts.api.some((c: any) => c.id === DEMO_PROVIDER_ID && c.configured === true && c.demo === true));
    // Raw API key must NEVER appear in response JSON
    assert.equal(JSON.stringify(opts).includes('sk-test-demo-never-leak'), false);

    const firstSelection: any = Object.values(opts.selections)[0];
    assert.equal(firstSelection.active.engine, 'pi');
    assert.equal(firstSelection.active.provider, DEMO_PROVIDER_ID);

    // 2. ¥10 budget tracking & hard cutoff
    const initial = getDemoBudgetStatus(store, sess.workspace);
    assert.equal(initial.limitCny, 10);
    assert.equal(initial.exhausted, false);
    assertDemoBudgetAvailable(store);

    // Simulate heavy usage exceeding ¥10 (e.g. 2M output tokens @ ¥8/1M = ¥16)
    recordDemoUsage(store, 500_000, 1_500_000);
    const after = getDemoBudgetStatus(store, sess.workspace);
    assert.equal(after.exhausted, true);
    assert.equal(after.remainingCny, 0);
    assert.throws(() => assertDemoBudgetAvailable(store), /¥10\.00 上限/);

    // 3. Guest RPM limit (3/min)
    const guestWs = 'guest-rpm-test';
    assertGuestQuota(store, guestWs);
    assertGuestQuota(store, guestWs);
    assertGuestQuota(store, guestWs);
    assert.throws(() => assertGuestQuota(store, guestWs), /每分钟最多 3 次/);

    // 4. IP daily cap persists across cleared cookies / new guest workspaces
    process.env.PICORE_DEMO_IP_DAILY_TURNS = '2';
    process.env.PICORE_DEMO_IP_HOURLY_WORKSPACES = '2';
    const fakeReq = { headers: { 'x-real-ip': '203.0.113.42' } };
    assertGuestQuota(store, 'guest-ws-a', fakeReq);
    assertGuestQuota(store, 'guest-ws-b', fakeReq);
    assert.throws(() => assertGuestQuota(store, 'guest-ws-c', fakeReq), /当前网络今日访客体验次数已达上限/);

    // 5. IP hourly workspace creation cap
    assertGuestWorkspaceCreateQuota(fakeReq);
    assertGuestWorkspaceCreateQuota(fakeReq);
    assert.throws(() => assertGuestWorkspaceCreateQuota(fakeReq), /每小时最多新建 2 个/);
    delete process.env.PICORE_DEMO_IP_DAILY_TURNS;
    delete process.env.PICORE_DEMO_IP_HOURLY_WORKSPACES;
  } finally {
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
    await close();
    fs.rmSync(dir, { recursive: true, force: true });
    if (prevKey === undefined) delete process.env.PICORE_DEMO_API_KEY;
    else process.env.PICORE_DEMO_API_KEY = prevKey;
    if (prevBudget === undefined) delete process.env.PICORE_DEMO_BUDGET_CNY;
    else process.env.PICORE_DEMO_BUDGET_CNY = prevBudget;
    if (prevRpm === undefined) delete process.env.PICORE_DEMO_GUEST_RPM;
    else process.env.PICORE_DEMO_GUEST_RPM = prevRpm;
  }
});
