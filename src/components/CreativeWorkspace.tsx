import React, { FormEvent, useEffect, useState } from 'react';
import { WorkspaceSnapshot } from '../state/omniStateMachine';
import {
  AgentRun,
  AgentProfile,
  CreativeProject,
  ProductionTask,
  ProjectContextKind,
  ProjectContextItem,
} from '../state/productionWorkspace';
import { McpServerManager } from './McpServerManager';

type ProjectInput = Pick<CreativeProject, 'name' | 'description'>;
type ContextInput = Pick<ProjectContextItem, 'kind' | 'title' | 'content' | 'sourceName'>;
type TaskInput = Pick<ProductionTask, 'projectId' | 'title' | 'brief' | 'deliverableConstraints'>;
type AgentInput = Pick<AgentProfile, 'name' | 'specialty' | 'instructions'>;

interface CreativeWorkspaceProps {
  workspace: WorkspaceSnapshot;
  disabled: boolean;
  onCreateProject: (input: ProjectInput) => string | null;
  onAddContext: (projectId: string, revision: number, input: ContextInput) => boolean;
  onSaveFigmaReference: (projectId: string, revision: number, url: string) => boolean;
  onCreateTask: (input: TaskInput) => boolean;
  onAssignTask: (taskId: string, revision: number, agentId: string | null) => boolean;
  onRegisterAgent: (input: AgentInput) => boolean;
  onReviewRun: (
    runId: string,
    revision: number,
    decision: 'approve' | 'request_changes',
    feedback: string
  ) => boolean;
}

type WorkspaceTab = 'projects' | 'tasks' | 'agents' | 'runs' | 'mcp';

const TABS: Array<{ id: WorkspaceTab; label: string }> = [
  { id: 'projects', label: 'Projects & context' },
  { id: 'tasks', label: 'Production tasks' },
  { id: 'agents', label: 'Agent profiles' },
  { id: 'runs', label: 'Agent runs' },
  { id: 'mcp', label: 'MCP servers' },
];

const CONTEXT_OPTIONS: Array<{ value: ProjectContextKind; label: string }> = [
  { value: 'brand_guidelines', label: 'Brand guidelines' },
  { value: 'product_specification', label: 'Product specification' },
  { value: 'creative_reference', label: 'Creative reference' },
  { value: 'design_requirement', label: 'Design requirement' },
  { value: 'deliverable_constraint', label: 'Deliverable constraint' },
  { value: 'other', label: 'Other context' },
];

