import React, { ChangeEvent, useEffect, useMemo, useRef, useState } from 'react';
import {
  appendSessionResumed,
  applyReviewEvent,
  PlatformSurface,
  resolveSpatialDensity,
  TelemetryRecord,
  WorkspaceSnapshot,
} from './state/omniStateMachine';
import { OmniTelemetryCard } from './components/OmniTelemetryCard';
import { CreativeWorkspace } from './components/CreativeWorkspace';
import {
  createWorkspaceSnapshot,
  loadWorkspace,
  parseWorkspaceSnapshot,
  receiveHandoff,
  saveWorkspace,
  WORKSPACE_STORAGE_KEY,
} from './state/workspaceStore';
import {
  addProjectContext,
  assignTask,
  createProductionTask,
  createProject,
  ProjectContextKind,
  ProductionEventMetadata,
  registerAgentProfile,
  reviewAgentRun,
  setProjectFigmaReference,
} from './state/productionWorkspace';

const INITIAL_RECORDS: TelemetryRecord[] = [
  {
    id: 'run-canary-482',
    runId: 'deploy-482',
    agentName: 'release-agent',
    taskTitle: 'Promote checkout API canary',
    proposedCommand: 'rollout promote checkout-api --canary',
    blastRadius: 'checkout-api production',
    uncertaintyReason: 'Error-budget burn is near the alert threshold; confirm service health before promotion.',
    latencyMs: 480,
    confidenceScore: 0.62,
    state: 'low_confidence',
    activeSurface: 'mobile',
    lockedBySession: null,
    revision: 0,
    updatedAt: '2026-12-01T22:00:00.000Z',
  },
  {
    id: 'run-dependency-117',
    runId: 'pr-117',
    agentName: 'dependency-agent',
    taskTitle: 'Update request-parser patch release',
    proposedCommand: 'npm install request-parser@4.8.3',
    blastRadius: 'api gateway dependency tree',
    uncertaintyReason: 'Patch release has no known breaking changes; CI and lockfile checks passed.',
    latencyMs: 310,
    confidenceScore: 0.96,
    state: 'idle',
    activeSurface: 'desktop',
    lockedBySession: null,
    revision: 0,
    updatedAt: '2026-12-01T22:05:00.000Z',
  },
  {
    id: 'run-schema-039',
    runId: 'migration-039',
    agentName: 'schema-agent',
    taskTitle: 'Add nullable account-region column',
    proposedCommand: 'ALTER TABLE accounts ADD COLUMN region TEXT;',
    blastRadius: 'accounts table / production database',
    uncertaintyReason: 'The migration is additive, but lock duration on the largest tenant is unknown.',
    latencyMs: 720,
    confidenceScore: 0.78,
    state: 'idle',
    activeSurface: 'tablet',
    lockedBySession: null,
    revision: 0,
    updatedAt: '2026-12-01T22:10:00.000Z',
  },
];

const SURFACES: PlatformSurface[] = ['desktop', 'tablet', 'mobile'];

