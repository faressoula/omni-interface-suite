import React, { useState } from 'react';
import {
  PlatformSurface,
  TelemetryRecord,
  resolveSpatialDensity,
  transitionRecord,
} from '../state/omniStateMachine';

export interface AuditEntry {
  id: string;
  runId: string;
  actorSessionId: string;
  action:
    | 'APPROVED'
    | 'OVERRIDE_APPLIED'
    | 'HANDOFF_TO_DESKTOP'
    | 'RECORDS_IMPORTED';
  detail: string;
  timestamp: string;
}

interface OmniTelemetryCardProps {
  initialRecord: TelemetryRecord;
  surface: PlatformSurface;
  sessionId: string;
  compareStandardMode?: boolean;
  onRecordCommitted?: (updated: TelemetryRecord, audit: AuditEntry) => void;
  onEscalateSurface?: (updated: TelemetryRecord) => void;
}

export const OmniTelemetryCard: React.FC<OmniTelemetryCardProps> = ({
  initialRecord,
  surface,
  sessionId,
  compareStandardMode = false,
  onRecordCommitted,
  onEscalateSurface,
}) => {
  const [record, setRecord] = useState<TelemetryRecord>(initialRecord);
  const [commandDraft, setCommandDraft] = useState<string>(initialRecord.proposedCommand);
  const [blastAckToken, setBlastAckToken] = useState<string>('');
  const [editing, setEditing] = useState<boolean>(false);
  const [overrideError, setOverrideError] = useState<string | null>(null);

  const density = compareStandardMode
    ? 'compact'
    : resolveSpatialDensity(record.state, record.confidenceScore);

  const isLowConfidence = !compareStandardMode && record.confidenceScore < 0.7;
  const isReviewResolved =
    record.state === 'conflict_resolved' || record.state === 'human_override';
  const needsAcknowledgement = isLowConfidence && !isReviewResolved;
  const isMediumConfidence =
    !compareStandardMode && record.confidenceScore >= 0.7 && record.confidenceScore < 0.9;
  const isMobileDrawer = surface === 'mobile' && !compareStandardMode;

  const requiredAckText = record.blastRadius.split(' ')[0] || 'CONFIRM';
  const hasAckedBlast = !isLowConfidence || blastAckToken.trim() === requiredAckText;

  const paddingByDensity = {
    compact: '14px',
    balanced: '20px',
    expanded: '26px',
  }[density];

  const borderColorByState = compareStandardMode
    ? 'rgba(255,255,255,0.1)'
    : isLowConfidence
    ? 'rgba(245, 158, 11, 0.5)'
    : isMediumConfidence
    ? 'rgba(112, 170, 179, 0.4)'
    : 'rgba(255,255,255,0.08)';

  const emitAudit = (
    updated: TelemetryRecord,
    action: AuditEntry['action'],
    detail: string
  ) => {
    onRecordCommitted?.(updated, {
      id: `${updated.id}-${Date.now()}`,
      runId: updated.runId,
      actorSessionId: sessionId,
      action,
      detail,
      timestamp: new Date().toISOString(),
    });
  };

  const handleApprove = () => {
    const next = transitionRecord(record, { type: 'APPROVE_AS_IS', sessionId });
    setRecord(next);
    setEditing(false);
    emitAudit(next, 'APPROVED', `Approved proposal: ${next.proposedCommand}`);
  };

  const handleSaveOverride = () => {
    const trimmed = commandDraft.trim();
    if (!trimmed) {
      setOverrideError('Enter a command before applying the override.');
      return;
    }
    const next = transitionRecord(record, {
      type: 'APPLY_HUMAN_OVERRIDE',
      manualValue: trimmed,
      sessionId,
    });
    setRecord(next);
    setEditing(false);
    setOverrideError(null);
    emitAudit(next, 'OVERRIDE_APPLIED', `Replaced proposal with: ${trimmed}`);
  };

  const handleHandoff = () => {
    const next = transitionRecord(record, {
      type: 'HANDOFF_SURFACE',
      targetSurface: 'desktop',
      sessionId: `${sessionId} -> desktop-ops-01`,
    });
    setRecord(next);
    onEscalateSurface?.(next);
  };

  const cardClasses = [
    'omni-card-animate',
    needsAcknowledgement ? 'omni-lockout-pulse' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <article
      className={cardClasses}
      style={{
        backgroundColor: '#1d1d1f',
        border: `1px solid ${borderColorByState}`,
        borderRadius: '14px',
        padding: paddingByDensity,
        display: 'flex',
        flexDirection: 'column',
        gap: density === 'expanded' ? '18px' : '12px',
      }}
    >
      {/* Header Row */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: '8px',
          flexWrap: 'wrap',
        }}
      >
        <div style={{ fontFamily: 'var(--omni-font-mono)', fontSize: '12px', color: '#70AAB3' }}>
          {record.runId} • {record.agentName} • {record.latencyMs}ms
        </div>
        <div
          style={{
            fontFamily: 'var(--omni-font-mono)',
            fontSize: '11px',
            padding: '3px 8px',
            borderRadius: '999px',
            backgroundColor: isLowConfidence
              ? 'rgba(245, 158, 11, 0.16)'
              : 'rgba(112, 170, 179, 0.14)',
            color: isLowConfidence ? '#fbbf24' : '#70AAB3',
            transition: 'background-color 180ms ease, color 180ms ease',
          }}
        >
          {Math.round(record.confidenceScore * 100)}% certainty • {record.state}
        </div>
      </div>

      {/* Task Title */}
      <div>
        <h2 style={{ margin: '0 0 6px', fontSize: '17px', fontWeight: 600 }}>
          {record.taskTitle}
        </h2>
        <div style={{ fontFamily: 'var(--omni-font-mono)', fontSize: '12px', color: '#98989d' }}>
          Blast radius: <span style={{ color: '#f5f5f7' }}>{record.blastRadius}</span>
        </div>
      </div>

      {/* Proposed Command Payload */}
      <pre
        style={{
          margin: 0,
          padding: '10px 12px',
          borderRadius: '8px',
          backgroundColor: '#111214',
          border: '1px solid rgba(255,255,255,0.06)',
          fontFamily: 'var(--omni-font-mono)',
          fontSize: '12px',
          color: '#e5e5ea',
          overflowX: 'auto',
        }}
      >
        {record.proposedCommand}
      </pre>

      {/* Uncertainty Rationale */}
      {!compareStandardMode && (isLowConfidence || isMediumConfidence) && (
        <div
          className="omni-audit-enter"
          style={{
            padding: '10px 12px',
            borderRadius: '8px',
            backgroundColor: isLowConfidence
              ? 'rgba(245, 158, 11, 0.08)'
              : 'rgba(255, 255, 255, 0.03)',
            border: '1px solid rgba(255,255,255,0.07)',
            fontSize: '13px',
            color: '#d1d1d6',
            lineHeight: 1.45,
          }}
        >
          <strong style={{ color: isLowConfidence ? '#fbbf24' : '#f5f5f7' }}>
            Model Uncertainty:
          </strong>{' '}
          {record.uncertaintyReason}
        </div>
      )}

      {/* Low-Confidence Guardrail Lockout (Desktop/Tablet) */}
      {!isMobileDrawer && needsAcknowledgement && (
        <div
          className="omni-audit-enter"
          style={{
            padding: '12px',
            borderRadius: '8px',
            backgroundColor: '#111214',
            border: '1px dashed rgba(245, 158, 11, 0.45)',
            display: 'flex',
            flexDirection: 'column',
            gap: '8px',
          }}
        >
          <label
            style={{
              fontFamily: 'var(--omni-font-mono)',
              fontSize: '11px',
              color: '#fbbf24',
            }}
          >
            APPROVAL REQUIRES ACKNOWLEDGEMENT (&lt;70% CERTAINTY) — TYPE &ldquo;{requiredAckText}&rdquo;
            TO CONTINUE:
          </label>
          <input
            type="text"
            value={blastAckToken}
            onChange={(e) => setBlastAckToken(e.target.value)}
            placeholder={requiredAckText}
            style={{
              padding: '8px 10px',
              borderRadius: '6px',
              border: '1px solid rgba(255,255,255,0.14)',
              backgroundColor: '#1d1d1f',
              color: '#f5f5f7',
              fontFamily: 'var(--omni-font-mono)',
              fontSize: '12px',
            }}
          />
        </div>
      )}

      {/* Command Patch Editor */}
      {!isMobileDrawer && editing && (
        <div className="omni-audit-enter" style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          <textarea
            rows={2}
            aria-label="Replacement command"
            maxLength={2000}
            value={commandDraft}
            onChange={(e) => setCommandDraft(e.target.value)}
            style={{
              width: '100%',
              boxSizing: 'border-box',
              padding: '10px',
              borderRadius: '8px',
              border: '1px solid #70AAB3',
              backgroundColor: '#111214',
              color: '#f5f5f7',
              fontFamily: 'var(--omni-font-mono)',
              fontSize: '12px',
              resize: 'vertical',
            }}
          />
          {overrideError && (
            <p role="alert" style={{ margin: 0, color: '#fca5a5', fontSize: '12px' }}>
              {overrideError}
            </p>
          )}
          <div style={{ display: 'flex', gap: '8px' }}>
            <button
              type="button"
              onClick={handleSaveOverride}
              style={{
                padding: '7px 12px',
                borderRadius: '8px',
                border: 'none',
                backgroundColor: '#70AAB3',
                color: '#0d1117',
                fontWeight: 600,
                fontSize: '12px',
                cursor: 'pointer',
              }}
            >
              Apply Patch &amp; Lock Override
            </button>
            <button
              type="button"
              onClick={() => setEditing(false)}
              style={{
                padding: '7px 12px',
                borderRadius: '8px',
                border: '1px solid rgba(255,255,255,0.14)',
                backgroundColor: 'transparent',
                color: '#98989d',
                fontSize: '12px',
                cursor: 'pointer',
              }}
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Action Bar */}
      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', paddingTop: '4px' }}>
        {isMobileDrawer && needsAcknowledgement ? (
          <button
            type="button"
            onClick={handleHandoff}
            style={{
              width: '100%',
              padding: '10px 14px',
              borderRadius: '8px',
              border: '1px solid rgba(245, 158, 11, 0.5)',
              backgroundColor: 'rgba(245, 158, 11, 0.16)',
              color: '#fbbf24',
              fontWeight: 600,
              fontSize: '13px',
              cursor: 'pointer',
              transition: 'transform 140ms ease, background-color 180ms ease',
            }}
          >
            Lock &amp; Escalate to Desktop Review
          </button>
        ) : (
          <>
            <button
              type="button"
              onClick={handleApprove}
              disabled={!hasAckedBlast || isReviewResolved}
              style={{
                padding: '8px 14px',
                borderRadius: '8px',
                border: 'none',
                backgroundColor:
                  isReviewResolved
                    ? 'rgba(112, 170, 179, 0.25)'
                    : hasAckedBlast
                    ? '#70AAB3'
                    : 'rgba(255,255,255,0.08)',
                color:
                  isReviewResolved
                    ? '#70AAB3'
                    : hasAckedBlast
                    ? '#0d1117'
                    : '#6e6e73',
                fontWeight: 600,
                fontSize: '13px',
                cursor:
                  !hasAckedBlast || isReviewResolved
                    ? 'not-allowed'
                    : 'pointer',
                transition: 'transform 140ms ease, background-color 180ms ease, color 180ms ease',
              }}
            >
              {record.state === 'conflict_resolved'
                ? 'Approved'
                : record.state === 'human_override'
                ? 'Overridden'
                : isLowConfidence
                ? 'Acknowledge & Approve'
                : 'Approve & Lock'}
            </button>

            {!compareStandardMode && !editing && record.state !== 'conflict_resolved' && (
              <button
                type="button"
                onClick={() => {
                  setCommandDraft(record.proposedCommand);
                  setOverrideError(null);
                  setEditing(true);
                }}
                style={{
                  padding: '8px 12px',
                  borderRadius: '8px',
                  border: '1px solid rgba(255,255,255,0.14)',
                  backgroundColor: '#111214',
                  color: '#f5f5f7',
                  fontSize: '13px',
                  cursor: 'pointer',
                  transition: 'transform 140ms ease, border-color 180ms ease',
                }}
              >
                Edit Command
              </button>
            )}
          </>
        )}
      </div>
    </article>
  );
};