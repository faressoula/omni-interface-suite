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
      $schema: 'https://tr.designtokens.org/format/',
      omni: {
        surface: { $type: 'string', $value: tokens.surface },
        density: { $type: 'string', $value: tokens.density },
        layout: {
          maxWidth: { $type: 'dimension', $value: tokens.maxWidth },
          cardPadding: { $type: 'dimension', $value: `${tokens.paddingPx}px` },
          stackGap: { $type: 'dimension', $value: `${tokens.gapPx}px` },
        },
        typography: {
          titleSize: { $type: 'dimension', $value: `${tokens.titleFontSizePx}px` },
          bodySize: { $type: 'dimension', $value: `${tokens.bodyFontSizePx}px` },
        },
      },
    },
    null,
    2
  );
}

export function generateHandoffSpec(
  record: TelemetryRecord,
  tokens: ResolvedTokenSet
): string {
  return JSON.stringify(
    {
      specVersion: '1.1.0',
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
    },
    null,
    2
  );
}