function createId(prefix: string): string {
  const randomId = globalThis.crypto?.randomUUID?.();
  return `${prefix}-${randomId ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`}`;
}

function initialSession(): { workspace: WorkspaceSnapshot; error: string | null } {
  try {
    const saved = loadWorkspace(window.localStorage);
    return {
      workspace: saved ?? createWorkspaceSnapshot(INITIAL_RECORDS, 'mobile'),
      error: null,
    };
  } catch (error) {
    return {
      workspace: createWorkspaceSnapshot(INITIAL_RECORDS, 'mobile'),
      error:
        error instanceof Error
          ? `Saved session could not be opened or written: ${error.message}`
          : 'Saved session could not be opened or written.',
    };
  }
}

function downloadJson(filename: string, value: unknown): void {
  const blob = new Blob([JSON.stringify(value, null, 2)], { type: 'application/json;charset=utf-8' });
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
  const [boot] = useState(initialSession);
  const [workspace, setWorkspace] = useState(boot.workspace);
  const [persistenceError, setPersistenceError] = useState<string | null>(boot.error);
  const [activeView, setActiveView] = useState<'production' | 'review'>('production');
  const [selectedId, setSelectedId] = useState('run-canary-482');
  const [targetSurface, setTargetSurface] = useState<PlatformSurface>(
    boot.workspace.activeSurface === 'desktop' ? 'tablet' : 'desktop'
  );
  const [overrideDraft, setOverrideDraft] = useState(
    boot.workspace.records.find((record) => record.id === 'run-canary-482')?.proposedCommand ?? ''
  );
  const [acknowledgement, setAcknowledgement] = useState('');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(
    null
  );
  const importRef = useRef<HTMLInputElement>(null);
  const [sessionId] = useState(() => createId('session'));

  useEffect(() => {
    if (persistenceError) return;
    try {
      const saved = loadWorkspace(window.localStorage);
      if (!saved) {
        saveWorkspace(window.localStorage, boot.workspace);
        return;
      }
      const alreadyResumed = saved.audit.some(
        (entry) => entry.action === 'SESSION_RESUMED' && entry.actorSessionId === sessionId
      );
      const hasReviewActivity = saved.audit.some((entry) => entry.action !== 'SESSION_RESUMED');
      if (hasReviewActivity && !alreadyResumed) {
        const resumed = appendSessionResumed(
          saved,
          sessionId,
          createId('event'),
          new Date().toISOString()
        );
        saveWorkspace(window.localStorage, resumed);
        setWorkspace(resumed);
      }
    } catch (error) {
      setPersistenceError(
        error instanceof Error ? `Saved session could not be opened or written: ${error.message}` : 'Saved session could not be opened or written.'
      );
    }
  }, [boot.workspace, persistenceError, sessionId]);

  const selectedRecord =
    workspace.records.find((record) => record.id === selectedId) ?? workspace.records[0];
  const density = resolveSpatialDensity(
    selectedRecord.state,
    selectedRecord.confidenceScore
  );
  const resolvedCount = workspace.records.filter(
    (record) => record.state === 'human_override' || record.state === 'conflict_resolved'
  ).length;
  const reviewCount = workspace.records.filter(
    (record) =>
      record.confidenceScore < 0.7 &&
      record.state !== 'human_override' &&
      record.state !== 'conflict_resolved'
  ).length;
  const reversedAudit = useMemo(() => [...workspace.audit].reverse(), [workspace.audit]);

  useEffect(() => {
    const handleStorage = (event: StorageEvent) => {
      if (event.key !== WORKSPACE_STORAGE_KEY || event.newValue === null) return;
      try {
        setWorkspace(parseWorkspaceSnapshot(event.newValue));
        setPersistenceError(null);
        setFeedback({
          type: 'success',
          message: 'Review state updated from another tab in this browser.',
        });
      } catch (error) {
        setPersistenceError(
          error instanceof Error ? `Another tab saved invalid state: ${error.message}` : 'Another tab saved invalid state.'
        );
      }
    };
    window.addEventListener('storage', handleStorage);
    return () => window.removeEventListener('storage', handleStorage);
  }, []);

  const persistSnapshot = (next: WorkspaceSnapshot): boolean => {
    try {
      saveWorkspace(window.localStorage, next);
      setWorkspace(next);
      setPersistenceError(null);
      return true;
    } catch (error) {
      setPersistenceError(
        error instanceof Error ? `Could not persist review state: ${error.message}` : 'Could not persist review state.'
      );
      return false;
    }
  };

  const productionMetadata = (): ProductionEventMetadata => ({
    sessionId,
    eventId: createId('event'),
    timestamp: new Date().toISOString(),
  });

  const commitProductionMutation = (
    transition: (snapshot: WorkspaceSnapshot) => WorkspaceSnapshot
  ): WorkspaceSnapshot | null => {
    if (persistenceError) return null;
    try {
      const latest = loadWorkspace(window.localStorage);
      if (!latest) throw new Error('The saved workspace is missing. Reload the page to recover.');
      const next = transition(latest);
      if (!persistSnapshot(next)) return null;
      setFeedback({ type: 'success', message: `${next.audit[next.audit.length - 1].action.replace(/_/g, ' ')} recorded.` });
      return next;
    } catch (error) {
      setFeedback({
        type: 'error',
        message: error instanceof Error ? error.message : 'The production action was not applied.',
      });
      return null;
    }
  };

  const handleCreateProject = (input: { name: string; description: string }): string | null => {
    const id = createId('project');
    return commitProductionMutation((latest) =>
      createProject(latest, { ...input, id }, productionMetadata())
    ) ? id : null;
  };

  const handleAddContext = (
    projectId: string,
    revision: number,
    item: { kind: ProjectContextKind; title: string; content: string; sourceName: string | null }
  ): boolean =>
    Boolean(
      commitProductionMutation((latest) =>
        addProjectContext(
          latest,
          { projectId, expectedRevision: revision, item: { ...item, id: createId('context') } },
          productionMetadata()
        )
      )
    );

  const handleSaveFigmaReference = (projectId: string, revision: number, url: string): boolean =>
    Boolean(
      commitProductionMutation((latest) =>
        setProjectFigmaReference(
          latest,
          { projectId, expectedRevision: revision, url },
          productionMetadata()
        )
      )
    );

  const handleCreateTask = (input: {
    projectId: string;
    title: string;
    brief: string;
    deliverableConstraints: string;
  }): boolean =>
    Boolean(
      commitProductionMutation((latest) =>
        createProductionTask(latest, { ...input, id: createId('task') }, productionMetadata())
      )
    );

  const handleAssignTask = (
    taskId: string,
    revision: number,
    agentId: string | null
  ): boolean =>
    Boolean(
      commitProductionMutation((latest) =>
        assignTask(latest, { taskId, expectedRevision: revision, agentId }, productionMetadata())
      )
    );

  const handleRegisterAgent = (input: {
    name: string;
    specialty: string;
    instructions: string;
  }): boolean =>
    Boolean(
      commitProductionMutation((latest) =>
        registerAgentProfile(latest, { ...input, id: createId('agent') }, productionMetadata())
      )
    );

  const handleReviewRun = (
    runId: string,
    revision: number,
    decision: 'approve' | 'request_changes',
    feedback: string
  ): boolean =>
    Boolean(
      commitProductionMutation((latest) =>
        reviewAgentRun(
          latest,
          { runId, expectedRevision: revision, decision, feedback },
          productionMetadata()
        )
      )
    );

  const commitReviewEvent = (
    event: Parameters<typeof applyReviewEvent>[1]
  ): WorkspaceSnapshot | null => {
    if (persistenceError) return null;
    try {
      const latest = loadWorkspace(window.localStorage);
      if (!latest) throw new Error('The saved review session is missing. Reload the page to recover.');
      const next = applyReviewEvent(latest, event);
      if (!persistSnapshot(next)) return null;
      setFeedback({ type: 'success', message: `${next.audit[next.audit.length - 1].action.replace(/_/g, ' ')} recorded.` });
      return next;
    } catch (error) {
      setFeedback({
        type: 'error',
        message: error instanceof Error ? error.message : 'The review action was not applied.',
      });
      return null;
    }
  };

  const handleSurfaceChange = (activeSurface: PlatformSurface) => {
    if (persistenceError) return;
    try {
      const latest = loadWorkspace(window.localStorage);
      if (!latest) throw new Error('The saved review session is missing.');
      if (persistSnapshot({ ...latest, activeSurface })) {
        setTargetSurface(activeSurface === 'desktop' ? 'tablet' : 'desktop');
      }
    } catch (error) {
      setPersistenceError(
        error instanceof Error ? `Could not save the selected surface: ${error.message}` : 'Could not save the selected surface.'
      );
    }
  };

  const handleApprove = (ack: string) => {
    if (persistenceError) return;
    commitReviewEvent({
      type: 'APPROVE_AS_IS',
      recordId: selectedRecord.id,
      expectedRevision: selectedRecord.revision,
      acknowledgement: ack,
      activeSurface: workspace.activeSurface,
      sessionId,
      eventId: createId('event'),
      timestamp: new Date().toISOString(),
    });
  };

  const handleOverride = (manualValue: string) => {
    if (persistenceError) return;
    const next = commitReviewEvent({
      type: 'APPLY_HUMAN_OVERRIDE',
      recordId: selectedRecord.id,
      expectedRevision: selectedRecord.revision,
      manualValue,
      activeSurface: workspace.activeSurface,
      sessionId,
      eventId: createId('event'),
      timestamp: new Date().toISOString(),
    });
    if (next) setOverrideDraft('');
  };

  const handleHandoff = () => {
    const next = commitReviewEvent({
      type: 'HANDOFF_SURFACE',
      recordId: selectedRecord.id,
      expectedRevision: selectedRecord.revision,
      targetSurface,
      sessionId,
      eventId: createId('event'),
      timestamp: new Date().toISOString(),
    });
    if (!next) return;
    try {
      downloadJson('omni-review-handoff.json', { ...next, activeSurface: targetSurface });
      setFeedback({
        type: 'success',
        message: `Handoff prepared for ${targetSurface}. Move the downloaded JSON file to that device and import it there.`,
      });
    } catch (error) {
      setFeedback({
        type: 'error',
        message: error instanceof Error ? `Handoff was saved locally, but download failed: ${error.message}` : 'Handoff was saved locally, but download failed.',
      });
    }
  };

  const handleImportHandoff = async (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.currentTarget;
    const file = input.files?.[0];
    if (!file) return;
    try {
      if (file.size > 2_000_000) throw new Error('Handoff file exceeds the 2 MB limit.');
      const incoming = parseWorkspaceSnapshot(await file.text());
      const latest = loadWorkspace(window.localStorage);
      if (!latest) throw new Error('The saved review session is missing.');
      const received = receiveHandoff(
        latest,
        incoming,
        latest.activeSurface,
        sessionId,
        createId('event'),
        new Date().toISOString()
      );
      if (persistSnapshot(received)) {
        const receivedEntry = received.audit[received.audit.length - 1];
        const transferredRecord = received.records.find((record) => record.id === receivedEntry.recordId);
        if (transferredRecord) setSelectedId(transferredRecord.id);
        if (transferredRecord) setOverrideDraft(transferredRecord.proposedCommand);
        setFeedback({
          type: 'success',
          message: `Handoff received on ${received.activeSurface}; the transfer is in the audit history.`,
        });
      }
    } catch (error) {
      setFeedback({
        type: 'error',
        message: error instanceof Error ? error.message : 'The handoff could not be received.',
      });
    } finally {
      input.value = '';
    }
  };

  const exportAudit = () => {
    try {
      downloadJson('omni-review-audit.json', {
        schemaVersion: 2,
        exportedAt: new Date().toISOString(),
        events: workspace.audit,
      });
      setFeedback({ type: 'success', message: 'Complete audit history downloaded.' });
    } catch (error) {
      setFeedback({
        type: 'error',
        message: error instanceof Error ? error.message : 'Audit download failed.',
      });
    }
  };

  return (
    <main className="omni-app">
      <header className="omni-header">
        <div>
          <p className="omni-eyebrow">Agentic creative production workspace</p>
          <h1>Omni Interface Suite</h1>
          <p className="omni-subtitle">
            Organize creative work, preserve context, and keep human approval in the loop.
          </p>
        </div>
        <div className="omni-header-actions">
          <input
            ref={importRef}
            type="file"
            accept=".json,application/json"
            aria-label="Import a review handoff file"
            onChange={handleImportHandoff}
            hidden
          />
          <button type="button" onClick={() => importRef.current?.click()} disabled={Boolean(persistenceError)}>
            Import handoff
          </button>
          <button type="button" onClick={exportAudit}>
            Export audit
          </button>
        </div>
      </header>

      {persistenceError && (
        <div className="omni-alert" role="alert">
          <strong>Persistence unavailable.</strong> {persistenceError} Workspace changes, decisions, and
          handoffs are disabled until the saved session can be written.
        </div>
      )}
      {feedback && (
        <div className={feedback.type === 'error' ? 'omni-alert' : 'omni-feedback'} role={feedback.type === 'error' ? 'alert' : 'status'}>
          {feedback.message}
        </div>
      )}

      <nav className="omni-view-nav" aria-label="Workspace views">
        <button
          type="button"
          className={activeView === 'production' ? 'is-selected' : ''}
          aria-pressed={activeView === 'production'}
          onClick={() => setActiveView('production')}
        >
          Creative production
        </button>
        <button
          type="button"
          className={activeView === 'review' ? 'is-selected' : ''}
          aria-pressed={activeView === 'review'}
          onClick={() => setActiveView('review')}
        >
          Agent review
        </button>
      </nav>

      <div hidden={activeView !== 'production'}>
        <CreativeWorkspace
          workspace={workspace}
          disabled={Boolean(persistenceError)}
          onCreateProject={handleCreateProject}
          onAddContext={handleAddContext}
          onSaveFigmaReference={handleSaveFigmaReference}
          onCreateTask={handleCreateTask}
          onAssignTask={handleAssignTask}
          onRegisterAgent={handleRegisterAgent}
          onReviewRun={handleReviewRun}
        />
      </div>

      {activeView === 'review' && (
        <>
      <section className="omni-metrics" aria-label="Review summary">
        <div><span>Agent proposals</span><strong>{workspace.records.length}</strong></div>
        <div><span>Needs guardrail review</span><strong>{reviewCount}</strong></div>
        <div><span>Human decisions</span><strong>{resolvedCount}</strong></div>
        <div><span>Audit events</span><strong>{workspace.audit.length}</strong></div>
      </section>

      <section className="omni-surface-controls" aria-label="Surface preview controls">
        <div>
          <span className="omni-label">Preview surface</span>
          <div className="omni-button-row">
            {SURFACES.map((surface) => (
              <button
                type="button"
                key={surface}
                aria-pressed={workspace.activeSurface === surface}
                className={workspace.activeSurface === surface ? 'is-selected' : ''}
                onClick={() => handleSurfaceChange(surface)}
              >
                {surface}
              </button>
            ))}
          </div>
        </div>
        <p>
          Density adapts automatically to agent confidence. Surface selection previews the same
          saved review state; it does not connect to a physical device.
        </p>
      </section>

      <div className={`omni-workspace omni-${workspace.activeSurface}`}>
        <aside className="omni-queue" aria-label="Agent proposals">
          <div className="omni-section-heading">
            <h2>Proposals</h2>
            <span>{workspace.records.length}</span>
          </div>
          {workspace.records.map((record) => (
            <button
              type="button"
              key={record.id}
              className={`omni-queue-item ${selectedRecord.id === record.id ? 'is-active' : ''}`}
              onClick={() => {
                setSelectedId(record.id);
                setOverrideDraft(record.proposedCommand);
                setAcknowledgement('');
                setFeedback(null);
              }}
            >
              <span className="omni-mono">{record.runId}</span>
              <strong>{record.taskTitle}</strong>
              <span>{record.agentName} · {Math.round(record.confidenceScore * 100)}%</span>
            </button>
          ))}
        </aside>

        <section className="omni-inspector" aria-label="Selected agent proposal">
          <div className="omni-section-heading">
            <div>
              <p className="omni-eyebrow">Selected proposal</p>
              <h2>{selectedRecord.taskTitle}</h2>
            </div>
            <span className={`omni-density omni-density-${density}`}>{density} density</span>
          </div>
          <OmniTelemetryCard
            record={selectedRecord}
            surface={workspace.activeSurface}
            targetSurface={targetSurface}
            overrideDraft={overrideDraft}
            acknowledgement={acknowledgement}
            onOverrideDraftChange={setOverrideDraft}
            onAcknowledgementChange={setAcknowledgement}
            onTargetSurfaceChange={(value) => {
              const nextSurface = SURFACES.find((surface) => surface === value);
              if (nextSurface) setTargetSurface(nextSurface);
            }}
            onApprove={handleApprove}
            onOverride={handleOverride}
            onHandoff={handleHandoff}
            disabled={Boolean(persistenceError)}
          />
        </section>
      </div>
        </>
      )}

      <section className="omni-audit" aria-label="Complete review audit history">
        <div className="omni-section-heading">
          <div>
            <h2>Audit history</h2>
            <p>Append-only for this browser profile; every decision and handoff is saved locally.</p>
          </div>
          <button type="button" onClick={exportAudit} disabled={workspace.audit.length === 0}>
            Download all events
          </button>
        </div>
        {workspace.audit.length === 0 ? (
          <p className="omni-empty">No actions recorded yet. Approvals, overrides, and handoffs appear here.</p>
        ) : (
          <ol>
            {reversedAudit.map((entry) => (
              <li key={entry.id}>
                <time dateTime={entry.timestamp}>{new Date(entry.timestamp).toLocaleString()}</time>
                <span className="omni-mono">{entry.projectId ?? entry.taskId ?? entry.agentRunId ?? entry.runId ?? 'session'} · {entry.action.replace(/_/g, ' ').toLowerCase()}</span>
                <span>{entry.detail}</span>
                <small>{entry.actorSessionId}</small>
              </li>
            ))}
          </ol>
        )}
      </section>

      <footer>
        Workspace records are stored in this browser. Agent profiles are definitions only; no agent
        execution provider, Figma context retrieval, or automated creative QA is currently connected.
        MCP connections only list tools and support protocol-level health checks; they do not execute
        MCP tools. The Agent review tab retains sample proposals and does not execute commands.
      </footer>
    </main>
  );
}
