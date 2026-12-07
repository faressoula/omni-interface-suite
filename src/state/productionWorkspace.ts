import type { WorkspaceSnapshot } from './omniStateMachine';

export type ProjectContextKind =
  | 'brand_guidelines'
  | 'product_specification'
  | 'creative_reference'
  | 'design_requirement'
  | 'deliverable_constraint'
  | 'other';

export type ProductionTaskStatus =
  | 'draft'
  | 'ready'
  | 'assigned'
  | 'running'
  | 'in_review'
  | 'approved'
  | 'changes_requested'
  | 'blocked';

export type AgentRunStatus =
  | 'running'
  | 'awaiting_review'
  | 'approved'
  | 'changes_requested'
  | 'failed';

export type ProductionAuditAction =
  | 'PROJECT_CREATED'
  | 'PROJECT_CONTEXT_ADDED'
  | 'FIGMA_REFERENCE_UPDATED'
  | 'TASK_CREATED'
  | 'TASK_ASSIGNED'
  | 'AGENT_PROFILE_REGISTERED'
  | 'AGENT_RUN_STARTED'
  | 'AGENT_RUN_PROGRESS'
  | 'AGENT_RUN_COMPLETED'
  | 'AGENT_RUN_FAILED'
  | 'AGENT_RUN_REVIEWED';

export interface ProjectContextItem {
  id: string;
  kind: ProjectContextKind;
  title: string;
  content: string;
  sourceName: string | null;
  addedAt: string;
}

export interface CreativeProject {
  id: string;
  name: string;
  description: string;
  figmaUrl: string | null;
  context: ProjectContextItem[];
  revision: number;
  createdAt: string;
  updatedAt: string;
}

export interface ProductionTask {
  id: string;
  projectId: string;
  title: string;
  brief: string;
  deliverableConstraints: string;
  assignedAgentId: string | null;
  status: ProductionTaskStatus;
  revision: number;
  createdAt: string;
  updatedAt: string;
}

export interface AgentProfile {
  id: string;
  name: string;
  specialty: string;
  instructions: string;
  createdAt: string;
}

export type ExecutionRecordType =
  | 'started'
  | 'log'
  | 'tool_call'
  | 'artifact_created'
  | 'change_proposed'
  | 'completed'
  | 'failed';

export interface ExecutionRecord {
  id: string;
  sequence: number;
  type: ExecutionRecordType;
  timestamp: string;
  message: string;
}

export type ArtifactKind = 'image' | 'document' | 'design' | 'code' | 'other';

export interface RunArtifact {
  id: string;
  providerArtifactId: string;
  name: string;
  kind: ArtifactKind;
  uri: string;
  mediaType: string;
  checksum: string | null;
  createdAt: string;
}

export interface ProposedChange {
  id: string;
  summary: string;
  rationale: string;
  artifactIds: string[];
  risk: 'low' | 'medium' | 'high';
}

export interface AgentRunInputSnapshot {
  project: Pick<CreativeProject, 'id' | 'name' | 'description' | 'figmaUrl' | 'revision' | 'context'>;
  task: Pick<ProductionTask, 'id' | 'title' | 'brief' | 'deliverableConstraints' | 'revision'>;
  agent: Pick<AgentProfile, 'id' | 'name' | 'specialty' | 'instructions'>;
}

export interface AgentRun {
  id: string;
  traceId: string;
  projectId: string;
  taskId: string;
  agentId: string;
  providerId: string;
  providerExecutionId: string;
  status: AgentRunStatus;
  inputSnapshot: AgentRunInputSnapshot;
  executionRecords: ExecutionRecord[];
  artifacts: RunArtifact[];
  proposedChanges: ProposedChange[];
  revision: number;
  startedAt: string;
  finishedAt: string | null;
}

export interface ProductionEventMetadata {
  sessionId: string;
  eventId: string;
  timestamp: string;
}

export interface AgentExecutionRequest {
  runId: string;
  traceId: string;
  inputSnapshot: AgentRunInputSnapshot;
}

export interface AgentExecutionAdapter {
  providerId: string;
  isConfigured(): boolean;
  execute(
    request: AgentExecutionRequest,
    onRecord: (record: ExecutionRecord) => void,
    signal: AbortSignal
  ): Promise<{
    providerExecutionId: string;
    artifacts: RunArtifact[];
    proposedChanges: ProposedChange[];
  }>;
}

export interface ProductionCollections {
  projects: CreativeProject[];
  tasks: ProductionTask[];
  agents: AgentProfile[];
  runs: AgentRun[];
}

