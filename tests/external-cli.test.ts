import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { setTimeout as sleep } from 'node:timers/promises';
import { createApp } from '../server/index.ts';
import { id } from '../server/store.ts';

test('external drivers enforce capability boundaries and route native responses through PiCore', async (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'picore-external-cli-'));
  const executable = path.join(directory, 'fixture.mjs');
  fs.writeFileSync(
    executable,
    [
      "import assert from 'node:assert/strict';",
      "import readline from 'node:readline';",
      'const args = process.argv.slice(2), out = (o) => console.log(JSON.stringify(o));',
      "if(args.includes('--version')) {console.log('fixture 2.8.1'); process.exit(0);}",
      "if(args.includes('--help')) {console.log('--tools --strict-mcp-config --safe-mode --no-session-persistence --agent-file'); process.exit(0);}",
      'const lines = readline.createInterface({input: process.stdin});',
      "if(args.includes('--agent-file')) {",
      "  const {readFileSync} = await import('node:fs');",
      "  const profile = readFileSync(args[args.indexOf('--agent-file')+1], 'utf8');",
      "  assert.ok(profile.includes('tools: []') && process.env.KIMI_CODE_HOME);",
      "  assert.match(args[args.indexOf('-p')+1], /acp result/);",
      "  out({role:'assistant',content:'kimi result'});",
      "  out({type:'session.resume_hint',session_id:'kimi-session'});",
      '  lines.close();',
      "} else if(args.includes('--print')) {",
      "  assert.equal(args[args.indexOf('--tools')+1], '');",
      "  let input=''; for await (const line of lines) input += line;",
      '  assert.match(input, /first prompt/);',
      "  out({type:'system',subtype:'init',session_id:'claude-session',tools:[]});",
      "  out({type:'stream_event',event:{delta:{type:'text_delta',text:'claude '}}});",
      "  out({type:'result',subtype:'success',result:'claude result',usage:{input_tokens:100}});",
      "} else if (args[0]==='--profile' && args[1]==='acp') {",
      "  const {writeFileSync, realpathSync} = await import('node:fs');",
      "  assert.deepEqual(args, ['--profile', 'acp']);",
      "  const update = (update) => out({jsonrpc:'2.0',method:'session/update',params:{sessionId:'dsh-session',update}});",
      '  let pending;',
      "  let model='flash', effort='';",
      "  const configOptions=()=>[{id:'model',currentValue:model,options:[{group:'DeepSeek',options:[{value:'flash',name:'Flash'},{value:'pro',name:'Pro'}]}]},{id:'reasoning_effort',options:[{value:model==='pro'?'high':'low'}]}];",
      '  for await (const line of lines) {',
      "    const msg=JSON.parse(line), reply=(result)=>out({jsonrpc:'2.0',id:msg.id,result});",
      "    if(msg.method==='initialize') reply({protocolVersion:1});",
      "    if(msg.method==='session/new') {",
      '      assert.equal(realpathSync(process.cwd()), realpathSync(msg.params.cwd));',
      "      reply({sessionId:'dsh-session',configOptions:configOptions()});",
      '    }',
      "    if(msg.method==='session/set_config_option') {",
      "      if(msg.params.configId==='model') model=msg.params.value; else effort=msg.params.value;",
      '      reply({configOptions:configOptions()});',
      '    }',
      "    if(msg.method==='session/prompt') {",
      "      assert.equal(model,'pro'); assert.equal(effort,'high');",
      '      assert.match(msg.params.prompt[0].text,/kimi result/);',
      "      assert.equal(process.env.DSH_PERMISSION_MODE, 'workspace-write');",
      '      pending=msg.id;',
      "      const toolCall={toolCallId:'native-file',title:'原生写入',rawInput:{file:'capabilities.md'}};",
      "      update({sessionUpdate:'tool_call',status:'pending',...toolCall});",
      "      out({jsonrpc:'2.0',id:'dsh-permission',method:'session/request_permission',params:{sessionId:'dsh-session',toolCall,options:[{kind:'allow_once',optionId:'native-allow'},{kind:'reject_once',optionId:'native-reject'}]}});",
      '    }',
      "    if(msg.id==='dsh-permission') {",
      "      assert.deepEqual(msg.result.outcome,{outcome:'selected',optionId:'native-allow'});",
      "      writeFileSync('deliverables/capabilities.md', '# 能力说明');",
      "      update({sessionUpdate:'tool_call_update',toolCallId:'native-file',status:'completed'});",
      "      update({sessionUpdate:'agent_message_chunk',content:{type:'text',text:'dsh result'}});",
      "      out({jsonrpc:'2.0',id:pending,result:{stopReason:'end_turn'}});",
      '    }',
      '  }',
      "} else if (args.includes('rpc')) {",
      "  assert.ok(args.includes('--no-tools') && args.includes('--no-mcp'));",
      '  for await (const line of lines) {',
      "    const msg=JSON.parse(line), reply=(data)=>out({id:msg.id,type:'response',success:true,data});",
      "    if (msg.type==='get_state') reply({sessionId:'pi-session'});",
      "    if (msg.type==='get_available_models') reply({models:[{provider:'example',id:'model'}]});",
      "    if (msg.type==='set_model') {assert.equal(msg.modelId,'model'); reply();}",
      "    if (msg.type==='prompt') {",
      '      assert.match(msg.message,/claude result/);',
      "      reply({disposition:'started'});",
      "      out({type:'message_update',assistantMessageEvent:{type:'text_delta',delta:'pi result'}});",
      "      out({type:'agent_end'}); out({type:'agent_settled'});",
      '    }',
      '  }',
      '} else {',
      '  let ask=false, pending=false;',
      '  for await (const line of lines) {',
      "    const msg=JSON.parse(line), reply=(result)=>out({jsonrpc:'2.0',id:msg.id,result});",
      "    if(msg.method==='initialize') reply({protocolVersion:1});",
      "    if(msg.method==='session/new') reply({sessionId:'acp-session',modes:{currentModeId:'agent',availableModes:[{id:'ask'}]}});",
      "    if(msg.method==='session/set_mode') {assert.equal(msg.params.modeId,'ask'); ask=true; reply({});}",
      "    if(msg.method==='session/prompt') {",
      '      assert.ok(ask); pending=msg.id;',
      '      assert.match(msg.params.prompt[0].text,/pi result/);',
      "      out({jsonrpc:'2.0',id:'permission',method:'session/request_permission',params:{}});",
      '    }',
      "    if(msg.id==='permission') {",
      "      assert.equal(msg.result.outcome.outcome,'cancelled');",
      "      out({jsonrpc:'2.0',method:'session/update',params:{sessionId:'acp-session',update:{sessionUpdate:'agent_message_chunk',content:{type:'text',text:'acp result'}}}});",
      "      out({jsonrpc:'2.0',id:pending,result:{stopReason:'end_turn'}});",
      '    }',
      '  }',
      '}',
    ].join('\n'),
  );
  const overrides = {
    PICORE_CLAUDE_BIN: executable,
    PICORE_PI_AGENT_BIN: executable,
    PICORE_CURSOR_BIN: executable,
    PICORE_DSH_BIN: path.join(directory, 'not-installed'),
    PICORE_GROK_BIN: executable,
    PICORE_KIMI_BIN: executable,
    CURSOR_API_KEY: 'test-fixture',
  };
  const previous = Object.fromEntries(Object.keys(overrides).map((key) => [key, process.env[key]]));
  Object.assign(process.env, overrides);
  let installs = 0;
  const instance = createApp({
    directory,
    async externalCliInstaller(_store, engine) {
      assert.equal(engine, 'dsh');
      installs++;
      return { binary: process.execPath, prefix: [executable] };
    },
  });
  const listener = instance.app.listen(0, '127.0.0.1');
  t.after(async () => {
    listener.closeAllConnections();
    await new Promise((resolve) => listener.close(resolve));
    await instance.close();
    for (const [key, value] of Object.entries(previous)) {
      if (value == null) delete process.env[key];
      else process.env[key] = value;
    }
  });
  await new Promise((resolve) => listener.once('listening', resolve));
  const base = 'http://127.0.0.1:' + listener.address().port + '/api';
  let cookie = '';
  const request = async (route, body, method = body === undefined ? 'GET' : 'POST') => {
    const response = await fetch(base + route, {
      method,
      headers: { 'content-type': 'application/json', cookie },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (response.headers.has('set-cookie'))
      cookie = response.headers.get('set-cookie').split(';')[0];
    return { status: response.status, json: await response.json() };
  };
  assert.equal((await request('/session', {})).status, 200);
  const state = (await request('/state')).json;
  const thread = state.threads.find((entry) => entry.bot_id === state.bots[0].id);
  const status = (await request('/model-options')).json;
  assert.deepEqual(
    status.externalCli.map((provider) => provider.id),
    ['claude', 'grok', 'antigravity', 'dsh', 'cursor', 'kimi', 'pi-agent'],
  );
  const checked = (await request('/settings/external-cli/check', { id: 'dsh', verify: true })).json;
  assert.equal(checked.installed, false);
  assert.equal(checked.usable, false);
  const [first, concurrent] = await Promise.all([
    request('/settings/external-cli/dsh/connect', {}),
    request('/settings/external-cli/dsh/connect', {}),
  ]);
  assert.equal(installs, 1);
  for (const connected of [first, concurrent]) {
    assert.equal(connected.status, 200, JSON.stringify(connected.json));
    assert.equal(connected.json.managed, true);
    assert.equal(connected.json.verified, true, connected.json.error);
    assert.equal(connected.json.usable, true);
  }
  const grok = (await request('/settings/external-cli/grok/connect', {})).json;
  assert.equal(grok.enabled, true);
  assert.equal(grok.verified, true);
  assert.equal(grok.usable, false);

  for (const [engine, model, text, expected] of [
    ['claude', '', 'first prompt', 'claude result'],
    ['pi-agent', 'example/model', 'second prompt', 'pi result'],
    ['cursor', '', 'third prompt', 'acp result'],
    ['kimi', '', 'fourth prompt', 'kimi result'],
    ['dsh', 'pro', 'fifth prompt', 'dsh result'],
  ]) {
    const connected = await request('/settings/external-cli/' + engine + '/connect', {});
    assert.equal(connected.status, 200, JSON.stringify(connected.json));
    assert.equal(connected.json.usable, true);
    if (engine === 'dsh') {
      const body = { cliPermission: { engine, mode: 'workspace-write' } };
      assert.equal((await request('/bots/' + thread.bot_id, body, 'PATCH')).status, 200);
      assert.equal(connected.json.models.length, 2);
      const capabilities = await request('/settings/external-cli/check', { id: 'dsh', model });
      assert.equal(capabilities.status, 200);
      assert.deepEqual(capabilities.json.models.find((entry) => entry.id === model).efforts, [
        'high',
      ]);
      assert.equal(capabilities.json.models.find((entry) => entry.isDefault).id, 'flash');
    }
    assert.equal(
      (
        await request(
          '/threads/' + thread.id + '/model',
          {
            scope: 'thread',
            engine,
            model,
            ...(engine === 'dsh' ? { effort: 'high' } : {}),
          },
          'PUT',
        )
      ).status,
      200,
    );
    const message = await request('/threads/' + thread.id + '/messages', { text, sendId: id() });
    assert.equal(message.status, 202);
    const turnId = message.json.id;
    let turn;
    let approvalHandled = false;
    for (let attempt = 0; attempt < 180; attempt++) {
      turn = instance.store.get('SELECT * FROM turns WHERE id=?', turnId);
      if (engine === 'dsh' && turn.status === 'waiting_approval' && !approvalHandled) {
        const approval = instance.store.get('SELECT * FROM approvals WHERE turn_id=?', turnId);
        assert.match(approval.args, /capabilities\.md/);
        assert.equal((await request('/approvals/' + approval.id, { allow: true })).status, 200);
        approvalHandled = true;
      }
      if (['completed', 'failed'].includes(turn.status)) break;
      await sleep(30);
    }
    assert.equal(turn.status, 'completed', turn.error);
    const conversation = (await request('/threads/' + thread.id)).json;
    if (engine === 'dsh') {
      assert.ok(approvalHandled);
      assert.ok(conversation.events.some((event) => event.turn_id === turnId && event.kind === 'tool.end'));
      assert.ok(instance.store.get(
        'SELECT f.artifact_id FROM artifacts a JOIN artifact_files f ON f.artifact_id=a.id WHERE a.turn_id=?',
        turnId,
      ));
    }
    assert.equal(
      conversation.messages.find((msg) => msg.turn_id === turnId && msg.role === 'assistant')
        ?.content,
      expected,
    );
    assert.ok(
      conversation.events.some(
        (event) =>
          event.turn_id === turnId && ['content.delta', 'content.snapshot'].includes(event.kind),
      ),
    );
    assert.ok(
      conversation.events.some(
        (event) => event.turn_id === turnId && event.kind === 'driver.receipt',
      ),
    );
  }
  assert.equal(installs, 1, 'Repeat connect reuses the managed CLI');
});
