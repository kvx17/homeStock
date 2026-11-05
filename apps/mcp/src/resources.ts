import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { HomeStockApi } from './api';
import { compactAlerts, compactShopping } from './format';

export function registerResources(server: McpServer, api: HomeStockApi) {
  server.registerResource(
    'shopping',
    'homestock://shopping',
    {
      description: 'Current shopping list with market names',
      mimeType: 'application/json',
    },
    async () => {
      const [items, markets] = await Promise.all([
        api.get<unknown[]>('shopping'),
        api.get<unknown[]>('markets'),
      ]);
      const payload = compactShopping(
        Array.isArray(items) ? items : [],
        Array.isArray(markets) ? markets : [],
      );
      return {
        contents: [
          {
            uri: 'homestock://shopping',
            mimeType: 'application/json',
            text: JSON.stringify(payload, null, 2),
          },
        ],
      };
    },
  );

  server.registerResource(
    'inbox',
    'homestock://inbox',
    {
      description: 'Expiring lots and low-stock alerts',
      mimeType: 'application/json',
    },
    async () => {
      const inbox = await api.get<Record<string, unknown>>('inbox', { days: 7 });
      const payload = compactAlerts(inbox ?? {});
      return {
        contents: [
          {
            uri: 'homestock://inbox',
            mimeType: 'application/json',
            text: JSON.stringify(payload, null, 2),
          },
        ],
      };
    },
  );
}