function requireText(value: string, label: string, maxLength: number): string {
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > maxLength) {
    throw new Error(`${label} must contain 1 to ${maxLength} characters.`);
  }
  return trimmed;
}

function requireMetadata(metadata: ProductionEventMetadata): void {
  if (
    !metadata.sessionId.trim() ||
    !metadata.eventId.trim() ||
    !Number.isFinite(Date.parse(metadata.timestamp))
  ) {
    throw new Error('Production event metadata is incomplete or invalid.');
  }
}

function appendProductionAudit(
  snapshot: WorkspaceSnapshot,
  metadata: ProductionEventMetadata,
  action: ProductionAuditAction,
  detail: string,
  refs: { projectId?: string; taskId?: string; agentId?: string; agentRunId?: string; entityRevision?: number } = {}
): WorkspaceSnapshot['audit'] {
  if (snapshot.audit.some((entry) => entry.id === metadata.eventId)) {
    throw new Error('This production event has already been recorded.');
  }
  const previous = snapshot.audit[snapshot.audit.length - 1];
  return [
    ...snapshot.audit,
    {
      id: metadata.eventId,
      sequence: snapshot.audit.length + 1,
      previousEventId: previous?.id ?? null,
      recordId: null,
      runId: null,
      recordRevision: null,
      actorSessionId: metadata.sessionId,
      action,
      detail,
      timestamp: metadata.timestamp,
      ...refs,
    },
  ];
}

function uniqueId(items: Array<{ id: string }>, id: string, label: string): void {
  if (!id.trim() || items.some((item) => item.id === id)) {
    throw new Error(`${label} identifier is empty or already in use.`);
  }
}

function assertRevision(actual: number, expected: number): void {
  if (!Number.isInteger(expected) || expected !== actual) {
    throw new Error('This item changed in another session. Reload it before continuing.');
  }
}

export function validateFigmaReference(value: string): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error('Enter a valid Figma design, file, or board URL.');
  }
  if (
    url.protocol !== 'https:' ||
    !['figma.com', 'www.figma.com'].includes(url.hostname) ||
    !/^\/(design|file|board|proto)\/[A-Za-z0-9]+(?:\/|$)/.test(url.pathname)
  ) {
    throw new Error('Use an HTTPS Figma design, file, board, or prototype URL.');
  }
  return url.toString();
}

export function createProject(
  snapshot: WorkspaceSnapshot,
  input: { id: string; name: string; description: string },
  metadata: ProductionEventMetadata
): WorkspaceSnapshot {
  requireMetadata(metadata);
  uniqueId(snapshot.projects, input.id, 'Project');
  const project: CreativeProject = {
    id: input.id,
    name: requireText(input.name, 'Project name', 120),
    description: requireText(input.description, 'Project description', 2000),
    figmaUrl: null,
    context: [],
    revision: 0,
    createdAt: metadata.timestamp,
    updatedAt: metadata.timestamp,
  };
  return {
    ...snapshot,
    projects: [...snapshot.projects, project],
    audit: appendProductionAudit(
      snapshot,
      metadata,
      'PROJECT_CREATED',
      `Created project "${project.name}".`,
      { projectId: project.id, entityRevision: project.revision }
    ),
  };
}

export function addProjectContext(
  snapshot: WorkspaceSnapshot,
  input: {
    projectId: string;
    expectedRevision: number;
    item: Omit<ProjectContextItem, 'addedAt'>;
  },
  metadata: ProductionEventMetadata
): WorkspaceSnapshot {
  requireMetadata(metadata);
  const project = snapshot.projects.find((item) => item.id === input.projectId);
  if (!project) throw new Error('The selected project does not exist.');
  assertRevision(project.revision, input.expectedRevision);
  uniqueId(project.context, input.item.id, 'Context item');
  const item: ProjectContextItem = {
    ...input.item,
    title: requireText(input.item.title, 'Context title', 160),
    content: requireText(input.item.content, 'Context content', 20_000),
    sourceName: input.item.sourceName?.trim() || null,
    addedAt: metadata.timestamp,
  };
  const updated = { ...project, context: [...project.context, item], revision: project.revision + 1, updatedAt: metadata.timestamp };
  return {
    ...snapshot,
    projects: snapshot.projects.map((entry) => (entry.id === project.id ? updated : entry)),
    audit: appendProductionAudit(
      snapshot,
      metadata,
      'PROJECT_CONTEXT_ADDED',
      `Added ${input.item.kind.replace(/_/g, ' ')} context "${item.title}".`,
      { projectId: project.id, entityRevision: updated.revision }
    ),
  };
}

