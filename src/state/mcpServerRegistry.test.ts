import { describe, expect, it } from 'vitest';
import {
  loadMcpServers,
  MCP_SERVERS_STORAGE_KEY,
  McpServerStorage,
  parseMcpServers,
  saveMcpServers,
  validateMcpServerInput,
} from './mcpServerRegistry';

class MemoryStorage implements McpServerStorage {
  private readonly values = new Map<string, string>();

  getItem(key: string): string | null {
    return this.values.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    this.values.set(key, value);
  }
}

describe('MCP server registry', () => {
  it('validates and persistently restores enabled server definitions', () => {
    const storage = new MemoryStorage();
    const server = {
      id: 'mcp-design',
      ...validateMcpServerInput({
        name: 'Design tools',
        url: 'https://mcp.example.test/api',
        transport: 'streamable-http',
      }),
      enabled: true,
    };

    saveMcpServers(storage, [server]);

    expect(loadMcpServers(storage)).toEqual([server]);
    expect(storage.getItem(MCP_SERVERS_STORAGE_KEY)).toContain('"enabled":true');
  });

  it('accepts legacy SSE endpoints and normalizes names and URLs', () => {
    expect(
      validateMcpServerInput({
        name: '  Local tools ',
        url: 'http://localhost:3000/sse',
        transport: 'sse',
      })
    ).toEqual({
      name: 'Local tools',
      url: 'http://localhost:3000/sse',
      transport: 'sse',
    });
  });

  it('rejects unsafe or incomplete endpoints and corrupted registries', () => {
    expect(() =>
      validateMcpServerInput({
        name: 'Bad endpoint',
        url: 'file:///etc/passwd',
        transport: 'streamable-http',
      })
    ).toThrow('HTTP(S) URL');
    expect(() =>
      validateMcpServerInput({
        name: 'Embedded token',
        url: 'https://user:token@mcp.example.test/',
        transport: 'streamable-http',
      })
    ).toThrow('embedded credentials');
    expect(() =>
      parseMcpServers([
        {
          id: 'same',
          name: 'One',
          url: 'https://mcp.example.test',
          transport: 'sse',
          enabled: true,
        },
        {
          id: 'same',
          name: 'Two',
          url: 'https://mcp2.example.test',
          transport: 'sse',
          enabled: false,
        },
      ])
    ).toThrow('duplicate identifier');
  });
});
