import { InferenceState, PlatformSurface, TelemetryRecord } from './omniStateMachine';

const INFERENCE_STATES: InferenceState[] = [
  'idle',
  'streaming',
  'low_confidence',
  'human_override',
  'conflict_resolved',
];

const SURFACES: PlatformSurface[] = ['desktop', 'tablet', 'mobile'];

function isInferenceState(value: unknown): value is InferenceState {
  return typeof value === 'string' && INFERENCE_STATES.some((state) => state === value);
}

function isPlatformSurface(value: unknown): value is PlatformSurface {
  return typeof value === 'string' && SURFACES.some((surface) => surface === value);
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function requiredString(
  record: Record<string, unknown>,
  field: string,
  row: number
): string {
  const value = record[field];
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new Error(`Record ${row}: "${field}" must be a non-empty string.`);
  }
  return value;
}

export function parseTelemetryRecords(json: string): TelemetryRecord[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    throw new Error('The selected file is not valid JSON.');
  }

  if (!Array.isArray(parsed) || parsed.length === 0) {
    throw new Error('Expected a non-empty JSON array of telemetry records.');
  }

  const ids = new Set<string>();
  return parsed.map((value, index) => {
    const row = index + 1;
    if (!isObject(value)) {
      throw new Error(`Record ${row} must be a JSON object.`);
    }

    const id = requiredString(value, 'id', row);
    if (ids.has(id)) {
      throw new Error(`Record ${row}: duplicate id "${id}".`);
    }
    ids.add(id);

    const confidenceScore = value.confidenceScore;
    if (
      typeof confidenceScore !== 'number' ||
      !Number.isFinite(confidenceScore) ||
      confidenceScore < 0 ||
      confidenceScore > 1
    ) {
      throw new Error(`Record ${row}: "confidenceScore" must be a number from 0 to 1.`);
    }

    const latencyMs = value.latencyMs;
    if (typeof latencyMs !== 'number' || !Number.isFinite(latencyMs) || latencyMs < 0) {
      throw new Error(`Record ${row}: "latencyMs" must be a non-negative number.`);
    }

    const revisionValue = value.revision === undefined ? 0 : value.revision;
    if (
      typeof revisionValue !== 'number' ||
      !Number.isInteger(revisionValue) ||
      revisionValue < 0
    ) {
      throw new Error(`Record ${row}: "revision" must be a non-negative integer.`);
    }

    const state = value.state;
    if (!isInferenceState(state)) {
      throw new Error(`Record ${row}: "state" is not a supported inference state.`);
    }

    const activeSurface = value.activeSurface;
    if (!isPlatformSurface(activeSurface)) {
      throw new Error(`Record ${row}: "activeSurface" is not a supported platform surface.`);
    }

    const lockedBySession = value.lockedBySession;
    if (lockedBySession !== null && typeof lockedBySession !== 'string') {
      throw new Error(`Record ${row}: "lockedBySession" must be a string or null.`);
    }

    const updatedAt = requiredString(value, 'updatedAt', row);
    if (!Number.isFinite(Date.parse(updatedAt))) {
      throw new Error(`Record ${row}: "updatedAt" must be a valid date string.`);
    }

    return {
      id,
      runId: requiredString(value, 'runId', row),
      agentName: requiredString(value, 'agentName', row),
      taskTitle: requiredString(value, 'taskTitle', row),
      proposedCommand: requiredString(value, 'proposedCommand', row),
      blastRadius: requiredString(value, 'blastRadius', row),
      uncertaintyReason: requiredString(value, 'uncertaintyReason', row),
      latencyMs,
      confidenceScore,
      state,
      activeSurface,
      lockedBySession,
      revision: revisionValue,
      updatedAt,
    };
  });
}
