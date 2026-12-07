import {
  AuditAction,
  AuditEntry,
  PlatformSurface,
  TelemetryRecord,
  WorkspaceSnapshot,
  applyReviewEvent,
} from './omniStateMachine';
import { parseTelemetryRecords } from './telemetryImport';
import {
  AgentProfile,
  AgentRun,
  AgentRunStatus,
  ArtifactKind,
  CreativeProject,
  ExecutionRecord,
  ExecutionRecordType,
  ProjectContextItem,
  ProjectContextKind,
  ProductionTask,
  ProductionTaskStatus,
  ProposedChange,
  RunArtifact,
  validateFigmaReference,
} from './productionWorkspace';

export const WORKSPACE_STORAGE_KEY = 'omni-supervisor.workspace.v2';
const LEGACY_WORKSPACE_STORAGE_KEY = 'omni-supervisor.workspace.v1';

export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

const ACTIONS: AuditAction[] = [
  'APPROVED',
  'OVERRIDE_APPLIED',
  'HANDOFF_SENT',
  'HANDOFF_RECEIVED',
  'SESSION_RESUMED',
  'PROJECT_CREATED',
  'PROJECT_CONTEXT_ADDED',
  'FIGMA_REFERENCE_UPDATED',
  'TASK_CREATED',
  'TASK_ASSIGNED',
  'AGENT_PROFILE_REGISTERED',
  'AGENT_RUN_STARTED',
  'AGENT_RUN_PROGRESS',
  'AGENT_RUN_COMPLETED',
  'AGENT_RUN_FAILED',
  'AGENT_RUN_REVIEWED',
];
const SURFACES: PlatformSurface[] = ['desktop', 'tablet', 'mobile'];

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isSurface(value: unknown): value is PlatformSurface {
  return typeof value === 'string' && SURFACES.includes(value as PlatformSurface);
}

function requiredText(value: unknown, label: string): string {
  if (typeof value !== 'string' || !value.trim()) {
    throw new Error(`${label} must be a non-empty string.`);
  }
  return value;
}

function revisionValue(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
    throw new Error(`${label} must be a non-negative integer.`);
  }
  return value;
}

function validDate(value: unknown, label: string): string {
  const date = requiredText(value, label);
  if (!Number.isFinite(Date.parse(date))) throw new Error(`${label} must be a valid date.`);
  return date;
}

function uniqueIds<T extends { id: string }>(items: T[], label: string): T[] {
  const ids = new Set<string>();
  for (const item of items) {
    if (ids.has(item.id)) throw new Error(`${label} contains duplicate identifier "${item.id}".`);
    ids.add(item.id);
  }
  return items;
}

const CONTEXT_KINDS: ProjectContextKind[] = [
  'brand_guidelines',
  'product_specification',
  'creative_reference',
  'design_requirement',
  'deliverable_constraint',
  'other',
];
const TASK_STATUSES: ProductionTaskStatus[] = [
  'draft',
  'ready',
  'assigned',
  'running',
  'in_review',
  'approved',
  'changes_requested',
  'blocked',
];
const RUN_STATUSES: AgentRunStatus[] = [
  'running',
  'awaiting_review',
  'approved',
  'changes_requested',
  'failed',
];
const EXECUTION_RECORD_TYPES: ExecutionRecordType[] = [
  'started',
  'log',
  'tool_call',
  'artifact_created',
  'change_proposed',
  'completed',
  'failed',
];
const ARTIFACT_KINDS: ArtifactKind[] = ['image', 'document', 'design', 'code', 'other'];

