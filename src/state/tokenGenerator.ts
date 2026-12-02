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
  code: 'MOBILE_BODY_TOO_SMALL' | 'LOW_CONFIDENCE_COMPACT';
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
      message: `Mobile body size is ${tokens.bodyFontSizePx}px (minimum 13px).`,
    });
  }

  if (record.confidenceScore < 0.7 && tokens.density === 'compact') {
    issues.push({
      code: 'LOW_CONFIDENCE_COMPACT',
      severity: 'warn',
      message: `Confidence ${Math.round(record.confidenceScore * 100)}% (< 70%) paired with compact density.`,
    });
  }

  return issues;
}

export function generateCssVariables(tokens: ResolvedTokenSet): string {
  return [
    `/* surface=${tokens.surface} | density=${tokens.density} */`,
    `:root {`,
    `  --omni-surface: ${tokens.surface};`,
    `  --omni-density: ${tokens.density};`,
    `  --omni-max-width: ${tokens.maxWidth};`,
    `  --omni-padding: ${tokens.paddingPx}px;`,
    `  --omni-gap: ${tokens.gapPx}px;`,
    `  --omni-title-size: ${tokens.titleFontSizePx}px;`,
    `  --omni-body-size: ${tokens.bodyFontSizePx}px;`,
    `}`,
  ].join('\n');
}

export function generateW3cTokenJson(tokens: ResolvedTokenSet): string {
  return JSON.stringify(
    {
      $schema: 'https://www.designtokens.org/TR/2025.10/format/',
      omni: {
        layout: {
          maxWidth: { $type: 'dimension', $value: tokens.maxWidth },
          padding: { $type: 'dimension', $value: `${tokens.paddingPx}px` },
          gap: { $type: 'dimension', $value: `${tokens.gapPx}px` },
        },
        typography: {
          titleSize: { $type: 'dimension', $value: `${tokens.titleFontSizePx}px` },
          bodySize: { $type: 'dimension', $value: `${tokens.bodyFontSizePx}px` },
        },
        $extensions: {
          'com.omni.context': {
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
  const lines = [
    `Diff: (${baseline.surface}/${baseline.density}) -> (${target.surface}/${target.density})`,
  ];

  const pairs: Array<[string, string | number, string | number]> = [
    ['maxWidth', baseline.maxWidth, target.maxWidth],
    ['padding', `${baseline.paddingPx}px`, `${target.paddingPx}px`],
    ['gap', `${baseline.gapPx}px`, `${target.gapPx}px`],
    ['titleSize', `${baseline.titleFontSizePx}px`, `${target.titleFontSizePx}px`],
    ['bodySize', `${baseline.bodyFontSizePx}px`, `${target.bodyFontSizePx}px`],
  ];

  for (const [key, before, after] of pairs) {
    if (before !== after) {
      lines.push(`  ${key}: ${before} -> ${after}`);
    }
  }

  return lines.length === 1 ? `${lines[0]}\n  (no changes)` : lines.join('\n');
}

export function generateHandoffSpec(
  record: TelemetryRecord,
  tokens: ResolvedTokenSet,
  issues: TokenGuardrailIssue[] = []
): string {
  return JSON.stringify(
    {
      id: record.id,
      runId: record.runId,
      state: record.state,
      confidenceScore: Number(record.confidenceScore.toFixed(2)),
      lockedBySession: record.lockedBySession,
      tokens,
      issues,
    },
    null,
    2
  );
}