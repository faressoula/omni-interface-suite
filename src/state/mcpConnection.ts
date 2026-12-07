export const MCP_REQUEST_TIMEOUT_MS = 12_000;
export const MCP_CONNECTION_TIMEOUT_MS = 45_000;
export const MCP_TOOL_CALL_TIMEOUT_MS = 60_000;
export const MCP_MAX_CONNECTION_ATTEMPTS = 3;

const RETRY_DELAYS_MS = [500, 1_500] as const;

export class McpConnectionFailure extends Error {
  constructor(
    readonly attempts: number,
    readonly reason: unknown
  ) {
    super(
      `Connection failed after ${attempts} attempt${attempts === 1 ? '' : 's'}: ${
        reason instanceof Error ? reason.message : 'The MCP server request failed.'
      }`
    );
    this.name = 'McpConnectionFailure';
  }
}

export function isRetryableMcpError(error: unknown): boolean {
  if (error instanceof TypeError) return true;
  if (error instanceof Error) {
    if (error.name === 'AbortError') return false;
    const httpStatus = error.message.match(/\bHTTP\s+(\d{3})\b/i);
    if (httpStatus) {
      const status = Number(httpStatus[1]);
      return status === 408 || status === 429 || status >= 500;
    }
    if (/network|fetch|timed?\s*out|timeout|connection reset|posting to endpoint/i.test(error.message)) {
      return true;
    }
  }
  if (typeof error !== 'object' || error === null || !('code' in error)) return false;
  const code = error.code;
  return typeof code === 'number' && (code === 408 || code === 429 || code >= 500);
}

function abortError(): Error {
  const error = new Error('The MCP connection attempt was cancelled.');
  error.name = 'AbortError';
  return error;
}

function waitBeforeRetry(delayMs: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(abortError());
      return;
    }
    const timer = globalThis.setTimeout(() => {
      signal.removeEventListener('abort', handleAbort);
      resolve();
    }, delayMs);
    const handleAbort = () => {
      globalThis.clearTimeout(timer);
      signal.removeEventListener('abort', handleAbort);
      reject(abortError());
    };
    signal.addEventListener('abort', handleAbort, { once: true });
  });
}

export async function retryMcpOperation<T>(
  operation: (attempt: number) => Promise<T>,
  signal: AbortSignal,
  onAttempt: (attempt: number) => void = () => {},
  wait: (delayMs: number, signal: AbortSignal) => Promise<void> = waitBeforeRetry
): Promise<{ value: T; attempts: number }> {
  for (let attempt = 1; attempt <= MCP_MAX_CONNECTION_ATTEMPTS; attempt += 1) {
    if (signal.aborted) throw abortError();
    onAttempt(attempt);
    try {
      return { value: await operation(attempt), attempts: attempt };
    } catch (error) {
      if (signal.aborted) throw error;
      if (!isRetryableMcpError(error) || attempt === MCP_MAX_CONNECTION_ATTEMPTS) {
        throw new McpConnectionFailure(attempt, error);
      }
      await wait(RETRY_DELAYS_MS[attempt - 1], signal);
    }
  }
  throw new Error('MCP retry sequence ended unexpectedly.');
}
