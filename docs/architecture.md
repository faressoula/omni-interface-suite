# Implementation notes

## Review state

`src/state/omniStateMachine.ts` defines the proposal record, density rules, and the transition function for approvals, overrides, and handoffs. A review action carries the record revision it was based on. The transition rejects stale revisions, final decisions, invalid confidence values, empty or unchanged overrides, approval of a streaming proposal, and low-confidence approvals without a desktop review and exact impact-scope acknowledgement. Human decisions do not alter agent confidence.

`src/state/workspaceStore.ts` validates persisted snapshots and handoff files. The browser stores one versioned workspace under `omni-supervisor.workspace.v1`. The event list has a sequence and previous-event reference; it is retained in full and exported as JSON. This is an application-level audit trail, not a tamper-proof log.

## Handoff

A handoff is a full JSON snapshot containing the current queue and audit history. Sending records the target surface and run revision. The receiver accepts it only when its saved event history is a prefix of the incoming history, the queue matches, and the single pending handoff is addressed to the selected surface and has not changed since sending. Acceptance appends a receipt event. Invalid, stale, and divergent packages are rejected without applying the incoming state.

The file must be transferred by the operator. There is no backend, account, network synchronization, or cross-device lock. Surface selection in the UI is a responsive preview, not device detection.

## Browser behavior

Existing workspace state survives reloads in the same browser profile. A restored session with prior review activity appends a `SESSION_RESUMED` event. A storage failure is shown in the UI and disables decisions and handoffs. Local storage can be cleared, edited, or exhausted; the event history is not cryptographically protected.

The sample scenarios are fixture data. The application records decisions but never executes the agent's proposed command.