function parseProjects(value: unknown): CreativeProject[] {
  if (!Array.isArray(value)) throw new Error('Workspace projects must be an array.');
  const projects = value.map((item, index) => {
    if (!isObject(item)) throw new Error(`Project ${index + 1} must be an object.`);
    const rawContext = item.context;
    if (!Array.isArray(rawContext)) throw new Error(`Project ${index + 1} context must be an array.`);
    const context: ProjectContextItem[] = rawContext.map((raw, contextIndex) => {
      if (!isObject(raw) || typeof raw.kind !== 'string' || !CONTEXT_KINDS.includes(raw.kind as ProjectContextKind)) {
        throw new Error(`Project ${index + 1} context item ${contextIndex + 1} has an unsupported type.`);
      }
      if (raw.sourceName !== null && typeof raw.sourceName !== 'string') {
        throw new Error(`Project ${index + 1} context item ${contextIndex + 1} has an invalid source name.`);
      }
      return {
        id: requiredText(raw.id, 'Context identifier'),
        kind: raw.kind as ProjectContextKind,
        title: requiredText(raw.title, 'Context title'),
        content: requiredText(raw.content, 'Context content'),
        sourceName: raw.sourceName,
        addedAt: validDate(raw.addedAt, 'Context creation time'),
      };
    });
    uniqueIds(context, `Project ${index + 1} context`);
    let figmaUrl: string | null = null;
    if (item.figmaUrl !== null) {
      if (typeof item.figmaUrl !== 'string') throw new Error(`Project ${index + 1} Figma reference is invalid.`);
      figmaUrl = validateFigmaReference(item.figmaUrl);
    }
    return {
      id: requiredText(item.id, 'Project identifier'),
      name: requiredText(item.name, 'Project name'),
      description: requiredText(item.description, 'Project description'),
      figmaUrl,
      context,
      revision: revisionValue(item.revision, 'Project revision'),
      createdAt: validDate(item.createdAt, 'Project creation time'),
      updatedAt: validDate(item.updatedAt, 'Project update time'),
    };
  });
  return uniqueIds(projects, 'Workspace projects');
}

function parseAgents(value: unknown): AgentProfile[] {
  if (!Array.isArray(value)) throw new Error('Workspace agent profiles must be an array.');
  const agents = value.map((item, index) => {
    if (!isObject(item)) throw new Error(`Agent profile ${index + 1} must be an object.`);
    return {
      id: requiredText(item.id, 'Agent profile identifier'),
      name: requiredText(item.name, 'Agent profile name'),
      specialty: requiredText(item.specialty, 'Agent specialty'),
      instructions: requiredText(item.instructions, 'Agent instructions'),
      createdAt: validDate(item.createdAt, 'Agent profile creation time'),
    };
  });
  return uniqueIds(agents, 'Workspace agent profiles');
}

function parseTasks(value: unknown, projects: CreativeProject[], agents: AgentProfile[]): ProductionTask[] {
  if (!Array.isArray(value)) throw new Error('Workspace tasks must be an array.');
  const projectIds = new Set(projects.map((project) => project.id));
  const agentIds = new Set(agents.map((agent) => agent.id));
  const tasks = value.map((item, index) => {
    if (!isObject(item) || typeof item.status !== 'string' || !TASK_STATUSES.includes(item.status as ProductionTaskStatus)) {
      throw new Error(`Production task ${index + 1} has an invalid status.`);
    }
    if (typeof item.assignedAgentId !== 'string' && item.assignedAgentId !== null) {
      throw new Error(`Production task ${index + 1} has an invalid agent assignment.`);
    }
    if (typeof item.projectId !== 'string' || !projectIds.has(item.projectId)) {
      throw new Error(`Production task ${index + 1} references a missing project.`);
    }
    if (item.assignedAgentId !== null && !agentIds.has(item.assignedAgentId)) {
      throw new Error(`Production task ${index + 1} references a missing agent profile.`);
    }
    return {
      id: requiredText(item.id, 'Task identifier'),
      projectId: item.projectId,
      title: requiredText(item.title, 'Task title'),
      brief: requiredText(item.brief, 'Task brief'),
      deliverableConstraints: requiredText(item.deliverableConstraints, 'Task deliverable constraints'),
      assignedAgentId: item.assignedAgentId,
      status: item.status as ProductionTaskStatus,
      revision: revisionValue(item.revision, 'Task revision'),
      createdAt: validDate(item.createdAt, 'Task creation time'),
      updatedAt: validDate(item.updatedAt, 'Task update time'),
    };
  });
  return uniqueIds(tasks, 'Workspace tasks');
}

