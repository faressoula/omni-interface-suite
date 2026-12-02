import React, { useState } from 'react';
import {
  PlatformSurface,
  SpatialDensityMode,
  TelemetryRecord,
  resolveSpatialDensity,
  transitionRecord,
} from './state/omniStateMachine';
import {
  generateCssVariables,
  generateHandoffSpec,
  generateTokenDiff,
  generateW3cTokenJson,
  resolveTokenSet,
  validateTokenSet,
} from './state/tokenGenerator';
import { OmniTelemetryCard } from './components/OmniTelemetryCard';
import { LivePreviewStage } from './components/LivePreviewStage';

type GeneratorTab = 'css' | 'w3c' | 'diff' | 'handoff';
type DensitySelection = 'auto' | SpatialDensityMode;

const SURFACE_WIDTHS: Record<PlatformSurface, string> = {
  desktop: '100%',
  tablet: '820px',
  mobile: '390px',
};

const INITIAL_MODULES: TelemetryRecord[] = [
  {
    id: 'mod-01',
    runId: 'pdp_hero_v4',
    agentName: 'spec-layout-engine',
    taskTitle: 'Hero Feature Banner & Primary Value Proposition',
    proposedCommand: 'grid-template: "media spec" 1fr 380px / auto 1fr; density=compact;',
    blastRadius: 'pdp-above-the-fold (mobile + desktop)',
    uncertaintyReason: 'Headline + 3-bullet spec list fits cleanly above mobile fold at 96% clarity.',
    latencyMs: 180,
    confidenceScore: 0.96,
    state: 'idle',
    activeSurface: 'desktop',
    lockedBySession: null,
    updatedAt: '2026-12-01T20:10:00.000Z',
  },
  {
    id: 'mod-02',
    runId: 'pdp_matrix_09',
    agentName: 'comparison-grid-agent',
    taskTitle: 'Multi-Model Comparison Table & Thermal/Capacity Specs',
    proposedCommand: 'columns=4; sticky-first-col=true; collapse-rows-mobile=true;',
    blastRadius: 'comparison-module (12 spec rows • horizontal scroll risk on <420px)',
    uncertaintyReason: 'Multi-column comparison table compresses cell labels on 390px mobile.',
    latencyMs: 340,
    confidenceScore: 0.62,
    state: 'low_confidence',
    activeSurface: 'mobile',
    lockedBySession: 'mobile-review-02',
    updatedAt: '2026-12-01T20:14:00.000Z',
  },
  {
    id: 'mod-03',
    runId: 'pdp_hotspot_03',
    agentName: 'hotspot-mapper',
    taskTitle: 'Interactive Component Callouts & Setup Checklist',
    proposedCommand: 'pins=5; popover-mode=drawer-on-mobile; spacing=balanced;',
    blastRadius: 'secondary-gallery (5 callout pins • touch target >= 44px)',
    uncertaintyReason: 'Pin #4 sits near right edge on 820px tablet; verified safe spacing on 4/5 pins.',
    latencyMs: 240,
    confidenceScore: 0.81,
    state: 'idle',
    activeSurface: 'desktop',
    lockedBySession: null,
    updatedAt: '2026-12-01T20:18:00.000Z',
  },
  {
    id: 'mod-04',
    runId: 'email_invite_01',
    agentName: 'mjml-block-planner',
    taskTitle: 'Event Invitation & Feature Highlight Email Block',
    proposedCommand: 'mj-section stack-mobile=true; cta-full-width-mobile=true; padding=20px;',
    blastRadius: 'email-campaign-block (desktop 600px + mobile client stack)',
    uncertaintyReason: 'Two-column feature row stacks cleanly on mobile; verify CTA contrast & spacing.',
    latencyMs: 210,
    confidenceScore: 0.88,
    state: 'idle',
    activeSurface: 'desktop',
    lockedBySession: null,
    updatedAt: '2026-12-01T20:22:00.000Z',
  },
];

