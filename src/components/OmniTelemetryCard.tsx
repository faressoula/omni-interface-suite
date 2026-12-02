import React, { useState } from 'react';
import {
  TelemetryRecord,
  PlatformSurface,
  resolveSpatialDensity,
  transitionRecord,
} from '../state/omniStateMachine';

interface OmniTelemetryCardProps {
  initialRecord: TelemetryRecord;
  surface: PlatformSurface;
  sessionId: string;
}

export const OmniTelemetryCard: React.FC<OmniTelemetryCardProps> = ({
  initialRecord,
  surface,
  sessionId,
}) => {
  const [record, setRecord] = useState<TelemetryRecord>({
    ...initialRecord,
    activeSurface: surface,
  });
  const [commandDraft, setCommandDraft] = useState(record.proposedCommand);

  const density = resolveSpatialDensity(record.state, record.confidenceScore);
  const requiresVerification = density !== 'compact';
  const confidencePct = Math.round(record.confidenceScore * 100);

  const handlePatchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setRecord((prev) =>
      transitionRecord(prev, {
        type: 'APPLY_HUMAN_OVERRIDE',
        manualValue: commandDraft,
        sessionId,
      })
    );
  };

  return (
    <article
      data-surface={surface}
      data-density={density}
      style={{
        backgroundColor: 'var(--omni-bg-card)',
        color: 'var(--omni-text-primary)',
        padding: 'var(--layout-card-padding)',
        borderRadius: 'var(--layout-card-radius)',
        border: '1px solid var(--layout-border-color)',
        display: 'flex',
        flexDirection: 'column',
        gap: 'var(--layout-stack-gap)',
        fontFamily: 'var(--omni-font-sans)',
        transition: 'padding 180ms ease, gap 180ms ease, border-color 180ms ease',
      }}
    >
      {/* Top Metadata Strip (Cascadia Code) */}
      <header
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: '8px',
          flexWrap: 'wrap',
          fontFamily: 'var(--omni-font-mono)',
          fontSize: '12px',
          color: 'var(--omni-text-muted)',
        }}
      >
        <span>
          {record.runId} • {record.agentName} • {record.latencyMs}ms
        </span>
        <span
          style={{
            padding: '2px 8px',
            borderRadius: '6px',
            backgroundColor: 'var(--omni-bg-elevated)',
            color: 'var(--omni-text-primary)',
            fontWeight: 500,
          }}
        >
          conf:{confidencePct}% [{density}]
        </span>
      </header>

      {/* Human-Readable Task Title (Inter) */}
      <div>
        <h3 style={{ margin: '0 0 4px 0', fontSize: '16px', fontWeight: 600, letterSpacing: '-0.01em' }}>
          {record.taskTitle}
        </h3>
        <p style={{ margin: 0, fontSize: '13px', color: 'var(--omni-text-muted)' }}>
          {record.uncertaintyReason}
        </p>
      </div>

      {/* Concrete Payload / Command Block (Cascadia Code) */}
      <div
        style={{
          padding: 'var(--omni-space-3)',
          backgroundColor: 'var(--omni-bg-canvas)',
          border: '1px solid rgba(255,255,255,0.06)',
          borderRadius: 'var(--omni-radius-sm)',
          fontFamily: 'var(--omni-font-mono)',
          fontSize: '13px',
          lineHeight: 1.5,
          overflowX: 'auto',
        }}
      >
        <div style={{ fontSize: '11px', color: '#70AAB3', marginBottom: '4px' }}>
          SCOPE: {record.blastRadius}
        </div>
        <code>{record.proposedCommand}</code>
      </div>

      {/* Progressive Disclosure: Expands automatically when confidence < 90% */}
      {requiresVerification && (
        <form
          onSubmit={handlePatchSubmit}
          style={{
            display: 'flex',
            flexDirection: surface === 'mobile' ? 'column' : 'row',
            gap: 'var(--omni-space-2)',
            marginTop: 'var(--omni-space-1)',
          }}
        >
          <input
            type="text"
            value={commandDraft}
            onChange={(e) => setCommandDraft(e.target.value)}
            aria-label="Edit proposed agent command"
            style={{
              flex: 1,
              padding: '8px 12px',
              borderRadius: 'var(--omni-radius-sm)',
              border: '1px solid rgba(255,255,255,0.16)',
              backgroundColor: 'var(--omni-bg-elevated)',
              color: 'var(--omni-text-primary)',
              fontFamily: 'var(--omni-font-mono)',
              fontSize: '13px',
            }}
          />
          <button
            type="submit"
            style={{
              padding: '8px 16px',
              borderRadius: 'var(--omni-radius-sm)',
              border: 'none',
              backgroundColor: 'var(--omni-accent-primary)',
              color: '#111214',
              fontFamily: 'var(--omni-font-sans)',
              fontWeight: 600,
              fontSize: '13px',
              cursor: 'pointer',
              whiteSpace: 'nowrap',
            }}
          >
            Patch & Approve
          </button>
        </form>
      )}
    </article>
  );
};