export function setProjectFigmaReference(
  snapshot: WorkspaceSnapshot,
  input: { projectId: string; expectedRevision: number; url: string },
  metadata: ProductionEventMetadata
): WorkspaceSnapshot {
  requireMetadata(metadata);
  const project = snapshot.projects.find((item) => item.id === input.projectId);
  if (!project) throw new Error('The selected project does not exist.');
  assertRevision(project.revision, input.expectedRevision);
  const figmaUrl = validateFigmaReference(input.url);
  const updated = { ...project, figmaUrl, revision: project.revision + 1, updatedAt: metadata.timestamp };
  return {
    ...snapshot,
    projects: snapshot.projects.map((entry) => (entry.id === project.id ? updated : entry)),
    audit: appendProductionAudit(
      snapshot,
      metadata,
      'FIGMA_REFERENCE_UPDATED',
      `Saved a Figma reference for "${project.name}". Design context has not been fetched.`,
      { projectId: project.id, entityRevision: updated.revision }
    ),
  };
}

export function registerAgentProfile(
  snapshot: WorkspaceSnapshot,
  input: { id: string; name: string; specialty: string; instructions: string },
  metadata: ProductionEventMetadata
): WorkspaceSnapshot {
  requireMetadata(metadata);
  uniqueId(snapshot.agents, input.id, 'Agent profile');
  const agent: AgentProfile = {
    id: input.id,
    name: requireText(input.name, 'Agent profile name', 120),
    specialty: requireText(input.specialty, 'Agent specialty', 160),
    instructions: requireText(input.instructions, 'Agent instructions', 5000),
    createdAt: metadata.timestamp,
  };
  return {
    ...snapshot,
    agents: [...snapshot.agents, agent],
    audit: appendProductionAudit(
      snapshot,
      metadata,
      'AGENT_PROFILE_REGISTERED',
      `Registered "${agent.name}" for ${agent.specialty}. No execution provider is connected.`,
      { agentId: agent.id }
    ),
  };
}

export function createProductionTask(
  snapshot: WorkspaceSnapshot,
  input: {
    id: string;
    projectId: string;
    title: string;
    brief: string;
    deliverableConstraints: string;
  },
  metadata: ProductionEventMetadata
): WorkspaceSnapshot {
  requireMetadata(metadata);
  uniqueId(snapshot.tasks, input.id, 'Task');
  if (!snapshot.projects.some((project) => project.id === input.projectId)) {
    throw new Error('Create or select a project before adding a task.');
  }
  const task: ProductionTask = {
    id: input.id,
    projectId: input.projectId,
    title: requireText(input.title, 'Task title', 160),
    brief: requireText(input.brief, 'Task brief', 5000),
    deliverableConstraints: requireText(input.deliverableConstraints, 'Deliverable constraints', 3000),
    assignedAgentId: null,
    status: 'draft',
    revision: 0,
    createdAt: metadata.timestamp,
    updatedAt: metadata.timestamp,
  };
  return {
    ...snapshot,
    tasks: [...snapshot.tasks, task],
    audit: appendProductionAudit(
      snapshot,
      metadata,
      'TASK_CREATED',
      `Created production task "${task.title}".`,
      { projectId: task.projectId, taskId: task.id, entityRevision: task.revision }
    ),
  };
}

export function assignTask(
  snapshot: WorkspaceSnapshot,
  input: { taskId: string; expectedRevision: number; agentId: string | null },
  metadata: ProductionEventMetadata
): WorkspaceSnapshot {
  requireMetadata(metadata);
  const task = snapshot.tasks.find((item) => item.id === input.taskId);
  if (!task) throw new Error('The selected production task does not exist.');
  assertRevision(task.revision, input.expectedRevision);
  if (!['draft', 'ready', 'assigned', 'changes_requested', 'blocked'].includes(task.status)) {
    throw new Error('This task cannot be reassigned in its current state.');
  }
  const agent = input.agentId ? snapshot.agents.find((item) => item.id === input.agentId) : null;
  if (input.agentId && !agent) throw new Error('Register the selected agent profile first.');
  const updated: ProductionTask = {
    ...task,
    assignedAgentId: agent?.id ?? null,
    status: agent ? 'assigned' : 'ready',
    revision: task.revision + 1,
    updatedAt: metadata.timestamp,
  };
  return {
    ...snapshot,
    tasks: snapshot.tasks.map((item) => (item.id === task.id ? updated : item)),
    audit: appendProductionAudit(
      snapshot,
      metadata,
      'TASK_ASSIGNED',
      agent ? `Assigned "${task.title}" to ${agent.name}.` : `Unassigned "${task.title}".`,
      { projectId: task.projectId, taskId: task.id, agentId: agent?.id, entityRevision: updated.revision }
    ),
  };
}

