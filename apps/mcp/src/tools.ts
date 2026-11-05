import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { errorResult, HomeStockApi, textResult } from './api';
import {
  compactAlerts,
  compactContainers,
  compactFind,
  compactItem,
  compactLots,
  compactProduct,
  compactShopping,
} from './format';

const units = z.enum(['piece', 'g', 'kg', 'ml', 'l', 'pack']);

export function registerTools(server: McpServer, api: HomeStockApi) {
  server.registerTool(
    'get_shopping_list',
    {
      description: 'List open shopping items with market names when set.',
      inputSchema: {},
    },
    async () => {
      try {
        const [items, markets] = await Promise.all([
          api.get<unknown[]>('shopping'),
          api.get<unknown[]>('markets'),
        ]);
        return textResult(compactShopping(Array.isArray(items) ? items : [], Array.isArray(markets) ? markets : []));
      } catch (e) {
        return errorResult(e);
      }
    },
  );

  server.registerTool(
    'get_alerts',
    {
      description: 'Expiring lots and low-stock products (inbox).',
      inputSchema: {
        days: z.number().int().positive().optional().describe('Expiry window in days (default 7)'),
      },
    },
    async ({ days }) => {
      try {
        const inbox = await api.get<Record<string, unknown>>('inbox', { days });
        return textResult(compactAlerts(inbox ?? {}));
      } catch (e) {
        return errorResult(e);
      }
    },
  );

  server.registerTool(
    'find',
    {
      description: 'Search food, places, house items, and shopping by text or barcode.',
      inputSchema: {
        q: z.string().min(1).describe('Search query or barcode'),
      },
    },
    async ({ q }) => {
      try {
        const result = await api.get<Record<string, unknown>>('search', { q });
        return textResult(compactFind(result ?? {}));
      } catch (e) {
        return errorResult(e);
      }
    },
  );

  server.registerTool(
    'get_product',
    {
      description: 'Get a product by id.',
      inputSchema: { id: z.string().min(1) },
    },
    async ({ id }) => {
      try {
        const p = await api.get<Record<string, unknown>>(`products/${id}`);
        return textResult(compactProduct(p ?? {}));
      } catch (e) {
        return errorResult(e);
      }
    },
  );

  server.registerTool(
    'list_stock_in_place',
    {
      description: 'List stock lots in a container (place).',
      inputSchema: {
        containerId: z.string().min(1).describe('Container id'),
      },
    },
    async ({ containerId }) => {
      try {
        const lots = await api.get<unknown[]>('stock/lots', { containerId });
        return textResult(compactLots(Array.isArray(lots) ? lots : []));
      } catch (e) {
        return errorResult(e);
      }
    },
  );

  server.registerTool(
    'list_containers',
    {
      description: 'List rooms and containers (places) in the household.',
      inputSchema: {},
    },
    async () => {
      try {
        const [containers, rooms] = await Promise.all([
          api.get<unknown[]>('containers'),
          api.get<unknown[]>('rooms'),
        ]);
        return textResult(
          compactContainers(
            Array.isArray(containers) ? containers : [],
            Array.isArray(rooms) ? rooms : [],
          ),
        );
      } catch (e) {
        return errorResult(e);
      }
    },
  );

  server.registerTool(
    'add_to_shopping',
    {
      description: 'Add an item to the shopping list (label and/or productId).',
      inputSchema: {
        label: z.string().min(1).optional(),
        productId: z.string().optional(),
        quantity: z.number().positive().optional(),
        unit: units.optional(),
        marketId: z.string().optional(),
      },
    },
    async (args) => {
      try {
        const created = await api.post('shopping', args);
        return textResult(created);
      } catch (e) {
        return errorResult(e);
      }
    },
  );

  server.registerTool(
    'update_shopping_item',
    {
      description: 'Update quantity, market, or label on a shopping item.',
      inputSchema: {
        id: z.string().min(1),
        quantity: z.number().positive().optional(),
        marketId: z.string().nullable().optional(),
        label: z.string().min(1).optional(),
      },
    },
    async ({ id, ...body }) => {
      try {
        return textResult(await api.patch(`shopping/${id}`, body));
      } catch (e) {
        return errorResult(e);
      }
    },
  );

  server.registerTool(
    'check_shopping_item',
    {
      description: 'Check or uncheck a shopping list item.',
      inputSchema: {
        id: z.string().min(1),
        checked: z.boolean().describe('true to check, false to uncheck'),
      },
    },
    async ({ id, checked }) => {
      try {
        const path = checked ? `shopping/${id}/check` : `shopping/${id}/uncheck`;
        return textResult(await api.post(path));
      } catch (e) {
        return errorResult(e);
      }
    },
  );

  server.registerTool(
    'remove_shopping_item',
    {
      description: 'Delete a shopping list item.',
      inputSchema: { id: z.string().min(1) },
    },
    async ({ id }) => {
      try {
        return textResult(await api.delete(`shopping/${id}`));
      } catch (e) {
        return errorResult(e);
      }
    },
  );

  server.registerTool(
    'mark_bought',
    {
      description: 'Mark a shopping item bought and optionally add stock.',
      inputSchema: {
        id: z.string().min(1),
        quantity: z.number().positive().optional(),
        unit: units.optional(),
        containerId: z.string().nullable().optional(),
        expiresOn: z.string().optional().describe('YYYY-MM-DD'),
        marketId: z.string().optional(),
        priceCents: z.number().int().nonnegative().optional(),
      },
    },
    async ({ id, ...body }) => {
      try {
        return textResult(await api.post(`shopping/${id}/bought`, body));
      } catch (e) {
        return errorResult(e);
      }
    },
  );

  server.registerTool(
    'add_shortages',
    {
      description: 'Add low-stock / shortage products to the shopping list.',
      inputSchema: {},
    },
    async () => {
      try {
        return textResult(await api.post('shopping/add-shortages'));
      } catch (e) {
        return errorResult(e);
      }
    },
  );

  server.registerTool(
    'add_stock',
    {
      description:
        'Add stock by barcode and/or productId/name. Hermes can paste a scanned barcode here.',
      inputSchema: {
        barcode: z.string().optional(),
        productId: z.string().optional(),
        name: z.string().optional(),
        quantity: z.number().positive().optional(),
        unit: units.optional(),
        containerId: z.string().nullable().optional(),
        expiresOn: z.string().optional(),
        openedOn: z.string().optional(),
        marketId: z.string().optional(),
        priceCents: z.number().int().nonnegative().optional(),
      },
    },
    async (args) => {
      try {
        return textResult(await api.post('stock/add', args));
      } catch (e) {
        return errorResult(e);
      }
    },
  );

  server.registerTool(
    'consume_stock',
    {
      description: 'Consume or waste quantity from a stock lot.',
      inputSchema: {
        lotId: z.string().min(1),
        quantity: z.number().positive().optional(),
        reason: z.enum(['consume', 'waste']).optional(),
        note: z.string().optional(),
      },
    },
    async ({ lotId, ...body }) => {
      try {
        return textResult(await api.post(`stock/lots/${lotId}/consume`, body));
      } catch (e) {
        return errorResult(e);
      }
    },
  );

  server.registerTool(
    'update_lot',
    {
      description: 'Update a lot expiry date and/or container placement.',
      inputSchema: {
        lotId: z.string().min(1),
        expiresOn: z.string().nullable().optional(),
        containerId: z.string().nullable().optional(),
      },
    },
    async ({ lotId, ...body }) => {
      try {
        return textResult(await api.patch(`stock/lots/${lotId}`, body));
      } catch (e) {
        return errorResult(e);
      }
    },
  );

  server.registerTool(
    'create_product',
    {
      description: 'Create a household product.',
      inputSchema: {
        name: z.string().min(1),
        barcode: z.string().optional(),
        brand: z.string().optional(),
        description: z.string().optional(),
        minQuantity: z.number().nonnegative().optional(),
        unit: units.optional(),
        defaultContainerId: z.string().optional(),
        marketIds: z.array(z.string()).optional(),
      },
    },
    async (args) => {
      try {
        const p = await api.post<Record<string, unknown>>('products', args);
        return textResult(compactProduct(p ?? {}));
      } catch (e) {
        return errorResult(e);
      }
    },
  );

  server.registerTool(
    'update_product',
    {
      description: 'Update a product.',
      inputSchema: {
        id: z.string().min(1),
        name: z.string().min(1).optional(),
        brand: z.string().nullable().optional(),
        description: z.string().nullable().optional(),
        barcode: z.string().nullable().optional(),
        minQuantity: z.number().nonnegative().optional(),
        unit: units.optional(),
        defaultContainerId: z.string().nullable().optional(),
        marketIds: z.array(z.string()).optional(),
      },
    },
    async ({ id, ...body }) => {
      try {
        const p = await api.patch<Record<string, unknown>>(`products/${id}`, body);
        return textResult(compactProduct(p ?? {}));
      } catch (e) {
        return errorResult(e);
      }
    },
  );

  server.registerTool(
    'lookup_barcode',
    {
      description: 'Look up a barcode in household products and Open Food Facts.',
      inputSchema: {
        barcode: z.string().min(1),
        refresh: z.boolean().optional(),
      },
    },
    async ({ barcode, refresh }) => {
      try {
        return textResult(
          await api.get('products/lookup', {
            barcode,
            refresh: refresh ? '1' : undefined,
          }),
        );
      } catch (e) {
        return errorResult(e);
      }
    },
  );

  server.registerTool(
    'get_item',
    {
      description: 'Get a house item by id.',
      inputSchema: { id: z.string().min(1) },
    },
    async ({ id }) => {
      try {
        const item = await api.get<Record<string, unknown>>(`items/${id}`);
        return textResult(compactItem(item ?? {}));
      } catch (e) {
        return errorResult(e);
      }
    },
  );

  server.registerTool(
    'create_item',
    {
      description: 'Create a house item in a container.',
      inputSchema: {
        containerId: z.string().min(1),
        name: z.string().min(1),
        tags: z.array(z.string()).optional(),
        notes: z.string().optional(),
        attributes: z.record(z.unknown()).optional(),
      },
    },
    async (args) => {
      try {
        const item = await api.post<Record<string, unknown>>('items', args);
        return textResult(compactItem(item ?? {}));
      } catch (e) {
        return errorResult(e);
      }
    },
  );

  server.registerTool(
    'update_item',
    {
      description: 'Update a house item.',
      inputSchema: {
        id: z.string().min(1),
        name: z.string().min(1).optional(),
        tags: z.array(z.string()).optional(),
        notes: z.string().nullable().optional(),
        attributes: z.record(z.unknown()).optional(),
        containerId: z.string().optional(),
      },
    },
    async ({ id, ...body }) => {
      try {
        const item = await api.patch<Record<string, unknown>>(`items/${id}`, body);
        return textResult(compactItem(item ?? {}));
      } catch (e) {
        return errorResult(e);
      }
    },
  );

  server.registerTool(
    'delete_item',
    {
      description: 'Delete a house item.',
      inputSchema: { id: z.string().min(1) },
    },
    async ({ id }) => {
      try {
        return textResult(await api.delete(`items/${id}`));
      } catch (e) {
        return errorResult(e);
      }
    },
  );
}
