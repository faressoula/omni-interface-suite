export type McpInvocationStatus = 'running' | 'succeeded' | 'failed' | 'interrupted';

export interface McpInvocation {
  id: string;
  serverId: string;
  serverName: string;
  projectId: string;
  projectName: string;
  toolName: string;
  arguments: Record<string, unknown>;
  status: McpInvocationStatus;
  startedAt: string;
  finishedAt: string | null;
  durationMs: number | null;
  response: unknown | null;
  error: string | null;
}

export interface McpInvocationInput {
  id: string;
  serverId: string;
  serverName: string;
  projectId: string;
  projectName: string;
  toolName: string;
  arguments: Record<string, unknown>;
  startedAt: string;
}

export interface McpInvocationStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export const MCP_INVOCATIONS_STORAGE_KEY = 'omni.mcp-invocations.v1';

interface McpInvocationHistoryEnvelope {
  schemaVersion: 1;
  invocations: McpInvocation[];
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function requiredText(value: unknown, label: string): string {
  if (typeof value !== 'string' || !value.trim()) {
    throw new Error(`${label} must be a non-empty string.`);
  }
  return value;
}

function validDate(value: unknown, label: string): string {
  const date = requiredText(value, label);
  if (!Number.isFinite(Date.parse(date))) throw new Error(`${label} must be a valid date.`);
  return date;
}

function validDuration(value: unknown, label: string): number | null {
  if (value === null) return null;
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    throw new Error(`${label} must be a non-negative number or null.`);
  }
  return value;
}

function parseInvocation(value: unknown, index: number): McpInvocation {
  if (!isObject(value)) throw new Error(`MCP invocation ${index + 1} must be an object.`);
  if (
    value.status !== 'running' &&
    value.status !== 'succeeded' &&
    value.status !== 'failed' &&
    value.status !== 'interrupted'
  ) {
    throw new Error(`MCP invocation ${index + 1} has an invalid status.`);
  }
  if (!isObject(value.arguments)) {
    throw new Error(`MCP invocation ${index + 1} arguments must be a JSON object.`);
  }
  if (value.response !== null && value.response === undefined) {
    throw new Error(`MCP invocation ${index + 1} has an invalid response.`);
  }
  if (value.error !== null && typeof value.error !== 'string') {
    throw new Error(`MCP invocation ${index + 1} has an invalid error.`);
  }

  const invocation: McpInvocation = {
    id: requiredText(value.id, `MCP invocation ${index + 1} identifier`),
    serverId: requiredText(value.serverId, `MCP invocation ${index + 1} server identifier`),
    serverName: requiredText(value.serverName, `MCP invocation ${index + 1} server name`),
    projectId: requiredText(value.projectId, `MCP invocation ${index + 1} project identifier`),
    projectName: requiredText(value.projectName, `MCP invocation ${index + 1} project name`),
    toolName: requiredText(value.toolName, `MCP invocation ${index + 1} tool name`),
    arguments: value.arguments,
    status: value.status,
    startedAt: validDate(value.startedAt, `MCP invocation ${index + 1} start time`),
    finishedAt: value.finishedAt === null
      ? null
      : validDate(value.finishedAt, `MCP invocation ${index + 1} finish time`),
    durationMs: validDuration(value.durationMs, `MCP invocation ${index + 1} duration`),
    response: value.response ?? null,
    error: typeof value.error === 'string' ? value.error : null,
  };

  if (
    invocation.status === 'running' &&
    (invocation.finishedAt || invocation.durationMs !== null || invocation.response !== null || invocation.error !== null)
  ) {
    throw new Error(`Running MCP invocation ${index + 1} cannot have completion details.`);
  }
  if (
    invocation.status === 'succeeded' &&
    (!invocation.finishedAt || invocation.durationMs === null || invocation.error !== null)
  ) {
    throw new Error(`Succeeded MCP invocation ${index + 1} has invalid completion details.`);
  }
  if (
    (invocation.status === 'failed' || invocation.status === 'interrupted') &&
    (!invocation.finishedAt ||
      !invocation.error ||
      (invocation.status === 'failed' && invocation.durationMs === null))
  ) {
    throw new Error(`Unsuccessful MCP invocation ${index + 1} must include an error and finish time.`);
  }

  return invocation;
}