function parseRunInputSnapshot(
  value: unknown,
  runProjectId: string,
  runTaskId: string,
  runAgentId: string,
  startedAt: string
): AgentRun['inputSnapshot'] {
  if (!isObject(value) || !isObject(value.project) || !isObject(value.task) || !isObject(value.agent)) {
    throw new Error('Agent run is missing its captured project, task, and agent context.');
  }
  const projectId = requiredText(value.project.id, 'Run context project identifier');
  const taskId = requiredText(value.task.id, 'Run context task identifier');
  const agentId = requiredText(value.agent.id, 'Run context agent identifier');
  if (projectId !== runProjectId || taskId !== runTaskId || agentId !== runAgentId) {
    throw new Error('Agent run context does not match its project, task, or agent references.');
  }
  const project = parseProjects([{
    ...value.project,
    context: value.project.context,
    createdAt: startedAt,
    updatedAt: startedAt,
  }])[0];
  if (typeof value.task.deliverableConstraints !== 'string') {
    throw new Error('Agent run context is missing deliverable constraints.');
  }
  return {
    project: {
      id: project.id,
      name: project.name,
      description: project.description,
      figmaUrl: project.figmaUrl,
      revision: project.revision,
      context: project.context,
    },
    task: {
      id: taskId,
      title: requiredText(value.task.title, 'Run context task title'),
      brief: requiredText(value.task.brief, 'Run context task brief'),
      deliverableConstraints: requiredText(value.task.deliverableConstraints, 'Run context deliverable constraints'),
      revision: revisionValue(value.task.revision, 'Run context task revision'),
    },
    agent: {
      id: agentId,
      name: requiredText(value.agent.name, 'Run context agent name'),
      specialty: requiredText(value.agent.specialty, 'Run context agent specialty'),
      instructions: requiredText(value.agent.instructions, 'Run context agent instructions'),
    },
  };
}

