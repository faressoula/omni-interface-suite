export type McpTransportType = 'streamable-http' | 'sse';

export interface McpServerDefinition {
  id: string;
  name: string;
  url: string;
  transport: McpTransportType;
  enabled: boolean;
}

export interface McpServerInput {
  name: string;
  url: string;
  transport: McpTransportType;
}

export interface McpServerStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export const MCP_SERVERS_STORAGE_KEY = 'omni.mcp-servers.v1';

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function validateMcpServerInput(input: McpServerInput): McpServerInput {
  const name = input.name.trim();
  if (!name || name.length > 120) {
    throw new Error('Server name must be between 1 and 120 characters.');
  }
  if (input.transport !== 'streamable-http' && input.transport !== 'sse') {
    throw new Error('Choose a supported MCP transport.');
  }

  let url: URL;
  try {
    url = new URL(input.url.trim());
  } catch {
    throw new Error('Enter a valid MCP server URL.');
  }
  if (
    (url.protocol !== 'http:' && url.protocol !== 'https:') ||
    !url.hostname ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  ) {
    throw new Error('Use an HTTP(S) URL without embedded credentials, query parameters, or fragments.');
  }

  return { name, url: url.toString(), transport: input.transport };
}

export function parseMcpServers(value: unknown): McpServerDefinition[] {
  if (!Array.isArray(value)) throw new Error('Saved MCP servers must be an array.');
  const ids = new Set<string>();
  return value.map((item, index) => {
    if (!isObject(item)) throw new Error(`MCP server ${index + 1} must be an object.`);
    const id = typeof item.id === 'string' ? item.id.trim() : '';
    if (!id || ids.has(id)) throw new Error(`MCP server ${index + 1} has a missing or duplicate identifier.`);
    ids.add(id);
    if (typeof item.enabled !== 'boolean') {
      throw new Error(`MCP server ${index + 1} has an invalid enabled state.`);
    }
    if (
      typeof item.name !== 'string' ||
      typeof item.url !== 'string' ||
      (item.transport !== 'streamable-http' && item.transport !== 'sse')
    ) {
      throw new Error(`MCP server ${index + 1} is missing required fields.`);
    }
    const input = validateMcpServerInput({
      name: item.name,
      url: item.url,
      transport: item.transport,
    });
    return { id, ...input, enabled: item.enabled };
  });
}

export function loadMcpServers(storage: McpServerStorage): McpServerDefinition[] {
  const saved = storage.getItem(MCP_SERVERS_STORAGE_KEY);
  if (saved === null) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(saved);
  } catch {
    throw new Error('Saved MCP server settings are not valid JSON.');
  }
  return parseMcpServers(parsed);
}

export function saveMcpServers(
  storage: McpServerStorage,
  servers: McpServerDefinition[]
): void {
  storage.setItem(MCP_SERVERS_STORAGE_KEY, JSON.stringify(parseMcpServers(servers)));
}
