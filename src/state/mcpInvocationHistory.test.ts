import { describe, expect, it } from 'vitest';
import {
  assertMcpInvocationConfirmed,
  finishMcpInvocation,
  loadMcpInvocationHistory,
  McpInvocationStorage,
  MCP_INVOCATIONS_STORAGE_KEY,
  parseMcpInvocationHistory,
  recoverInterruptedMcpInvocations,
  saveMcpInvocationHistory,
  startMcpInvocation,
} from './mcpInvocationHistory';

class MemoryStorage implements McpInvocationStorage {
  private readonly values = new Map<string, string>();

  getItem(key: string): string | null {
    return this.values.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    this.values.set(key, value);
  }
}

const invocationInput = {
  id: 'call-1',
  serverId: 'server-1',
  serverName: 'Design tools',
  projectId: 'project-1',
  projectName: 'Spring launch',
  toolName: 'create_frame',
  arguments: { name: 'Hero', width: 1200 },
  startedAt: '2025-03-01T10:00:00.000Z',
};

describe('MCP invocation history', () => {
  it('requires a reviewed invocation and explicit acknowledgement', () => {
    expect(() => assertMcpInvocationConfirmed(false, false)).toThrow('Review the MCP invocation');
    expect(() => assertMcpInvocationConfirmed(true, false)).toThrow('Explicitly acknowledge');
    expect(() => assertMcpInvocationConfirmed(true, true)).not.toThrow();
  });

  it('persists invocation context and the actual tool response', () => {
    const storage = new MemoryStorage();
    const started = startMcpInvocation([], invocationInput);
    saveMcpInvocationHistory(storage, started);
    const completed = finishMcpInvocation(started, 'call-1', {
      status: 'succeeded',
      finishedAt: '2025-03-01T10:00:02.000Z',
      durationMs: 2000,
      response: { content: [{ type: 'text', text: 'Frame created' }] },
      error: null,
    });

    saveMcpInvocationHistory(storage, completed);

    expect(loadMcpInvocationHistory(storage)).toEqual([
      expect.objectContaining({
        id: 'call-1',
        serverId: 'server-1',
        projectId: 'project-1',
        toolName: 'create_frame',
        arguments: { name: 'Hero', width: 1200 },
        status: 'succeeded',
        durationMs: 2000,
        response: { content: [{ type: 'text', text: 'Frame created' }] },
      }),
    ]);
    expect(storage.getItem(MCP_INVOCATIONS_STORAGE_KEY)).toContain('"schemaVersion":1');
  });

  it('records an MCP error response as a failed invocation', () => {
    const started = startMcpInvocation([], invocationInput);
    const failed = finishMcpInvocation(started, 'call-1', {
      status: 'failed',
      finishedAt: '2025-03-01T10:00:01.000Z',
      durationMs: 1000,
      response: { isError: true, content: [{ type: 'text', text: 'Permission denied' }] },
      error: 'Permission denied',
    });

    expect(failed[0]).toMatchObject({
      status: 'failed',
      error: 'Permission denied',
      response: { isError: true },
    });
  });

  it('records a transport failure with duration even when no response exists', () => {
    const started = startMcpInvocation([], invocationInput);
    const failed = finishMcpInvocation(started, 'call-1', {
      status: 'failed',
      finishedAt: '2025-03-01T10:00:01.000Z',
      durationMs: 1000,
      response: null,
      error: 'Request timed out',
    });

    expect(failed[0]).toMatchObject({
      status: 'failed',
      response: null,
      durationMs: 1000,
      error: 'Request timed out',
    });
  });

  it('marks unfinished calls interrupted after reload without changing completed history', () => {
    const started = startMcpInvocation([], invocationInput);
    const recovered = recoverInterruptedMcpInvocations(started, '2025-03-01T10:01:00.000Z');

    expect(recovered[0]).toMatchObject({
      status: 'interrupted',
      finishedAt: '2025-03-01T10:01:00.000Z',
      durationMs: null,
      error: 'The page reloaded before the tool response was recorded.',
    });
    expect(() => finishMcpInvocation(recovered, 'call-1', {
      status: 'succeeded',
      finishedAt: '2025-03-01T10:01:02.000Z',
      durationMs: 2000,
      response: {},
      error: null,
    })).toThrow('Only a running MCP invocation');
  });

  it('rejects duplicate identifiers and malformed persisted records', () => {
    const started = startMcpInvocation([], invocationInput);
    expect(() => startMcpInvocation(started, invocationInput)).toThrow('must be unique');
    expect(() =>
      parseMcpInvocationHistory({
        schemaVersion: 1,
        invocations: [{ ...started[0], arguments: [] }],
      })
    ).toThrow('arguments must be a JSON object');
  });
});