function parseRuns(
  value: unknown,
  projects: CreativeProject[],
  tasks: ProductionTask[],
  agents: AgentProfile[]
): AgentRun[] {
  if (!Array.isArray(value)) throw new Error('Workspace agent runs must be an array.');
  const projectIds = new Set(projects.map((project) => project.id));
  const tasksById = new Map(tasks.map((task) => [task.id, task]));
  const agentIds = new Set(agents.map((agent) => agent.id));
  const runs = value.map((item, index) => {
    if (!isObject(item) || typeof item.status !== 'string' || !RUN_STATUSES.includes(item.status as AgentRunStatus)) {
      throw new Error(`Agent run ${index + 1} has an invalid status.`);
    }
    const projectId = requiredText(item.projectId, 'Run project identifier');
    const taskId = requiredText(item.taskId, 'Run task identifier');
    const agentId = requiredText(item.agentId, 'Run agent identifier');
    const task = tasksById.get(taskId);
    if (!projectIds.has(projectId) || !task || task.projectId !== projectId || !agentIds.has(agentId)) {
      throw new Error(`Agent run ${index + 1} references a missing project, task, or agent.`);
    }
    if (!Array.isArray(item.executionRecords) || !Array.isArray(item.artifacts) || !Array.isArray(item.proposedChanges)) {
      throw new Error(`Agent run ${index + 1} is missing its execution or result collections.`);
    }
    const startedAt = validDate(item.startedAt, 'Agent run start time');
    const inputSnapshot = parseRunInputSnapshot(
      item.inputSnapshot,
      projectId,
      taskId,
      agentId,
      startedAt
    );
    const executionRecords: ExecutionRecord[] = item.executionRecords.map((raw, eventIndex) => {
      if (!isObject(raw) || typeof raw.type !== 'string' || !EXECUTION_RECORD_TYPES.includes(raw.type as ExecutionRecordType)) {
        throw new Error(`Agent run ${index + 1} has an invalid execution record.`);
      }
      if (raw.sequence !== eventIndex + 1) throw new Error(`Agent run ${index + 1} execution history is out of order.`);
      return {
        id: requiredText(raw.id, 'Provider event identifier'),
        sequence: raw.sequence,
        type: raw.type as ExecutionRecordType,
        timestamp: validDate(raw.timestamp, 'Provider event time'),
        message: requiredText(raw.message, 'Provider event message'),
      };
    });
    const artifacts: RunArtifact[] = item.artifacts.map((raw) => {
      if (!isObject(raw) || typeof raw.kind !== 'string' || !ARTIFACT_KINDS.includes(raw.kind as ArtifactKind)) {
        throw new Error(`Agent run ${index + 1} has an invalid artifact.`);
      }
      if (raw.checksum !== null && typeof raw.checksum !== 'string') {
        throw new Error(`Agent run ${index + 1} has an invalid artifact checksum.`);
      }
      return {
        id: requiredText(raw.id, 'Artifact identifier'),
        providerArtifactId: requiredText(raw.providerArtifactId, 'Provider artifact identifier'),
        name: requiredText(raw.name, 'Artifact name'),
        kind: raw.kind as ArtifactKind,
        uri: requiredText(raw.uri, 'Artifact location'),
        mediaType: requiredText(raw.mediaType, 'Artifact media type'),
        checksum: raw.checksum,
        createdAt: validDate(raw.createdAt, 'Artifact creation time'),
      };
    });
    uniqueIds(artifacts, `Agent run ${index + 1} artifacts`);
    const artifactIds = new Set(artifacts.map((artifact) => artifact.id));
    const proposedChanges: ProposedChange[] = item.proposedChanges.map((raw) => {
      if (
        !isObject(raw) ||
        !Array.isArray(raw.artifactIds) ||
        typeof raw.risk !== 'string' ||
        !['low', 'medium', 'high'].includes(raw.risk)
      ) {
        throw new Error(`Agent run ${index + 1} has an invalid proposed change.`);
      }
      const refs = raw.artifactIds.map((id) => requiredText(id, 'Change artifact reference'));
      if (!refs.length || refs.some((id) => !artifactIds.has(id))) {
        throw new Error(`Agent run ${index + 1} proposed change references a missing artifact.`);
      }
      return {
        id: requiredText(raw.id, 'Proposed change identifier'),
        summary: requiredText(raw.summary, 'Proposed change summary'),
        rationale: requiredText(raw.rationale, 'Proposed change rationale'),
        artifactIds: refs,
        risk: raw.risk as ProposedChange['risk'],
      };
    });
    uniqueIds(proposedChanges, `Agent run ${index + 1} proposed changes`);
    const status = item.status as AgentRunStatus;
    if (status === 'running' && item.finishedAt !== null) {
      throw new Error(`Agent run ${index + 1} has a finish time while still running.`);
    }
    if (status !== 'running' && item.finishedAt === null) {
      throw new Error(`Agent run ${index + 1} is missing its finish time.`);
    }
    if (['awaiting_review', 'approved', 'changes_requested'].includes(status) && (!artifacts.length || !proposedChanges.length)) {
      throw new Error(`Completed agent run ${index + 1} must include artifacts and proposed changes.`);
    }
    if (
      executionRecords[0]?.type !== 'started' ||
      executionRecords[0]?.timestamp !== startedAt ||
      (status === 'running' && task.status !== 'running') ||
      (status === 'awaiting_review' && task.status !== 'in_review') ||
      (status === 'approved' && task.status !== 'approved') ||
      (status === 'changes_requested' && task.status !== 'changes_requested') ||
      (status === 'failed' && task.status !== 'blocked')
    ) {
      throw new Error(`Agent run ${index + 1} does not match its task or execution history.`);
    }
    return {
      id: requiredText(item.id, 'Agent run identifier'),
      traceId: requiredText(item.traceId, 'Agent run trace identifier'),
      projectId,
      taskId,
      agentId,
      providerId: requiredText(item.providerId, 'Agent provider identifier'),
      providerExecutionId: requiredText(item.providerExecutionId, 'Provider execution identifier'),
      status,
      inputSnapshot,
      executionRecords,
      artifacts,
      proposedChanges,
      revision: revisionValue(item.revision, 'Agent run revision'),
      startedAt,
      finishedAt: item.finishedAt === null ? null : validDate(item.finishedAt, 'Agent run finish time'),
    };
  });
  return uniqueIds(runs, 'Workspace agent runs');
}

