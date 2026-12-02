import {
  PlatformSurface,
  SpatialDensityMode,
  TelemetryRecord,
} from './omniStateMachine';

export interface ResolvedTokenSet {
  surface: PlatformSurface;
  density: SpatialDensityMode;
  paddingPx: number;
  gapPx: number;
  titleFontSizePx: number;
  bodyFontSizePx: number;
  maxWidth: string;
}

export interface TokenGuardrailIssue {
  code: 'MOBILE_BODY_TOO_SMALL' | 'LOW_CONFIDENCE_COMPACT' | 'UNLOCKED_HANDOFF_STATE';
  severity: 'warn' | 'error';
  message: string;
}

const DENSITY_SPEC: Record<
  SpatialDensityMode,
  Omit<ResolvedTokenSet, 'surface' | 'density' | 'maxWidth'>
> = {
  compact: {
    paddingPx: 14,
    gapPx: 10,
    titleFontSizePx: 16,
    bodyFontSizePx: 13,
  },
  balanced: {
    paddingPx: 20,
    gapPx: 14,
    titleFontSizePx: 17,
    bodyFontSizePx: 14,
  },
  expanded: {
    paddingPx: 26,
    gapPx: 20,
    titleFontSizePx: 19,
    bodyFontSizePx: 14,
  },
};

const SURFACE_MAX_WIDTH: Record<PlatformSurface, string> = {
  desktop: '1280px',
  tablet: '820px',
  mobile: '390px',
};

export function resolveTokenSet(
  surface: PlatformSurface,
  density: SpatialDensityMode
): ResolvedTokenSet {
  return {
    surface,
    density,
    maxWidth: SURFACE_MAX_WIDTH[surface],
    ...DENSITY_SPEC[density],
  };
}

export function validateTokenSet(
  record: TelemetryRecord,
  tokens: ResolvedTokenSet
): TokenGuardrailIssue[] {
  const issues: TokenGuardrailIssue[] = [];

  if (tokens.surface === 'mobile' && tokens.bodyFontSizePx < 13) {
    issues.push({
      code: 'MOBILE_BODY_TOO_SMALL',
      severity: 'error',
      message: `Mobile body font is ${tokens.bodyFontSizePx}px (< 13px minimum legibility floor).`,
    });
  }

  if (record.confidenceScore < 0.7 && tokens.density === 'compact') {
    issues.push({
      code: 'LOW_CONFIDENCE_COMPACT',
      severity: 'error',
      message: `Confidence is ${Math.round(record.confidenceScore * 100)}% (< 70%); compact density hides caveats.`,
    });
  }

  if (record.state === 'human_override' && !record.lockedBySession) {
    issues.push({
      code: 'UNLOCKED_HANDOFF_STATE',
      severity: 'warn',
      message: 'Record is in human_override without a lockedBySession owner.',
    });
  }

  return issues;
}

export function generateCssVariables(tokens: ResolvedTokenSet): string {
  return [
    `/* omni-interface-suite | surface=${tokens.surface} | density=${tokens.density} */`,
    `:root {`,
    `  --omni-surface: ${tokens.surface};`,
    `  --omni-density: ${tokens.density};`,
    `  --omni-container-max-width: ${tokens.maxWidth};`,
    `  --omni-card-padding: ${tokens.paddingPx}px;`,
    `  --omni-card-gap: ${tokens.gapPx}px;`,
    `  --omni-font-title: ${tokens.titleFontSizePx}px;`,
    `  --omni-font-body: ${tokens.bodyFontSizePx}px;`,
    `}`,
  ].join('\n');
}

export function generateW3cTokenJson(tokens: ResolvedTokenSet): string {
  return JSON.stringify(
    {
      $schema: 'https://www.designtokens.org/TR/2025.10/format/',
      omni: {
        context: {
          surface: { $type: 'string', $value: tokens.surface },
          density: { $type: 'string', $value: tokens.density },
        },
        layout: {
          maxWidth: { $type: 'dimension', $value: tokens.maxWidth },
          cardPadding: { $type: 'dimension', $value: `${tokens.paddingPx}px` },
          stackGap: { $type: 'dimension', $value: `${tokens.gapPx}px` },
          activeCardPadding: {
            $type: 'dimension',
            $value: '{omni.layout.cardPadding}',
          },
          activeStackGap: {
            $type: 'dimension',
            $value: '{omni.layout.stackGap}',
          },
        },
        typography: {
          titleSize: { $type: 'dimension', $value: `${tokens.titleFontSizePx}px` },
          bodySize: { $type: 'dimension', $value: `${tokens.bodyFontSizePx}px` },
        },
        $extensions: {
          'com.omni.dualAxis': {
            surface: tokens.surface,
            density: tokens.density,
          },
        },
      },
    },
    null,
    2
  );
}

export function generateTokenDiff(
  baseline: ResolvedTokenSet,
  target: ResolvedTokenSet
): string {
  const rows: string[] = [
    `Diff: (${baseline.surface}/${baseline.density}) -> (${target.surface}/${target.density})`,
  ];

  const checks: Array<[string, string | number, string | number]> = [
    ['maxWidth', baseline.maxWidth, target.maxWidth],
    ['cardPadding', `${baseline.paddingPx}px`, `${target.paddingPx}px`],
    ['stackGap', `${baseline.gapPx}px`, `${target.gapPx}px`],
    ['titleSize', `${baseline.titleFontSizePx}px`, `${target.titleFontSizePx}px`],
    ['bodySize', `${baseline.bodyFontSizePx}px`, `${target.bodyFontSizePx}px`],
  ];

  for (const [key, fromVal, toVal] of checks) {
    if (fromVal !== toVal) {
      rows.push(`  ${key}: ${fromVal} -> ${toVal}`);
    }
  }

  return rows.length === 1 ? `${rows[0]}\n  (no token changes)` : rows.join('\n');
}

export function generateHandoffSpec(
  record: TelemetryRecord,
  tokens: ResolvedTokenSet,
  issues: TokenGuardrailIssue[] = []
): string {
  return JSON.stringify(
    {
      specVersion: '1.2.0',
      generatedAt: new Date().toISOString(),
      module: {
        id: record.id,
        runId: record.runId,
        title: record.taskTitle,
        state: record.state,
        confidenceScore: Number(record.confidenceScore.toFixed(2)),
        lockedBySession: record.lockedBySession,
      },
      resolvedTokens: tokens,
      guardrailIssues: issues,
    },
    null,
    2
  );
}