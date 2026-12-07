import type {
  AgentProfile,
  AgentRun,
  CreativeProject,
  ProductionAuditAction,
  ProductionTask,
} from './productionWorkspace';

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
  confidenceScore: number;
  state: InferenceState;
  activeSurface: PlatformSurface;
  lockedBySession: string | null;
  revision: number;
  updatedAt: string;
}

export type AuditAction =
  | 'APPROVED'
  | 'OVERRIDE_APPLIED'
  | 'HANDOFF_SENT'
  | 'HANDOFF_RECEIVED'
  | 'SESSION_RESUMED'
  | ProductionAuditAction;

export interface AuditEntry {
  id: string;
  sequence: number;
  previousEventId: string | null;
  recordId: string | null;
  runId: string | null;
  recordRevision: number | null;
  actorSessionId: string;
  action: AuditAction;
  detail: string;
  timestamp: string;
  targetSurface?: PlatformSurface;
  projectId?: string;
  taskId?: string;
  agentId?: string;
  agentRunId?: string;
  entityRevision?: number;
}

export interface WorkspaceSnapshot {
  schemaVersion: 2;
  activeSurface: PlatformSurface;
  records: TelemetryRecord[];
  projects: CreativeProject[];
  tasks: ProductionTask[];
  agents: AgentProfile[];
  runs: AgentRun[];
  audit: AuditEntry[];
}

interface BaseReviewEvent {
  recordId: string;
  expectedRevision: number;
  sessionId: string;
  eventId: string;
  timestamp: string;
}

export type ReviewEvent =
  | (BaseReviewEvent & {
      type: 'APPLY_HUMAN_OVERRIDE';
      manualValue: string;
      activeSurface: PlatformSurface;
    })
  | (BaseReviewEvent & {
      type: 'APPROVE_AS_IS';
      acknowledgement: string;
      activeSurface: PlatformSurface;
    })
  | (BaseReviewEvent & {
      type: 'HANDOFF_SURFACE';
      targetSurface: PlatformSurface;
    })
  | (BaseReviewEvent & {
      type: 'HANDOFF_RECEIVED';
      targetSurface: PlatformSurface;
    });

export function isValidConfidence(value: number): boolean {
  return Number.isFinite(value) && value >= 0 && value <= 1;
}

export function resolveSpatialDensity(
  state: InferenceState,
  confidenceScore: number
): SpatialDensityMode {
  if (!isValidConfidence(confidenceScore)) {
    throw new Error('Confidence must be a finite number from 0 to 1.');
  }
  if (state === 'human_override') {
    return 'balanced';
  }
  if (state === 'low_confidence' || confidenceScore < 0.7) {
    return 'expanded';
  }
  if (confidenceScore < 0.9) {
    return 'balanced';
  }
  return 'compact';
}

function requireRecord(
  snapshot: WorkspaceSnapshot,
  event: BaseReviewEvent
): TelemetryRecord {
  const record = snapshot.records.find((item) => item.id === event.recordId);
  if (!record) {
    throw new Error(`Run "${event.recordId}" is not in this review session.`);
  }
  if (!Number.isInteger(event.expectedRevision) || event.expectedRevision !== record.revision) {
    throw new Error('This run changed in another session. Reload it before making a decision.');
  }
  if (snapshot.audit.some((entry) => entry.id === event.eventId)) {
    throw new Error('This review event has already been recorded.');
  }
  if (record.state === 'human_override' || record.state === 'conflict_resolved') {
    throw new Error('This run already has a final human decision.');
  }
  if (!isValidConfidence(record.confidenceScore)) {
    throw new Error('This run has an invalid confidence score; no decision was applied.');
  }
  if (!event.sessionId.trim() || !event.eventId.trim() || !Number.isFinite(Date.parse(event.timestamp))) {
    throw new Error('The review event is missing valid session or timestamp information.');
  }
  return record;
}

function appendAudit(
  snapshot: WorkspaceSnapshot,
  record: TelemetryRecord | null,
  event: BaseReviewEvent,
  action: AuditAction,
  detail: string,
  targetSurface?: PlatformSurface
): AuditEntry[] {
  const previous = snapshot.audit[snapshot.audit.length - 1];
  const entry: AuditEntry = {
    id: event.eventId,
    sequence: snapshot.audit.length + 1,
    previousEventId: previous?.id ?? null,
    recordId: record?.id ?? null,
    runId: record?.runId ?? null,
    recordRevision: record?.revision ?? null,
    actorSessionId: event.sessionId,
    action,
    detail,
    timestamp: event.timestamp,
    ...(targetSurface ? { targetSurface } : {}),
  };
  return [...snapshot.audit, entry];
}

