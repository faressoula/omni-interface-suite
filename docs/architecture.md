# Omni Interface Suite — System Architecture

## 1. Cross-Platform Spatial Grid Matrix

| Surface | Columns | Gutter | Primary Interaction Model | Default Inference Density |
| :--- | :--- | :--- | :--- | :--- |
| **Desktop Web** | 12-col fluid | `16px` (`space.4`) | Multi-pane batch synthesis & keyboard triage | `compact` (`>= 0.90` confidence) |
| **Tablet** | 8-col adaptive | `12px` (`space.3`) | Split-view spatial inspector & touch override | `balanced` (`0.70 - 0.89` confidence) |
| **Mobile** | 4-col stack | `8px` (`space.2`) | Single-column alert triage & session handoff | `expanded` (`< 0.70` confidence) |

## 2. Confidence-to-Layout Mapping Rules
* **High Certainty (`>= 0.90`):** Renders in `compact` density (`12px` padding, `8px` gap). Inline approval requires zero modal interruption.
* **Moderate Certainty (`0.70 – 0.89`):** Shifts to `balanced` density (`16px` padding, `12px` gap) with amber border signaling and inline edit field.
* **Low Certainty / Anomaly (`< 0.70`):** Forces `expanded` density (`24px` padding, `16px` gap) with rose border signaling, isolating the verification input to prevent misclicks on touch surfaces.