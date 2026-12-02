import { describe, expect, it } from 'vitest';
import {
  generateCssVariables,
  generateHandoffSpec,
  generateTokenDiff,
  generateW3cTokenJson,
  resolveTokenSet,
  validateTokenSet,
} from './tokenGenerator';
import { TelemetryRecord } from './omniStateMachine';

const sampleRecord: TelemetryRecord = {
  id: 'mod-02',
  runId: 'pdp_matrix_09',
  agentName: 'comparison-grid-agent',
  taskTitle: 'Multi-Model Comparison Table & Specs',
  proposedCommand: 'columns=4; sticky-first-col=true;',
  blastRadius: 'comparison-module',
  uncertaintyReason: 'Narrow mobile viewport risks label truncation.',
  latencyMs: 300,
  confidenceScore: 0.62,
  state: 'low_confidence',
  activeSurface: 'mobile',
  lockedBySession: 'mobile-review-02',
  updatedAt: '2026-12-01T20:14:00.000Z',
};

describe('tokenGenerator', () => {
  it('resolves density and surface tokens accurately', () => {
    const tokens = resolveTokenSet('mobile', 'expanded');
    expect(tokens.maxWidth).toBe('390px');
    expect(tokens.paddingPx).toBe(26);
    expect(tokens.gapPx).toBe(20);
  });

  it('flags low confidence paired with compact density', () => {
    const compactTokens = resolveTokenSet('desktop', 'compact');
    const issues = validateTokenSet(sampleRecord, compactTokens);
    expect(issues.some((i) => i.code === 'LOW_CONFIDENCE_COMPACT')).toBe(true);
  });

  it('generates CSS variables, W3C JSON, token diff, and handoff payload', () => {
    const fromTokens = resolveTokenSet('mobile', 'compact');
    const toTokens = resolveTokenSet('desktop', 'expanded');

    expect(generateCssVariables(toTokens)).toContain('--omni-padding: 26px;');
    expect(generateW3cTokenJson(toTokens)).toContain('"$type": "dimension"');
    expect(generateTokenDiff(fromTokens, toTokens)).toContain('padding: 14px -> 26px');
    expect(generateHandoffSpec(sampleRecord, toTokens, [])).toContain('"pdp_matrix_09"');  });
});