function parseAudit(
  value: unknown,
  records: TelemetryRecord[],
  projects: CreativeProject[],
  tasks: ProductionTask[],
  agents: AgentProfile[],
  runs: AgentRun[]
): AuditEntry[] {
  if (!Array.isArray(value)) {
    throw new Error('Saved workspace audit history must be an array.');
  }

  const recordIds = new Set(records.map((record) => record.id));
  const recordsById = new Map(records.map((record) => [record.id, record]));
  const projectIds = new Set(projects.map((project) => project.id));
  const taskIds = new Set(tasks.map((task) => task.id));
  const agentIds = new Set(agents.map((agent) => agent.id));
  const agentRunIds = new Set(runs.map((run) => run.id));
  const eventIds = new Set<string>();
  const revisions = new Map(records.map((record) => [record.id, 0]));
  return value.map((item, index) => {
    const row = index + 1;
    if (!isObject(item)) {
      throw new Error(`Audit event ${row} must be an object.`);
    }
    const {
      id,
      sequence,
      previousEventId,
      recordId,
      runId,
      recordRevision,
      actorSessionId,
      action,
      detail,
      timestamp,
      targetSurface,
      projectId,
      taskId,
      agentId,
      agentRunId,
      entityRevision,
    } = item;
    const previousEntry = index === 0 ? null : value[index - 1];
    const expectedPreviousId = isObject(previousEntry) ? previousEntry.id : undefined;
    if (typeof id !== 'string' || !id.trim() || eventIds.has(id)) {
      throw new Error(`Audit event ${row} has a missing or duplicate id.`);
    }
    eventIds.add(id);
    if (
      sequence !== row ||
      (previousEventId !== null && typeof previousEventId !== 'string') ||
      previousEventId !== (index === 0 ? null : expectedPreviousId)
    ) {
      throw new Error(`Audit event ${row} breaks the ordered event history.`);
    }
    if (
      typeof actorSessionId !== 'string' ||
      !actorSessionId.trim() ||
      typeof detail !== 'string' ||
      !detail.trim() ||
      typeof timestamp !== 'string' ||
      !Number.isFinite(Date.parse(timestamp)) ||
      typeof action !== 'string' ||
      !ACTIONS.includes(action as AuditAction)
    ) {
      throw new Error(`Audit event ${row} contains invalid fields.`);
    }
    if (recordId === null) {
      if (runId !== null || recordRevision !== null) {
        throw new Error(`Audit event ${row} has an invalid workspace-level event shape.`);
      }
      if (
        action === 'SESSION_RESUMED'
          ? projectId !== undefined || taskId !== undefined || agentId !== undefined || agentRunId !== undefined
          : projectId === undefined && taskId === undefined && agentId === undefined && agentRunId === undefined
      ) {
        throw new Error(`Audit event ${row} is missing its production entity reference.`);
      }
    } else {
      if (
        typeof recordId !== 'string' ||
        !recordIds.has(recordId) ||
        typeof runId !== 'string' ||
        runId !== recordsById.get(recordId)?.runId ||
        !Number.isInteger(recordRevision) ||
        projectId !== undefined ||
        taskId !== undefined ||
        agentId !== undefined ||
        agentRunId !== undefined
      ) {
        throw new Error(`Audit event ${row} references an invalid run.`);
      }
      const expectedRevision = (revisions.get(recordId) ?? 0) + 1;
      if (recordRevision !== expectedRevision) {
        throw new Error(`Audit event ${row} is missing a run revision.`);
      }
      revisions.set(recordId, expectedRevision);
    }
    if (
      (projectId !== undefined && (typeof projectId !== 'string' || !projectIds.has(projectId))) ||
      (taskId !== undefined && (typeof taskId !== 'string' || !taskIds.has(taskId))) ||
      (agentId !== undefined && (typeof agentId !== 'string' || !agentIds.has(agentId))) ||
      (agentRunId !== undefined && (typeof agentRunId !== 'string' || !agentRunIds.has(agentRunId))) ||
      (entityRevision !== undefined &&
        (typeof entityRevision !== 'number' || !Number.isInteger(entityRevision) || entityRevision < 0))
    ) {
      throw new Error(`Audit event ${row} references an invalid production entity.`);
    }
    if (
      (action === 'HANDOFF_SENT' || action === 'HANDOFF_RECEIVED') !==
      (targetSurface !== undefined)
    ) {
      throw new Error(`Audit event ${row} has an invalid handoff target.`);
    }
    if (targetSurface !== undefined && !isSurface(targetSurface)) {
      throw new Error(`Audit event ${row} has an unsupported handoff target.`);
    }
    return {
      id,
      sequence,
      previousEventId,
      recordId,
      runId,
      recordRevision,
      actorSessionId,
      action: action as AuditAction,
      detail,
      timestamp,
      ...(targetSurface ? { targetSurface } : {}),
      ...(projectId ? { projectId } : {}),
      ...(taskId ? { taskId } : {}),
      ...(agentId ? { agentId } : {}),
      ...(agentRunId ? { agentRunId } : {}),
      ...(entityRevision !== undefined ? { entityRevision } : {}),
    };
  });
}

