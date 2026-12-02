# Omni Interface Suite

**A Dual-Axis Design Token Engine and Cross-Surface State Machine for Supervising Probabilistic AI Agents.**

[![CI](https://github.com/faressoula/omni-interface-suite/actions/workflows/ci.yml/badge.svg)](https://github.com/faressoula/omni-interface-suite/actions/workflows/ci.yml)
![TypeScript](https://img.shields.io/badge/TypeScript-5.6-3178C6?logo=typescript&logoColor=white)
![React](https://img.shields.io/badge/React-18.3-61DAFB?logo=react&logoColor=black)
![W3C Design Tokens](https://img.shields.io/badge/Design_Tokens-W3C_Format-70AAB3)

---

## The Problem

Conventional responsive design systems adapt layout strictly as a function of **viewport width** (`desktop`, `tablet`, `mobile`) and render every card or action with uniform visual density. That model breaks down when humans supervise autonomous AI agents executing high-impact engineering tasks:

1. **Uncalibrated Risk on High-Blast-Radius Actions:** When an agent proposes a destructive SQL migration or production canary promotion at low certainty (`62%`), a compact, uniform card hides edge-case telemetry and invites accidental one-click approval.
2. **Cognitive Friction on Routine Triage:** Conversely, forcing heavy inspection controls onto routine, high-certainty actions (`96%` issue labeling) slows down batch review and creates alert fatigue.
3. **Disconnected Cross-Device Handoffs:** Incident triage frequently begins on a phone or tablet and escalates to a multi-pane desktop workstation. Without synchronized state transitions and session locking, context resets across devices or creates conflicting operator edits.

---

## Architectural Solution: Dual-Axis Token & State Engine

Omni Interface Suite decouples spatial layout from viewport width alone by introducing a second orthogonal axis—**Machine-Model Certainty & Inference State**—bound directly to W3C Design Tokens and a deterministic TypeScript state machine.

| Axis 1: Surface Topology | Layout Architecture | Primary Use Case |
| :--- | :--- | :--- |
| **`desktop`** (`100%`) | 3-Pane Split (`Queue` • `Telemetry Inspector` • `Token & State Readout`) | Deep inspection, command patching, multi-agent orchestration |
| **`tablet`** (`820px`) | 2-Pane Split (`Queue` • `Telemetry Inspector`) | Active incident review and mid-weight triage |
| **`mobile`** (`390px`) | Single-Column Stack + Escalation Handoff Trigger | On-call triage and session lock escalation |

| Axis 2: Density Mode | Trigger Condition | Spatial Behavior |
| :--- | :--- | :--- |
| **`compact`** | `confidence >= 0.90` & no active override | Tight padding, condensed metadata, streamlined approval |
| **`balanced`** | `0.70 <= confidence < 0.90` or `human_override` | Standard spacing, visible blast-radius and latency metrics |
| **`expanded`** | `confidence < 0.70` or `low_confidence` | Generous spacing, highlighted uncertainty rationale, explicit
