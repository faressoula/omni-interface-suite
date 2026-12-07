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
- **Human review:** the Agent review view preserves the earlier confidence display, adaptive density, guarded approval, override, and handoff workflow. The sample engineering proposals are fixtures, not connected agent executions; their decisions do not run commands.
- **Persistence:** workspace schema v2 is stored in this browser profile. Existing review-only schema v1 data is migrated when loaded. Workspace actions, review decisions, and resumed sessions share an ordered audit history.

## Integrations not connected yet

- **Agent execution:** no provider adapter is configured. The UI does not start runs or fabricate progress, outputs, artifacts, or execution records. The run view clearly reports this and remains empty until provider-backed results are recorded.
- **Figma:** a project can save a validated Figma design/file/board/prototype URL. Omni does not authenticate to Figma, fetch file contents, or modify designs yet. A reference URL is not represented as imported design context.
- **Creative QA:** deterministic brand, typography, color, dimension, spelling, product-information, asset, and delivery checks are not implemented yet.
- **Design changes:** run approval records the human decision; there is no Figma write operation or external change to roll back.

## Next implementation stages

1. Connect a real agent provider to the execution adapter and stream its actual execution records, artifacts, and proposed changes into the reviewed run model.
2. Add read-only Figma context retrieval with explicit project scoping and provenance; add controlled design operations only behind human approval.
3. Implement deterministic creative QA against the saved project context and task constraints, with reportable findings and tests.

## Data and limits

Project context, tasks, profiles, runs, proposals, and audit history are stored in browser local storage. This is useful for a local workspace but is not shared across browsers or devices, is not encrypted by Omni, can be cleared or run out of space, and is not a tamper-proof compliance store. Figma URLs are references only. The project has no server, accounts, provider credentials, remote synchronization, or execution service.

Tests cover state transitions, revision conflicts, input/context validation, run-result requirements, persistence migration, and existing review/handoff guardrails. They do not prove a live agent or Figma integration.