function parseSnapshot(value: unknown): WorkspaceSnapshot {
  if (
    !isObject(value) ||
    (value.schemaVersion !== 1 && value.schemaVersion !== 2) ||
    !isSurface(value.activeSurface)
  ) {
    throw new Error('The workspace file has an unsupported or invalid format.');
  }
  const isLegacy = value.schemaVersion === 1;
  const records =
    Array.isArray(value.records) && value.records.length === 0
      ? []
      : parseTelemetryRecords(JSON.stringify(value.records));
  const projects = isLegacy ? [] : parseProjects(value.projects);
  const agents = isLegacy ? [] : parseAgents(value.agents);
  const tasks = isLegacy ? [] : parseTasks(value.tasks, projects, agents);
  const runs = isLegacy ? [] : parseRuns(value.runs, projects, tasks, agents);
  const audit = parseAudit(value.audit, records, projects, tasks, agents, runs);
  for (const record of records) {
    if (record.revision !== (audit.filter((entry) => entry.recordId === record.id).length)) {
      throw new Error(`Run "${record.id}" does not match its saved audit revisions.`);
    }
  }
  return { schemaVersion: 2, activeSurface: value.activeSurface, records, projects, tasks, agents, runs, audit };
}

export function createWorkspaceSnapshot(
  records: TelemetryRecord[],
  activeSurface: PlatformSurface = 'desktop',
  collections: {
    projects?: CreativeProject[];
    tasks?: ProductionTask[];
    agents?: AgentProfile[];
    runs?: AgentRun[];
  } = {}
): WorkspaceSnapshot {
  return parseSnapshot({
    schemaVersion: 2,
    activeSurface,
    records: records.map((record) => ({ ...record, revision: record.revision ?? 0 })),
    projects: collections.projects ?? [],
    tasks: collections.tasks ?? [],
    agents: collections.agents ?? [],
    runs: collections.runs ?? [],
    audit: [],
  });
}

