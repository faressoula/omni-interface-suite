import React, { ChangeEvent, useMemo, useRef, useState } from 'react';
import {
  PlatformSurface,
  SpatialDensityMode,
  TelemetryRecord,
  resolveSpatialDensity,
} from './state/omniStateMachine.ts';
import { AuditEntry, OmniTelemetryCard } from './components/OmniTelemetryCard';
import {
  generateCssVariables,
  generateHandoffSpec,
  generateTokenDiff,
  generateW3cTokenJson,
  resolveTokenSet,
  validateTokenSet,
} from './state/tokenGenerator';
import { parseTelemetryRecords } from './state/telemetryImport';

type OutputTab = 'css' | 'w3c' | 'diff' | 'handoff';
type DensityModeOption = 'auto' | SpatialDensityMode;
type QueueFilter = 'all' | 'open' | 'resolved';

const SURFACE_MAX_WIDTH: Record<PlatformSurface, string> = {
  desktop: '1280px',
  tablet: '820px',
  mobile: '390px',
};

const INITIAL_RECORDS: TelemetryRecord[] = [
  {
    id: 'rec-01',
    runId: 'slot_header_01',
    agentName: 'token-resolver',
    taskTitle: 'Primary Header & Action Bar',
    proposedCommand: 'surface=desktop; density=balanced;',
    blastRadius: 'header-region',
    uncertaintyReason: 'Fits single row above 768px; stacks cleanly below.',
    latencyMs: 140,
    confidenceScore: 0.92,
    state: 'idle',
    activeSurface: 'desktop',
    lockedBySession: null,
    updatedAt: '2026-12-01T22:00:00.000Z',
  },
  {
    id: 'rec-02',
    runId: 'slot_matrix_02',
    agentName: 'grid-evaluator',
    taskTitle: 'Multi-Column Comparison Grid',
    proposedCommand: 'columns=4; sticky-label=true;',
    blastRadius: 'comparison-grid',
    uncertaintyReason: 'Narrow viewports risk horizontal squeeze if density is compact.',
    latencyMs: 260,
    confidenceScore: 0.64,
    state: 'low_confidence',
    activeSurface: 'mobile',
    lockedBySession: 'session-mobile',
    updatedAt: '2026-12-01T22:05:00.000Z',
  },
  {
    id: 'rec-03',
    runId: 'slot_callout_03',
    agentName: 'spacing-checker',
    taskTitle: 'Interactive Callout Stack',
    proposedCommand: 'pins=3; min-target=44px;',
    blastRadius: 'callout-stack',
    uncertaintyReason: 'Verified spacing across standard viewports.',
    latencyMs: 190,
    confidenceScore: 0.85,
    state: 'idle',
    activeSurface: 'desktop',
    lockedBySession: null,
    updatedAt: '2026-12-01T22:10:00.000Z',
  },
];