export function CreativeWorkspace({
  workspace,
  disabled,
  onCreateProject,
  onAddContext,
  onSaveFigmaReference,
  onCreateTask,
  onAssignTask,
  onRegisterAgent,
  onReviewRun,
}: CreativeWorkspaceProps) {
  const [tab, setTab] = useState<WorkspaceTab>('projects');
  const [selectedProjectId, setSelectedProjectId] = useState(workspace.projects[0]?.id ?? '');
  const [projectName, setProjectName] = useState('');
  const [projectDescription, setProjectDescription] = useState('');
  const [contextKind, setContextKind] = useState<ProjectContextKind>('brand_guidelines');
  const [contextTitle, setContextTitle] = useState('');
  const [contextContent, setContextContent] = useState('');
  const [contextSource, setContextSource] = useState('');
  const [figmaUrl, setFigmaUrl] = useState('');
  const [taskTitle, setTaskTitle] = useState('');
  const [taskBrief, setTaskBrief] = useState('');
  const [taskConstraints, setTaskConstraints] = useState('');
  const [agentName, setAgentName] = useState('');
  const [agentSpecialty, setAgentSpecialty] = useState('');
  const [agentInstructions, setAgentInstructions] = useState('');
  const [runFeedback, setRunFeedback] = useState<Record<string, string>>({});

  const project = workspace.projects.find((item) => item.id === selectedProjectId) ?? workspace.projects[0];
  const projectById = new Map(workspace.projects.map((item) => [item.id, item]));
  const agentById = new Map(workspace.agents.map((item) => [item.id, item]));
  const tasksForProject = workspace.tasks.filter((task) => task.projectId === project?.id);

  useEffect(() => {
    if (!selectedProjectId && workspace.projects.length) setSelectedProjectId(workspace.projects[0].id);
  }, [selectedProjectId, workspace.projects]);

  const submitProject = (event: FormEvent) => {
    event.preventDefault();
    const projectId = onCreateProject({ name: projectName, description: projectDescription });
    if (projectId) {
      setSelectedProjectId(projectId);
      setProjectName('');
      setProjectDescription('');
    }
  };

  const submitContext = (event: FormEvent) => {
    event.preventDefault();
    if (!project) return;
    if (
      onAddContext(project.id, project.revision, {
        kind: contextKind,
        title: contextTitle,
        content: contextContent,
        sourceName: contextSource || null,
      })
    ) {
      setContextTitle('');
      setContextContent('');
      setContextSource('');
    }
  };

  const submitTask = (event: FormEvent) => {
    event.preventDefault();
    if (!project) return;
    if (
      onCreateTask({
        projectId: project.id,
        title: taskTitle,
        brief: taskBrief,
        deliverableConstraints: taskConstraints,
      })
    ) {
      setTaskTitle('');
      setTaskBrief('');
      setTaskConstraints('');
    }
  };

  const submitAgent = (event: FormEvent) => {
    event.preventDefault();
    if (onRegisterAgent({ name: agentName, specialty: agentSpecialty, instructions: agentInstructions })) {
      setAgentName('');
      setAgentSpecialty('');
      setAgentInstructions('');
    }
  };

  return (
    <section className="creative-workspace" aria-label="Agentic creative production workspace">
      <header className="creative-heading">
        <div>
          <p className="omni-eyebrow">Omni production workspace</p>
          <h2>Creative projects, bounded tasks, human review</h2>
          <p>
            Organize briefs and context, assign a specialist profile, then review only provider-backed
            agent results. No sample runs or generated deliverables are inserted.
          </p>
        </div>
        <div className="creative-counts">
          <span>{workspace.projects.length} projects</span>
          <span>{workspace.tasks.length} tasks</span>
          <span>{workspace.agents.length} profiles</span>
          <span>{workspace.runs.length} runs</span>
        </div>
      </header>

      <nav className="creative-tabs" aria-label="Production workspace sections">
        {TABS.map((item) => (
          <button
            type="button"
            key={item.id}
            className={tab === item.id ? 'is-selected' : ''}
            aria-pressed={tab === item.id}
            onClick={() => setTab(item.id)}
          >
            {item.label}
          </button>
        ))}
      </nav>

      {tab === 'projects' && (
        <div className="creative-columns">
          <aside className="creative-panel">
            <div className="omni-section-heading">
              <h3>Projects</h3>
              <span>{workspace.projects.length}</span>
            </div>
            {workspace.projects.length === 0 ? (
              <p className="omni-empty">Create a project to hold its creative brief and source context.</p>
            ) : (
              <div className="creative-list">
                {workspace.projects.map((item) => (
                  <button
                    type="button"
                    key={item.id}
                    className={`creative-list-item ${project?.id === item.id ? 'is-active' : ''}`}
                    onClick={() => setSelectedProjectId(item.id)}
                  >
                    <strong>{item.name}</strong>
                    <span>{item.context.length} context items</span>
                  </button>
                ))}
              </div>
            )}
            <form className="creative-form" onSubmit={submitProject}>
              <h4>New project</h4>
              <label className="omni-field">
                Project name
                <input value={projectName} onChange={(event) => setProjectName(event.target.value)} maxLength={120} required />
              </label>
              <label className="omni-field">
                Objective
                <textarea value={projectDescription} onChange={(event) => setProjectDescription(event.target.value)} maxLength={2000} rows={3} required />
              </label>
              <button type="submit" disabled={disabled}>Create project</button>
            </form>
          </aside>

          <div className="creative-panel">
            {!project ? (
              <p className="omni-empty">Choose or create a project to add context and a Figma reference.</p>
            ) : (
              <>
                <div className="omni-section-heading">
                  <div>
                    <p className="omni-eyebrow">Project context</p>
                    <h3>{project.name}</h3>
                  </div>
                  <span>Revision {project.revision}</span>
                </div>
                <p className="creative-description">{project.description}</p>

                <form
                  className="creative-form"
                  onSubmit={(event) => {
                    event.preventDefault();
                    if (onSaveFigmaReference(project.id, project.revision, figmaUrl)) setFigmaUrl('');
                  }}
                >
                  <h4>Figma reference</h4>
                  {project.figmaUrl && (
                    <p className="creative-connection-note">
                      Link saved; design context has not been retrieved.{' '}
                      <a href={project.figmaUrl} target="_blank" rel="noreferrer">Open in Figma</a>
                    </p>
                  )}
                  <label className="omni-field">
                    Figma design, file, board, or prototype URL
                    <input type="url" value={figmaUrl} onChange={(event) => setFigmaUrl(event.target.value)} placeholder="https://www.figma.com/design/..." required />
                  </label>
                  <button type="submit" disabled={disabled}>Save Figma link</button>
                </form>

                <form className="creative-form" onSubmit={submitContext}>
                  <h4>Add project context</h4>
                  <label className="omni-field">
                    Context type
                    <select value={contextKind} onChange={(event) => setContextKind(event.target.value as ProjectContextKind)}>
                      {CONTEXT_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                    </select>
                  </label>
                  <label className="omni-field">
                    Title
                    <input value={contextTitle} onChange={(event) => setContextTitle(event.target.value)} maxLength={160} required />
                  </label>
                  <label className="omni-field">
                    Source label (optional)
                    <input value={contextSource} onChange={(event) => setContextSource(event.target.value)} maxLength={240} placeholder="e.g. Brand guide, page 4" />
                  </label>
                  <label className="omni-field">
                    Guidance / extracted text
                    <textarea value={contextContent} onChange={(event) => setContextContent(event.target.value)} maxLength={20000} rows={5} required />
                  </label>
                  <button type="submit" disabled={disabled}>Save context</button>
                </form>

                <div className="creative-context-list">
                  <h4>Saved context ({project.context.length})</h4>
                  {project.context.length === 0 ? (
                    <p className="omni-empty">No project context added yet.</p>
                  ) : project.context.map((item) => (
                    <article key={item.id} className="creative-context-item">
                      <div><span className="omni-label">{item.kind.replace(/_/g, ' ')}</span><strong>{item.title}</strong></div>
                      {item.sourceName && <small>{item.sourceName}</small>}
                      <p>{item.content}</p>
                    </article>
                  ))}
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {tab === 'tasks' && (
        <div className="creative-columns">
          <div className="creative-panel">
            <div className="omni-section-heading"><h3>Production tasks</h3><span>{tasksForProject.length}</span></div>
            {!project ? (
              <p className="omni-empty">Create a project before adding production tasks.</p>
            ) : (
              <>
                {tasksForProject.length === 0 ? (
                  <p className="omni-empty">No tasks in {project.name} yet.</p>
                ) : (
                  <div className="creative-list">
                    {tasksForProject.map((task) => (
                      <article key={task.id} className="creative-task">
                        <div className="omni-section-heading">
                          <strong>{task.title}</strong>
                          <span className={`creative-status status-${task.status}`}>{task.status.replace(/_/g, ' ')}</span>
                        </div>
                        <p>{task.brief}</p>
                        <div className="creative-task-meta">
                          <span>Constraints: {task.deliverableConstraints}</span>
                          <label>
                            Assigned profile
                            <select
                              value={task.assignedAgentId ?? ''}
                              disabled={disabled || !['draft', 'ready', 'assigned', 'changes_requested', 'blocked'].includes(task.status)}
                              onChange={(event) => onAssignTask(task.id, task.revision, event.target.value || null)}
                            >
                              <option value="">Unassigned</option>
                              {workspace.agents.map((agent) => <option key={agent.id} value={agent.id}>{agent.name} · {agent.specialty}</option>)}
                            </select>
                          </label>
                        </div>
                      </article>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
          <div className="creative-panel">
            <form className="creative-form" onSubmit={submitTask}>
              <h3>Plan a task</h3>
              <label className="omni-field">
                Project
                <select
                  value={project?.id ?? ''}
                  onChange={(event) => setSelectedProjectId(event.target.value)}
                  disabled={!workspace.projects.length}
                  required
                >
                  {workspace.projects.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                </select>
              </label>
              <label className="omni-field">
                Task title
                <input value={taskTitle} onChange={(event) => setTaskTitle(event.target.value)} maxLength={160} required />
              </label>
              <label className="omni-field">
                Creative brief
                <textarea value={taskBrief} onChange={(event) => setTaskBrief(event.target.value)} maxLength={5000} rows={4} required />
              </label>
              <label className="omni-field">
                Deliverable constraints
                <textarea value={taskConstraints} onChange={(event) => setTaskConstraints(event.target.value)} maxLength={3000} rows={3} placeholder="Formats, dimensions, copy limits, required assets…" required />
              </label>
              <button type="submit" disabled={disabled || !project}>Create task</button>
            </form>
          </div>
        </div>
      )}

      {tab === 'agents' && (
        <div className="creative-columns">
          <div className="creative-panel">
            <div className="omni-section-heading"><h3>Specialist profiles</h3><span>{workspace.agents.length}</span></div>
            {workspace.agents.length === 0 ? (
              <p className="omni-empty">Register profiles for bounded roles such as art direction, copy editing, or production QA. A profile is not a connected agent.</p>
            ) : (
              <div className="creative-list">
                {workspace.agents.map((agent) => (
                  <article key={agent.id} className="creative-agent">
                    <div className="omni-section-heading"><strong>{agent.name}</strong><span>Profile only · not connected</span></div>
                    <p>{agent.specialty}</p>
                    <details><summary>Instructions</summary><p>{agent.instructions}</p></details>
                  </article>
                ))}
              </div>
            )}
          </div>
          <div className="creative-panel">
            <form className="creative-form" onSubmit={submitAgent}>
              <h3>Register a specialist</h3>
              <label className="omni-field">
                Profile name
                <input value={agentName} onChange={(event) => setAgentName(event.target.value)} maxLength={120} required />
              </label>
              <label className="omni-field">
                Specialty
                <input value={agentSpecialty} onChange={(event) => setAgentSpecialty(event.target.value)} maxLength={160} placeholder="e.g. Product illustration" required />
              </label>
              <label className="omni-field">
                Bounded task instructions
                <textarea value={agentInstructions} onChange={(event) => setAgentInstructions(event.target.value)} maxLength={5000} rows={5} required />
              </label>
              <button type="submit" disabled={disabled}>Register profile</button>
              <p className="creative-connection-note">Profiles are stored locally. No model provider is configured, so profiles cannot execute tasks yet.</p>
            </form>
          </div>
        </div>
      )}

      {tab === 'runs' && (
        <div className="creative-panel">
          <div className="omni-section-heading">
            <div><h3>Agent runs</h3><p>Provider-backed execution records and reviewable outputs only.</p></div>
            <span>{workspace.runs.length}</span>
          </div>
          <div className="creative-connection-banner">
            <strong>Execution provider not configured.</strong>
            <span>Run creation is disabled. Omni will not display simulated activity or invented deliverables.</span>
          </div>
          {workspace.runs.length === 0 ? (
            <p className="omni-empty">No agent runs have been recorded.</p>
          ) : (
            <div className="creative-list">
              {workspace.runs.map((run) => (
                <AgentRunReview
                  key={run.id}
                  run={run}
                  projectName={projectById.get(run.projectId)?.name ?? run.projectId}
                  taskTitle={workspace.tasks.find((item) => item.id === run.taskId)?.title ?? run.taskId}
                  agentName={agentById.get(run.agentId)?.name ?? run.agentId}
                  feedback={runFeedback[run.id] ?? ''}
                  disabled={disabled}
                  onFeedback={(value) => setRunFeedback((previous) => ({ ...previous, [run.id]: value }))}
                  onReview={(decision) => onReviewRun(run.id, run.revision, decision, runFeedback[run.id] ?? '')}
                />
              ))}
            </div>
          )}
        </div>
      )}
      <div hidden={tab !== 'mcp'}>
        <McpServerManager projects={workspace.projects} />
      </div>
    </section>
  );
}

function AgentRunReview({
  run,
  projectName,
  taskTitle,
  agentName,
  feedback,
  disabled,
  onFeedback,
  onReview,
}: {
  run: AgentRun;
  projectName: string;
  taskTitle: string;
  agentName: string;
  feedback: string;
  disabled: boolean;
  onFeedback: (value: string) => void;
  onReview: (decision: 'approve' | 'request_changes') => void;
}) {
  return (
    <article className="creative-run">
      <div className="omni-section-heading">
        <div><strong>{taskTitle}</strong><span className={`creative-status status-${run.status}`}>{run.status.replace(/_/g, ' ')}</span></div>
        <span className="omni-mono">Trace: {run.traceId}</span>
      </div>
      <p>{projectName} · {agentName} · {run.providerId} / {run.providerExecutionId}</p>
      <details className="creative-run-context">
        <summary>Inputs captured at run start · project revision {run.inputSnapshot.project.revision} · task revision {run.inputSnapshot.task.revision}</summary>
        <p><strong>Brief:</strong> {run.inputSnapshot.task.brief}</p>
        <p><strong>Constraints:</strong> {run.inputSnapshot.task.deliverableConstraints}</p>
        {run.inputSnapshot.project.figmaUrl && (
          <p>Figma reference was supplied, but context retrieval is not connected: {run.inputSnapshot.project.figmaUrl}</p>
        )}
        {run.inputSnapshot.project.context.map((item) => (
          <article key={item.id} className="creative-context-item">
            <strong>{item.title} · {item.kind.replace(/_/g, ' ')}</strong>
            <p>{item.content}</p>
          </article>
        ))}
      </details>
      <div className="creative-run-grid">
        <div>
          <h4>Execution history ({run.executionRecords.length})</h4>
          <ol>{run.executionRecords.map((record) => (
            <li key={record.id}><time dateTime={record.timestamp}>{new Date(record.timestamp).toLocaleString()}</time><span>{record.type}</span><p>{record.message}</p></li>
          ))}</ol>
        </div>
        <div>
          <h4>Artifacts ({run.artifacts.length})</h4>
          {run.artifacts.map((artifact) => (
            <p key={artifact.id}><a href={artifact.uri} target="_blank" rel="noreferrer">{artifact.name}</a> · {artifact.kind} · {artifact.providerArtifactId}</p>
          ))}
          <h4>Proposed changes ({run.proposedChanges.length})</h4>
          {run.proposedChanges.map((change) => (
            <article key={change.id} className="creative-change">
              <strong>{change.summary}</strong>
              <p>{change.rationale}</p>
              <span>Risk: {change.risk} · Artifacts: {change.artifactIds.join(', ')}</span>
            </article>
          ))}
        </div>
      </div>
      {run.status === 'awaiting_review' && (
        <div className="creative-review-controls">
          <label className="omni-field">
            Review feedback
            <textarea value={feedback} onChange={(event) => onFeedback(event.target.value)} rows={2} placeholder="Required when requesting changes" />
          </label>
          <div>
            <button type="button" className="omni-primary" disabled={disabled} onClick={() => onReview('approve')}>Approve changes</button>
            <button type="button" disabled={disabled || !feedback.trim()} onClick={() => onReview('request_changes')}>Request changes</button>
          </div>
        </div>
      )}
    </article>
  );
}
