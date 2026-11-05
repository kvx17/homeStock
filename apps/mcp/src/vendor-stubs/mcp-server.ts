/** Runtime-unused type stub so tsc does not load the heavy MCP SDK types. */
export class McpServer {
  constructor(_info: { name: string; version: string }, _options?: unknown) {}
  registerTool(_name: string, _config: unknown, _cb: (...args: any[]) => any): unknown {
    return undefined;
  }
  registerResource(
    _name: string,
    _uri: string,
    _config: unknown,
    _cb: (...args: any[]) => any,
  ): unknown {
    return undefined;
  }
  registerPrompt(_name: string, _config: unknown, _cb: (...args: any[]) => any): unknown {
    return undefined;
  }
  async connect(_transport: unknown): Promise<void> {}
  async close(): Promise<void> {}
}
