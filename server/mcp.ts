import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { hash } from './store.ts';
// V1 supports explicitly configured HTTP MCP servers. No model-controlled commands.
export class MCPRegistry {
  [key: string]: any;
  constructor(store) {
    this.store = store;
    this.clients = new Map();
    this.catalogs = new Map();
  }
  definition(workspace, name) {
    return (this.catalogs.get(workspace) || []).find((x) => x.name === name);
  }
  list(workspace) {
    return this.catalogs.get(workspace) || [];
  }
  async connect(workspace, url) {
    const parsed = new URL(url);
    if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password)
      throw Error('MCP 地址必须是 HTTP(S)，不支持 URL 内嵌凭据');
    const client = new Client({ name: 'PiCore', version: '0.1.0' }, { capabilities: {} });
    let result;
    try {
      await client.connect(new StreamableHTTPClientTransport(parsed));
      result = await client.listTools();
    } catch (error) {
      await client.close().catch(() => {});
      throw error;
    }
    const previous = this.clients.get(workspace);
    this.clients.set(workspace, client);
    this.catalogs.set(
      workspace,
      result.tools.map((t) => ({
        name: `mcp_${t.name}`,
        remoteName: t.name,
        description: t.description || t.name,
        parameters: t.inputSchema,
        authorization: hash(JSON.stringify([parsed.href, t.name, t.description, t.inputSchema])),
      })),
    );
    await previous?.close().catch(() => {});
    return this.list(workspace);
  }
  async call(workspace, name, args, expected) {
    const definition = this.definition(workspace, name);
    if (!definition) throw Error('MCP 未连接');
    if (definition !== expected) throw Error('MCP 工具或连接已变更，请重新提交任务。');
    return this.clients.get(workspace).callTool({ name: definition.remoteName, arguments: args });
  }
  async close() {
    await Promise.allSettled([...this.clients.values()].map((c) => c.close()));
  }
}
