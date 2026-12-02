# Omni Interface Suite — System Architecture

## 1. Cross-Platform Spatial Grid Matrix

| Surface | Columns | Gutter | Primary Interaction Model | Default Inference Density |
| :--- | :--- | :--- | :--- | :--- |
| **Desktop Web** | 12-col fluid | `16px` (`space.4`) | Multi-pane batch synthesis & keyboard triage | `compact` (`>= 0.90` confidence) |
| **Tablet** | 8-col adaptive | `12px` (`space.3`) | Split-view spatial inspector & touch override | `balanced` (`0.70 - 0.89` confidence) |
| **Mobile** | 4-col stack | `8px` (`space.2`) | Single-column alert triage & session handoff | `expanded` (`< 0.70` confidence) |

## 2. Confidence-to-Layout Mapping Rules
* **High Certainty (`>= 0.90`):** Renders in `compact` density (`14px` padding, `10px` gap).
* **Moderate Certainty (`0.70 – 0.89`):** Shifts to `balanced` density (`20px` padding, `14px` gap) with an inline edit option.
* **Low Certainty / Anomaly (`< 0.70`):** Forces `expanded` density (`26px` padding, `20px` gap). Desktop approval requires typing the blast-radius identifier; mobile offers a handoff to desktop review.

## 3. Design Operations Workbench
* The review queue can be searched by run ID, agent, or task and filtered to open or resolved work.
* Low-confidence approval is guarded by a blast-radius acknowledgement; approvals, overrides, and escalations are recorded in the session audit trail. Human decisions do not alter the model confidence score.
* The token inspector exports CSS variables, W3C Design Tokens JSON, a baseline diff, and a handoff specification. Validation warnings are included in the handoff.
* Records can be imported from a validated JSON array (maximum 2 MB), exported as JSON, and the session audit can be exported separately.
* The current workbench uses sample records and in-memory session state. Approval records a local decision; it does not execute commands. There is no model, design-file, database, authentication, or remote audit integration.