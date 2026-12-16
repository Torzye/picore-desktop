import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { ListToolsRequestSchema, CallToolRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { availableTools, executeTool } from './tools.ts';
import { isHostedMcpTool, isIntegrationTool, isLocalControlTool } from '../shared/integrations.ts';

export const appMcpName = 'picore_apps';

export async function withAppMcp(runtime, turn, signal, run) {
  const appTools = () => availableTools(runtime, turn).filter(({ name }) => isHostedMcpTool(name));
  if (!appTools().length) return run();
  signal.throwIfAborted();
  const token = randomUUID();
  const closed = new AbortController();
  const lifetime = AbortSignal.any([signal, closed.signal]);
  const protocol = new Server({ name: appMcpName, version: '1.0.0' }, { capabilities: { tools: {} } });
  protocol.setRequestHandler(ListToolsRequestSchema, () => ({ tools: appTools().map((tool) => ({
    name: tool.name, description: tool.description, inputSchema: tool.parameters,
    ...(isIntegrationTool(tool.name) ? { annotations: { readOnlyHint: true } } : {}),
  })) }));
  let queue = Promise.resolve();
  protocol.setRequestHandler(CallToolRequestSchema, ({ params }, extra) => {
    const invocation = AbortSignal.any([lifetime, extra.signal]);
    const work = queue.then(async () => {
      const { name } = params;
      const callId = `app-mcp:${randomUUID()}`;
      let result;
      try {
        invocation.throwIfAborted();
        if (!appTools().some((tool) => tool.name === name)) throw Error('此 Bot 无权使用该应用工具。');
        result = await executeTool(runtime, turn, name, params.arguments ?? {}, callId, invocation);
      } catch (error) {
        result = { error: error.message };
      }
      const local = isLocalControlTool(name);
      const receipt = local ? { completed: !result.error, error: result.error } : result;
      if (!lifetime.aborted) runtime.emit(turn, 'tool.end', { name, callId, result: receipt });
      return { content: local && result.content?.length ? result.content : [{ type: 'text', text: JSON.stringify(result) }], isError: !!result.error };
    });
    queue = work.catch(() => {});
    return work;
  });
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: randomUUID, enableJsonResponse: true });
  const http = createServer((req, res) => {
    if (req.url !== '/mcp' || req.headers.host !== host || req.headers.origin ||
        req.headers.authorization !== `Bearer ${token}` || lifetime.aborted) {
      res.writeHead(403).end();
      return;
    }
    transport.handleRequest(req, res).catch(() => res.destroy());
  });
  let host;
  try {
    await protocol.connect(transport);
    http.listen(0, '127.0.0.1');
    await once(http, 'listening');
    host = `127.0.0.1:${http.address().port}`;
    return await run({ name: appMcpName, type: 'http', url: `http://${host}/mcp`, token,
      headers: [{ name: 'Authorization', value: `Bearer ${token}` }] });
  } finally {
    closed.abort();
    if (http.listening) {
      const stopped = once(http, 'close');
      http.close();
      http.closeAllConnections();
      await stopped;
    }
    await protocol.close();
    await queue;
  }
}
