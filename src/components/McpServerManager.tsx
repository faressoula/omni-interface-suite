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
import {
  MCP_CONNECTION_TIMEOUT_MS,
  MCP_MAX_CONNECTION_ATTEMPTS,
  MCP_REQUEST_TIMEOUT_MS,
  MCP_TOOL_CALL_TIMEOUT_MS,
  McpConnectionFailure,
  retryMcpOperation,
} from '../state/mcpConnection';
import type { CreativeProject } from '../state/productionWorkspace';
import {
  assertMcpInvocationConfirmed,
  finishMcpInvocation,
  loadMcpInvocationHistory,
  McpInvocation,
  recoverInterruptedMcpInvocations,
  saveMcpInvocationHistory,
  startMcpInvocation,
} from '../state/mcpInvocationHistory';

type ConnectionStatus = 'not_connected' | 'connected' | 'error';

interface ToolSummary {
  name: string;
  description?: string;
  inputSchema: unknown;
  annotations?: {
    title?: string;
    readOnlyHint?: boolean;
    destructiveHint?: boolean;
    openWorldHint?: boolean;
  };
  execution?: { taskSupport?: 'optional' | 'required' | 'forbidden' };
}

interface ConnectionState {
  status: ConnectionStatus;
  tools: ToolSummary[];
  error?: string;
  attemptCount: number;
  lastAttemptAt: string | null;
  lastConnectedAt: string | null;
  connectionDurationMs: number | null;
  lastHealthCheckAt: string | null;
  healthLatencyMs: number | null;
}

interface ActiveConnection {
  client: Client | null;
  controller: AbortController;
  generation: number;
}

interface InitialRegistry {
  servers: McpServerDefinition[];
  error: string | null;
}

interface InitialInvocationHistory {
  invocations: McpInvocation[];
  needsRecovery: boolean;
  error: string | null;
}

interface InvocationReview {
  serverId: string;
  serverName: string;
  projectId: string;
  projectName: string;
  toolName: string;
  arguments: Record<string, unknown>;
  toolMetadata: string;
}

interface McpServerManagerProps {
  projects: CreativeProject[];
}

