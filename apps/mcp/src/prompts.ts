import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { HomeStockApi } from './api';
import { compactAlerts, compactShopping } from './format';

export function registerPrompts(server: McpServer, api: HomeStockApi) {
  server.registerPrompt(
    'weekly_kitchen_briefing',
    {
      description:
        'Summarize shopping list, expiry alerts, and low stock for a weekly kitchen briefing.',
    },
    async () => {
      const [items, markets, inbox] = await Promise.all([
        api.get<unknown[]>('shopping'),
        api.get<unknown[]>('markets'),
        api.get<Record<string, unknown>>('inbox', { days: 7 }),
      ]);
      const shopping = compactShopping(
        Array.isArray(items) ? items : [],
        Array.isArray(markets) ? markets : [],
      );
      const alerts = compactAlerts(inbox ?? {});
      const context = JSON.stringify({ shopping, alerts }, null, 2);
      return {
        messages: [
          {
            role: 'user' as const,
            content: {
              type: 'text' as const,
              text: [
                'Prepare a concise weekly kitchen briefing for this household.',
                'Cover: (1) what to buy from the shopping list, (2) what expires soon,',
                '(3) what is low stock, (4) 2–3 practical suggestions for using food before it expires.',
                'Use only the data below; do not invent stock that is not listed.',
                '',
                context,
              ].join('\n'),
            },
          },
        ],
      };
    },
  );
}