export function recordAgentRunStarted(
  snapshot: WorkspaceSnapshot,
  input: {
    id: string;
    traceId: string;
    providerId: string;
    providerExecutionId: string;
    taskId: string;
    expectedTaskRevision: number;
    firstRecord: ExecutionRecord;
  },
  metadata: ProductionEventMetadata
): WorkspaceSnapshot {
  requireMetadata(metadata);
  uniqueId(snapshot.runs, input.id, 'Agent run');
  const task = snapshot.tasks.find((item) => item.id === input.taskId);
  if (!task || !task.assignedAgentId) throw new Error('Assign this task to an agent before starting a run.');
  assertRevision(task.revision, input.expectedTaskRevision);
  if (task.status !== 'assigned') throw new Error('Only an assigned task can start an agent run.');
  const agent = snapshot.agents.find((item) => item.id === task.assignedAgentId);
  const project = snapshot.projects.find((item) => item.id === task.projectId);
  if (!agent || !project) throw new Error('The task project or assigned agent profile is missing.');
  if (!input.traceId.trim() || !input.providerId.trim() || !input.providerExecutionId.trim()) {
    throw new Error('A real provider, provider execution ID, and trace ID are required to start a run.');
  }
  if (snapshot.runs.some((run) => run.traceId === input.traceId)) {
    throw new Error('This provider trace ID is already recorded.');
  }
  if (
    input.firstRecord.sequence !== 1 ||
    input.firstRecord.type !== 'started' ||
    !input.firstRecord.id.trim() ||
    !input.firstRecord.message.trim() ||
    !Number.isFinite(Date.parse(input.firstRecord.timestamp))
  ) {
    throw new Error('The provider must supply a valid first execution record.');
  }
  const run: AgentRun = {
    id: input.id,
    traceId: input.traceId,
    projectId: project.id,
    taskId: task.id,
    agentId: agent.id,
    providerId: input.providerId,
    providerExecutionId: input.providerExecutionId,
    status: 'running',
    inputSnapshot: {
      project: {
        id: project.id,
        name: project.name,
        description: project.description,
        figmaUrl: project.figmaUrl,
        revision: project.revision,
        context: project.context.map((item) => ({ ...item })),
      },
      task: {
        id: task.id,
        title: task.title,
        brief: task.brief,
        deliverableConstraints: task.deliverableConstraints,
        revision: task.revision,
      },
      agent: {
        id: agent.id,
        name: agent.name,
        specialty: agent.specialty,
        instructions: agent.instructions,
      },
    },
    executionRecords: [input.firstRecord],
    artifacts: [],
    proposedChanges: [],
    revision: 0,
    startedAt: input.firstRecord.timestamp,
    finishedAt: null,
  };
  const updatedTask = { ...task, status: 'running' as const, revision: task.revision + 1, updatedAt: metadata.timestamp };
  return {
    ...snapshot,
    tasks: snapshot.tasks.map((item) => (item.id === task.id ? updatedTask : item)),
    runs: [...snapshot.runs, run],
    audit: appendProductionAudit(
      snapshot,
      metadata,
      'AGENT_RUN_STARTED',
      `Started provider execution ${input.providerExecutionId} for "${task.title}".`,
      { projectId: project.id, taskId: task.id, agentId: agent.id, agentRunId: run.id, entityRevision: run.revision }
    ),
  };
}

