import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { HomeStockApi } from './api';
import { registerPrompts } from './prompts';
import { registerResources } from './resources';
import { registerTools } from './tools';

export function createHomeStockMcp(api: HomeStockApi): McpServer {
  const server = new McpServer({
    name: 'homestock',
    version: '1.0.0',
  });
  registerTools(server, api);
  registerResources(server, api);
  registerPrompts(server, api);
  return server;
}
