import {
  AuditAction,
  AuditEntry,
  PlatformSurface,
  TelemetryRecord,
  WorkspaceSnapshot,
  applyReviewEvent,
} from './omniStateMachine';
import { parseTelemetryRecords } from './telemetryImport';

export const WORKSPACE_STORAGE_KEY = 'omni-supervisor.workspace.v1';

export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

const ACTIONS: AuditAction[] = [
  'APPROVED',
  'OVERRIDE_APPLIED',
  'HANDOFF_SENT',
  'HANDOFF_RECEIVED',
  'SESSION_RESUMED',
];
const SURFACES: PlatformSurface[] = ['desktop', 'tablet', 'mobile'];

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isSurface(value: unknown): value is PlatformSurface {
  return typeof value === 'string' && SURFACES.includes(value as PlatformSurface);
}

function parseAudit(value: unknown, records: TelemetryRecord[]): AuditEntry[] {
  if (!Array.isArray(value)) {
    throw new Error('Saved workspace audit history must be an array.');
  }

  const recordIds = new Set(records.map((record) => record.id));
  const recordsById = new Map(records.map((record) => [record.id, record]));
  const eventIds = new Set<string>();
  const revisions = new Map(records.map((record) => [record.id, 0]));
  return value.map((item, index) => {
    const row = index + 1;
    if (!isObject(item)) {
      throw new Error(`Audit event ${row} must be an object.`);
    }
    const {
      id,
      sequence,
      previousEventId,
      recordId,
      runId,
      recordRevision,
      actorSessionId,
      action,
      detail,
      timestamp,
      targetSurface,
    } = item;
    const previousEntry = index === 0 ? null : value[index - 1];
    const expectedPreviousId = isObject(previousEntry) ? previousEntry.id : undefined;
    if (typeof id !== 'string' || !id.trim() || eventIds.has(id)) {
      throw new Error(`Audit event ${row} has a missing or duplicate id.`);
    }
    eventIds.add(id);
    if (
      sequence !== row ||
      (previousEventId !== null && typeof previousEventId !== 'string') ||
      previousEventId !== (index === 0 ? null : expectedPreviousId)
    ) {
      throw new Error(`Audit event ${row} breaks the ordered event history.`);
    }
    if (
      typeof actorSessionId !== 'string' ||
      !actorSessionId.trim() ||
      typeof detail !== 'string' ||
      !detail.trim() ||
      typeof timestamp !== 'string' ||
      !Number.isFinite(Date.parse(timestamp)) ||
      typeof action !== 'string' ||
      !ACTIONS.includes(action as AuditAction)
    ) {
      throw new Error(`Audit event ${row} contains invalid fields.`);
    }
    if (recordId === null) {
      if (runId !== null || recordRevision !== null || action !== 'SESSION_RESUMED') {
        throw new Error(`Audit event ${row} has an invalid workspace-level event shape.`);
      }
    } else {
      if (
        typeof recordId !== 'string' ||
        !recordIds.has(recordId) ||
        typeof runId !== 'string' ||
        runId !== recordsById.get(recordId)?.runId ||
        !Number.isInteger(recordRevision)
      ) {
        throw new Error(`Audit event ${row} references an invalid run.`);
      }
      const expectedRevision = (revisions.get(recordId) ?? 0) + 1;
      if (recordRevision !== expectedRevision) {
        throw new Error(`Audit event ${row} is missing a run revision.`);
      }
      revisions.set(recordId, expectedRevision);
    }
    if (
      (action === 'HANDOFF_SENT' || action === 'HANDOFF_RECEIVED') !==
      (targetSurface !== undefined)
    ) {
      throw new Error(`Audit event ${row} has an invalid handoff target.`);
    }
    if (targetSurface !== undefined && !isSurface(targetSurface)) {
      throw new Error(`Audit event ${row} has an unsupported handoff target.`);
    }
    return {
      id,
      sequence,
      previousEventId,
      recordId,
      runId,
      recordRevision,
      actorSessionId,
      action: action as AuditAction,
      detail,
      timestamp,
      ...(targetSurface ? { targetSurface } : {}),
    };
  });
}