export function appendAgentExecutionRecord(
  snapshot: WorkspaceSnapshot,
  input: { runId: string; expectedRevision: number; record: ExecutionRecord },
  metadata: ProductionEventMetadata
): WorkspaceSnapshot {
  requireMetadata(metadata);
  const run = snapshot.runs.find((item) => item.id === input.runId);
  if (!run) throw new Error('The agent run does not exist.');
  assertRevision(run.revision, input.expectedRevision);
  if (run.status !== 'running') throw new Error('Execution records can only be appended to a running agent.');
  const record = input.record;
  if (
    !['log', 'tool_call', 'artifact_created', 'change_proposed'].includes(record.type) ||
    record.sequence !== run.executionRecords.length + 1 ||
    run.executionRecords.some((item) => item.id === record.id) ||
    !record.id.trim() ||
    !record.message.trim() ||
    !Number.isFinite(Date.parse(record.timestamp))
  ) {
    throw new Error('The provider execution record is invalid or out of sequence.');
  }
  const updated = { ...run, executionRecords: [...run.executionRecords, record], revision: run.revision + 1 };
  return {
    ...snapshot,
    runs: snapshot.runs.map((item) => (item.id === run.id ? updated : item)),
    audit: appendProductionAudit(
      snapshot,
      metadata,
      'AGENT_RUN_PROGRESS',
      `${record.type}: ${record.message}`,
      { projectId: run.projectId, taskId: run.taskId, agentId: run.agentId, agentRunId: run.id, entityRevision: updated.revision }
    ),
  };
}

function validateRunResult(
  run: AgentRun,
  artifacts: RunArtifact[],
  changes: ProposedChange[],
  completionRecord: ExecutionRecord
): void {
  if (!artifacts.length || !changes.length) {
    throw new Error('A completed creative run must include at least one artifact and one proposed change.');
  }
  if (
    completionRecord.sequence !== run.executionRecords.length + 1 ||
    run.executionRecords.some((record) => record.id === completionRecord.id) ||
    completionRecord.type !== 'completed' ||
    !completionRecord.id.trim() ||
    !completionRecord.message.trim() ||
    !Number.isFinite(Date.parse(completionRecord.timestamp))
  ) {
    throw new Error('A completed run requires the provider’s final execution record.');
  }
  const artifactIds = new Set<string>();
  for (const artifact of artifacts) {
    let uri: URL | null = null;
    try {
      uri = new URL(artifact.uri);
    } catch {
      uri = null;
    }
    if (
      !artifact.id.trim() ||
      artifactIds.has(artifact.id) ||
      !artifact.providerArtifactId.trim() ||
      artifacts.some((other) => other !== artifact && other.providerArtifactId === artifact.providerArtifactId) ||
      !artifact.name.trim() ||
      !uri ||
      uri.protocol !== 'https:' ||
      !artifact.mediaType.trim() ||
      !Number.isFinite(Date.parse(artifact.createdAt))
    ) {
      throw new Error('Run artifacts must have unique IDs, provider references, names, locations, and timestamps.');
    }
    artifactIds.add(artifact.id);
  }
  const changeIds = new Set<string>();
  for (const change of changes) {
    if (
      !change.id.trim() ||
      changeIds.has(change.id) ||
      !change.summary.trim() ||
      !change.rationale.trim() ||
      !change.artifactIds.length ||
      change.artifactIds.some((id) => !artifactIds.has(id))
    ) {
      throw new Error('Each proposed change must identify its summary, rationale, and output artifact.');
    }
    changeIds.add(change.id);
  }
}

export function completeAgentRun(
  snapshot: WorkspaceSnapshot,
  input: {
    runId: string;
    expectedRevision: number;
    artifacts: RunArtifact[];
    proposedChanges: ProposedChange[];
    completionRecord: ExecutionRecord;
  },
  metadata: ProductionEventMetadata
): WorkspaceSnapshot {
  requireMetadata(metadata);
  const run = snapshot.runs.find((item) => item.id === input.runId);
  if (!run) throw new Error('The agent run does not exist.');
  assertRevision(run.revision, input.expectedRevision);
  if (run.status !== 'running') throw new Error('Only a running agent can submit a result.');
  validateRunResult(run, input.artifacts, input.proposedChanges, input.completionRecord);
  const task = snapshot.tasks.find((item) => item.id === run.taskId);
  if (!task || task.status !== 'running') throw new Error('The production task is no longer running.');
  const updatedRun: AgentRun = {
    ...run,
    status: 'awaiting_review',
    executionRecords: [...run.executionRecords, input.completionRecord],
    artifacts: input.artifacts,
    proposedChanges: input.proposedChanges,
    revision: run.revision + 1,
    finishedAt: input.completionRecord.timestamp,
  };
  const updatedTask = { ...task, status: 'in_review' as const, revision: task.revision + 1, updatedAt: metadata.timestamp };
  return {
    ...snapshot,
    tasks: snapshot.tasks.map((item) => (item.id === task.id ? updatedTask : item)),
    runs: snapshot.runs.map((item) => (item.id === run.id ? updatedRun : item)),
    audit: appendProductionAudit(
      snapshot,
      metadata,
      'AGENT_RUN_COMPLETED',
      `Completed with ${input.artifacts.length} artifact(s) and ${input.proposedChanges.length} proposed change(s).`,
      { projectId: run.projectId, taskId: run.taskId, agentId: run.agentId, agentRunId: run.id, entityRevision: updatedRun.revision }
    ),
  };
}

