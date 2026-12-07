import { describe, expect, it } from 'vitest';
import {
  createWorkspaceSnapshot,
  KeyValueStorage,
  loadWorkspace,
  saveWorkspace,
} from './workspaceStore';
import {
  addProjectContext,
  AgentRun,
  assignTask,
  appendAgentExecutionRecord,
  completeAgentRun,
  createProductionTask,
  createProject,
  ExecutionRecord,
  failAgentRun,
  registerAgentProfile,
  recordAgentRunStarted,
  reviewAgentRun,
  setProjectFigmaReference,
} from './productionWorkspace';
import { WorkspaceSnapshot } from './omniStateMachine';

class MemoryStorage implements KeyValueStorage {
  private readonly values = new Map<string, string>();

  getItem(key: string): string | null {
    return this.values.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    this.values.set(key, value);
  }
}

let eventNumber = 0;
const metadata = () => ({
  sessionId: 'operator-test',
  eventId: `event-${++eventNumber}`,
  timestamp: `2026-12-06T12:00:${String(eventNumber).padStart(2, '0')}.000Z`,
});

function createAssignedTask(): WorkspaceSnapshot {
  let state = createWorkspaceSnapshot([], 'desktop');
  state = createProject(
    state,
    { id: 'project-launch', name: 'Spring launch', description: 'Launch creative for the new product.' },
    metadata()
  );
  state = registerAgentProfile(
    state,
    {
      id: 'agent-art-direction',
      name: 'Art direction',
      specialty: 'Campaign visual direction',
      instructions: 'Create a reviewable visual concept using only supplied project context.',
    },
    metadata()
  );
  state = createProductionTask(
    state,
    {
      id: 'task-key-visual',
      projectId: 'project-launch',
      title: 'Prepare launch key visual',
      brief: 'Develop a hero visual for the spring product launch.',
      deliverableConstraints: 'One 1600x900 PNG and a concise change summary.',
    },
    metadata()
  );
  state = assignTask(
    state,
    { taskId: 'task-key-visual', expectedRevision: 0, agentId: 'agent-art-direction' },
    metadata()
  );
  return state;
}

describe('creative project and task foundations', () => {
  it('stores project context and a validated Figma reference with revision checks', () => {
    let workspace = createWorkspaceSnapshot([], 'desktop');
    workspace = createProject(
      workspace,
      { id: 'project-1', name: 'Brand refresh', description: 'Update the launch campaign.' },
      metadata()
    );
    workspace = addProjectContext(
      workspace,
      {
        projectId: 'project-1',
        expectedRevision: 0,
        item: {
          id: 'context-1',
          kind: 'brand_guidelines',
          title: 'Voice and tone',
          content: 'Use plain language. Avoid unsupported product claims.',
          sourceName: 'Brand guide, section 2',
        },
      },
      metadata()
    );
    expect(workspace.projects[0].context[0].content).toContain('unsupported product claims');
    expect(workspace.projects[0].revision).toBe(1);

    expect(() =>
      addProjectContext(
        workspace,
        {
          projectId: 'project-1',
          expectedRevision: 0,
          item: {
            id: 'context-stale',
            kind: 'design_requirement',
            title: 'Stale content',
            content: 'This update is based on an old project revision.',
            sourceName: null,
          },
        },
        metadata()
      )
    ).toThrow('changed in another session');

    expect(() =>
      setProjectFigmaReference(
        workspace,
        { projectId: 'project-1', expectedRevision: 1, url: 'https://example.com/design/123' },
        metadata()
      )
    ).toThrow('Figma design, file, board, or prototype URL');

    workspace = setProjectFigmaReference(
      workspace,
      {
        projectId: 'project-1',
        expectedRevision: 1,
        url: 'https://www.figma.com/design/AbC123/Brand-refresh',
      },
      metadata()
    );
    expect(workspace.projects[0].figmaUrl).toContain('figma.com/design/AbC123');
    expect(workspace.audit.map((entry) => entry.action)).toEqual([
      'PROJECT_CREATED',
      'PROJECT_CONTEXT_ADDED',
      'FIGMA_REFERENCE_UPDATED',
    ]);
  });

  it('assigns a registered specialist and rejects stale task updates', () => {
    const workspace = createAssignedTask();
    expect(workspace.tasks[0]).toMatchObject({
      assignedAgentId: 'agent-art-direction',
      status: 'assigned',
      revision: 1,
    });
    expect(() =>
      assignTask(
        workspace,
        { taskId: 'task-key-visual', expectedRevision: 0, agentId: null },
        metadata()
      )
    ).toThrow('changed in another session');
  });
});

