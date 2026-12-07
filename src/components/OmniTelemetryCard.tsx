import React from 'react';
import { PlatformSurface, TelemetryRecord, resolveSpatialDensity } from '../state/omniStateMachine';

interface OmniTelemetryCardProps {
  record: TelemetryRecord;
  surface: PlatformSurface;
  targetSurface: PlatformSurface;
  overrideDraft: string;
  acknowledgement: string;
  onOverrideDraftChange: (value: string) => void;
  onAcknowledgementChange: (value: string) => void;
  onTargetSurfaceChange: (value: string) => void;
  onApprove: (acknowledgement: string) => void;
  onOverride: (manualValue: string) => void;
  onHandoff: () => void;
  disabled: boolean;
}

export const OmniTelemetryCard: React.FC<OmniTelemetryCardProps> = ({
  record,
  surface,
  targetSurface,
  overrideDraft,
  acknowledgement,
  onOverrideDraftChange,
  onAcknowledgementChange,
  onTargetSurfaceChange,
  onApprove,
  onOverride,
  onHandoff,
  disabled,
}) => {
  const density = resolveSpatialDensity(record.state, record.confidenceScore);
  const isLowConfidence = record.confidenceScore < 0.7;
  const isResolved = record.state === 'human_override' || record.state === 'conflict_resolved';
  const needsAcknowledgement =
    isLowConfidence && (surface !== 'desktop' || acknowledgement.trim() !== record.blastRadius);

  const submitOverride = (event: React.FormEvent) => {
    event.preventDefault();
    onOverride(overrideDraft);
  };

  return (
    <article className={`omni-card omni-card-${density}`}>
      <div className="omni-card-meta">
        <span className="omni-mono">{record.runId} · {record.agentName} · {record.latencyMs} ms</span>
        <strong className={isLowConfidence ? 'omni-confidence-low' : 'omni-confidence'}>
          {Math.round(record.confidenceScore * 100)}% confidence
        </strong>
      </div>

      <p className="omni-uncertainty">{record.uncertaintyReason}</p>
      <div>
        <span className="omni-label">Proposed action</span>
        <pre className="omni-command">{record.proposedCommand}</pre>
      </div>
      <div className="omni-blast-radius">
        <span className="omni-label">Impact scope</span>
        <strong>{record.blastRadius}</strong>
      </div>
      <p className="omni-state-note">
        State: <strong>{record.state.replace(/_/g, ' ')}</strong> · Revision {record.revision} · Density:{' '}
        <strong>{density}</strong>
      </p>

      {isLowConfidence && !isResolved && surface !== 'desktop' && (
        <p className="omni-warning" role="note">
          Low-confidence approval is disabled on {surface}. Send this review to desktop to acknowledge
          the impact scope.
        </p>
      )}
      {isLowConfidence && !isResolved && surface === 'desktop' && (
        <label className="omni-field">
          Type <strong>{record.blastRadius}</strong> to enable approval
          <input
            value={acknowledgement}
            onChange={(event) => onAcknowledgementChange(event.target.value)}
            aria-label="Acknowledge impact scope"
            autoComplete="off"
          />
        </label>
      )}

      {!isResolved && (
        <form className="omni-override" onSubmit={submitOverride}>
          <label className="omni-field">
            Human override
            <textarea
              value={overrideDraft}
              onChange={(event) => onOverrideDraftChange(event.target.value)}
              aria-label="Replacement proposed action"
              maxLength={2000}
              rows={2}
            />
          </label>
          <button type="submit" disabled={disabled || !overrideDraft.trim()}>
            Apply override
          </button>
        </form>
      )}

      <div className="omni-action-row">
        <button
          type="button"
          className="omni-primary"
          onClick={() => onApprove(acknowledgement)}
          disabled={disabled || isResolved || needsAcknowledgement}
          title={needsAcknowledgement ? 'Desktop review and exact impact acknowledgement are required.' : undefined}
        >
          {record.state === 'conflict_resolved' ? 'Approved' : 'Approve proposal'}
        </button>
        {!isResolved && (
          <div className="omni-handoff-control">
            <label>
              Send to
              <select
                value={targetSurface}
                onChange={(event) => onTargetSurfaceChange(event.target.value)}
                aria-label="Handoff target surface"
              >
                {(['desktop', 'tablet', 'mobile'] as PlatformSurface[])
                  .filter((item) => item !== surface)
                  .map((item) => <option key={item} value={item}>{item}</option>)}
              </select>
            </label>
            <button type="button" onClick={onHandoff} disabled={disabled || targetSurface === surface}>
              Create handoff file
            </button>
          </div>
        )}
      </div>
    </article>
  );
};
