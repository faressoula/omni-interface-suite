import { describe, expect, it } from 'vitest';
import {
  isRetryableMcpError,
  McpConnectionFailure,
  retryMcpOperation,
} from './mcpConnection';

describe('MCP connection reliability', () => {
  it('retries transient failures and returns the successful attempt count', async () => {
    const attempts: number[] = [];
    const delays: number[] = [];
    const result = await retryMcpOperation(
      async (attempt) => {
        if (attempt < 3) throw new TypeError('Failed to fetch');
        return 'ready';
      },
      new AbortController().signal,
      (attempt) => attempts.push(attempt),
      async (delayMs) => {
        delays.push(delayMs);
      }
    );

    expect(result).toEqual({ value: 'ready', attempts: 3 });
    expect(attempts).toEqual([1, 2, 3]);
    expect(delays).toEqual([500, 1_500]);
  });

  it('does not retry authentication or other non-transient HTTP errors', async () => {
    const operation = retryMcpOperation(
      async () => {
        throw Object.assign(new Error('Unauthorized'), { code: 401 });
      },
      new AbortController().signal,
      () => {},
      async () => {}
    );

    const failure = await operation.catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(McpConnectionFailure);
    expect(failure).toMatchObject({ attempts: 1 });
    expect(isRetryableMcpError({ code: 503 })).toBe(true);
    expect(isRetryableMcpError({ code: 401 })).toBe(false);
    expect(isRetryableMcpError(new Error('POSTing to endpoint (HTTP 503)'))).toBe(true);
    expect(isRetryableMcpError(new Error('POSTing to endpoint (HTTP 401)'))).toBe(false);
  });

  it('stops after the configured maximum when a transient error persists', async () => {
    let calls = 0;
    const failure = await retryMcpOperation(
      async () => {
        calls += 1;
        throw Object.assign(new Error('Service unavailable'), { code: 503 });
      },
      new AbortController().signal,
      () => {},
      async () => {}
    ).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(McpConnectionFailure);
    expect(failure).toMatchObject({ attempts: 3 });
    expect(calls).toBe(3);
  });

  it('stops retry delays when the server is disabled or the attempt is cancelled', async () => {
    const controller = new AbortController();
    const operation = retryMcpOperation(
      async () => {
        throw new TypeError('Network error');
      },
      controller.signal,
      () => {},
      async (_delay, signal) => {
        controller.abort();
        if (signal.aborted) {
          const error = new Error('Cancelled');
          error.name = 'AbortError';
          throw error;
        }
      }
    );

    await expect(operation).rejects.toMatchObject({ name: 'AbortError' });
  });
});
