# Omni Interface Suite

Omni is an **Agentic Creative Production Workspace** built on the existing React/TypeScript application. It brings creative project context, bounded production tasks, specialist agent profiles, execution records, human review, and the existing confidence-aware interface into one local workspace.

## Run it

```sh
npm install
npm run dev
```

Run the unit tests with `npm test` and create a production build with `npm run build`.

## Available now

- **Projects & context:** create projects and save brand guidelines, product specifications, creative references, design requirements, and deliverable constraints as titled text entries.
- **Production tasks:** write a brief and delivery constraints, then assign or reassign a task to a registered specialist profile. Task changes use revisions and are written to the workspace audit.
- **Agent profiles:** register a role, specialty, and bounded instructions. Profiles are local definitions, not connected AI agents.
- **Agent run foundation:** the state layer records provider IDs, trace IDs, captured project/task/agent inputs, ordered execution events, identifiable artifacts, and artifact-linked proposed changes. Completion is rejected without real provider references, execution records, artifacts, and proposed changes. Human approval or change requests are revision-checked and audited.
- **MCP tool runner:** connect to a registered HTTP-based MCP server using Streamable HTTP or legacy SSE, inspect advertised tools and input schemas, select a project, and enter JSON arguments. Every call requires a review screen and an explicit acknowledgement before execution. Omni persists a running record before sending the request, then records the actual response or error, duration, server, project, tool, and arguments. Calls are not automatically retried.
- **Human review:** the Agent review view preserves the earlier confidence display, adaptive density, guarded approval, override, and handoff workflow. The sample engineering proposals are fixtures, not connected agent executions; their decisions do not run commands.
- **Persistence:** workspace schema v2 is stored in this browser profile. Existing review-only schema v1 data is migrated when loaded. Workspace actions, review decisions, and resumed sessions share an ordered audit history.
- **MCP registry persistence:** registered server URLs and enabled state are stored separately in this browser profile. Live status and tool lists are session-only and reset to Not connected after a reload.

## Integrations and limitations

- **MCP limits:** connections are browser-initiated and require a reachable endpoint with compatible CORS headers. Authentication configuration and stdio transport are not supported. Omni checks JSON syntax and declared top-level required fields; the server remains responsible for complete schema validation. Tools marked as requiring task-based execution are not available in the runner. Server-provided read-only/destructive hints are informational, not guarantees. A timeout or lost connection cannot establish whether a remote action was rolled back.
- **Agent execution:** no provider adapter is configured. The UI does not start runs or fabricate progress, outputs, artifacts, or execution records. The run view clearly reports this and remains empty until provider-backed results are recorded.
- **Figma:** a project can save a validated Figma design/file/board/prototype URL. Omni does not authenticate to Figma, fetch file contents, or modify designs yet. A reference URL is not represented as imported design context.
- **Creative QA:** deterministic brand, typography, color, dimension, spelling, product-information, asset, and delivery checks are not implemented yet.
- **Design changes:** run approval records the human decision; there is no Figma write operation or external change to roll back.

## Next implementation stages

1. Connect a real agent provider to the execution adapter and stream its actual execution records, artifacts, and proposed changes into the reviewed run model.
2. Add read-only Figma context retrieval with explicit project scoping and provenance; add controlled design operations only behind human approval.
3. Implement deterministic creative QA against the saved project context and task constraints, with reportable findings and tests.

## Data and limits

Project context, tasks, profiles, runs, proposals, and audit history are stored in browser local storage. MCP server definitions and MCP invocation history (including arguments and responses) use separate local-storage records. This data is not shared across browsers or devices, is not encrypted by Omni, can be cleared or run out of space, and is not a tamper-proof compliance store. Treat saved MCP arguments and responses as potentially sensitive. Figma URLs are references only. Omni has no backend, accounts, provider credentials, remote synchronization, or agent execution service; MCP connections and explicitly confirmed tool calls are browser-initiated.

Tests cover state transitions, revision conflicts, input/context validation, run-result requirements, persistence migration, MCP registry validation/persistence, invocation recording and interrupted-call recovery, transient-error retries, non-retryable failures, and retry cancellation. They do not prove a live agent or Figma integration.