function downloadFile(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: `${mimeType};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  try {
    document.body.appendChild(anchor);
    anchor.click();
  } finally {
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

export default function App() {
  const [records, setRecords] = useState<TelemetryRecord[]>(INITIAL_RECORDS);
  const [selectedId, setSelectedId] = useState<string>(INITIAL_RECORDS[1].id);
  const [surface, setSurface] = useState<PlatformSurface>('desktop');
  const [densityOption, setDensityOption] = useState<DensityModeOption>('auto');
  const [confidence, setConfidence] = useState<number>(INITIAL_RECORDS[1].confidenceScore);
  const [tab, setTab] = useState<OutputTab>('css');
  const [copied, setCopied] = useState<boolean>(false);
  const [queueFilter, setQueueFilter] = useState<QueueFilter>('all');
  const [queueQuery, setQueueQuery] = useState<string>('');
  const [auditEntries, setAuditEntries] = useState<AuditEntry[]>([]);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(
    null
  );
  const importInputRef = useRef<HTMLInputElement>(null);

  const filteredRecords = useMemo(() => {
    const query = queueQuery.trim().toLowerCase();
    return records.filter((record) => {
      const isResolved = record.state === 'conflict_resolved' || record.state === 'human_override';
      const matchesFilter =
        queueFilter === 'all' ||
        (queueFilter === 'open' && !isResolved) ||
        (queueFilter === 'resolved' && isResolved);
      const matchesQuery =
        !query ||
        [record.runId, record.agentName, record.taskTitle].some((value) =>
          value.toLowerCase().includes(query)
        );
      return matchesFilter && matchesQuery;
    });
  }, [records, queueFilter, queueQuery]);

  const selectedRecord = records.find((record) => record.id === selectedId) ?? records[0];
  const baseRecord = selectedRecord;
  const isSelectedResolved =
    baseRecord.state === 'conflict_resolved' || baseRecord.state === 'human_override';
  const activeState =
    isSelectedResolved || confidence === baseRecord.confidenceScore
      ? baseRecord.state
      : confidence < 0.7
      ? 'low_confidence'
      : 'idle';
  const activeRecord: TelemetryRecord = {
    ...baseRecord,
    confidenceScore: confidence,
    state: activeState,
    activeSurface: surface,
  };

  const resolvedDensity =
    densityOption === 'auto'
      ? resolveSpatialDensity(activeRecord.state, activeRecord.confidenceScore)
      : densityOption;

  const tokens = resolveTokenSet(surface, resolvedDensity);
  const baseline = resolveTokenSet('mobile', 'compact');
  const issues = validateTokenSet(activeRecord, tokens);
  const resolvedCount = records.filter(
    (record) => record.state === 'conflict_resolved' || record.state === 'human_override'
  ).length;
  const openCount = records.length - resolvedCount;
  const reviewCount = records.filter(
    (record) =>
      record.confidenceScore < 0.7 &&
      record.state !== 'conflict_resolved' &&
      record.state !== 'human_override'
  ).length;
  const averageLatency = Math.round(
    records.reduce((total, record) => total + record.latencyMs, 0) / records.length
  );

  const output =
    tab === 'css'
      ? generateCssVariables(tokens)
      : tab === 'w3c'
      ? generateW3cTokenJson(tokens)
      : tab === 'diff'
      ? generateTokenDiff(baseline, tokens)
      : generateHandoffSpec(activeRecord, tokens, issues);

  const selectRecord = (rec: TelemetryRecord) => {
    setSelectedId(rec.id);
    setConfidence(rec.confidenceScore);
    setSurface(rec.activeSurface);
    setDensityOption('auto');
    setCopied(false);
    setFeedback(null);
  };

  const handleReset = () => {
    if (!window.confirm('Restore the sample queue and clear this session audit trail?')) {
      return;
    }
    const fresh = INITIAL_RECORDS.find((r) => r.id === baseRecord.id) ?? INITIAL_RECORDS[0];
    setRecords(INITIAL_RECORDS);
    setSelectedId(fresh.id);
    setSurface('desktop');
    setDensityOption('auto');
    setConfidence(fresh.confidenceScore);
    setTab('css');
    setCopied(false);
    setQueueFilter('all');
    setQueueQuery('');
    setAuditEntries([]);
    setFeedback(null);
  };

  const handleCopy = async () => {
    setCopied(false);
    try {
      await navigator.clipboard.writeText(output);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
      setFeedback({ type: 'success', message: `${tab.toUpperCase()} copied to clipboard.` });
    } catch (error) {
      setFeedback({
        type: 'error',
        message:
          error instanceof Error
            ? 'Clipboard access failed. Use Download instead.'
            : 'Could not copy to clipboard. Use Download instead.',
      });
    }
  };

  const handleDownload = () => {
    try {
      const ext = tab === 'css' ? 'css' : tab === 'diff' ? 'txt' : 'json';
      downloadFile(`tokens-${surface}-${resolvedDensity}-${tab}.${ext}`, output, 'text/plain');
      setFeedback({ type: 'success', message: `${tab.toUpperCase()} export downloaded.` });
    } catch (error) {
      setFeedback({
        type: 'error',
        message: error instanceof Error ? error.message : 'Could not create the token export.',
      });
    }
  };

  const handleAuditDownload = () => {
    try {
      const report = {
        schemaVersion: 1,
        exportedAt: new Date().toISOString(),
        events: auditEntries,
      };
      downloadFile(
        'omni-session-audit.json',
        JSON.stringify(report, null, 2),
        'application/json'
      );
      setFeedback({ type: 'success', message: 'Session audit downloaded as JSON.' });
    } catch (error) {
      setFeedback({
        type: 'error',
        message: error instanceof Error ? error.message : 'Could not create the audit export.',
      });
    }
  };

  const handleRecordsDownload = () => {
    try {
      downloadFile('omni-telemetry-records.json', JSON.stringify(records, null, 2), 'application/json');
      setFeedback({ type: 'success', message: 'Current telemetry records downloaded as JSON.' });
    } catch (error) {
      setFeedback({
        type: 'error',
        message: error instanceof Error ? error.message : 'Could not create the records export.',
      });
    }
  };

  const handleImportRecords = async (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.currentTarget;
    const file = input.files?.[0];
    if (!file) return;

    try {
      if (file.size > 2_000_000) {
        throw new Error('Import file exceeds the 2 MB limit.');
      }
      const imported = parseTelemetryRecords(await file.text());
      const firstRecord = imported[0];
      setRecords(imported);
      setSelectedId(firstRecord.id);
      setSurface(firstRecord.activeSurface);
      setDensityOption('auto');
      setConfidence(firstRecord.confidenceScore);
      setTab('css');
      setQueueFilter('all');
      setQueueQuery('');
      setCopied(false);
      const importEntry: AuditEntry = {
        id: `import-${Date.now()}`,
        runId: 'workspace',
        actorSessionId: 'local-workbench',
        action: 'RECORDS_IMPORTED',
        detail: `Imported ${imported.length} telemetry ${imported.length === 1 ? 'record' : 'records'}.`,
        timestamp: new Date().toISOString(),
      };
      setAuditEntries((previous) => [importEntry, ...previous].slice(0, 20));
      setFeedback({
        type: 'success',
        message: `Imported ${imported.length} telemetry ${imported.length === 1 ? 'record' : 'records'}.`,
      });
    } catch (error) {
      setFeedback({
        type: 'error',
        message: error instanceof Error ? error.message : 'Unable to import this file.',
      });
    } finally {
      input.value = '';
    }
  };

  const handleRecordCommitted = (updated: TelemetryRecord, entry: AuditEntry) => {
    setRecords((prev) => prev.map((record) => (record.id === updated.id ? updated : record)));
    setConfidence(updated.confidenceScore);
    setAuditEntries((prev) => [entry, ...prev].slice(0, 20));
  };

  const handleSurfaceHandoff = (updated: TelemetryRecord) => {
    setRecords((prev) => prev.map((record) => (record.id === updated.id ? updated : record)));
    setSurface('desktop');
    const handoffEntry: AuditEntry = {
      id: `${updated.id}-handoff-${Date.now()}`,
      runId: updated.runId,
      actorSessionId: 'omni-design-ops',
      action: 'HANDOFF_TO_DESKTOP',
      detail: 'Locked for review in the desktop inspector.',
      timestamp: new Date().toISOString(),
    };
    setAuditEntries((prev) => [handoffEntry, ...prev].slice(0, 20));
  };

  return (
    <main
      style={{
        minHeight: '100vh',
        padding: '24px 20px',
        fontFamily: 'var(--omni-font-sans)',
        maxWidth: '1280px',
        margin: '0 auto',
      }}
    >
      <header
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: '12px',
          marginBottom: '18px',
        }}
      >
        <div>
          <div
            style={{
              color: '#70AAB3',
              fontFamily: 'var(--omni-font-mono)',
              fontSize: '10px',
              letterSpacing: '0.1em',
              textTransform: 'uppercase',
              marginBottom: '4px',
            }}
          >
            Human-in-the-loop design operations
          </div>
          <h1 style={{ margin: 0, fontSize: '20px', fontWeight: 700 }}>
            Omni Interface Suite
          </h1>
        </div>

        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          <input
            ref={importInputRef}
            type="file"
            accept=".json,application/json"
            aria-label="Import telemetry records JSON"
            onChange={handleImportRecords}
            style={{ display: 'none' }}
          />
          <button
            type="button"
            onClick={() => importInputRef.current?.click()}
            aria-label="Replace current queue from JSON"
            title="Replace the current queue with a validated JSON array (maximum 2 MB)"
            style={{
              padding: '6px 12px',
              borderRadius: '8px',
              border: '1px solid rgba(112,170,179,0.5)',
              backgroundColor: 'rgba(112,170,179,0.1)',
              color: '#70AAB3',
              fontSize: '12px',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            Replace queue
          </button>
          <button
            type="button"
            onClick={handleRecordsDownload}
            style={{
              padding: '6px 12px',
              borderRadius: '8px',
              border: '1px solid rgba(255,255,255,0.14)',
              backgroundColor: '#1d1d1f',
              color: '#f5f5f7',
              fontSize: '12px',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            Export records
          </button>
          <button
            type="button"
            onClick={handleAuditDownload}
            disabled={auditEntries.length === 0}
            style={{
              padding: '6px 12px',
              borderRadius: '8px',
              border: '1px solid rgba(255,255,255,0.14)',
              backgroundColor: '#1d1d1f',
              color: auditEntries.length ? '#f5f5f7' : '#6e6e73',
              fontSize: '12px',
              fontWeight: 600,
              cursor: auditEntries.length ? 'pointer' : 'not-allowed',
            }}
          >
            Export audit
          </button>
          <button
            type="button"
            onClick={handleCopy}
            style={{
              padding: '6px 12px',
              borderRadius: '8px',
              border: '1px solid rgba(255,255,255,0.14)',
              backgroundColor: '#1d1d1f',
              color: '#f5f5f7',
              fontSize: '12px',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            {copied ? 'Copied' : `Copy ${tab.toUpperCase()}`}
          </button>
          <button
            type="button"
            onClick={handleDownload}
            style={{
              padding: '6px 12px',
              borderRadius: '8px',
              border: '1px solid rgba(255,255,255,0.14)',
              backgroundColor: '#1d1d1f',
              color: '#f5f5f7',
              fontSize: '12px',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            Download
          </button>
          <button
            type="button"
            onClick={handleReset}
            title="Restore the built-in sample records"
            style={{
              padding: '6px 12px',
              borderRadius: '8px',
              border: '1px solid rgba(255,255,255,0.12)',
              backgroundColor: '#111214',
              color: '#98989d',
              fontSize: '12px',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            Reset demo
          </button>
        </div>
      </header>

      {feedback && (
        <div
          role={feedback.type === 'error' ? 'alert' : 'status'}
          aria-live={feedback.type === 'error' ? 'assertive' : 'polite'}
          style={{
            margin: '-8px 0 14px',
            color: feedback.type === 'error' ? '#fca5a5' : '#70AAB3',
            fontSize: '12px',
          }}
        >
          {feedback.message}
        </div>
      )}

      <section
        aria-label="Review workspace metrics"
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
          gap: '10px',
          marginBottom: '16px',
        }}
      >
        {[
          { label: 'Open runs', value: openCount, note: 'awaiting decision' },
          { label: 'Guardrail reviews', value: reviewCount, note: 'below 70% confidence' },
          { label: 'Resolved', value: resolvedCount, note: 'approved or overridden' },
          { label: 'Avg. latency', value: `${averageLatency}ms`, note: 'across current runs' },
        ].map((metric) => (
          <div
            key={metric.label}
            style={{
              backgroundColor: '#1d1d1f',
              border: '1px solid rgba(255,255,255,0.08)',
              borderRadius: '10px',
              padding: '12px 14px',
            }}
          >
            <div style={{ color: '#98989d', fontSize: '11px' }}>{metric.label}</div>
            <div style={{ fontSize: '22px', fontWeight: 700, margin: '3px 0' }}>{metric.value}</div>
            <div style={{ color: '#77777e', fontSize: '10px' }}>{metric.note}</div>
          </div>
        ))}
      </section>

      <section
        style={{
          backgroundColor: '#1d1d1f',
          border: '1px solid rgba(255,255,255,0.08)',
          borderRadius: '12px',
          padding: '14px 16px',
          marginBottom: '18px',
          display: 'flex',
          flexWrap: 'wrap',
          gap: '18px',
          alignItems: 'center',
          justifyContent: 'space-between',
        }}
      >
        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
          {(['desktop', 'tablet', 'mobile'] as PlatformSurface[]).map((s) => (
            <button
              key={s}
              onClick={() => setSurface(s)}
              style={{
                padding: '6px 10px',
                borderRadius: '8px',
                border: '1px solid',
                borderColor: surface === s ? '#70AAB3' : 'rgba(255,255,255,0.12)',
                backgroundColor: surface === s ? 'rgba(112, 170, 179, 0.14)' : '#111214',
                color: surface === s ? '#70AAB3' : '#f5f5f7',
                fontSize: '12px',
                fontWeight: 600,
                cursor: 'pointer',
                textTransform: 'capitalize',
              }}
            >
              {s}
            </button>
          ))}
        </div>

        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
          {(['auto', 'compact', 'balanced', 'expanded'] as DensityModeOption[]).map((d) => (
            <button
              key={d}
              onClick={() => setDensityOption(d)}
              style={{
                padding: '6px 10px',
                borderRadius: '8px',
                border: '1px solid',
                borderColor: densityOption === d ? '#70AAB3' : 'rgba(255,255,255,0.12)',
                backgroundColor: densityOption === d ? 'rgba(112, 170, 179, 0.14)' : '#111214',
                color: densityOption === d ? '#70AAB3' : '#f5f5f7',
                fontSize: '12px',
                fontWeight: 600,
                cursor: 'pointer',
                textTransform: 'capitalize',
              }}
            >
              {d}
            </button>
          ))}
        </div>

        <div style={{ minWidth: '210px', flex: '0 1 260px' }}>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              fontFamily: 'var(--omni-font-mono)',
              fontSize: '11px',
              color: '#98989d',
              marginBottom: '4px',
            }}
          >
            <span>
              confidence: {Math.round(confidence * 100)}%{isSelectedResolved ? ' · locked' : ''}
            </span>
            <span>density: {resolvedDensity}</span>
          </div>
          <input
            type="range"
            aria-label="Simulated model confidence"
            aria-valuetext={`${Math.round(confidence * 100)} percent${isSelectedResolved ? ', locked' : ''}`}
            min="0.4"
            max="1"
            step="0.01"
            value={confidence}
            disabled={isSelectedResolved}
            onChange={(e) => setConfidence(parseFloat(e.target.value))}
            style={{
              width: '100%',
              accentColor: '#70AAB3',
              cursor: isSelectedResolved ? 'not-allowed' : 'pointer',
            }}
          />
        </div>
      </section>

      <div
        className="omni-workbench-grid"
        style={{
          maxWidth: SURFACE_MAX_WIDTH[surface],
          margin: '0 auto',
          alignItems: 'start',
          transition: 'max-width 200ms ease',
        }}
      >
        <aside
          style={{
            backgroundColor: '#1d1d1f',
            border: '1px solid rgba(255,255,255,0.08)',
            borderRadius: '12px',
            padding: '10px',
            display: 'flex',
            flexDirection: 'column',
            gap: '6px',
          }}
        >
          <label style={{ color: '#98989d', fontSize: '11px', padding: '2px 2px 0' }}>
            Review queue
          </label>
          <input
            type="search"
            value={queueQuery}
            onChange={(event) => setQueueQuery(event.target.value)}
            placeholder="Search runs, agents, tasks"
            aria-label="Search review queue"
            style={{
              width: '100%',
              boxSizing: 'border-box',
              padding: '8px 9px',
              borderRadius: '7px',
              border: '1px solid rgba(255,255,255,0.12)',
              backgroundColor: '#111214',
              color: '#f5f5f7',
              fontSize: '11px',
            }}
          />
          <div style={{ display: 'flex', gap: '4px', margin: '2px 0 4px' }}>
            {(['all', 'open', 'resolved'] as QueueFilter[]).map((filter) => (
              <button
                key={filter}
                onClick={() => setQueueFilter(filter)}
                aria-pressed={queueFilter === filter}
                style={{
                  flex: 1,
                  padding: '6px 4px',
                  borderRadius: '6px',
                  border: `1px solid ${queueFilter === filter ? '#70AAB3' : 'rgba(255,255,255,0.08)'}`,
                  backgroundColor: queueFilter === filter ? 'rgba(112,170,179,0.12)' : '#111214',
                  color: queueFilter === filter ? '#70AAB3' : '#98989d',
                  fontSize: '10px',
                  textTransform: 'capitalize',
                  cursor: 'pointer',
                }}
              >
                {filter}
              </button>
            ))}
          </div>
          {filteredRecords.length === 0 ? (
            <p style={{ color: '#98989d', fontSize: '12px', padding: '4px' }}>
              No runs match this filter. The current selection remains in the inspector.
            </p>
          ) : (
            <>
              {!filteredRecords.some((record) => record.id === selectedId) && (
                <p style={{ color: '#98989d', fontSize: '11px', padding: '4px' }}>
                  Current selection is outside this filtered list.
                </p>
              )}
              {filteredRecords.map((rec) => {
                const active = rec.id === activeRecord.id;
                const isResolved =
                  rec.state === 'conflict_resolved' || rec.state === 'human_override';
                return (
                  <button
                    key={rec.id}
                    onClick={() => selectRecord(rec)}
                    aria-current={active ? 'true' : undefined}
                    style={{
                      textAlign: 'left',
                      padding: '9px 10px',
                      borderRadius: '8px',
                      border: '1px solid',
                      borderColor: active ? '#70AAB3' : 'rgba(255,255,255,0.06)',
                      backgroundColor: active ? 'rgba(112, 170, 179, 0.12)' : '#111214',
                      color: '#f5f5f7',
                      cursor: 'pointer',
                    }}
                  >
                    <div
                      style={{
                        fontFamily: 'var(--omni-font-mono)',
                        fontSize: '10px',
                        color: isResolved
                          ? '#10b981'
                          : rec.confidenceScore < 0.7
                          ? '#fbbf24'
                          : '#70AAB3',
                        marginBottom: '4px',
                      }}
                    >
                      {rec.runId} · {isResolved ? 'resolved' : `${Math.round(rec.confidenceScore * 100)}%`}
                    </div>
                    <div style={{ fontSize: '12px', fontWeight: 500 }}>{rec.taskTitle}</div>
                    <div style={{ color: '#77777e', fontSize: '10px', marginTop: '3px' }}>
                      {rec.agentName} · {rec.latencyMs}ms
                    </div>
                  </button>
                );
              })}
            </>
          )}
        </aside>

        <section
          style={{
            backgroundColor: '#111214',
            border: '1px solid rgba(255,255,255,0.1)',
            borderRadius: '12px',
            padding: `${tokens.paddingPx}px`,
            display: 'flex',
            flexDirection: 'column',
            gap: `${tokens.gapPx}px`,
          }}
        >
          <h2
            style={{
              margin: 0,
              fontSize: `${tokens.titleFontSizePx}px`,
              fontWeight: 700,
            }}
          >
            {activeRecord.taskTitle}
          </h2>
          <p
            style={{
              margin: 0,
              fontSize: `${tokens.bodyFontSizePx}px`,
              color: '#a1a1aa',
              lineHeight: 1.5,
            }}
          >
            {activeRecord.uncertaintyReason}
          </p>
          <div
            style={{
              fontFamily: 'var(--omni-font-mono)',
              fontSize: '11px',
              color: '#70AAB3',
            }}
          >
            padding={tokens.paddingPx}px • gap={tokens.gapPx}px • title={tokens.titleFontSizePx}px •
            body={tokens.bodyFontSizePx}px • maxWidth={tokens.maxWidth}
          </div>

          {issues.length > 0 && (
            <div
              style={{
                padding: '10px 12px',
                borderRadius: '8px',
                border: '1px solid rgba(245, 158, 11, 0.4)',
                backgroundColor: 'rgba(245, 158, 11, 0.08)',
                fontFamily: 'var(--omni-font-mono)',
                fontSize: '11px',
                color: '#fbbf24',
              }}
            >
              {issues.map((i) => i.message).join(' | ')}
            </div>
          )}
          <OmniTelemetryCard
            key={`${activeRecord.id}-${activeRecord.confidenceScore}-${activeRecord.state}`}
            initialRecord={activeRecord}
            surface={surface}
            sessionId="omni-design-ops"
            onRecordCommitted={handleRecordCommitted}
            onEscalateSurface={handleSurfaceHandoff}
          />
        </section>

        <aside
          style={{
            backgroundColor: '#1d1d1f',
            border: '1px solid rgba(255,255,255,0.08)',
            borderRadius: '12px',
            padding: '12px',
            display: 'flex',
            flexDirection: 'column',
            gap: '10px',
          }}
        >
          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
            {(['css', 'w3c', 'diff', 'handoff'] as OutputTab[]).map((t) => (
              <button
                key={t}
                onClick={() => {
                  setTab(t);
                  setCopied(false);
                }}
                style={{
                  padding: '5px 8px',
                  borderRadius: '6px',
                  border: '1px solid',
                  borderColor: tab === t ? '#70AAB3' : 'rgba(255,255,255,0.1)',
                  backgroundColor: tab === t ? 'rgba(112, 170, 179, 0.14)' : '#111214',
                  color: tab === t ? '#70AAB3' : '#f5f5f7',
                  fontFamily: 'var(--omni-font-mono)',
                  fontSize: '11px',
                  textTransform: 'uppercase',
                  cursor: 'pointer',
                }}
              >
                {t}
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
              fontFamily: 'var(--omni-font-mono)',
              fontSize: '11px',
              lineHeight: 1.45,
              overflowX: 'auto',
            }}
          >
            {output}
          </pre>
        </aside>
      </div>

      <section
        aria-label="Recent review activity"
        style={{
          marginTop: '16px',
          padding: '14px 16px',
          backgroundColor: '#1d1d1f',
          border: '1px solid rgba(255,255,255,0.08)',
          borderRadius: '12px',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'baseline',
            justifyContent: 'space-between',
            gap: '12px',
            marginBottom: auditEntries.length ? '10px' : 0,
          }}
        >
          <h2 style={{ margin: 0, fontSize: '13px', fontWeight: 600 }}>Session audit trail</h2>
          <span style={{ color: '#77777e', fontSize: '10px' }}>
            {auditEntries.length} recent {auditEntries.length === 1 ? 'event' : 'events'}
          </span>
        </div>
        {auditEntries.length === 0 ? (
          <p style={{ margin: '8px 0 0', color: '#98989d', fontSize: '12px' }}>
            Decisions, overrides, and escalations will appear here as you review runs.
          </p>
        ) : (
          <ol style={{ margin: 0, padding: 0, listStyle: 'none' }}>
            {auditEntries.map((entry) => (
              <li
                key={entry.id}
                style={{
                  display: 'grid',
                  gridTemplateColumns: '70px minmax(120px, 1fr) 2fr',
                  gap: '10px',
                  padding: '9px 0',
                  borderTop: '1px solid rgba(255,255,255,0.06)',
                  fontSize: '11px',
                }}
              >
                <time dateTime={entry.timestamp} style={{ color: '#77777e' }}>
                  {new Date(entry.timestamp).toLocaleTimeString()}
                </time>
                <span style={{ color: '#70AAB3', fontFamily: 'var(--omni-font-mono)' }}>
                  {entry.runId} · {entry.action.replace(/_/g, ' ').toLowerCase()}
                </span>
                <span style={{ color: '#c7c7cc', overflowWrap: 'anywhere' }}>{entry.detail}</span>
              </li>
            ))}
          </ol>
        )}
      </section>
    </main>
  );
}