export default function App() {
  const [surface, setSurface] = useState<PlatformSurface>('desktop');
  const [modules, setModules] = useState<TelemetryRecord[]>(INITIAL_MODULES);
  const [selectedId, setSelectedId] = useState<string>(INITIAL_MODULES[0].id);
  const [confidenceOverride, setConfidenceOverride] = useState<number>(
    INITIAL_MODULES[0].confidenceScore
  );
  const [densitySelection, setDensitySelection] = useState<DensitySelection>('auto');
  const [generatorTab, setGeneratorTab] = useState<GeneratorTab>('css');
  const [copied, setCopied] = useState<boolean>(false);

  const activeBase = modules.find((r) => r.id === selectedId) ?? modules[0];
  const activeRecord: TelemetryRecord = {
    ...activeBase,
    confidenceScore: confidenceOverride,
    state:
      activeBase.state === 'human_override'
        ? 'human_override'
        : confidenceOverride < 0.7
        ? 'low_confidence'
        : 'idle',
    activeSurface: surface,
  };

  const activeDensity =
    densitySelection === 'auto'
      ? resolveSpatialDensity(activeRecord.state, activeRecord.confidenceScore)
      : densitySelection;

  const resolvedTokens = resolveTokenSet(surface, activeDensity);
  const baselineTokens = resolveTokenSet('mobile', 'compact');
  const guardrailIssues = validateTokenSet(activeRecord, resolvedTokens);

  const generatedOutput =
    generatorTab === 'css'
      ? generateCssVariables(resolvedTokens)
      : generatorTab === 'w3c'
      ? generateW3cTokenJson(resolvedTokens)
      : generatorTab === 'diff'
      ? generateTokenDiff(baselineTokens, resolvedTokens)
      : generateHandoffSpec(activeRecord, resolvedTokens, guardrailIssues);

  const handleSelectItem = (item: TelemetryRecord) => {
    setSelectedId(item.id);
    setConfidenceOverride(item.confidenceScore);
    setDensitySelection('auto');
    setCopied(false);
  };

  const handleEscalateToDesktop = () => {
    const updated = transitionRecord(activeRecord, {
      type: 'HANDOFF_SURFACE',
      targetSurface: 'desktop',
      sessionId: 'mobile-review-02 -> desktop-design-01',
    });
    setModules((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
    setSurface('desktop');
  };

  const handleCopyOutput = async () => {
    try {
      await navigator.clipboard.writeText(generatedOutput);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  };

  const handleDownloadOutput = () => {
    const ext = generatorTab === 'css' ? 'css' : generatorTab === 'diff' ? 'txt' : 'json';
    const blob = new Blob([generatedOutput], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `omni-${surface}-${activeDensity}-${generatorTab}.${ext}`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const gridTemplateColumns =
    surface === 'desktop'
      ? '250px minmax(0, 1fr) 340px'
      : surface === 'tablet'
      ? '230px minmax(0, 1fr)'
      : '1fr';

  return (
    <main
      style={{
        minHeight: '100vh',
        padding: '28px 20px',
        fontFamily: 'var(--omni-font-sans)',
        maxWidth: '1360px',
        margin: '0 auto',
      }}
    >
      <header
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'space-between',
          alignItems: 'flex-end',
          gap: '16px',
          marginBottom: '20px',
        }}
      >
        <div>
          <div
            style={{
              fontFamily: 'var(--omni-font-mono)',
              fontSize: '12px',
              color: '#70AAB3',
              marginBottom: '4px',
            }}
          >
            omni-interface-suite // dual-axis-design-token-system
          </div>
          <h1 style={{ margin: 0, fontSize: '24px', fontWeight: 700, letterSpacing: '-0.02em' }}>
            Multi-Surface Layout Token &amp; Guardrail Workbench
          </h1>
        </div>

        <div style={{ display: 'flex', gap: '8px' }}>
          <button
            onClick={handleCopyOutput}
            style={{
              padding: '7px 12px',
              borderRadius: '8px',
              border: '1px solid rgba(112, 170, 179, 0.45)',
              backgroundColor: 'rgba(112, 170, 179, 0.14)',
              color: '#70AAB3',
              fontFamily: 'var(--omni-font-mono)',
              fontSize: '12px',
              cursor: 'pointer',
            }}
          >
            {copied ? 'Copied!' : `Copy ${generatorTab.toUpperCase()}`}
          </button>
          <button
            onClick={handleDownloadOutput}
            style={{
              padding: '7px 12px',
              borderRadius: '8px',
              border: '1px solid rgba(255,255,255,0.14)',
              backgroundColor: '#1d1d1f',
              color: '#f5f5f7',
              fontFamily: 'var(--omni-font-mono)',
              fontSize: '12px',
              cursor: 'pointer',
            }}
          >
            Export File
          </button>
        </div>
      </header>

      <section
        style={{
          backgroundColor: '#1d1d1f',
          border: '1px solid rgba(255,255,255,0.08)',
          borderRadius: '14px',
          padding: '16px 20px',
          marginBottom: '22px',
          display: 'flex',
          flexWrap: 'wrap',
          gap: '20px',
          alignItems: 'center',
          justifyContent: 'space-between',
        }}
      >
        <div>
          <span
            style={{
              display: 'block',
              fontFamily: 'var(--omni-font-mono)',
              fontSize: '11px',
              color: '#98989d',
              marginBottom: '6px',
            }}
          >
            AXIS_1: SURFACE_TOPOLOGY
          </span>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            {(['desktop', 'tablet', 'mobile'] as PlatformSurface[]).map((item) => (
              <button
                key={item}
                onClick={() => setSurface(item)}
                style={{
                  padding: '6px 12px',
                  borderRadius: '8px',
                  border: '1px solid',
                  borderColor: surface === item ? '#70AAB3' : 'rgba(255,255,255,0.12)',
                  backgroundColor: surface === item ? 'rgba(112, 170, 179, 0.14)' : '#111214',
                  color: surface === item ? '#70AAB3' : '#f5f5f7',
                  fontSize: '13px',
                  fontWeight: 600,
                  cursor: 'pointer',
                  textTransform: 'capitalize',
                }}
              >
                {item}
              </button>
            ))}
            {surface !== 'desktop' && (
              <button
                onClick={handleEscalateToDesktop}
                style={{
                  padding: '6px 12px',
                  borderRadius: '8px',
                  border: '1px solid rgba(245, 158, 11, 0.45)',
                  backgroundColor: 'rgba(245, 158, 11, 0.12)',
                  color: '#fbbf24',
                  fontSize: '12px',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                Lock &amp; Escalate to Desktop
              </button>
            )}
          </div>
        </div>

        <div>
          <span
            style={{
              display: 'block',
              fontFamily: 'var(--omni-font-mono)',
              fontSize: '11px',
              color: '#98989d',
              marginBottom: '6px',
            }}
          >
            AXIS_2: DENSITY_MODE
          </span>
          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
            {(['auto', 'compact', 'balanced', 'expanded'] as DensitySelection[]).map((mode) => (
              <button
                key={mode}
                onClick={() => setDensitySelection(mode)}
                style={{
                  padding: '6px 10px',
                  borderRadius: '8px',
                  border: '1px solid',
                  borderColor: densitySelection === mode ? '#70AAB3' : 'rgba(255,255,255,0.12)',
                  backgroundColor:
                    densitySelection === mode ? 'rgba(112, 170, 179, 0.14)' : '#111214',
                  color: densitySelection === mode ? '#70AAB3' : '#f5f5f7',
                  fontSize: '12px',
                  fontWeight: 600,
                  cursor: 'pointer',
                  textTransform: 'capitalize',
                }}
              >
                {mode}
              </button>
            ))}
          </div>
        </div>

        <div style={{ flex: '1 1 220px', maxWidth: '300px' }}>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              fontFamily: 'var(--omni-font-mono)',
              fontSize: '11px',
              color: '#98989d',
              marginBottom: '6px',
            }}
          >
            <span>LAYOUT_FIT_CONFIDENCE</span>
            <span style={{ color: '#f5f5f7' }}>
              {Math.round(confidenceOverride * 100)}% → {activeDensity}
            </span>
          </div>
          <input
            type="range"
            min="0.40"
            max="0.99"
            step="0.01"
            value={confidenceOverride}
            onChange={(e) => setConfidenceOverride(parseFloat(e.target.value))}
            style={{ width: '100%', accentColor: '#70AAB3', cursor: 'pointer' }}
          />
        </div>
      </section>

      <section
        style={{
          maxWidth: SURFACE_WIDTHS[surface],
          margin: '0 auto',
          transition: 'max-width 240ms cubic-bezier(0.22, 1, 0.36, 1)',
        }}
      >
        <div
          style={{
            display: 'grid',
            gridTemplateColumns,
            gap: '16px',
            alignItems: 'start',
          }}
        >
          <aside
            style={{
              backgroundColor: '#1d1d1f',
              border: '1px solid rgba(255,255,255,0.08)',
              borderRadius: '12px',
              padding: '12px',
              display: 'flex',
              flexDirection: 'column',
              gap: '8px',
            }}
          >
            <div
              style={{
                fontFamily: 'var(--omni-font-mono)',
                fontSize: '11px',
                color: '#98989d',
                padding: '2px 4px',
              }}
            >
              LAYOUT ARCHETYPES ({modules.length})
            </div>
            {modules.map((item) => {
              const selected = item.id === activeRecord.id;
              return (
                <button
                  key={item.id}
                  onClick={() => handleSelectItem(item)}
                  style={{
                    textAlign: 'left',
                    padding: '10px',
                    borderRadius: '8px',
                    border: '1px solid',
                    borderColor: selected ? '#70AAB3' : 'rgba(255,255,255,0.06)',
                    backgroundColor: selected ? 'rgba(112, 170, 179, 0.12)' : '#111214',
                    color: '#f5f5f7',
                    cursor: 'pointer',
                  }}
                >
                  <div
                    style={{
                      fontFamily: 'var(--omni-font-mono)',
                      fontSize: '11px',
                      color: '#70AAB3',
                      marginBottom: '2px',
                    }}
                  >
                    {item.runId} • {Math.round(item.confidenceScore * 100)}%
                  </div>
                  <div style={{ fontSize: '13px', fontWeight: 500, lineHeight: 1.35 }}>
                    {item.taskTitle}
                  </div>
                </button>
              );
            })}
          </aside>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
            <LivePreviewStage
              moduleId={activeRecord.id}
              tokens={resolvedTokens}
              issues={guardrailIssues}
            />

            {guardrailIssues.length > 0 && (
              <div
                className="omni-audit-enter"
                style={{
                  backgroundColor: '#1d1d1f',
                  border: '1px solid rgba(239, 68, 68, 0.45)',
                  borderRadius: '12px',
                  padding: '12px 14px',
                  fontFamily: 'var(--omni-font-mono)',
                  fontSize: '11px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '6px',
                }}
              >
                <div style={{ color: '#f87171', fontWeight: 600 }}>
                  GUARDRAIL VIOLATIONS DETECTED ({guardrailIssues.length})
                </div>
                {guardrailIssues.map((issue) => (
                  <div key={issue.code} style={{ color: '#e5e5ea', lineHeight: 1.4 }}>
                    [{issue.severity.toUpperCase()}] {issue.message}
                  </div>
                ))}
              </div>
            )}

            <OmniTelemetryCard
              key={`${activeRecord.id}-${surface}-${Math.round(confidenceOverride * 100)}`}
              initialRecord={activeRecord}
              surface={surface}
              sessionId="desktop-design-01"
            />
          </div>

          {surface === 'desktop' && (
            <aside
              className="omni-audit-enter"
              style={{
                backgroundColor: '#1d1d1f',
                border: '1px solid rgba(255,255,255,0.08)',
                borderRadius: '12px',
                padding: '14px',
                fontFamily: 'var(--omni-font-mono)',
                fontSize: '11px',
                color: '#98989d',
                display: 'flex',
                flexDirection: 'column',
                gap: '10px',
              }}
            >
              <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                {(['css', 'w3c', 'diff', 'handoff'] as GeneratorTab[]).map((tab) => (
                  <button
                    key={tab}
                    onClick={() => {
                      setGeneratorTab(tab);
                      setCopied(false);
                    }}
                    style={{
                      padding: '5px 8px',
                      borderRadius: '6px',
                      border: '1px solid',
                      borderColor: generatorTab === tab ? '#70AAB3' : 'rgba(255,255,255,0.1)',
                      backgroundColor:
                        generatorTab === tab ? 'rgba(112, 170, 179, 0.14)' : '#111214',
                      color: generatorTab === tab ? '#70AAB3' : '#f5f5f7',
                      fontSize: '11px',
                      textTransform: 'uppercase',
                      cursor: 'pointer',
                    }}
                  >
                    {tab}
                  </button>
                ))}
              </div>

              <pre
                style={{
                  margin: 0,
                  padding: '10px',
                  borderRadius: '8px',
                  backgroundColor: '#111214',
                  color: '#f5f5f7',
                  overflowX: 'auto',
                  lineHeight: 1.45,
                }}
              >
                {generatedOutput}
              </pre>
            </aside>
          )}
        </div>
      </section>
    </main>
  );
}