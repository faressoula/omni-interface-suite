import { describe, expect, it } from 'vitest';
import { parseTelemetryRecords } from './telemetryImport';

const validRecord = {
  id: 'run-01',
  runId: 'batch-01',
  agentName: 'layout-agent',
  taskTitle: 'Responsive header',
  proposedCommand: 'density=balanced;',
  blastRadius: 'header',
  uncertaintyReason: 'Needs review on narrow screens.',
  latencyMs: 120,
  confidenceScore: 0.82,
  state: 'idle',
  activeSurface: 'desktop',
  lockedBySession: null,
  updatedAt: '2026-12-01T22:00:00.000Z',
};

describe('parseTelemetryRecords', () => {
  it('parses valid records and ignores unknown fields', () => {
    const records = parseTelemetryRecords(
      JSON.stringify([{ ...validRecord, unexpected: 'ignored' }])
    );

    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject(validRecord);
    expect('unexpected' in records[0]).toBe(false);
  });

  it('rejects invalid confidence and duplicate record IDs', () => {
    expect(() =>
      parseTelemetryRecords(JSON.stringify([{ ...validRecord, confidenceScore: 1.2 }]))
    ).toThrow('"confidenceScore" must be a number from 0 to 1');
    expect(() =>
      parseTelemetryRecords(JSON.stringify([validRecord, validRecord]))
    ).toThrow('duplicate id "run-01"');
  });

  it('rejects invalid JSON and empty datasets with actionable errors', () => {
    expect(() => parseTelemetryRecords('{')).toThrow('not valid JSON');
    expect(() => parseTelemetryRecords('[]')).toThrow('non-empty JSON array');
  });
});
