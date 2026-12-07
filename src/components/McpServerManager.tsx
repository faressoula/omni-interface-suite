import React, { FormEvent, useEffect, useRef, useState } from 'react';
import type { Client } from '@modelcontextprotocol/sdk/client/index.js';
import {
  loadMcpServers,
  McpServerDefinition,
  McpServerInput,
  McpTransportType,
  saveMcpServers,
  validateMcpServerInput,
} from '../state/mcpServerRegistry';

type ConnectionStatus = 'not_connected' | 'connected' | 'error';

interface ToolSummary {
  name: string;
  description?: string;
}

interface ConnectionState {
  status: ConnectionStatus;
  tools: ToolSummary[];
  error?: string;
}

interface ActiveConnection {
  client: Client;
  generation: number;
}

interface InitialRegistry {
  servers: McpServerDefinition[];
  error: string | null;
}

function createId(): string {
  return globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function initialRegistry(): InitialRegistry {
  try {
    return { servers: loadMcpServers(window.localStorage), error: null };
  } catch (error) {
    return {
      servers: [],
      error: error instanceof Error ? error.message : 'Saved MCP server settings could not be opened.',
    };
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'The MCP server connection failed.';
}

async function listAllTools(client: Client): Promise<ToolSummary[]> {
  const tools: ToolSummary[] = [];
  const cursors = new Set<string>();
  let cursor: string | undefined;

  for (let pageNumber = 0; pageNumber < 100; pageNumber += 1) {
    const page = await client.listTools(cursor ? { cursor } : undefined);
    tools.push(
      ...page.tools.map((tool) => ({
        name: tool.name,
        ...(tool.description ? { description: tool.description } : {}),
      }))
    );
    if (!page.nextCursor) return tools;
    if (cursors.has(page.nextCursor)) {
      throw new Error('The MCP server returned a repeated tool-list cursor.');
    }
    cursors.add(page.nextCursor);
    cursor = page.nextCursor;
  }
  throw new Error('The MCP server returned more than 100 pages of tools.');
}

async function createClient(server: McpServerDefinition) {
  const { Client: McpClient } = await import('@modelcontextprotocol/sdk/client/index.js');
  const client = new McpClient({ name: 'Omni Interface Suite', version: '1.1.0' });
  const url = new URL(server.url);
  if (server.transport === 'streamable-http') {
    const { StreamableHTTPClientTransport } = await import(
      '@modelcontextprotocol/sdk/client/streamableHttp.js'
    );
    return { client, transport: new StreamableHTTPClientTransport(url) };
  }
  const { SSEClientTransport } = await import('@modelcontextprotocol/sdk/client/sse.js');
  return { client, transport: new SSEClientTransport(url) };
}

export function McpServerManager() {
  const [initial] = useState(initialRegistry);
  const [servers, setServers] = useState(initial.servers);
  const [registryError, setRegistryError] = useState<string | null>(initial.error);
  const [connectionStates, setConnectionStates] = useState<Record<string, ConnectionState>>({});
  const [connectingIds, setConnectingIds] = useState<Set<string>>(new Set());
  const [formError, setFormError] = useState<string | null>(null);
  const [serverName, setServerName] = useState('');
  const [serverUrl, setServerUrl] = useState('');
  const [transportType, setTransportType] = useState<McpTransportType>('streamable-http');
  const activeConnections = useRef(new Map<string, ActiveConnection>());
  const generations = useRef(new Map<string, number>());

  const nextGeneration = (id: string): number => {
    const generation = (generations.current.get(id) ?? 0) + 1;
    generations.current.set(id, generation);
    return generation;
  };

  const isCurrent = (id: string, generation: number): boolean =>
    generations.current.get(id) === generation;

  const updateConnection = (id: string, state: ConnectionState) => {
    setConnectionStates((previous) => ({ ...previous, [id]: state }));
  };

  const persistServers = (next: McpServerDefinition[]): boolean => {
    try {
      saveMcpServers(window.localStorage, next);
      setServers(next);
      setRegistryError(null);
      return true;
    } catch (error) {
      setRegistryError(errorMessage(error));
      return false;
    }
  };

  const closeConnection = async (id: string): Promise<void> => {
    const generation = nextGeneration(id);
    const active = activeConnections.current.get(id);
    activeConnections.current.delete(id);
    setConnectingIds((previous) => {
      const next = new Set(previous);
      next.delete(id);
      return next;
    });
    updateConnection(id, { status: 'not_connected', tools: [] });
    if (active) {
      try {
        await active.client.close();
      } catch (error) {
        if (isCurrent(id, generation)) {
          updateConnection(id, { status: 'error', tools: [], error: errorMessage(error) });
        }
      }
    }
  };

  const connectServer = async (server: McpServerDefinition): Promise<void> => {
    if (!server.enabled || registryError) return;
    await closeConnection(server.id);
    const generation = nextGeneration(server.id);
    setConnectingIds((previous) => new Set(previous).add(server.id));
    updateConnection(server.id, { status: 'not_connected', tools: [] });
    let client: Client | null = null;
    try {
      const created = await createClient(server);
      client = created.client;
      if (!isCurrent(server.id, generation)) {
        await client.close();
        return;
      }
      const connectionClient = client;
      activeConnections.current.set(server.id, { client: connectionClient, generation });
      connectionClient.onclose = () => {
        if (activeConnections.current.get(server.id)?.client === connectionClient) {
          activeConnections.current.delete(server.id);
        }
        if (isCurrent(server.id, generation)) {
          updateConnection(server.id, { status: 'not_connected', tools: [] });
        }
      };
      connectionClient.onerror = (error) => {
        if (isCurrent(server.id, generation)) {
          updateConnection(server.id, { status: 'error', tools: [], error: error.message });
        }
      };

      await connectionClient.connect(created.transport);
      const tools = await listAllTools(connectionClient);
      if (!isCurrent(server.id, generation)) {
        await connectionClient.close();
        return;
      }
      activeConnections.current.set(server.id, { client: connectionClient, generation });
      updateConnection(server.id, { status: 'connected', tools });
    } catch (error) {
      if (isCurrent(server.id, generation)) {
        updateConnection(server.id, {
          status: 'error',
          tools: [],
          error: errorMessage(error),
        });
      }
      if (client) {
        try {
          await client.close();
        } catch (closeError) {
          if (isCurrent(server.id, generation)) {
            updateConnection(server.id, {
              status: 'error',
              tools: [],
              error: `${errorMessage(error)}; closing the failed connection also failed: ${errorMessage(closeError)}`,
            });
          }
        }
      }
    } finally {
      if (isCurrent(server.id, generation)) {
        setConnectingIds((previous) => {
          const next = new Set(previous);
          next.delete(server.id);
          return next;
        });
      }
    }
  };

  const updateServer = (server: McpServerDefinition, enabled: boolean) => {
    const next = servers.map((item) => (item.id === server.id ? { ...item, enabled } : item));
    if (persistServers(next)) {
      if (!enabled) void closeConnection(server.id);
      else void connectServer({ ...server, enabled });
    }
  };

  const removeServer = (server: McpServerDefinition) => {
    if (server.enabled) return;
    const next = servers.filter((item) => item.id !== server.id);
    if (persistServers(next)) {
      setConnectionStates((previous) => {
        const remaining = { ...previous };
        delete remaining[server.id];
        return remaining;
      });
    }
  };

  const submitServer = (event: FormEvent) => {
    event.preventDefault();
    setFormError(null);
    let input: McpServerInput;
    try {
      input = validateMcpServerInput({
        name: serverName,
        url: serverUrl,
        transport: transportType,
      });
    } catch (error) {
      setFormError(errorMessage(error));
      return;
    }
    const next = [
      ...servers,
      { id: createId(), ...input, enabled: false },
    ];
    if (persistServers(next)) {
      setServerName('');
      setServerUrl('');
    }
  };

  const selectTransport = (value: string) => {
    if (value === 'streamable-http' || value === 'sse') setTransportType(value);
  };

  useEffect(
    () => () => {
      for (const id of generations.current.keys()) {
        nextGeneration(id);
      }
      for (const [id, active] of activeConnections.current) {
        activeConnections.current.delete(id);
        void active.client.close().catch((error: unknown) => {
          console.error('Could not close the MCP connection during cleanup.', error);
        });
      }
    },
    []
  );

  return (
    <section className="creative-columns mcp-workspace" aria-label="MCP server connections">
      <div className="creative-panel">
        <div className="omni-section-heading">
          <div>
            <h3>Registered MCP servers</h3>
            <p>Enable a trusted server, then connect to inspect its available tools.</p>
          </div>
          <span>{servers.length}</span>
        </div>
        {registryError && (
          <div className="omni-alert" role="alert">
            <strong>Server settings unavailable.</strong> {registryError} Changes are disabled to protect saved settings.
          </div>
        )}
        {servers.length === 0 ? (
          <p className="omni-empty">No MCP servers registered.</p>
        ) : (
          <div className="creative-list">
            {servers.map((server) => {
              const connection = connectionStates[server.id] ?? {
                status: 'not_connected' as const,
                tools: [],
              };
              const pending = connectingIds.has(server.id);
              const statusLabel = connection.status === 'not_connected'
                ? 'Not connected'
                : connection.status === 'connected'
                  ? 'Connected'
                  : 'Error';
              return (
                <article className="creative-mcp-server" key={server.id}>
                  <div className="omni-section-heading">
                    <div>
                      <strong>{server.name}</strong>
                      <span className={`creative-status status-${connection.status}`}>{statusLabel}</span>
                    </div>
                    <span>{server.transport === 'sse' ? 'SSE' : 'Streamable HTTP'}</span>
                  </div>
                  <p className="mcp-server-url">{server.url}</p>
                  <p className="mcp-server-enabled">Server {server.enabled ? 'enabled' : 'disabled'}</p>
                  {connection.error && <p className="mcp-server-error" role="alert">{connection.error}</p>}
                  <div className="omni-button-row">
                    {!server.enabled ? (
                      <>
                        <button type="button" disabled={Boolean(registryError)} onClick={() => updateServer(server, true)}>
                          Enable & connect
                        </button>
                        <button type="button" disabled={Boolean(registryError)} onClick={() => removeServer(server)}>
                          Remove
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          disabled={Boolean(registryError) || pending}
                          onClick={() => void connectServer(server)}
                        >
                          {pending ? 'Connecting…' : connection.status === 'connected' ? 'Reconnect' : 'Connect'}
                        </button>
                        <button
                          type="button"
                          disabled={Boolean(registryError)}
                          onClick={() => updateServer(server, false)}
                        >
                          Disable
                        </button>
                        {connection.status === 'connected' && (
                          <button type="button" onClick={() => void closeConnection(server.id)}>
                            Disconnect
                          </button>
                        )}
                      </>
                    )}
                  </div>
                  {connection.status === 'connected' && (
                    <div className="mcp-tool-list">
                      <h4>Available tools ({connection.tools.length})</h4>
                      {connection.tools.length === 0 ? (
                        <p className="omni-empty">This server exposes no tools.</p>
                      ) : (
                        <ul>
                          {connection.tools.map((tool) => (
                            <li key={tool.name}>
                              <code>{tool.name}</code>
                              {tool.description && <span>{tool.description}</span>}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
        <div className="creative-connection-banner">
          <strong>Connection scope</strong>
          <span>
            Omni only initializes the server and requests its tool list; it does not execute tools.
            No authentication settings are configured. The server must be reachable from this browser
            and allow cross-origin requests (CORS).
          </span>
        </div>
      </div>
      <div className="creative-panel">
        <form className="creative-form" onSubmit={submitServer}>
          <h3>Add MCP server</h3>
          <label className="omni-field">
            Server name
            <input
              value={serverName}
              onChange={(event) => setServerName(event.target.value)}
              maxLength={120}
              required
              disabled={Boolean(registryError)}
            />
          </label>
          <label className="omni-field">
            Server URL
            <input
              type="url"
              value={serverUrl}
              onChange={(event) => setServerUrl(event.target.value)}
              placeholder="https://example.com/mcp"
              required
              disabled={Boolean(registryError)}
            />
          </label>
          <label className="omni-field">
            Transport type
            <select
              value={transportType}
              onChange={(event) => selectTransport(event.target.value)}
              disabled={Boolean(registryError)}
            >
              <option value="streamable-http">Streamable HTTP</option>
              <option value="sse">Server-Sent Events (SSE)</option>
            </select>
          </label>
          {formError && <p className="mcp-server-error" role="alert">{formError}</p>}
          <button type="submit" disabled={Boolean(registryError)}>Add server</button>
          <p className="creative-connection-note">
            Server URLs and enabled state are saved in this browser. Live status and tool lists are
            session-only and reset to Not connected when the page reloads.
          </p>
        </form>
      </div>
    </section>
  );
}