function parseSnapshot(value: unknown): WorkspaceSnapshot {
  if (!isObject(value) || value.schemaVersion !== 1 || !isSurface(value.activeSurface)) {
    throw new Error('The workspace file has an unsupported or invalid format.');
  }
  const records = parseTelemetryRecords(JSON.stringify(value.records));
  const audit = parseAudit(value.audit, records);
  for (const record of records) {
    if (record.revision !== (audit.filter((entry) => entry.recordId === record.id).length)) {
      throw new Error(`Run "${record.id}" does not match its saved audit revisions.`);
    }
  }
  return { schemaVersion: 1, activeSurface: value.activeSurface, records, audit };
}

export function createWorkspaceSnapshot(
  records: TelemetryRecord[],
  activeSurface: PlatformSurface = 'desktop'
): WorkspaceSnapshot {
  return parseSnapshot({
    schemaVersion: 1,
    activeSurface,
    records: records.map((record) => ({ ...record, revision: record.revision ?? 0 })),
    audit: [],
  });
}

export function parseWorkspaceSnapshot(json: string): WorkspaceSnapshot {
  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch {
    throw new Error('The selected handoff file is not valid JSON.');
  }
  return parseSnapshot(value);
}

export function loadWorkspace(storage: KeyValueStorage): WorkspaceSnapshot | null {
  const serialized = storage.getItem(WORKSPACE_STORAGE_KEY);
  return serialized === null ? null : parseWorkspaceSnapshot(serialized);
}

export function saveWorkspace(storage: KeyValueStorage, snapshot: WorkspaceSnapshot): void {
  const validated = parseSnapshot(snapshot);
  storage.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify(validated));
}

function isPrefix(prefix: AuditEntry[], full: AuditEntry[]): boolean {
  return (
    prefix.length <= full.length &&
    prefix.every((entry, index) => JSON.stringify(entry) === JSON.stringify(full[index]))
  );
}

export function receiveHandoff(
  current: WorkspaceSnapshot,
  incoming: WorkspaceSnapshot,
  targetSurface: PlatformSurface,
  sessionId: string,
  eventId: string,
  timestamp: string
): WorkspaceSnapshot {
  if (
    current.records.length !== incoming.records.length ||
    current.records.some((record) => {
      const transferred = incoming.records.find((item) => item.id === record.id);
      return (
        !transferred ||
        record.runId !== transferred.runId ||
        record.agentName !== transferred.agentName ||
        record.taskTitle !== transferred.taskTitle ||
        record.proposedCommand !== transferred.proposedCommand ||
        record.blastRadius !== transferred.blastRadius ||
        record.uncertaintyReason !== transferred.uncertaintyReason ||
        record.confidenceScore !== transferred.confidenceScore ||
        record.latencyMs !== transferred.latencyMs ||
        record.state !== transferred.state
      );
    })
  ) {
    throw new Error('This handoff belongs to a different review queue.');
  }
  if (!isPrefix(current.audit, incoming.audit)) {
    throw new Error('This handoff is stale or conflicts with decisions on this device.');
  }
  if (current.audit.length === incoming.audit.length) {
    throw new Error('This handoff contains no new review state.');
  }
  if (incoming.activeSurface !== targetSurface) {
    throw new Error(`This handoff is addressed to ${incoming.activeSurface}, not ${targetSurface}.`);
  }

  const sentEvents = incoming.audit.filter(
    (entry) =>
      entry.action === 'HANDOFF_SENT' &&
      entry.targetSurface === targetSurface &&
      !incoming.audit.some(
        (later) =>
          later.sequence > entry.sequence &&
          later.recordId === entry.recordId &&
          later.action !== 'SESSION_RESUMED'
      )
  );
  if (sentEvents.length !== 1) {
    throw new Error('The handoff does not contain one unaccepted transfer for this surface.');
  }
  const sent = sentEvents[0];
  const record = incoming.records.find((item) => item.id === sent.recordId);
  if (!record || record.revision !== sent.recordRevision) {
    throw new Error('The run changed after this handoff was prepared.');
  }

  const merged: WorkspaceSnapshot = { ...incoming, activeSurface: targetSurface };
  return applyReviewEvent(merged, {
    type: 'HANDOFF_RECEIVED',
    recordId: record.id,
    expectedRevision: record.revision,
    targetSurface,
    sessionId,
    eventId,
    timestamp,
  });
}