export function failAgentRun(
  snapshot: WorkspaceSnapshot,
  input: { runId: string; expectedRevision: number; reason: string; failureRecord: ExecutionRecord },
  metadata: ProductionEventMetadata
): WorkspaceSnapshot {
  requireMetadata(metadata);
  const run = snapshot.runs.find((item) => item.id === input.runId);
  if (!run) throw new Error('The agent run does not exist.');
  assertRevision(run.revision, input.expectedRevision);
  if (run.status !== 'running') throw new Error('Only a running agent can fail.');
  const reason = requireText(input.reason, 'Failure reason', 2000);
  const record = input.failureRecord;
  if (
    record.sequence !== run.executionRecords.length + 1 ||
    run.executionRecords.some((item) => item.id === record.id) ||
    record.type !== 'failed' ||
    !record.id.trim() ||
    !Number.isFinite(Date.parse(record.timestamp))
  ) {
    throw new Error('A failed run requires the provider’s final execution record.');
  }
  const task = snapshot.tasks.find((item) => item.id === run.taskId);
  if (!task) throw new Error('The production task no longer exists.');
  const updatedRun = {
    ...run,
    status: 'failed' as const,
    executionRecords: [...run.executionRecords, { ...record, message: reason }],
    revision: run.revision + 1,
    finishedAt: record.timestamp,
  };
  const updatedTask = { ...task, status: 'blocked' as const, revision: task.revision + 1, updatedAt: metadata.timestamp };
  return {
    ...snapshot,
    tasks: snapshot.tasks.map((item) => (item.id === task.id ? updatedTask : item)),
    runs: snapshot.runs.map((item) => (item.id === run.id ? updatedRun : item)),
    audit: appendProductionAudit(
      snapshot,
      metadata,
      'AGENT_RUN_FAILED',
      `Execution ${run.providerExecutionId} failed: ${reason}`,
      { projectId: run.projectId, taskId: run.taskId, agentId: run.agentId, agentRunId: run.id, entityRevision: updatedRun.revision }
    ),
  };
}

export function reviewAgentRun(
  snapshot: WorkspaceSnapshot,
  input: {
    runId: string;
    expectedRevision: number;
    decision: 'approve' | 'request_changes';
    feedback: string;
  },
  metadata: ProductionEventMetadata
): WorkspaceSnapshot {
  requireMetadata(metadata);
  const run = snapshot.runs.find((item) => item.id === input.runId);
  if (!run) throw new Error('The agent run does not exist.');
  assertRevision(run.revision, input.expectedRevision);
  if (run.status !== 'awaiting_review') throw new Error('Only a completed run can be reviewed.');
  const feedback = input.feedback.trim();
  if (input.decision === 'request_changes' && !feedback) {
    throw new Error('Add feedback when requesting changes.');
  }
  if (input.decision === 'request_changes' && feedback.length > 2000) {
    throw new Error('Review feedback must be 2000 characters or fewer.');
  }
  const task = snapshot.tasks.find((item) => item.id === run.taskId);
  if (!task || task.status !== 'in_review') throw new Error('The task is no longer waiting for review.');
  const status: 'approved' | 'changes_requested' =
    input.decision === 'approve' ? 'approved' : 'changes_requested';
  const updatedRun = { ...run, status, revision: run.revision + 1 };
  const updatedTask = { ...task, status, revision: task.revision + 1, updatedAt: metadata.timestamp };
  return {
    ...snapshot,
    tasks: snapshot.tasks.map((item) => (item.id === task.id ? updatedTask : item)),
    runs: snapshot.runs.map((item) => (item.id === run.id ? updatedRun : item)),
    audit: appendProductionAudit(
      snapshot,
      metadata,
      'AGENT_RUN_REVIEWED',
      input.decision === 'approve'
        ? `Human approved run ${run.traceId}.`
        : `Human requested changes for run ${run.traceId}: ${feedback}`,
      { projectId: run.projectId, taskId: run.taskId, agentId: run.agentId, agentRunId: run.id, entityRevision: updatedRun.revision }
    ),
  };
}
