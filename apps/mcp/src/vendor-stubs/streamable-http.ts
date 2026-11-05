/** Runtime-unused type stub so tsc does not load the heavy MCP SDK types. */
export class StreamableHTTPServerTransport {
  constructor(_opts: { sessionIdGenerator: undefined | (() => string) }) {}
  async handleRequest(_req: unknown, _res: unknown, _body?: unknown): Promise<void> {}
  async close(): Promise<void> {}
}
