import { describe, expect, it } from 'vitest';
import {
  appendSessionResumed,
  applyReviewEvent,
  TelemetryRecord,
} from './omniStateMachine';
import {
  createWorkspaceSnapshot,
  KeyValueStorage,
  loadWorkspace,
  parseWorkspaceSnapshot,
  receiveHandoff,
  saveWorkspace,
  WORKSPACE_STORAGE_KEY,
} from './workspaceStore';

class MemoryStorage implements KeyValueStorage {
  private readonly values = new Map<string, string>();

  getItem(key: string): string | null {
    return this.values.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    this.values.set(key, value);
  }
}

const record: TelemetryRecord = {
  id: 'run-01',
  runId: 'deploy-482',
  agentName: 'release-agent',
  taskTitle: 'Promote checkout canary',
  proposedCommand: 'rollout promote checkout-api --canary',
  blastRadius: 'checkout-api production',
  uncertaintyReason: 'Error budget burn is near the alert threshold.',
  latencyMs: 480,
  confidenceScore: 0.62,
  state: 'low_confidence',
  activeSurface: 'mobile',
  lockedBySession: null,
  revision: 0,
  updatedAt: '2026-12-01T00:00:00.000Z',
};

const handoffEvent = {
  type: 'HANDOFF_SURFACE' as const,
  recordId: record.id,
  expectedRevision: 0,
  targetSurface: 'tablet' as const,
  sessionId: 'mobile-session',
  eventId: 'event-1',
  timestamp: '2026-12-06T12:00:00.000Z',
};

describe('workspace persistence', () => {
  it('restores a saved session and appends a durable resume event after interruption', () => {
    const storage = new MemoryStorage();
    const initial = createWorkspaceSnapshot([record], 'mobile');
    const reviewed = applyReviewEvent(initial, {
      ...handoffEvent,
      targetSurface: 'desktop',
    });
    saveWorkspace(storage, reviewed);

    const restored = loadWorkspace(storage);
    expect(restored).not.toBeNull();
    const resumed = appendSessionResumed(
      restored!,
      'reopened-session',
      'event-2',
      '2026-12-06T12:05:00.000Z'
    );
    saveWorkspace(storage, resumed);

    expect(loadWorkspace(storage)).toMatchObject({
      records: [{ revision: 1, activeSurface: 'desktop' }],
      audit: [
        { id: 'event-1', action: 'HANDOFF_SENT' },
        { id: 'event-2', action: 'SESSION_RESUMED', previousEventId: 'event-1' },
      ],
    });
  });

  it('receives a handoff only when the event history is a valid continuation', () => {
    const initial = createWorkspaceSnapshot([record], 'mobile');
    const sent = applyReviewEvent(initial, handoffEvent);
    const incoming = { ...sent, activeSurface: 'tablet' as const };
    const received = receiveHandoff(
      initial,
      incoming,
      'tablet',
      'tablet-session',
      'event-2',
      '2026-12-06T12:01:00.000Z'
    );
    expect(received.records[0]).toMatchObject({
      activeSurface: 'tablet',
      lockedBySession: 'tablet-session',
      revision: 2,
    });
    expect(received.audit.map((entry) => entry.action)).toEqual([
      'HANDOFF_SENT',
      'HANDOFF_RECEIVED',
    ]);
  });

  it('rejects wrong-surface, stale, and divergent handoff packages without changing state', () => {
    const initial = createWorkspaceSnapshot([record], 'mobile');
    const sent = applyReviewEvent(initial, handoffEvent);
    const incoming = { ...sent, activeSurface: 'tablet' as const };
    expect(() =>
      receiveHandoff(initial, incoming, 'mobile', 'tablet-session', 'event-2', '2026-12-06T12:01:00.000Z')
    ).toThrow('addressed to tablet');

    const stale = createWorkspaceSnapshot([record], 'mobile');
    expect(() =>
      receiveHandoff(stale, stale, 'tablet', 'tablet-session', 'event-2', '2026-12-06T12:01:00.000Z')
    ).toThrow('no new review state');

    const conflicting = applyReviewEvent(initial, {
      ...handoffEvent,
      type: 'HANDOFF_SURFACE',
      targetSurface: 'desktop',
      eventId: 'other-branch',
    });
    expect(() =>
      receiveHandoff(conflicting, incoming, 'tablet', 'tablet-session', 'event-2', '2026-12-06T12:01:00.000Z')
    ).toThrow('stale or conflicts');

    const alteredQueue = {
      ...incoming,
      records: incoming.records.map((item) => ({ ...item, blastRadius: 'another service' })),
    };
    expect(() =>
      receiveHandoff(initial, alteredQueue, 'tablet', 'tablet-session', 'event-2', '2026-12-06T12:01:00.000Z')
    ).toThrow('different review queue');
  });

  it('rejects corrupted persisted data and reports storage write failures', () => {
    expect(() => parseWorkspaceSnapshot('{')).toThrow('not valid JSON');
    const storage = new MemoryStorage();
    storage.setItem(
      WORKSPACE_STORAGE_KEY,
      '{"schemaVersion":1,"activeSurface":"desktop","audit":[],"records":[{}]}'
    );
    expect(() => loadWorkspace(storage)).toThrow('"id" must be a non-empty string');

    const failingStorage: KeyValueStorage = {
      getItem: () => null,
      setItem: () => {
        throw new Error('quota exceeded');
      },
    };
    expect(() => saveWorkspace(failingStorage, createWorkspaceSnapshot([record]))).toThrow(
      'quota exceeded'
    );
  });

  it('migrates the previous review-only workspace without dropping its records or audit', () => {
    const storage = new MemoryStorage();
    storage.setItem(
      'omni-supervisor.workspace.v1',
      JSON.stringify({
        schemaVersion: 1,
        activeSurface: 'mobile',
        records: [record],
        audit: [],
      })
    );

    const migrated = loadWorkspace(storage);
    expect(migrated).toMatchObject({
      schemaVersion: 2,
      activeSurface: 'mobile',
      records: [{ id: record.id }],
      projects: [],
      tasks: [],
      agents: [],
      runs: [],
    });
    expect(storage.getItem(WORKSPACE_STORAGE_KEY)).not.toBeNull();
  });
});
