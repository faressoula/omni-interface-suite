# Omni Interface Suite

Omni is a local demo for one task: helping an operator review an AI agent's proposed engineering action. It displays the proposal and confidence, adjusts review density to confidence, records a human approval or override, and packages review state for a manual handoff between desktop, tablet, and mobile surfaces.

## Run it

```sh
npm install
npm run dev
```

Run the unit tests with `npm test` and create a production build with `npm run build`.

## Try the demo

The sample queue includes a low-confidence production canary promotion, a high-confidence dependency update, and a medium-confidence database migration. Select a proposal to inspect its confidence, uncertainty note, proposed command, and impact scope.

- Density is automatic: below 70% is expanded, 70–89% is balanced, and 90% or higher is compact. A human override stays balanced. The surface buttons preview responsive layouts; they do not represent connected devices.
- A streaming proposal cannot be approved. A low-confidence approval is only accepted on the desktop surface after the operator types the exact impact scope. An override must be non-empty, differ from the agent proposal, and fit within 2,000 characters. Approval or override is final for that run.
- Each run has a revision. A stale revision or a second decision against a completed run is rejected. Human actions preserve the agent's confidence score.
- Review state and the complete ordered event history are saved in this browser profile's local storage. Reloading after review restores the saved state and records a session-resumed event. Use **Export audit** to download the full event list.
- **Create handoff file** saves a handoff event and downloads the review snapshot. Transfer that JSON file (maximum 2 MB) to another device, select the intended preview surface there, and use **Import handoff**. Import checks the file format, queue, event-history continuation, pending target, and run revision before accepting it.

## What this demo does not do

- It does not connect to an AI model, execute commands, deploy software, or verify the real-world result of a proposal.
- It has no server, accounts, authentication, remote database, live synchronization, or automatic device discovery. Cross-device handoff is a manual JSON file transfer, not a network connection.
- Local storage is specific to a browser profile and can be cleared or run out of space. The application audit is an ordered, append-only event log during normal use, not a cryptographically tamper-proof compliance record.
- Revision checks reject stale decisions processed against a newer saved state. Browser storage is not a distributed transaction system; simultaneous writes from separate tabs or devices are not a substitute for server-side concurrency control.
- The sample confidence values are illustrative inputs, not calibrated model probabilities. The surface preview changes the interface layout but does not emulate native desktop, tablet, or mobile applications.

The tests cover decision guardrails, conflicting revisions, confidence validation, saved-session recovery, and rejected handoffs. They do not prove integration with an agent, backend, or physical device.