export function applyReviewEvent(
  snapshot: WorkspaceSnapshot,
  event: ReviewEvent
): WorkspaceSnapshot {
  const record = requireRecord(snapshot, event);
  let updated: TelemetryRecord;
  let action: AuditAction;
  let detail: string;
  let targetSurface: PlatformSurface | undefined;

  switch (event.type) {
    case 'APPLY_HUMAN_OVERRIDE': {
      const manualValue = event.manualValue.trim();
      if (!manualValue || manualValue.length > 2000) {
        throw new Error('An override must contain 1 to 2000 characters.');
      }
      if (manualValue === record.proposedCommand) {
        throw new Error('The override must differ from the agent proposal.');
      }
      updated = {
        ...record,
        proposedCommand: manualValue,
        state: 'human_override',
        activeSurface: event.activeSurface,
        lockedBySession: event.sessionId,
        revision: record.revision + 1,
        updatedAt: event.timestamp,
      };
      action = 'OVERRIDE_APPLIED';
      detail = `Replaced the agent proposal with: ${manualValue}`;
      break;
    }
    case 'APPROVE_AS_IS': {
      if (record.state === 'streaming') {
        throw new Error('Wait for the agent proposal to finish before approving it.');
      }
      if (record.confidenceScore < 0.7) {
        if (event.activeSurface !== 'desktop') {
          throw new Error('Low-confidence proposals must be reviewed on the desktop surface.');
        }
        if (event.acknowledgement.trim() !== record.blastRadius) {
          throw new Error(`Type the exact blast radius "${record.blastRadius}" to approve.`);
        }
      }
      updated = {
        ...record,
        state: 'conflict_resolved',
        activeSurface: event.activeSurface,
        lockedBySession: event.sessionId,
        revision: record.revision + 1,
        updatedAt: event.timestamp,
      };
      action = 'APPROVED';
      detail = `Approved the agent proposal: ${record.proposedCommand}`;
      break;
    }
    case 'HANDOFF_SURFACE': {
      if (event.targetSurface === snapshot.activeSurface) {
        throw new Error('Choose a different surface for this handoff.');
      }
      updated = {
        ...record,
        activeSurface: event.targetSurface,
        lockedBySession: event.sessionId,
        revision: record.revision + 1,
        updatedAt: event.timestamp,
      };
      action = 'HANDOFF_SENT';
      detail = `Prepared a portable review handoff for ${event.targetSurface}.`;
      targetSurface = event.targetSurface;
      break;
    }
    case 'HANDOFF_RECEIVED': {
      const latestRecordEvent = [...snapshot.audit]
        .reverse()
        .find((entry) => entry.recordId === record.id);
      if (
        event.targetSurface !== record.activeSurface ||
        latestRecordEvent?.action !== 'HANDOFF_SENT' ||
        latestRecordEvent.targetSurface !== event.targetSurface ||
        latestRecordEvent.recordRevision !== record.revision
      ) {
        throw new Error('There is no current handoff for this surface to accept.');
      }
      updated = {
        ...record,
        activeSurface: event.targetSurface,
        lockedBySession: event.sessionId,
        revision: record.revision + 1,
        updatedAt: event.timestamp,
      };
      action = 'HANDOFF_RECEIVED';
      detail = `Accepted the review handoff on ${event.targetSurface}.`;
      targetSurface = event.targetSurface;
      break;
    }
  }

  return {
    ...snapshot,
    activeSurface: event.type === 'HANDOFF_RECEIVED' ? event.targetSurface : snapshot.activeSurface,
    records: snapshot.records.map((item) => (item.id === updated.id ? updated : item)),
    audit: appendAudit(snapshot, updated, event, action, detail, targetSurface),
  };
}

export function appendSessionResumed(
  snapshot: WorkspaceSnapshot,
  sessionId: string,
  eventId: string,
  timestamp: string
): WorkspaceSnapshot {
  if (!sessionId.trim() || !eventId.trim() || !Number.isFinite(Date.parse(timestamp))) {
    throw new Error('The resumed session event is missing valid session or timestamp information.');
  }
  if (snapshot.audit.some((entry) => entry.id === eventId)) {
    throw new Error('This session event has already been recorded.');
  }
  const event: BaseReviewEvent = {
    recordId: '',
    expectedRevision: 0,
    sessionId,
    eventId,
    timestamp,
  };
  return {
    ...snapshot,
    audit: appendAudit(
      snapshot,
      null,
      event,
      'SESSION_RESUMED',
      'Restored the saved review session after a page load.'
    ),
  };
}
