import React, { useState } from 'react';
import {
  PlatformSurface,
  TelemetryRecord,
  resolveSpatialDensity,
} from './state/omniStateMachine';
import { AuditEntry, OmniTelemetryCard } from './components/OmniTelemetryCard';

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
  const [confidenceOverride, setConfidenceOverride] = useState<number>(INITIAL_QUEUE[1].confidenceScore);
  const [compareStandardMode, setCompareStandardMode] = useState<boolean>(false);
  const [auditLog, setAuditLog] = useState<AuditEntry[]>([]);

  const activeBase = queue.find((r) => r.id === selectedId) ?? queue[0];
  const activeRecord: TelemetryRecord = {
    ...activeBase,
    confidenceScore: confidenceOverride,
    state:
      activeBase.state === 'human_override' || activeBase.state === 'conflict_resolved'
        ? activeBase.state
        : confidenceOverride < 0.7
        ? 'low_confidence'
        : 'idle',
    activeSurface: surface,
  };

  const activeDensity = compareStandardMode
    ? 'compact'
    : resolveSpatialDensity(activeRecord.state, activeRecord.confidenceScore);

  const handleSelectItem = (item: TelemetryRecord) => {
    setSelectedId(item.id);
    setConfidenceOverride(item.confidenceScore);
  };

  const handleRecordCommitted = (updated: TelemetryRecord, entry: AuditEntry) => {
    setQueue((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
    setConfidenceOverride(updated.confidenceScore);
    setAuditLog((prev) => [entry, ...prev]);

    const nextPending = queue.find(
      (r) => r.id !== updated.id && r.state !== 'conflict_resolved' && r.state !== 'human_override'
    );
    if (nextPending) {
      setSelectedId(nextPending.id);
      setConfidenceOverride(nextPending.confidenceScore);
    }
  };

  const handleEscalateSurface = (updated: TelemetryRecord) => {
    setQueue((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
    setSurface('desktop');
    setCompareStandardMode(false);
    setAuditLog((prev) => [
      {
        id: `${updated.id}-handoff-${Date.now()}`,
        runId: updated.runId,
        action: 'SURFACE_ESCALATION',
        detail: `Locked session (${updated.lockedBySession}) & escalated to desktop`,
        timestamp: new Date().toLocaleTimeString(),
      },
      ...prev,
    ]);
  };

  const gridTemplateColumns =
    surface === 'desktop'
      ? '260px minmax(0, 1fr) 300px'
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
          alignItems: 'center',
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
            omni-interface-suite // risk-calibrated-orchestrator
          </div>
          <h1 style={{ margin: 0, fontSize: '24px', fontWeight: 700, letterSpacing: '-0.02em' }}>
            Agent Execution &amp; Spatial Density Workbench
          </h1>
        </div>

        {/* Before vs After Comparison Toggle */}
        <div style={{ display: 'flex', gap: '8px' }}>
          <button
            onClick={() => setCompareStandardMode(false)}
            style={{
              padding: '7px 12px',
              borderRadius: '8px',
              border: '1px solid',
              borderColor: !compareStandardMode ? '#70AAB3' : 'rgba(255,255,255,0.12)',
              backgroundColor: !compareStandardMode ? 'rgba(112, 170, 179, 0.14)' : '#1d1d1f',
              color: !compareStandardMode ? '#70AAB3' : '#f5f5f7',
              fontFamily: 'var(--omni-font-mono)',
              fontSize: '12px',
              cursor: 'pointer',
              transition: 'background-color 180ms ease, border-color 180ms ease, color 180ms ease',
            }}
          >
            Omni Adaptive
          </button>
          <button
            onClick={() => setCompareStandardMode(true)}
            style={{
              padding: '7px 12px',
              borderRadius: '8px',
              border: '1px solid',
              borderColor: compareStandardMode ? '#fbbf24' : 'rgba(255,255,255,0.12)',
              backgroundColor: compareStandardMode ? 'rgba(245, 158, 11, 0.14)' : '#1d1d1f',
              color: compareStandardMode ? '#fbbf24' : '#f5f5f7',
              fontFamily: 'var(--omni-font-mono)',
              fontSize: '12px',
              cursor: 'pointer',
              transition: 'background-color 180ms ease, border-color 180ms ease, color 180ms ease',
            }}
          >
            Standard UI (Static)
          </button>
        </div>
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
                  transition: 'background-color 180ms ease, border-color 180ms ease, color 180ms ease',
                }}
              >
                {item}
              </button>
            ))}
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

      {/* Adaptive Workspace */}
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
            transition: 'grid-template-columns 220ms cubic-bezier(0.22, 1, 0.36, 1)',
          }}
        >
          {/* Pane 1: Live Queue */}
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
              AGENT QUEUE ({queue.length})
            </div>
            {queue.map((item) => {
              const selected = item.id === activeRecord.id;
              const resolved = item.state === 'conflict_resolved' || item.state === 'human_override';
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
                    transition: 'background-color 160ms ease, border-color 160ms ease',
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      fontFamily: 'var(--omni-font-mono)',
                      fontSize: '11px',
                      color: resolved ? '#34d399' : '#70AAB3',
                      marginBottom: '2px',
                    }}
                  >
                    <span>{item.runId}</span>
                    <span>{resolved ? item.state : `${Math.round(item.confidenceScore * 100)}%`}</span>
                  </div>
                  <div style={{ fontSize: '13px', fontWeight: 500, lineHeight: 1.35 }}>
                    {item.taskTitle}
                  </div>
                </button>
              );
            })}
          </aside>

          {/* Pane 2: Active Execution Card */}
          <div>
            <OmniTelemetryCard
              key={`${activeRecord.id}-${surface}-${compareStandardMode}`}
              initialRecord={activeRecord}
              surface={surface}
              sessionId="desktop-ops-01"
              compareStandardMode={compareStandardMode}
              onRecordCommitted={handleRecordCommitted}
              onEscalateSurface={handleEscalateSurface}
            />
          </div>

          {/* Pane 3: Audit & State Telemetry (Desktop) */}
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
              <div style={{ color: '#70AAB3', fontWeight: 600 }}>EXECUTION AUDIT LOG</div>
              {auditLog.length === 0 ? (
                <div style={{ color: '#6e6e73', lineHeight: 1.45 }}>
                  No actions committed yet. Approve a task, patch a command, or escalate a mobile
                  low-confidence item to record state transitions.
                </div>
              ) : (
                auditLog.map((entry) => (
                  <div
                    key={entry.id}
                    className="omni-audit-enter"
                    style={{
                      padding: '8px 10px',
                      borderRadius: '8px',
                      backgroundColor: '#111214',
                      border: '1px solid rgba(255,255,255,0.06)',
                      color: '#f5f5f7',
                      lineHeight: 1.4,
                    }}
                  >
                    <div style={{ color: '#70AAB3' }}>
                      {entry.timestamp} • {entry.action}
                    </div>
                    <div>{entry.detail}</div>
                  </div>
                ))
              )}
            </aside>
          )}
        </div>
      </section>
    </main>
  );
}