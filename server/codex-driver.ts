import { blockedMcpArgs, cliLimits, cliProcess, verifyCliLimits } from './cli-manager.ts';
import { turnModel } from './model-options.ts';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { availableTools, executeTool } from './tools.ts';
import { classifyTool, normalizePlanSteps } from './turn-events.ts';
import { hash } from './store.ts';
import { cliPermission, codexSandbox } from '../shared/cli-permissions.ts';
import { isHostedMcpTool } from '../shared/integrations.ts';

export async function runCodex(runtime, turn, signal, apps) {
  const config = runtime.store.setting(turn.workspace, 'codex', {});
  if (!config.enabled && process.env.PICORE_ENABLE_CODEX !== '1')
    throw Error('Codex CLI 尚未启用，请在引擎设置中开启。');
  const selection = turnModel(runtime.store, turn);
  const cwd = path.join(runtime.store.directory, 'workspaces', turn.bot_id);
  const nativeMode = cliPermission(runtime.store, turn);
  const sandboxMode = nativeMode === 'workspace-write' ? nativeMode : 'read-only';
  const approvalPolicy = nativeMode === 'default' ? 'untrusted' : 'on-request';
  fs.mkdirSync(cwd, { recursive: true });
  const { binary, env } = cliProcess(runtime.store, config, cwd);
  const tokenEnv = 'PICORE_APP_MCP_TOKEN';
  const loopbackBypass = [process.env.NO_PROXY || process.env.no_proxy, '127.0.0.1', 'localhost'].filter(Boolean).join(',');
  const mcpArgs = apps ? ['-c', `mcp_servers.${apps.name}={url=${JSON.stringify(apps.url)},bearer_token_env_var="${tokenEnv}",required=true,tool_timeout_sec=600}`] : [];
  const proc = (runtime.spawn || spawn)(
    binary,
    ['app-server', ...cliLimits, ...blockedMcpArgs(config.blockedMcp), ...mcpArgs],
    { cwd, windowsHide: true, shell: false, env: apps ? { ...env, NO_PROXY: loopbackBypass, [tokenEnv]: apps.token } : env },
  );
  let counter = 0,
    answer = '',
    nativeThread,
    nativeTurn,
    doneResolve,
    doneReject;
  const pending = new Map();
  const completed = new Promise((resolve, reject) => {
    doneResolve = resolve;
    doneReject = reject;
  });
  completed.catch(() => {});
  const send = (value) => {
    if (!proc.stdin.destroyed) proc.stdin.write(JSON.stringify(value) + '\n');
  };
  const rpc = (method, params) =>
    new Promise((resolve, reject) => {
      const requestId = ++counter;
      const timeout = setTimeout(() => {
        pending.delete(requestId);
        reject(Error(`Codex 请求超时：${method}`));
      }, 60000);
      pending.set(requestId, {
        resolve: (v) => {
          clearTimeout(timeout);
          resolve(v);
        },
        reject: (e) => {
          clearTimeout(timeout);
          reject(e);
        },
      });
      send({ jsonrpc: '2.0', id: requestId, method, params });
    });
  proc.on('error', (error) => {
    for (const request of pending.values()) request.reject(error);
    doneReject(
      Error(`无法启动 Codex：${error.message}。Windows 请使用 PICORE_CODEX_BIN 指定 codex.exe。`),
    );
  });
  proc.on('exit', (code) => {
    for (const request of pending.values()) request.reject(Error('Codex 进程已退出'));
    doneReject(Error(`Codex 进程退出（${code}），会话标识已保存。`));
  });
  let stderr = '';
  proc.stderr.on('data', (chunk) => {
    stderr = (stderr + chunk).slice(-2000);
  });
  const lines = readline.createInterface({ input: proc.stdout });
  lines.on('line', async (line) => {
    let msg;
    try {
      msg = JSON.parse(line);
    } catch {
      return;
    }
    if (msg.id !== undefined && !msg.method) {
      const request = pending.get(msg.id);
      pending.delete(msg.id);
      if (request)
        msg.error ? request.reject(Error(msg.error.message)) : request.resolve(msg.result);
      return;
    }
    const p = msg.params || {};
    try {
      if (msg.id !== undefined) {
        if (msg.method === 'item/tool/call') {
          if (isHostedMcpTool(p.tool)) throw Error('此工具须通过 PiCore MCP 调用');
          const result = await executeTool(
            runtime,
            turn,
            p.tool,
            p.arguments,
            p.callId || p.itemId || String(msg.id),
          );
          runtime.emit(turn, 'tool.end', {
            name: p.tool,
            callId: p.callId || p.itemId || String(msg.id),
            result,
          });
          send({
            jsonrpc: '2.0',
            id: msg.id,
            result: {
              contentItems: [{ type: 'inputText', text: JSON.stringify(result) }],
              success: !result.error,
            },
          });
        } else if (['item/commandExecution/requestApproval', 'item/fileChange/requestApproval'].includes(msg.method)) {
          const defaults = msg.method === 'item/fileChange/requestApproval'
            ? ['accept', 'acceptForSession', 'decline', 'cancel']
            : p.networkApprovalContext ? ['accept', 'acceptForSession', 'cancel'] : ['accept', 'cancel'];
          const options = Array.isArray(p.availableDecisions)
            ? [...new Set(p.availableDecisions.filter((choice) => ['accept', 'acceptForSession', 'decline', 'cancel'].includes(choice)))]
            : defaults;
          if (!options.length) {
            send({ jsonrpc: '2.0', id: msg.id, error: { code: -32602, message: 'No supported approval decision' } });
            return;
          }
          const decision = await runtime.approveChoice(
            turn,
            `${turn.id}:native:${hash(JSON.stringify([msg.method, p.itemId || msg.id, p])).slice(0, 24)}`,
            msg.method,
            p,
            undefined,
            options,
          );
          send({
            jsonrpc: '2.0',
            id: msg.id,
            result: { decision },
          });
        } else
          send({
            jsonrpc: '2.0',
            id: msg.id,
            error: { code: -32601, message: 'PiCore does not support this request' },
          });
        return;
      }
      if (msg.method === 'item/agentMessage/delta') {
        answer += p.delta || '';
        runtime.emit(turn, 'content.delta', {
          streamKind: 'assistant_text',
          itemId: p.itemId,
          text: p.delta || '',
        });
      }
      if (
        msg.method === 'item/reasoning/summaryTextDelta' ||
        msg.method === 'item/reasoning/textDelta'
      )
        runtime.emit(turn, 'content.delta', {
          streamKind: 'reasoning_text',
          itemId: p.itemId,
          text: p.delta || '',
        });
      if (msg.method === 'turn/plan/updated' || msg.method === 'plan/updated') {
        const steps = normalizePlanSteps(p.plan || p.steps || p);
        if (steps.length) runtime.emit(turn, 'plan.updated', { steps });
      }
      if (msg.method === 'item/started') {
        const item = p.item;
        if (item && ['commandExecution', 'fileChange', 'mcpToolCall', 'webSearch'].includes(item.type)) {
          const tName = item.tool || item.type;
          const tArgs = item.arguments || { command: item.command, path: item.changes?.[0]?.path };
          const { category, summary } = classifyTool(tName, tArgs);
          runtime.emit(turn, 'tool.start', { callId: item.id, name: tName, args: tArgs, category, summary });
        }
        runtime.emit(turn, 'item.started', { item });
      }
      if (msg.method === 'item/completed') {
        if (p.item?.type === 'agentMessage' && p.item.text) {
          answer = p.item.text;
          runtime.emit(turn, 'content.snapshot', {
            streamKind: 'assistant_text',
            itemId: p.item.id,
            text: p.item.text,
          });
        }
        if (p.item && ['commandExecution', 'fileChange', 'mcpToolCall', 'webSearch'].includes(p.item.type)) {
          runtime.emit(turn, 'tool.end', {
            callId: p.item.id,
            name: p.item.tool || p.item.type,
            result: { completed: p.item.status !== 'failed' },
          });
        }
        if (p.item?.type === 'contextCompaction') runtime.emit(turn, 'context.compacted', {});
        runtime.emit(turn, 'item.completed', { item: p.item });
      }
      if (msg.method === 'thread/tokenUsage/updated' && p.tokenUsage?.total) {
        runtime.emit(turn, 'usage', {
          reportedBy: 'codex',
          usage: { total: p.tokenUsage.total, last: p.tokenUsage.last },
          contextWindow: p.tokenUsage.modelContextWindow,
        });
        const used = p.tokenUsage.last?.totalTokens;
        if (Number.isFinite(used) && used > 0)
          runtime.emit(turn, 'context.usage', {
            engine: 'codex',
            model: selection.model || '',
            used,
            contextWindow: p.tokenUsage.modelContextWindow,
          });
      }
      if (msg.method === 'turn/started') {
        nativeTurn = p.turn?.id;
        runtime.store.run(
          'UPDATE turns SET native_turn_id=? WHERE id=?',
          nativeTurn || null,
          turn.id,
        );
        runtime.emit(turn, 'driver.receipt', { threadId: nativeThread, turnId: nativeTurn });
      }
      if (msg.method === 'turn/completed') {
        if (p.turn?.status === 'failed')
          doneReject(Error(p.turn.error?.message || 'Codex 执行失败'));
        else doneResolve(answer);
      }
    } catch (error) {
      if (msg.id !== undefined)
        send({ jsonrpc: '2.0', id: msg.id, error: { code: -32000, message: error.message } });
      else doneReject(error);
    }
  });
  const stop = () => {
    if (nativeThread && nativeTurn)
      send({
        jsonrpc: '2.0',
        id: ++counter,
        method: 'turn/interrupt',
        params: { threadId: nativeThread, turnId: nativeTurn },
      });
    doneReject(Error('运行已暂停'));
  };
  signal.addEventListener('abort', stop, { once: true });
  try {
    await rpc('initialize', {
      clientInfo: { name: 'picore', title: 'PiCore', version: '0.1.0' },
      capabilities: { experimentalApi: true },
    });
    send({ jsonrpc: '2.0', method: 'initialized', params: {} });
    const effective = await rpc('config/read', { includeLayers: false });
    verifyCliLimits(effective.config, { shared: ['system', 'picore'].includes(config.authMode), apps });
    const thread =
      runtime.store.get(
        'SELECT native_id FROM native_threads WHERE thread_id=? AND engine=?',
        turn.thread_id,
        'codex',
      ) || {};
    const params = {
      cwd,
      approvalPolicy,
      sandbox: sandboxMode,
      baseInstructions: runtime.context(turn, { trace: true, appToolsMounted: !!apps }),
      ...(selection.model || (!selection.engine && config.model)
        ? { model: selection.model || config.model }
        : {}),
    };
    const tools = availableTools(runtime, turn).filter((t) => !isHostedMcpTool(t.name)).map((t) => ({
      name: t.name,
      description: t.description,
      inputSchema: t.parameters,
    }));
    const authMode = config.authMode === 'system' ? 'system' : 'isolated';
    const previousMode = runtime.store.setting(
      turn.workspace,
      'codexThreadMode:' + turn.thread_id,
      'isolated',
    );
    const migrated = !!thread.native_id && authMode !== previousMode;
    const result =
      thread.native_id && !migrated
        ? await rpc('thread/resume', { ...params, threadId: thread.native_id })
        : await rpc('thread/start', { ...params, dynamicTools: tools });
    runtime.store.setSetting(turn.workspace, 'codexThreadMode:' + turn.thread_id, authMode);
    nativeThread = result.thread.id;
    runtime.store.run('UPDATE threads SET native_id=? WHERE id=?', nativeThread, turn.thread_id);
    runtime.store.run(
      'INSERT OR REPLACE INTO native_threads VALUES(?,?,?)',
      turn.thread_id,
      'codex',
      nativeThread,
    );
    runtime.emit(turn, 'driver.ready', { driver: 'codex', threadId: nativeThread });
    if (signal.aborted) throw Error('运行已暂停');
    const priorHistory = migrated
      ? runtime.store
          .all(
            'SELECT role,content FROM messages WHERE workspace=? AND thread_id=? AND turn_id<>? ORDER BY created DESC LIMIT 12',
            turn.workspace,
            turn.thread_id,
            turn.id,
          )
          .reverse()
          .map((m) => m.role + ': ' + m.content)
          .join('\n\n')
          .slice(-18000)
      : '';
    const input = turn.native_turn_id
      ? `上次运行中断。请先检查已有结果，避免重复外部操作，再继续完成：${runtime.input(turn)}`
      : runtime.input(turn);
    const started = await rpc('turn/start', {
      threadId: nativeThread,
      input: [
        {
          type: 'text',
          text: priorHistory
            ? '近期对话记录：\n' + priorHistory + '\n\n本次请求：\n' + input
            : input,
        },
      ],
      approvalPolicy,
      sandboxPolicy: codexSandbox(nativeMode, cwd),
      ...(selection.model ? { model: selection.model } : {}),
      ...(selection.effort && selection.effort !== 'default' ? { effort: selection.effort } : {}),
    });
    nativeTurn = started.turn?.id || nativeTurn;
    runtime.store.run('UPDATE turns SET native_turn_id=? WHERE id=?', nativeTurn || null, turn.id);
    return await completed;
  } catch (error) {
    throw Error(
      `${error.message}${stderr && /authentication|login|not logged/i.test(stderr) ? ' 请先在宿主电脑上完成 Codex CLI 登录。' : ''}`,
    );
  } finally {
    signal.removeEventListener('abort', stop);
    lines.close();
    proc.kill();
    for (const request of pending.values()) request.reject(Error('Driver 已关闭'));
  }
}
