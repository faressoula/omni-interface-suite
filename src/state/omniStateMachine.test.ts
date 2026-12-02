import { describe, it, expect } from 'vitest';
import {
  resolveSpatialDensity,
  transitionRecord,
  TelemetryRecord,
} from './omniStateMachine';

const baseRecord: TelemetryRecord = {
  id: 'rec-test-1',
  runId: 'run_test_01',
  agentName: 'deploy-guard',
  taskTitle: 'Promote Canary Build v2.14.0',
  proposedCommand: 'kubectl argo rollouts promote checkout-api',
  blastRadius: 'cluster:us-east-prod',
  uncertaintyReason: 'Checking SLO burn rate',
  latencyMs: 520,
  confidenceScore: 0.95,
  state: 'idle',
  activeSurface: 'desktop',
  lockedBySession: null,
  updatedAt: '2026-12-01T00:00:00.000Z',
};

describe('resolveSpatialDensity', () => {
  it('returns expanded when confidence is below 0.70', () => {
    expect(resolveSpatialDensity('low_confidence', 0.62)).toBe('expanded');
    expect(resolveSpatialDensity('idle', 0.5)).toBe('expanded');
  });

  it('returns balanced when confidence is between 0.70 and 0.89 or state is human_override', () => {
    expect(resolveSpatialDensity('idle', 0.78)).toBe('balanced');
    expect(resolveSpatialDensity('human_override', 1.0)).toBe('balanced');
    expect(resolveSpatialDensity('human_override', 0.62)).toBe('balanced');
  });

  it('returns compact when confidence is 0.90 or higher and not overridden', () => {
    expect(resolveSpatialDensity('idle', 0.96)).toBe('compact');
  });
});

describe('transitionRecord', () => {
  it('locks record and switches surface on HANDOFF_SURFACE', () => {
    const next = transitionRecord(baseRecord, {
      type: 'HANDOFF_SURFACE',
      targetSurface: 'desktop',
      sessionId: 'mobile-triage-09',
    });
    expect(next.activeSurface).toBe('desktop');
    expect(next.lockedBySession).toBe('mobile-triage-09');
  });

  it('applies a manual override without changing model confidence', () => {
    const next = transitionRecord(baseRecord, {
      type: 'APPLY_HUMAN_OVERRIDE',
      manualValue: 'kubectl argo rollouts promote checkout-api --pause',
      sessionId: 'desktop-ops-01',
    });
    expect(next.proposedCommand).toContain('--pause');
    expect(next.confidenceScore).toBe(baseRecord.confidenceScore);
    expect(next.state).toBe('human_override');
  });

  it('records approval without changing model confidence', () => {
    const lowConfidenceRecord = {
      ...baseRecord,
      confidenceScore: 0.62,
      state: 'low_confidence' as const,
    };
    const next = transitionRecord(lowConfidenceRecord, {
      type: 'APPROVE_AS_IS',
      sessionId: 'reviewer-01',
    });

    expect(next.state).toBe('conflict_resolved');
    expect(next.confidenceScore).toBe(0.62);
  });
});