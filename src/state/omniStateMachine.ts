export type PlatformSurface = 'desktop' | 'tablet' | 'mobile';

export type InferenceState =
  | 'idle'
  | 'streaming'
  | 'low_confidence'
  | 'human_override'
  | 'conflict_resolved';

export type SpatialDensityMode = 'compact' | 'balanced' | 'expanded';

export interface TelemetryRecord {
  id: string;
  runId: string;
  agentName: string;
  taskTitle: string;
  proposedCommand: string;
  blastRadius: string;
  uncertaintyReason: string;
  latencyMs: number;
  confidenceScore: number; // 0.0 to 1.0
  state: InferenceState;
  activeSurface: PlatformSurface;
  lockedBySession: string | null;
  updatedAt: string;
}

export type OmniEvent =
  | { type: 'APPLY_HUMAN_OVERRIDE'; manualValue: string; sessionId: string }
  | { type: 'APPROVE_AS_IS'; sessionId: string }
  | { type: 'HANDOFF_SURFACE'; targetSurface: PlatformSurface; sessionId: string };

export function resolveSpatialDensity(
  state: InferenceState,
  confidenceScore: number
): SpatialDensityMode {
  if (state === 'low_confidence' || confidenceScore < 0.7) {
    return 'expanded';
  }
  if (state === 'human_override' || confidenceScore < 0.9) {
    return 'balanced';
  }
  return 'compact';
}

export function transitionRecord(
  record: TelemetryRecord,
  event: OmniEvent
): TelemetryRecord {
  const timestamp = new Date().toISOString();

  switch (event.type) {
    case 'APPLY_HUMAN_OVERRIDE':
      return {
        ...record,
        proposedCommand: event.manualValue,
        confidenceScore: 1.0,
        state: 'human_override',
        lockedBySession: event.sessionId,
        updatedAt: timestamp,
      };

    case 'APPROVE_AS_IS':
      return {
        ...record,
        confidenceScore: 1.0,
        state: 'conflict_resolved',
        lockedBySession: event.sessionId,
        updatedAt: timestamp,
      };

    case 'HANDOFF_SURFACE':
      return {
        ...record,
        activeSurface: event.targetSurface,
        lockedBySession: event.sessionId,
        updatedAt: timestamp,
      };

    default:
      return record;
  }
}