export function parseMcpInvocationHistory(value: unknown): McpInvocation[] {
  if (!isObject(value) || value.schemaVersion !== 1 || !Array.isArray(value.invocations)) {
    throw new Error('Saved MCP invocation history has an unsupported format.');
  }
  const ids = new Set<string>();
  return value.invocations.map((item, index) => {
    const invocation = parseInvocation(item, index);
    if (ids.has(invocation.id)) {
      throw new Error(`MCP invocation ${index + 1} has a duplicate identifier.`);
    }
    ids.add(invocation.id);
    return invocation;
  });
}

export function loadMcpInvocationHistory(storage: McpInvocationStorage): McpInvocation[] {
  const saved = storage.getItem(MCP_INVOCATIONS_STORAGE_KEY);
  if (saved === null) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(saved);
  } catch {
    throw new Error('Saved MCP invocation history is not valid JSON.');
  }
  return parseMcpInvocationHistory(parsed);
}

export function saveMcpInvocationHistory(
  storage: McpInvocationStorage,
  invocations: McpInvocation[]
): void {
  const validated = parseMcpInvocationHistory({ schemaVersion: 1, invocations });
  const envelope: McpInvocationHistoryEnvelope = { schemaVersion: 1, invocations: validated };
  storage.setItem(MCP_INVOCATIONS_STORAGE_KEY, JSON.stringify(envelope));
}

export function startMcpInvocation(
  invocations: McpInvocation[],
  input: McpInvocationInput
): McpInvocation[] {
  if (invocations.some((invocation) => invocation.id === input.id)) {
    throw new Error('MCP invocation identifier must be unique.');
  }
  return parseMcpInvocationHistory({
    schemaVersion: 1,
    invocations: [
      ...invocations,
      {
        ...input,
        status: 'running',
        finishedAt: null,
        durationMs: null,
        response: null,
        error: null,
      },
    ],
  });
}

export function finishMcpInvocation(
  invocations: McpInvocation[],
  id: string,
  result: {
    status: 'succeeded' | 'failed';
    finishedAt: string;
    durationMs: number;
    response: unknown | null;
    error: string | null;
  }
): McpInvocation[] {
  const current = invocations.find((invocation) => invocation.id === id);
  if (!current) throw new Error('MCP invocation was not found in history.');
  if (current.status !== 'running') throw new Error('Only a running MCP invocation can be completed.');
  return parseMcpInvocationHistory({
    schemaVersion: 1,
    invocations: invocations.map((invocation) =>
      invocation.id === id
        ? { ...invocation, ...result }
        : invocation
    ),
  });
}

export function recoverInterruptedMcpInvocations(
  invocations: McpInvocation[],
  finishedAt: string
): McpInvocation[] {
  const recoveryTime = validDate(finishedAt, 'MCP invocation recovery time');
  return parseMcpInvocationHistory({
    schemaVersion: 1,
    invocations: invocations.map((invocation) =>
      invocation.status === 'running'
        ? {
            ...invocation,
            status: 'interrupted',
            finishedAt: recoveryTime,
            durationMs: null,
            response: null,
            error: 'The page reloaded before the tool response was recorded.',
          }
        : invocation
    ),
  });
}

export function assertMcpInvocationConfirmed(hasReview: boolean, acknowledged: boolean): void {
  if (!hasReview) throw new Error('Review the MCP invocation before execution.');
  if (!acknowledged) throw new Error('Explicitly acknowledge the reviewed MCP invocation before execution.');
}
