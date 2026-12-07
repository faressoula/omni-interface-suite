import { describe, expect, it } from 'vitest';
import {
  applyReviewEvent,
  resolveSpatialDensity,
  TelemetryRecord,
  WorkspaceSnapshot,
} from './omniStateMachine';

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

const workspace: WorkspaceSnapshot = {
  schemaVersion: 2,
  activeSurface: 'mobile',
  records: [record],
  projects: [],
  tasks: [],
  agents: [],
  runs: [],
  audit: [],
};

const baseEvent = {
  recordId: record.id,
  expectedRevision: 0,
  sessionId: 'operator-a',
  eventId: 'event-1',
  timestamp: '2026-12-06T12:00:00.000Z',
};

describe('resolveSpatialDensity', () => {
  it('adapts density to confidence and human overrides', () => {
    expect(resolveSpatialDensity('low_confidence', 0.62)).toBe('expanded');
    expect(resolveSpatialDensity('idle', 0.78)).toBe('balanced');
    expect(resolveSpatialDensity('human_override', 1)).toBe('balanced');
    expect(resolveSpatialDensity('idle', 0.96)).toBe('compact');
  });

  it('rejects invalid confidence values instead of rendering a misleading density', () => {
    for (const confidence of [-0.01, 1.01, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => resolveSpatialDensity('idle', confidence)).toThrow('finite number from 0 to 1');
    }
  });
});

describe('applyReviewEvent', () => {
  it('requires an exact blast-radius acknowledgement and desktop review for low-confidence approval', () => {
    expect(() =>
      applyReviewEvent(workspace, {
        ...baseEvent,
        type: 'APPROVE_AS_IS',
        activeSurface: 'mobile',
        acknowledgement: record.blastRadius,
      })
    ).toThrow('desktop surface');
    expect(() =>
      applyReviewEvent(workspace, {
        ...baseEvent,
        type: 'APPROVE_AS_IS',
        activeSurface: 'desktop',
        acknowledgement: 'checkout-api',
      })
    ).toThrow('exact blast radius');
    const approved = applyReviewEvent(workspace, {
      ...baseEvent,
      type: 'APPROVE_AS_IS',
      activeSurface: 'desktop',
      acknowledgement: record.blastRadius,
    });
    expect(approved.records[0]).toMatchObject({
      state: 'conflict_resolved',
      confidenceScore: 0.62,
      revision: 1,
    });
    expect(approved.audit[0].action).toBe('APPROVED');
  });

  it('accepts only one override when competing sessions submit the same revision', () => {
    const overridden = applyReviewEvent(workspace, {
      ...baseEvent,
      type: 'APPLY_HUMAN_OVERRIDE',
      manualValue: 'rollout pause checkout-api',
      activeSurface: 'desktop',
    });
    expect(overridden.records[0]).toMatchObject({
      proposedCommand: 'rollout pause checkout-api',
      confidenceScore: record.confidenceScore,
      state: 'human_override',
      revision: 1,
    });

    expect(() =>
      applyReviewEvent(overridden, {
        ...baseEvent,
        sessionId: 'operator-b',
        eventId: 'event-2',
        type: 'APPLY_HUMAN_OVERRIDE',
        manualValue: 'rollout undo checkout-api',
        activeSurface: 'desktop',
      })
    ).toThrow('changed in another session');
    expect(() =>
      applyReviewEvent(overridden, {
        ...baseEvent,
        expectedRevision: 1,
        sessionId: 'operator-b',
        eventId: 'event-2',
        type: 'APPLY_HUMAN_OVERRIDE',
        manualValue: 'rollout undo checkout-api',
        activeSurface: 'desktop',
      })
    ).toThrow('already has a final human decision');
  });

  it('rejects empty or unchanged overrides', () => {
    expect(() =>
      applyReviewEvent(workspace, {
        ...baseEvent,
        type: 'APPLY_HUMAN_OVERRIDE',
        manualValue: '  ',
        activeSurface: 'desktop',
      })
    ).toThrow('1 to 2000 characters');
    expect(() =>
      applyReviewEvent(workspace, {
        ...baseEvent,
        type: 'APPLY_HUMAN_OVERRIDE',
        manualValue: record.proposedCommand,
        activeSurface: 'desktop',
      })
    ).toThrow('must differ from the agent proposal');
  });

  it('does not allow approval while the agent is still streaming a proposal', () => {
    const streamingWorkspace = {
      ...workspace,
      records: [{ ...record, state: 'streaming' as const, confidenceScore: 0.96 }],
    };
    expect(() =>
      applyReviewEvent(streamingWorkspace, {
        ...baseEvent,
        type: 'APPROVE_AS_IS',
        activeSurface: 'desktop',
        acknowledgement: '',
      })
    ).toThrow('finish before approving');
  });

  it('prepares and receives a handoff while preserving the ordered audit history', () => {
    const sent = applyReviewEvent(workspace, {
      ...baseEvent,
      type: 'HANDOFF_SURFACE',
      targetSurface: 'desktop',
    });
    const received = applyReviewEvent(sent, {
      ...baseEvent,
      expectedRevision: 1,
      sessionId: 'desktop-operator',
      eventId: 'event-2',
      timestamp: '2026-12-06T12:01:00.000Z',
      type: 'HANDOFF_RECEIVED',
      targetSurface: 'desktop',
    });
    expect(received.records[0].revision).toBe(2);
    expect(received.audit.map((entry) => entry.action)).toEqual([
      'HANDOFF_SENT',
      'HANDOFF_RECEIVED',
    ]);
    expect(received.audit[1].previousEventId).toBe('event-1');
  });

  it('rejects a failed or stale handoff acceptance', () => {
    const sent = applyReviewEvent(workspace, {
      ...baseEvent,
      type: 'HANDOFF_SURFACE',
      targetSurface: 'desktop',
    });
    expect(() =>
      applyReviewEvent(sent, {
        ...baseEvent,
        expectedRevision: 1,
        eventId: 'event-2',
        type: 'HANDOFF_RECEIVED',
        targetSurface: 'tablet',
      })
    ).toThrow('no current handoff');
    expect(() =>
      applyReviewEvent(sent, {
        ...baseEvent,
        expectedRevision: 0,
        eventId: 'event-2',
        type: 'HANDOFF_RECEIVED',
        targetSurface: 'desktop',
      })
    ).toThrow('changed in another session');
  });
});
