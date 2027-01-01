/**
 * A single user-visible observation that is not a metric value.
 * Modules return `MetricResult | Finding`; there are no parallel output
 * trees. See ADR-006.
 */
import type { ReasonCode, SourceId } from "./collection.js";

export type FindingSeverity = "info" | "notice" | "warning" | "critical";

export interface Finding {
  /** Stable machine-readable id, for example "history_gap". */
  id: string;
  severity: FindingSeverity;
  /** Human sentence. Documented as unstable; key off id and reasons. */
  message: string;
  reasons: ReasonCode[];
  /** Sources this finding is derived from. */
  sources: SourceId[];
}
