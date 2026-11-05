import express, { type Request, type Response } from 'express';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { HomeStockApi } from './api';
import { createHomeStockMcp } from './server';

const host = process.env.MCP_HOST || '0.0.0.0';
const port = Number(process.env.MCP_PORT || 3100);
const apiUrl = process.env.HOMESTOCK_API_URL || 'http://127.0.0.1:3000/api';

const app = express();
app.use(express.json({ limit: '2mb' }));

app.get('/healthz', (_req, res) => {
  res.json({ ok: true, apiUrl });
});

function requireBearer(req: Request, res: Response): string | null {
  const header = req.header('authorization') || req.header('Authorization');
  if (!header || !header.toLowerCase().startsWith('bearer ')) {
    res.status(401).json({
      jsonrpc: '2.0',
      error: { code: -32001, message: 'Authorization Bearer token required' },
      id: null,
    });
    return null;
  }
  return header;
}

async function handleMcp(req: Request, res: Response) {
  const authorization = requireBearer(req, res);
  if (!authorization) return;

  const api = new HomeStockApi(apiUrl, authorization);
  const server = createHomeStockMcp(api);
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
  });

  try {
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  } catch (err) {
    console.error('MCP request failed', err);
    if (!res.headersSent) {
      res.status(500).json({
        jsonrpc: '2.0',
        error: { code: -32603, message: 'Internal server error' },
        id: null,
      });
    }
  } finally {
    res.on('close', () => {
      void transport.close();
      void server.close();
    });
  }
}

app.post('/mcp', (req, res) => {
  void handleMcp(req, res);
});

app.get('/mcp', (req, res) => {
  void handleMcp(req, res);
});

app.delete('/mcp', (req, res) => {
  void handleMcp(req, res);
});

app.listen(port, host, () => {
  console.log(`HomeStock MCP listening on http://${host}:${port}/mcp`);
  console.log(`Forwarding to Nest API at ${apiUrl}`);
});