function createId(prefix = 'mcp'): string {
  return globalThis.crypto?.randomUUID?.() ?? `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2)}`;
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

function initialInvocationHistory(): InitialInvocationHistory {
  try {
    const stored = loadMcpInvocationHistory(window.localStorage);
    const needsRecovery = stored.some((invocation) => invocation.status === 'running');
    return {
      invocations: recoverInterruptedMcpInvocations(stored, new Date().toISOString()),
      needsRecovery,
      error: null,
    };
  } catch (error) {
    return {
      invocations: [],
      needsRecovery: false,
      error: error instanceof Error ? error.message : 'Saved MCP invocation history could not be opened.',
    };
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'The MCP server connection failed.';
}

function toolRequestError(error: unknown): string {
  return error instanceof Error && error.message.trim()
    ? error.message
    : 'The MCP tool request failed.';
}

function formatJson(value: unknown): string {
  return JSON.stringify(value, null, 2) ?? String(value);
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function requiredToolArguments(schema: unknown): string[] {
  if (!isObject(schema) || !Array.isArray(schema.required)) return [];
  return schema.required.filter((value): value is string => typeof value === 'string');
}

function toolErrorMessage(result: unknown): string {
  if (isObject(result) && Array.isArray(result.content)) {
    const messages = result.content.flatMap((item) =>
      isObject(item) && item.type === 'text' && typeof item.text === 'string' ? [item.text] : []
    );
    const message = messages.join('\n');
    if (message.trim()) return message;
  }
  return 'The MCP server reported that the tool call failed.';
}

function abortError(): Error {
  const error = new Error('The MCP connection attempt was cancelled.');
  error.name = 'AbortError';
  return error;
}

function emptyConnectionState(): ConnectionState {
  return {
    status: 'not_connected',
    tools: [],
    attemptCount: 0,
    lastAttemptAt: null,
    lastConnectedAt: null,
    connectionDurationMs: null,
    lastHealthCheckAt: null,
    healthLatencyMs: null,
  };
}

async function listAllTools(client: Client, signal: AbortSignal): Promise<ToolSummary[]> {
  const tools: ToolSummary[] = [];
  const cursors = new Set<string>();
  let cursor: string | undefined;

  for (let pageNumber = 0; pageNumber < 100; pageNumber += 1) {
    const page = await client.listTools(
      cursor ? { cursor } : undefined,
      { timeout: MCP_REQUEST_TIMEOUT_MS, signal }
    );
    tools.push(
      ...page.tools.map((tool) => ({
        name: tool.name,
        ...(tool.description ? { description: tool.description } : {}),
        inputSchema: tool.inputSchema,
        ...(tool.annotations
          ? {
              annotations: {
                ...(tool.annotations.title ? { title: tool.annotations.title } : {}),
                ...(typeof tool.annotations.readOnlyHint === 'boolean'
                  ? { readOnlyHint: tool.annotations.readOnlyHint }
                  : {}),
                ...(typeof tool.annotations.destructiveHint === 'boolean'
                  ? { destructiveHint: tool.annotations.destructiveHint }
                  : {}),
                ...(typeof tool.annotations.openWorldHint === 'boolean'
                  ? { openWorldHint: tool.annotations.openWorldHint }
                  : {}),
              },
            }
          : {}),
        ...(tool.execution?.taskSupport
          ? { execution: { taskSupport: tool.execution.taskSupport } }
          : {}),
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

export function McpServerManager({ projects }: McpServerManagerProps) {
  const [initial] = useState(initialRegistry);
  const [servers, setServers] = useState(initial.servers);
  const [registryError, setRegistryError] = useState<string | null>(initial.error);
  const [connectionStates, setConnectionStates] = useState<Record<string, ConnectionState>>({});
  const [connectingIds, setConnectingIds] = useState<Set<string>>(new Set());
  const [pingingIds, setPingingIds] = useState<Set<string>>(new Set());
  const [formError, setFormError] = useState<string | null>(null);
  const [serverName, setServerName] = useState('');
  const [serverUrl, setServerUrl] = useState('');
  const [transportType, setTransportType] = useState<McpTransportType>('streamable-http');
  const [historyBoot] = useState(initialInvocationHistory);
  const [invocations, setInvocations] = useState(historyBoot.invocations);
  const [historyError, setHistoryError] = useState<string | null>(historyBoot.error);
  const [historyReady, setHistoryReady] = useState(!historyBoot.needsRecovery && !historyBoot.error);
  const [selectedProjectId, setSelectedProjectId] = useState(projects[0]?.id ?? '');
  const [selectedServerId, setSelectedServerId] = useState('');
  const [selectedToolName, setSelectedToolName] = useState('');
  const [argumentsDraft, setArgumentsDraft] = useState('{}');
  const [review, setReview] = useState<InvocationReview | null>(null);
  const [reviewAcknowledged, setReviewAcknowledged] = useState(false);
  const [invoking, setInvoking] = useState(false);
  const [runnerError, setRunnerError] = useState<string | null>(null);
  const [runnerNotice, setRunnerNotice] = useState<string | null>(null);
  const activeConnections = useRef(new Map<string, ActiveConnection>());
  const generations = useRef(new Map<string, number>());
  const invocationInProgress = useRef(false);

  useEffect(() => {
    if (historyBoot.error) return;
    try {
      if (historyBoot.needsRecovery) {
        saveMcpInvocationHistory(window.localStorage, historyBoot.invocations);
      }
      setHistoryReady(true);
    } catch (error) {
      setHistoryError(
        error instanceof Error
          ? `Interrupted calls were identified but recovery could not be saved: ${error.message}`
          : 'Interrupted calls were identified but recovery could not be saved.'
      );
    }
  }, [historyBoot]);

  useEffect(() => {
    if (!projects.some((project) => project.id === selectedProjectId)) {
      setSelectedProjectId(projects[0]?.id ?? '');
      setReview(null);
    }
  }, [projects, selectedProjectId]);

  const nextGeneration = (id: string): number => {
    const generation = (generations.current.get(id) ?? 0) + 1;
    generations.current.set(id, generation);
    return generation;
  };

  const isCurrent = (id: string, generation: number): boolean =>
    generations.current.get(id) === generation;

  const updateConnection = (id: string, patch: Partial<ConnectionState>) => {
    setConnectionStates((previous) => ({
      ...previous,
      [id]: { ...emptyConnectionState(), ...previous[id], ...patch },
    }));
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
    active?.controller.abort();
    setConnectingIds((previous) => {
      const next = new Set(previous);
      next.delete(id);
      return next;
    });
    updateConnection(id, { status: 'not_connected', tools: [], error: undefined });
    if (active?.client) {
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
    const controller = new AbortController();
    const startedAt = Date.now();
    const attemptedAt = new Date(startedAt).toISOString();
    let timedOut = false;
    let attemptCount = 0;
    const cleanupErrors: string[] = [];
    const timeout = window.setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, MCP_CONNECTION_TIMEOUT_MS);
    activeConnections.current.set(server.id, { client: null, controller, generation });
    setConnectingIds((previous) => new Set(previous).add(server.id));
    updateConnection(server.id, {
      status: 'not_connected',
      tools: [],
      error: undefined,
      attemptCount: 0,
      lastAttemptAt: attemptedAt,
      connectionDurationMs: null,
    });
    try {
      const { value, attempts } = await retryMcpOperation(
        async () => {
          const created = await createClient(server);
          const attemptClient = created.client;
          if (!isCurrent(server.id, generation) || controller.signal.aborted) {
            await attemptClient.close();
            throw abortError();
          }
          activeConnections.current.set(server.id, { client: attemptClient, controller, generation });
          let initialized = false;
          attemptClient.onclose = () => {
            if (activeConnections.current.get(server.id)?.client === attemptClient) {
              activeConnections.current.delete(server.id);
              if (isCurrent(server.id, generation)) {
                updateConnection(server.id, {
                  status: 'not_connected',
                  tools: [],
                  error: undefined,
                });
              }
            }
          };
          attemptClient.onerror = (error) => {
            if (
              initialized &&
              isCurrent(server.id, generation) &&
              activeConnections.current.get(server.id)?.client === attemptClient
            ) {
              updateConnection(server.id, { status: 'error', tools: [], error: error.message });
            }
          };

          try {
            await attemptClient.connect(created.transport, {
              timeout: MCP_REQUEST_TIMEOUT_MS,
              signal: controller.signal,
            });
            const tools = await listAllTools(attemptClient, controller.signal);
            if (!isCurrent(server.id, generation) || controller.signal.aborted) {
              await attemptClient.close();
              throw abortError();
            }
            initialized = true;
            return { client: attemptClient, tools };
          } catch (error) {
            if (activeConnections.current.get(server.id)?.client === attemptClient) {
              activeConnections.current.set(server.id, { client: null, controller, generation });
            }
            try {
              await attemptClient.close();
            } catch (closeError) {
              cleanupErrors.push(errorMessage(closeError));
            }
            throw error;
          }
        },
        controller.signal,
        (attempt) => {
          attemptCount = attempt;
          if (isCurrent(server.id, generation)) {
            updateConnection(server.id, {
              status: 'not_connected',
              tools: [],
              attemptCount: attempt,
              lastAttemptAt: new Date().toISOString(),
            });
          }
        }
      );
      if (!isCurrent(server.id, generation)) {
        await value.client.close();
        return;
      }
      activeConnections.current.set(server.id, { client: value.client, controller, generation });
      updateConnection(server.id, {
        status: 'connected',
        tools: value.tools,
        error: undefined,
        attemptCount: attempts,
        lastConnectedAt: new Date().toISOString(),
        connectionDurationMs: Date.now() - startedAt,
      });
    } catch (error) {
      if (isCurrent(server.id, generation)) {
        updateConnection(server.id, {
          status: 'error',
          tools: [],
          error: `${timedOut
            ? `Connection and tool discovery timed out after ${Math.round(MCP_CONNECTION_TIMEOUT_MS / 1000)} seconds.`
            : errorMessage(error)}${cleanupErrors.length ? ` Cleanup warning: ${cleanupErrors.join('; ')}` : ''}`,
          attemptCount: error instanceof McpConnectionFailure ? error.attempts : attemptCount,
          connectionDurationMs: Date.now() - startedAt,
        });
      }
      const active = activeConnections.current.get(server.id);
      if (active?.generation === generation) {
        activeConnections.current.delete(server.id);
      }
      if (active?.client) {
        try {
          await active.client.close();
        } catch (closeError) {
          if (isCurrent(server.id, generation)) {
            updateConnection(server.id, {
              error: `${errorMessage(error)}; closing the failed connection also failed: ${errorMessage(closeError)}`,
            });
          }
        }
      }
    } finally {
      window.clearTimeout(timeout);
      if (isCurrent(server.id, generation)) {
        setConnectingIds((previous) => {
          const next = new Set(previous);
          next.delete(server.id);
          return next;
        });
      }
    }
  };

  const checkServerHealth = async (serverId: string): Promise<void> => {
    const active = activeConnections.current.get(serverId);
    if (!active?.client || pingingIds.has(serverId)) return;
    const { client, controller, generation } = active;
    const startedAt = Date.now();
    const checkedAt = new Date(startedAt).toISOString();
    setPingingIds((previous) => new Set(previous).add(serverId));
    try {
      await client.ping({ timeout: MCP_REQUEST_TIMEOUT_MS, signal: controller.signal });
      if (isCurrent(serverId, generation) && activeConnections.current.get(serverId)?.client === client) {
        updateConnection(serverId, {
          status: 'connected',
          error: undefined,
          lastHealthCheckAt: checkedAt,
          healthLatencyMs: Date.now() - startedAt,
        });
      }
    } catch (error) {
      if (isCurrent(serverId, generation) && activeConnections.current.get(serverId)?.client === client) {
        updateConnection(serverId, {
          status: 'error',
          tools: [],
          error: `Health check failed: ${errorMessage(error)}`,
          lastHealthCheckAt: checkedAt,
          healthLatencyMs: Date.now() - startedAt,
        });
      }
    } finally {
      if (isCurrent(serverId, generation)) {
        setPingingIds((previous) => {
          const next = new Set(previous);
          next.delete(serverId);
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

  const connectedServers = servers.filter(
    (server) =>
      server.enabled &&
      connectionStates[server.id]?.status === 'connected' &&
      Boolean(activeConnections.current.get(server.id)?.client)
  );
  const selectedProject = projects.find((project) => project.id === selectedProjectId);
  const selectedServer = connectedServers.find((server) => server.id === selectedServerId);
  const selectedTool = selectedServer
    ? connectionStates[selectedServer.id]?.tools.find((tool) => tool.name === selectedToolName)
    : undefined;

  const persistHistory = (next: McpInvocation[]): boolean => {
    try {
      saveMcpInvocationHistory(window.localStorage, next);
      setInvocations(next);
      setHistoryError(null);
      return true;
    } catch (error) {
      setHistoryError(
        error instanceof Error ? `MCP invocation history could not be saved: ${error.message}` : 'MCP invocation history could not be saved.'
      );
      return false;
    }
  };

  const persistCompletedHistory = (next: McpInvocation[]): void => {
    try {
      saveMcpInvocationHistory(window.localStorage, next);
      setInvocations(next);
      setHistoryError(null);
    } catch (error) {
      setInvocations(next);
      setHistoryError(
        error instanceof Error
          ? `The tool result is shown for this session but could not be saved: ${error.message}`
          : 'The tool result is shown for this session but could not be saved.'
      );
    }
  };

  const reviewInvocation = () => {
    setRunnerError(null);
    setRunnerNotice(null);
    if (!historyReady || historyError) {
      setRunnerError('Invocation history must be available before tools can run.');
      return;
    }
    if (!selectedProject || !selectedServer || !selectedTool) {
      setRunnerError('Select a project, a connected server, and an available tool.');
      return;
    }
    if (selectedTool.execution?.taskSupport === 'required') {
      setRunnerError('This tool requires MCP task-based execution, which Omni does not support yet.');
      return;
    }
    let parsedArguments: unknown;
    try {
      parsedArguments = JSON.parse(argumentsDraft);
    } catch (error) {
      setRunnerError(error instanceof Error ? `Arguments are not valid JSON: ${error.message}` : 'Arguments are not valid JSON.');
      return;
    }
    if (!isObject(parsedArguments)) {
      setRunnerError('Tool arguments must be a JSON object.');
      return;
    }
    const missing = requiredToolArguments(selectedTool.inputSchema).filter(
      (key) => !Object.prototype.hasOwnProperty.call(parsedArguments, key)
    );
    if (missing.length) {
      setRunnerError(`Missing required argument${missing.length === 1 ? '' : 's'}: ${missing.join(', ')}.`);
      return;
    }
    setReview({
      serverId: selectedServer.id,
      serverName: selectedServer.name,
      projectId: selectedProject.id,
      projectName: selectedProject.name,
      toolName: selectedTool.name,
      arguments: parsedArguments,
      toolMetadata: formatJson({
        inputSchema: selectedTool.inputSchema,
        annotations: selectedTool.annotations,
        execution: selectedTool.execution,
      }),
    });
    setReviewAcknowledged(false);
  };

  const executeReviewedInvocation = async () => {
    if (invoking || invocationInProgress.current) return;
    try {
      assertMcpInvocationConfirmed(Boolean(review), reviewAcknowledged);
    } catch (error) {
      setRunnerError(errorMessage(error));
      return;
    }
    if (!review) return;
    setRunnerError(null);
    setRunnerNotice(null);
    const active = activeConnections.current.get(review.serverId);
    const server = servers.find((item) => item.id === review.serverId && item.enabled);
    const project = projects.find((item) => item.id === review.projectId);
    const tool = connectionStates[review.serverId]?.tools.find((item) => item.name === review.toolName);
    if (
      !active?.client ||
      active.controller.signal.aborted ||
      connectionStates[review.serverId]?.status !== 'connected' ||
      !server ||
      server.name !== review.serverName ||
      !project ||
      project.name !== review.projectName ||
      !tool ||
      formatJson({
        inputSchema: tool.inputSchema,
        annotations: tool.annotations,
        execution: tool.execution,
      }) !== review.toolMetadata
    ) {
      setReview(null);
      setRunnerError('The reviewed server, project, connection, or tool schema changed. Review the call again.');
      return;
    }
    if (tool.execution?.taskSupport === 'required') {
      setReview(null);
      setRunnerError('This tool now requires unsupported MCP task-based execution.');
      return;
    }

    invocationInProgress.current = true;
    const id = createId('invocation');
    const startedAt = new Date().toISOString();
    let startedHistory: McpInvocation[];
    try {
      startedHistory = startMcpInvocation(invocations, {
        id,
        serverId: review.serverId,
        serverName: review.serverName,
        projectId: review.projectId,
        projectName: review.projectName,
        toolName: review.toolName,
        arguments: review.arguments,
        startedAt,
      });
    } catch (error) {
      invocationInProgress.current = false;
      setRunnerError(errorMessage(error));
      return;
    }
    if (!persistHistory(startedHistory)) {
      invocationInProgress.current = false;
      setRunnerError('The call was not sent because its running record could not be saved.');
      return;
    }

    setInvoking(true);
    const requestStartedAt = performance.now();
    try {
      const result = await active.client.callTool(
        { name: review.toolName, arguments: review.arguments },
        undefined,
        { timeout: MCP_TOOL_CALL_TIMEOUT_MS, signal: active.controller.signal }
      );
      const finishedAt = new Date().toISOString();
      const failed = result.isError === true;
      const resultError = failed ? toolErrorMessage(result) : null;
      const completed = finishMcpInvocation(startedHistory, id, {
        status: failed ? 'failed' : 'succeeded',
        finishedAt,
        durationMs: Math.max(0, Math.round(performance.now() - requestStartedAt)),
        response: result,
        error: resultError,
      });
      persistCompletedHistory(completed);
      if (failed) setRunnerError(`The MCP server reported a tool error: ${resultError}`);
      else setRunnerNotice('Tool response received and recorded in invocation history.');
    } catch (error) {
      const requestError = toolRequestError(error);
      const completed = finishMcpInvocation(startedHistory, id, {
        status: 'failed',
        finishedAt: new Date().toISOString(),
        durationMs: Math.max(0, Math.round(performance.now() - requestStartedAt)),
        response: null,
        error: requestError,
      });
      persistCompletedHistory(completed);
      setRunnerError(`Tool request failed: ${requestError}`);
    } finally {
      invocationInProgress.current = false;
      setInvoking(false);
      setReview(null);
      setReviewAcknowledged(false);
    }
  };

  useEffect(
    () => () => {
      for (const id of generations.current.keys()) {
        nextGeneration(id);
      }
      for (const [id, active] of activeConnections.current) {
        activeConnections.current.delete(id);
        active.controller.abort();
        if (!active.client) continue;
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
                ...emptyConnectionState(),
              };
              const pending = connectingIds.has(server.id);
              const pinging = pingingIds.has(server.id);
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
                  {connection.attemptCount > 0 && (
                    <p className="mcp-server-diagnostics">
                      Last attempt: {connection.lastAttemptAt
                        ? new Date(connection.lastAttemptAt).toLocaleTimeString()
                        : 'time unavailable'} · {connection.attemptCount} of {MCP_MAX_CONNECTION_ATTEMPTS}
                      {connection.connectionDurationMs !== null && ` · ${connection.connectionDurationMs} ms`}
                    </p>
                  )}
                  {connection.lastConnectedAt && (
                    <p className="mcp-server-diagnostics">
                      Last connected: {new Date(connection.lastConnectedAt).toLocaleString()}
                    </p>
                  )}
                  {connection.lastHealthCheckAt && (
                    <p className="mcp-server-diagnostics">
                      Health check: {new Date(connection.lastHealthCheckAt).toLocaleTimeString()}
                      {connection.healthLatencyMs !== null && ` · ${connection.healthLatencyMs} ms`}
                    </p>
                  )}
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
                          {pending
                            ? `Connecting (${connection.attemptCount}/${MCP_MAX_CONNECTION_ATTEMPTS})…`
                            : connection.status === 'connected'
                              ? 'Reconnect'
                              : connection.status === 'error'
                                ? 'Retry'
                                : 'Connect'}
                        </button>
                        <button
                          type="button"
                          disabled={Boolean(registryError)}
                          onClick={() => updateServer(server, false)}
                        >
                          Disable
                        </button>
                        {connection.status === 'connected' && (
                          <>
                            <button
                              type="button"
                              disabled={pinging}
                              onClick={() => void checkServerHealth(server.id)}
                            >
                              {pinging ? 'Checking…' : 'Check health'}
                            </button>
                            <button type="button" onClick={() => void closeConnection(server.id)}>
                              Disconnect
                            </button>
                          </>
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
                              {tool.execution?.taskSupport === 'required' && (
                                <span>Requires task-based execution; unavailable in this runner.</span>
                              )}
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
            Omni initializes the server, lists its tools, and can send an explicit ping. Tool calls
            require a separate review and confirmation, are not automatically retried, and are saved
            with their project and response. Transient connection errors are retried up to three times.
            No authentication settings are configured; the server must be reachable from this browser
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
            Server URLs and enabled state are saved in this browser. Live status, connection diagnostics,
            and tool lists are session-only and reset to Not connected when the page reloads. Each
            connection attempt is bounded to 45 seconds; individual MCP requests time out after 12 seconds.
          </p>
        </form>
      </div>
      <div className="creative-panel mcp-runner">
        <div className="omni-section-heading">
          <div>
            <h3>MCP tool runner</h3>
            <p>Select a project and connected server, inspect the schema, then review and confirm each call.</p>
          </div>
        </div>
        {historyError && <div className="omni-alert" role="alert">{historyError}</div>}
        {!projects.length ? (
          <p className="omni-empty">Create a project before running MCP tools.</p>
        ) : (
          <div className="creative-form">
            <label className="omni-field">
              Project
              <select
                value={selectedProjectId}
                onChange={(event) => {
                  setSelectedProjectId(event.target.value);
                  setReview(null);
                  setRunnerError(null);
                }}
              >
                {projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}
              </select>
            </label>
            <label className="omni-field">
              Connected server
              <select
                value={selectedServerId}
                onChange={(event) => {
                  setSelectedServerId(event.target.value);
                  setSelectedToolName('');
                  setReview(null);
                  setRunnerError(null);
                }}
              >
                <option value="">Select a connected server</option>
                {connectedServers.map((server) => <option key={server.id} value={server.id}>{server.name}</option>)}
              </select>
            </label>
            <label className="omni-field">
              Tool
              <select
                value={selectedToolName}
                onChange={(event) => {
                  setSelectedToolName(event.target.value);
                  setReview(null);
                  setRunnerError(null);
                }}
                disabled={!selectedServer}
              >
                <option value="">Select a tool</option>
                {(selectedServer ? connectionStates[selectedServer.id]?.tools ?? [] : []).map((tool) => (
                  <option
                    key={tool.name}
                    value={tool.name}
                    disabled={tool.execution?.taskSupport === 'required'}
                  >
                    {tool.name}{tool.execution?.taskSupport === 'required' ? ' (task execution unsupported)' : ''}
                  </option>
                ))}
              </select>
            </label>
            {selectedTool && (
              <>
                {selectedTool.description && <p className="mcp-runner-description">{selectedTool.description}</p>}
                <details className="mcp-schema">
                  <summary>Input schema {requiredToolArguments(selectedTool.inputSchema).length > 0
                    ? `(required: ${requiredToolArguments(selectedTool.inputSchema).join(', ')})`
                    : '(no required fields declared)'}</summary>
                  <pre>{formatJson(selectedTool.inputSchema)}</pre>
                </details>
                <label className="omni-field">
                  Arguments (JSON object)
                  <textarea
                    value={argumentsDraft}
                    onChange={(event) => {
                      setArgumentsDraft(event.target.value);
                      setReview(null);
                      setRunnerError(null);
                    }}
                    rows={8}
                    spellCheck={false}
                    disabled={invoking}
                  />
                </label>
              </>
            )}
            {selectedTool?.annotations && (
              <p className="mcp-runner-hints">
                Server hints: {selectedTool.annotations.readOnlyHint === true
                  ? 'declared read-only'
                  : 'not declared read-only'}
                {selectedTool.annotations.destructiveHint === true && ' · marked potentially destructive'}
                {selectedTool.annotations.openWorldHint === true && ' · may affect external systems'}
                {' · hints are supplied by the server and are not guarantees'}
              </p>
            )}
            <p className="creative-connection-note">
              Input JSON and required top-level fields are checked before review. The MCP server remains
              responsible for its full schema validation. Calls time out after {MCP_TOOL_CALL_TIMEOUT_MS / 1000}
              {' '}seconds and are never automatically retried. A timeout does not prove that the server stopped
              or rolled back its action.
            </p>
            {runnerError && <p className="mcp-server-error" role="alert">{runnerError}</p>}
            {runnerNotice && <p className="mcp-runner-notice" role="status">{runnerNotice}</p>}
            {!review ? (
              <button
                type="button"
                onClick={reviewInvocation}
                disabled={!historyReady || Boolean(historyError) || invoking || !selectedTool || !selectedProject}
              >
                Review invocation
              </button>
            ) : (
              <div className="mcp-invocation-review">
                <h4>Review before execution</h4>
                <dl>
                  <dt>Project</dt><dd>{review.projectName}</dd>
                  <dt>Server</dt><dd>{review.serverName}</dd>
                  <dt>Tool</dt><dd><code>{review.toolName}</code></dd>
                </dl>
                <pre>{formatJson(review.arguments)}</pre>
                {selectedTool?.annotations?.readOnlyHint !== true && (
                  <div className="creative-connection-banner">
                    <strong>External effects are possible</strong>
                    <span>This server has not declared the tool read-only. Review the arguments and trust the server before continuing.</span>
                  </div>
                )}
                <label className="mcp-confirmation">
                  <input
                    type="checkbox"
                    checked={reviewAcknowledged}
                    onChange={(event) => setReviewAcknowledged(event.target.checked)}
                    disabled={invoking}
                  />
                  I reviewed the project, tool, and exact arguments above.
                </label>
                <div className="omni-button-row">
                  <button
                    type="button"
                    onClick={() => {
                      setReview(null);
                      setReviewAcknowledged(false);
                    }}
                    disabled={invoking}
                  >
                    Edit call
                  </button>
                  <button
                    type="button"
                    onClick={() => void executeReviewedInvocation()}
                    disabled={!reviewAcknowledged || invoking || !historyReady || Boolean(historyError)}
                  >
                    {invoking ? 'Running tool…' : 'Confirm & run tool'}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
      <div className="creative-panel mcp-invocation-history">
        <div className="omni-section-heading">
          <div>
            <h3>Invocation history</h3>
            <p>Persisted records include the server, project, arguments, actual response or error, and duration.</p>
          </div>
          <span>{invocations.length}</span>
        </div>
        {invocations.length === 0 ? (
          <p className="omni-empty">No MCP tool calls have been recorded.</p>
        ) : (
          <div className="creative-list">
            {[...invocations].reverse().map((invocation) => (
              <article className="mcp-invocation-record" key={invocation.id}>
                <div className="omni-section-heading">
                  <div>
                    <strong><code>{invocation.toolName}</code></strong>
                    <span className={`creative-status status-${invocation.status}`}>{invocation.status}</span>
                  </div>
                  <span>{invocation.durationMs === null ? 'duration unavailable' : `${invocation.durationMs} ms`}</span>
                </div>
                <p>{invocation.projectName} · {invocation.serverName}</p>
                <p className="mcp-server-diagnostics">
                  Started {new Date(invocation.startedAt).toLocaleString()}
                  {invocation.finishedAt && ` · finished ${new Date(invocation.finishedAt).toLocaleString()}`}
                </p>
                {invocation.error && <p className="mcp-server-error">{invocation.error}</p>}
                <details>
                  <summary>Arguments</summary>
                  <pre>{formatJson(invocation.arguments)}</pre>
                </details>
                {invocation.response !== null && (
                  <details>
                    <summary>Actual response</summary>
                    <pre>{formatJson(invocation.response)}</pre>
                  </details>
                )}
                <small>Server ID: {invocation.serverId} · Project ID: {invocation.projectId} · Invocation ID: {invocation.id}</small>
              </article>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