export function parseWorkspaceSnapshot(json: string): WorkspaceSnapshot {
  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch {
    throw new Error('The selected handoff file is not valid JSON.');
  }
  return parseSnapshot(value);
}

export function loadWorkspace(storage: KeyValueStorage): WorkspaceSnapshot | null {
  const serialized = storage.getItem(WORKSPACE_STORAGE_KEY);
  if (serialized !== null) return parseWorkspaceSnapshot(serialized);
  const legacy = storage.getItem(LEGACY_WORKSPACE_STORAGE_KEY);
  if (legacy === null) return null;
  const migrated = parseWorkspaceSnapshot(legacy);
  saveWorkspace(storage, migrated);
  return migrated;
}

export function saveWorkspace(storage: KeyValueStorage, snapshot: WorkspaceSnapshot): void {
  const validated = parseSnapshot(snapshot);
  storage.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify(validated));
}

function isPrefix(prefix: AuditEntry[], full: AuditEntry[]): boolean {
  return (
    prefix.length <= full.length &&
    prefix.every((entry, index) => JSON.stringify(entry) === JSON.stringify(full[index]))
  );
}

export function receiveHandoff(
  current: WorkspaceSnapshot,
  incoming: WorkspaceSnapshot,
  targetSurface: PlatformSurface,
  sessionId: string,
  eventId: string,
  timestamp: string
): WorkspaceSnapshot {
  if (
    current.records.length !== incoming.records.length ||
    current.records.some((record) => {
      const transferred = incoming.records.find((item) => item.id === record.id);
      return (
        !transferred ||
        record.runId !== transferred.runId ||
        record.agentName !== transferred.agentName ||
        record.taskTitle !== transferred.taskTitle ||
        record.proposedCommand !== transferred.proposedCommand ||
        record.blastRadius !== transferred.blastRadius ||
        record.uncertaintyReason !== transferred.uncertaintyReason ||
        record.confidenceScore !== transferred.confidenceScore ||
        record.latencyMs !== transferred.latencyMs ||
        record.state !== transferred.state
      );
    })
  ) {
    throw new Error('This handoff belongs to a different review queue.');
  }
  if (!isPrefix(current.audit, incoming.audit)) {
    throw new Error('This handoff is stale or conflicts with decisions on this device.');
  }
  if (current.audit.length === incoming.audit.length) {
    throw new Error('This handoff contains no new review state.');
  }
  if (incoming.activeSurface !== targetSurface) {
    throw new Error(`This handoff is addressed to ${incoming.activeSurface}, not ${targetSurface}.`);
  }

  const sentEvents = incoming.audit.filter(
    (entry) =>
      entry.action === 'HANDOFF_SENT' &&
      entry.targetSurface === targetSurface &&
      !incoming.audit.some(
        (later) =>
          later.sequence > entry.sequence &&
          later.recordId === entry.recordId &&
          later.action !== 'SESSION_RESUMED'
      )
  );
  if (sentEvents.length !== 1) {
    throw new Error('The handoff does not contain one unaccepted transfer for this surface.');
  }
  const sent = sentEvents[0];
  const record = incoming.records.find((item) => item.id === sent.recordId);
  if (!record || record.revision !== sent.recordRevision) {
    throw new Error('The run changed after this handoff was prepared.');
  }

  const merged: WorkspaceSnapshot = { ...incoming, activeSurface: targetSurface };
  return applyReviewEvent(merged, {
    type: 'HANDOFF_RECEIVED',
    recordId: record.id,
    expectedRevision: record.revision,
    targetSurface,
    sessionId,
    eventId,
    timestamp,
  });
}
