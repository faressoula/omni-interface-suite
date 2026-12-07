# Omni Interface Suite architecture

## Application boundary

The existing Vite, React, TypeScript, state-machine, and browser-persistence architecture remains the product foundation. The production workspace is the default view; the existing confidence-aware Agent review view remains available. Omni does not host a backend; MCP connections are initiated by the browser only after an operator connects a registered server.

## Workspace schema and persistence

`src/state/workspaceStore.ts` validates and stores versioned snapshots under `omni-supervisor.workspace.v2`. It migrates the former review-only `workspace.v1` snapshot while retaining its records and audit history. A snapshot contains:

- creative projects with revisioned context entries and an optional Figma reference;
- production tasks with a project, brief, delivery constraints, status, revision, and assigned profile;
- registered specialist profiles;
- agent runs with provider/trace identifiers, a frozen input snapshot, ordered execution records, output artifacts, and proposed changes;
- the earlier engineering-review records and a shared ordered audit.

Project context and task/profile configuration are real operator-supplied workspace data. The initial creative workspace has no seeded projects, agent profiles, or agent runs. Existing engineering proposals remain explicitly labeled sample review fixtures.

## State transitions and provenance

`src/state/productionWorkspace.ts` owns revision-checked project, context, Figma-reference, task, profile, run, and human-review transitions. An agent profile is only a local role definition. Run-start recording requires provider, provider-execution, trace, task-assignment, and initial execution-event identifiers. Run completion requires output artifact identifiers/locations, provider artifact identifiers, execution history, and artifact-linked proposed changes. The run freezes project context, task constraints, and profile instructions as the inputs recorded at start. Approval and change requests are human decisions and append audit events.

`AgentExecutionAdapter` defines the future provider boundary and receives the captured input snapshot. No adapter is registered in the current app, so the UI cannot start runs and does not render simulated execution. Failing runs retain their provider trace and final execution event; they do not claim to have generated deliverables.

The existing `src/state/omniStateMachine.ts` continues to guard the confidence-based review workflow, optimistic revisions, approvals, overrides, and portable review handoffs. Both production and review events use the same local ordered audit history.

## MCP server registry and connections

`src/state/mcpServerRegistry.ts` validates and stores server name, HTTP(S) URL, transport, and enabled state under the separate `omni.mcp-servers.v1` local-storage key. The registry is deliberately separate from portable review handoffs. It is not synchronized or migrated between devices.

`src/components/McpServerManager.tsx` uses the official MCP TypeScript SDK for Streamable HTTP and legacy SSE connections. Connecting performs MCP initialization and `tools/list`; each request is limited to 12 seconds and the combined connection/discovery operation to 45 seconds. Network errors, request timeouts, HTTP 408/429, and server 5xx errors get at most three attempts with bounded backoff; authorization and other client errors are not retried. A manual health check sends MCP `ping` with a 12-second request timeout.

Runtime status, connection diagnostics, and returned tool names/descriptions are not persisted and reset to Not connected after reload. Disabling closes the current connection. No MCP tool execution, credential configuration, or stdio transport is implemented. Servers must be reachable from the browser and permit cross-origin requests.

## Figma and creative QA status

The current Figma field validates and saves supported HTTPS design, file, board, or prototype URLs as project references. It does not retrieve Figma metadata, assets, pages, or node data. Recorded run input snapshots retain the reference and explicitly do not claim fetched context.

No automated creative QA is implemented. Brand, typography, color, dimensions, spelling, missing assets, product facts, and delivery requirements remain planned checks. No automated or provider operation modifies Figma or other creative work in this version.

## Operational limits

Persistence is browser-local and not synchronized or encrypted. Revision checks detect stale updates against the latest saved workspace but do not provide distributed transactions or server-side locking. Audit entries are application history, not cryptographic proof. MCP endpoints are contacted directly by the browser and should be trusted; no server authentication configuration is available. Agent execution, Figma retrieval, and creative QA still require explicit integration work.
