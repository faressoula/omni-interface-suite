import React, { useState } from 'react';
import {
  PlatformSurface,
  TelemetryRecord,
  resolveSpatialDensity,
  transitionRecord,
} from './state/omniStateMachine';
import { OmniTelemetryCard } from './components/OmniTelemetryCard';

const SURFACE_WIDTHS: Record<PlatformSurface, string> = {
  desktop: '100%',
  tablet: '820px',
  mobile: '390px',
};

const INITIAL_QUEUE: TelemetryRecord[] = [
  {
    id: 'rec-01',
    runId: 'run_89a4c',
    agentName: 'triage-bot',
    taskTitle: 'Label & Route GitHub Issue #412 (Memory Leak in Worker Pool)',
    proposedCommand: 'gh issue edit 412 --add-label "bug,runtime" --assignee @core-systems',
    blastRadius: 'repo:acme/worker-engine (metadata only)',
    uncertaintyReason: 'Stack trace matches 14 prior issues in worker_pool.c with 96% similarity.',
    latencyMs: 410,
    confidenceScore: 0.96,
    state: 'idle',
    activeSurface: 'desktop',
    lockedBySession: null,
    updatedAt: '2026-12-01T20:10:00.000Z',
  },
  {
    id: 'rec-02',
    runId: 'run_89a7f',
    agentName: 'schema-migrator',
    taskTitle: 'Drop Unused Index on Production Orders Table',
    proposedCommand: 'DROP INDEX CONCURRENTLY idx_orders_legacy_ref ON prod.orders;',
    blastRadius: 'db:prod-primary (42.8M rows • irreversible)',
    uncertaintyReason: 'Index had 0 reads in 14 days, but monthly billing cron runs on the 1st.',
    latencyMs: 1180,
    confidenceScore: 0.62,
    state: 'low_confidence',
    activeSurface: 'mobile',
    lockedBySession: 'mobile-triage-04',
    updatedAt: '2026-12-01T20:14:00.000Z',
  },
  {
    id: 'rec-03',
    runId: 'run_90b1e',
    agentName: 'deploy-guard',
    taskTitle: 'Promote Canary Build v2.14.0 to 100% Traffic',
    proposedCommand: 'kubectl argo rollouts promote checkout-api --namespace=prod',
    blastRadius: 'cluster:us-east-prod (24 pods • p99 latency +4ms)',
    uncertaintyReason: 'Canary passed 9/10 health checks; 1 metric still warming up.',
    latencyMs: 640,
    confidenceScore: 0.78,
    state: 'idle',
    activeSurface: 'desktop',
    lockedBySession: null,
    updatedAt: '2026-12-01T20:18:00.000Z',
  },
];

export default function App() {
  const [surface, setSurface] = useState<PlatformSurface>('desktop');
  const [queue, setQueue] = useState<TelemetryRecord[]>(INITIAL_QUEUE);
  const [selectedId, setSelectedId] = useState<string>(INITIAL_QUEUE[1].id);
  const [confidenceOverride, setConfidenceOverride] = useState<number>(0.62);
  const [showInspector, setShowInspector] = useState<boolean>(true);

  const activeBase = queue.find((r) => r.id === selectedId) ?? queue[0];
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

  const activeDensity = resolveSpatialDensity(activeRecord.state, activeRecord.confidenceScore);

  const handleSelectItem = (item: TelemetryRecord) => {
    setSelectedId(item.id);
    setConfidenceOverride(item.confidenceScore);
  };

  const handleEscalateToDesktop = () => {
    const updated = transitionRecord(activeRecord, {
      type: 'HANDOFF_SURFACE',
      targetSurface: 'desktop',
      sessionId: 'mobile-triage-04 -> desktop-ops-01',
    });
    setQueue((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
    setSurface('desktop');
    setShowInspector(true);
  };

  const gridTemplateColumns =
    surface === 'desktop'
      ? showInspector
        ? '260px minmax(0, 1fr) 300px'
        : '260px minmax(0, 1fr)'
      : surface === 'tablet'
      ? '240px minmax(0, 1fr)'
      : '1fr';

  return (
    <main
      style={{
        minHeight: '100vh',
        padding: '28px 20px',
        fontFamily: 'var(--omni-font-sans)',
        maxWidth: '1280px',
        margin: '0 auto',
      }}
    >
      {/* Top Bar */}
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
            omni-interface-suite // cross-surface-orchestrator
          </div>
          <h1 style={{ margin: 0, fontSize: '24px', fontWeight: 700, letterSpacing: '-0.02em' }}>
            Agent Execution & Spatial Density Workbench
          </h1>
        </div>

        <button
          onClick={() => setShowInspector((v) => !v)}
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
          {showInspector ? 'Hide Token Inspector' : 'Show Token Inspector'}
        </button>
      </header>

      {/* Dual-Axis Controls */}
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
                Lock & Escalate to Desktop
              </button>
            )}
          </div>
        </div>

        <div style={{ flex: '1 1 260px', maxWidth: '380px' }}>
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
            <span>AXIS_2: CERTAINTY_SCORE</span>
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

      {/* Adaptive Multi-Pane Container */}
      <section
        style={{
          maxWidth: SURFACE_WIDTHS[surface],
          margin: '0 auto',
          transition: 'max-width 220ms ease',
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
          {/* Pane 1: Queue */}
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
              QUEUE ({queue.length})
            </div>
            {queue.map((item) => {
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

          {/* Pane 2: Active Telemetry Card */}
          <div>
            <OmniTelemetryCard
              key={`${activeRecord.id}-${surface}-${Math.round(confidenceOverride * 100)}`}
              initialRecord={activeRecord}
              surface={surface}
              sessionId="desktop-ops-01"
            />
          </div>

          {/* Pane 3: Live Token & State Inspector (Desktop when enabled) */}
          {surface === 'desktop' && showInspector && (
            <aside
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
              <div style={{ color: '#70AAB3', fontWeight: 600 }}>TOKEN & STATE TELEMETRY</div>
              <div>surface: {surface}</div>
              <div>density: {activeDensity}</div>
              <div>state: {activeRecord.state}</div>
              <div>session_lock: {activeRecord.lockedBySession ?? 'unlocked'}</div>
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
                {JSON.stringify(
                  {
                    runId: activeRecord.runId,
                    confidence: Number(confidenceOverride.toFixed(2)),
                    density: activeDensity,
                    lockedBySession: activeRecord.lockedBySession,
                  },
                  null,
                  2
                )}
              </pre>
            </aside>
          )}
        </div>
      </section>
    </main>
  );
}