describe('provider-backed agent run records', () => {
  it('requires traceable provider IDs, execution events, artifacts, and proposed changes before review', () => {
    let workspace = createAssignedTask();
    workspace = recordAgentRunStarted(
      workspace,
      {
        id: 'run-01',
        traceId: 'trace-9db1',
        providerId: 'connected-provider',
        providerExecutionId: 'execution-77',
        taskId: 'task-key-visual',
        expectedTaskRevision: 1,
        firstRecord: {
          id: 'provider-event-1',
          sequence: 1,
          type: 'started',
          timestamp: '2026-12-06T12:01:00.000Z',
          message: 'Provider accepted the creative task.',
        },
      },
      metadata()
    );

    expect(() =>
      completeAgentRun(
        workspace,
        {
          runId: 'run-01',
          expectedRevision: 0,
          artifacts: [],
          proposedChanges: [],
          completionRecord: {
            id: 'provider-event-2',
            sequence: 2,
            type: 'completed',
            timestamp: '2026-12-06T12:02:00.000Z',
            message: 'Provider completed without attached output.',
          },
        },
        metadata()
      )
    ).toThrow('at least one artifact and one proposed change');

    workspace = completeAgentRun(
      workspace,
      {
        runId: 'run-01',
        expectedRevision: 0,
        artifacts: [
          {
            id: 'artifact-hero',
            providerArtifactId: 'provider-file-82',
            name: 'Launch hero',
            kind: 'image',
            uri: 'https://assets.example.test/launch/hero.png',
            mediaType: 'image/png',
            checksum: 'sha256:example',
            createdAt: '2026-12-06T12:01:45.000Z',
          },
        ],
        proposedChanges: [
          {
            id: 'change-hero',
            summary: 'Use the product on a pale background.',
            rationale: 'Improves contrast with the supplied brand palette.',
            artifactIds: ['artifact-hero'],
            risk: 'low',
          },
        ],
        completionRecord: {
          id: 'provider-event-2',
          sequence: 2,
          type: 'completed',
          timestamp: '2026-12-06T12:02:00.000Z',
          message: 'Uploaded the hero visual and submitted one change for review.',
        },
      },
      metadata()
    );
    const run: AgentRun = workspace.runs[0];
    expect(run).toMatchObject({
      status: 'awaiting_review',
      traceId: 'trace-9db1',
      providerExecutionId: 'execution-77',
      artifacts: [{ providerArtifactId: 'provider-file-82' }],
      proposedChanges: [{ artifactIds: ['artifact-hero'] }],
    });
    expect(workspace.tasks[0].status).toBe('in_review');

    workspace = reviewAgentRun(
      workspace,
      { runId: run.id, expectedRevision: 1, decision: 'approve', feedback: '' },
      metadata()
    );
    expect(workspace.runs[0].status).toBe('approved');
    expect(workspace.tasks[0].status).toBe('approved');
    expect(workspace.audit[workspace.audit.length - 1].action).toBe('AGENT_RUN_REVIEWED');

    const storage = new MemoryStorage();
    saveWorkspace(storage, workspace);
    expect(loadWorkspace(storage)).toMatchObject({
      projects: [{ id: 'project-launch' }],
      tasks: [{ status: 'approved' }],
      runs: [{
        traceId: 'trace-9db1',
        status: 'approved',
        inputSnapshot: {
          task: { deliverableConstraints: 'One 1600x900 PNG and a concise change summary.' },
        },
        artifacts: [{ providerArtifactId: 'provider-file-82' }],
      }],
    });
  });

  it('records execution progress and a provider failure without fabricating a deliverable', () => {
    let workspace = createAssignedTask();
    workspace = recordAgentRunStarted(
      workspace,
      {
        id: 'run-failure',
        traceId: 'trace-failure',
        providerId: 'connected-provider',
        providerExecutionId: 'execution-failure',
        taskId: 'task-key-visual',
        expectedTaskRevision: 1,
        firstRecord: {
          id: 'provider-event-start',
          sequence: 1,
          type: 'started',
          timestamp: '2026-12-06T12:01:00.000Z',
          message: 'Provider accepted the task.',
        },
      },
      metadata()
    );
    const progress: ExecutionRecord = {
      id: 'provider-event-log',
      sequence: 2,
      type: 'tool_call',
      timestamp: '2026-12-06T12:01:10.000Z',
      message: 'Provider requested project context.',
    };
    workspace = appendAgentExecutionRecord(
      workspace,
      { runId: 'run-failure', expectedRevision: 0, record: progress },
      metadata()
    );
    workspace = failAgentRun(
      workspace,
      {
        runId: 'run-failure',
        expectedRevision: 1,
        reason: 'The provider could not access its design workspace.',
        failureRecord: {
          id: 'provider-event-failed',
          sequence: 3,
          type: 'failed',
          timestamp: '2026-12-06T12:01:20.000Z',
          message: 'Provider execution failed.',
        },
      },
      metadata()
    );
    expect(workspace.runs[0]).toMatchObject({
      status: 'failed',
      artifacts: [],
      executionRecords: [{ type: 'started' }, { type: 'tool_call' }, { type: 'failed' }],
    });
    expect(workspace.tasks[0].status).toBe('blocked');
  });
});
