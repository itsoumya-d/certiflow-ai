export type FeatureGateDecision = "ship" | "hold" | "rollback";
export type FeatureControlId =
  | "EXPOSURE_SAMPLE"
  | "ERROR_BUDGET"
  | "LATENCY_BUDGET"
  | "AGENT_REVIEW"
  | "SPEC_TRACEABILITY";

export interface FeatureHealthSnapshot {
  featureKey: string;
  releaseId: string;
  exposures: number;
  successes: number;
  errors: number;
  p95LatencyMs: number;
  merchantFeedbackCount: number;
  authoredByAgent: boolean;
  humanReviewer?: string;
  checksPassed?: boolean;
  specRef?: string;
}

export interface FeatureHealthThresholds {
  minExposures: number;
  maxErrorRateBps: number;
  maxP95LatencyMs: number;
}

export interface FeatureHealthVerdict {
  featureKey: string;
  releaseId: string;
  decision: FeatureGateDecision;
  errorRateBps: number;
  feedbackCount: number;
  checksPassedCount: number;
  failedControls: FeatureControlId[];
  reasons: string[];
  nextAction: string;
}

export interface FeatureHealthBatchSummary {
  total: number;
  shipCount: number;
  holdCount: number;
  rollbackCount: number;
  verdicts: FeatureHealthVerdict[];
}

export type FeatureHealthErrorCode = "EMPTY_INPUT" | "MALFORMED_INPUT" | "SOURCE_ERROR";

export class FeatureHealthError extends Error {
  readonly code: FeatureHealthErrorCode;
  constructor(code: FeatureHealthErrorCode, message: string) {
    super(message);
    this.name = "FeatureHealthError";
    this.code = code;
  }
}

export const DEFAULT_FEATURE_THRESHOLDS: FeatureHealthThresholds = {
  minExposures: 50,
  maxErrorRateBps: 200,
  maxP95LatencyMs: 800,
};

function requireNonNegInt(value: unknown, field: string): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0) {
    throw new FeatureHealthError("MALFORMED_INPUT", `'${field}' must be a non-negative integer.`);
  }
  return value;
}

function validateThresholds(t: FeatureHealthThresholds): void {
  requireNonNegInt(t.minExposures, "thresholds.minExposures");
  const bps = requireNonNegInt(t.maxErrorRateBps, "thresholds.maxErrorRateBps");
  if (bps > 10000) {
    throw new FeatureHealthError("MALFORMED_INPUT", "'thresholds.maxErrorRateBps' must be between 0 and 10000.");
  }
  if (typeof t.maxP95LatencyMs !== "number" || !Number.isFinite(t.maxP95LatencyMs) || t.maxP95LatencyMs <= 0) {
    throw new FeatureHealthError("MALFORMED_INPUT", "'thresholds.maxP95LatencyMs' must be a positive finite number.");
  }
}

export function evaluateFeatureHealthGate(
  snapshot: FeatureHealthSnapshot,
  options: { thresholds?: FeatureHealthThresholds; feedbackLoader?: (featureKey: string) => number } = {}
): FeatureHealthVerdict {
  if (!snapshot || typeof snapshot !== "object") {
    throw new FeatureHealthError("MALFORMED_INPUT", "Feature health snapshot must be an object.");
  }
  const featureKey = typeof snapshot.featureKey === "string" ? snapshot.featureKey.trim() : "";
  const releaseId = typeof snapshot.releaseId === "string" ? snapshot.releaseId.trim() : "";
  if (!featureKey || !releaseId) {
    throw new FeatureHealthError("EMPTY_INPUT", "Feature health snapshot requires non-empty featureKey and releaseId.");
  }
  const thresholds = options.thresholds ?? DEFAULT_FEATURE_THRESHOLDS;
  validateThresholds(thresholds);

  const exposures = requireNonNegInt(snapshot.exposures, "exposures");
  const successes = requireNonNegInt(snapshot.successes, "successes");
  const errors = requireNonNegInt(snapshot.errors, "errors");
  let feedbackCount = requireNonNegInt(snapshot.merchantFeedbackCount, "merchantFeedbackCount");
  if (successes > exposures || errors > exposures) {
    throw new FeatureHealthError("MALFORMED_INPUT", "'successes' and 'errors' must not exceed 'exposures'.");
  }
  if (typeof snapshot.p95LatencyMs !== "number" || !Number.isFinite(snapshot.p95LatencyMs) || snapshot.p95LatencyMs < 0) {
    throw new FeatureHealthError("MALFORMED_INPUT", "'p95LatencyMs' must be a non-negative finite latency.");
  }
  if (typeof snapshot.authoredByAgent !== "boolean") {
    throw new FeatureHealthError("MALFORMED_INPUT", "'authoredByAgent' must be a boolean.");
  }

  if (options.feedbackLoader) {
    let loaded: unknown;
    try {
      loaded = options.feedbackLoader(featureKey);
    } catch (err) {
      throw new FeatureHealthError(
        "SOURCE_ERROR",
        `Feedback lookup failed for ${featureKey}: ${err instanceof Error ? err.message : String(err)}`
      );
    }
    if (typeof loaded !== "number" || !Number.isInteger(loaded) || loaded < 0) {
      throw new FeatureHealthError("SOURCE_ERROR", `Feedback lookup for ${featureKey} returned invalid count.`);
    }
    feedbackCount = loaded;
  }

  const errorRateBps = exposures === 0 ? 0 : Math.min(10000, Math.ceil((errors * 10000) / exposures));
  const failedControls: FeatureControlId[] = [];
  const reasons: string[] = [];

  const rollback = errorRateBps > thresholds.maxErrorRateBps || snapshot.p95LatencyMs > thresholds.maxP95LatencyMs;
  if (exposures < thresholds.minExposures) {
    failedControls.push("EXPOSURE_SAMPLE");
    reasons.push(`Exposures ${exposures} below minimum ${thresholds.minExposures}.`);
  }
  if (errorRateBps > thresholds.maxErrorRateBps) {
    failedControls.push("ERROR_BUDGET");
    reasons.push(`Error rate ${errorRateBps} bps exceeds limit ${thresholds.maxErrorRateBps} bps.`);
  }
  if (snapshot.p95LatencyMs > thresholds.maxP95LatencyMs) {
    failedControls.push("LATENCY_BUDGET");
    reasons.push(`p95 latency ${snapshot.p95LatencyMs}ms exceeds limit ${thresholds.maxP95LatencyMs}ms.`);
  }
  if (snapshot.authoredByAgent) {
    const hasReviewer = typeof snapshot.humanReviewer === "string" && snapshot.humanReviewer.trim().length > 0;
    if (!hasReviewer || snapshot.checksPassed !== true) {
      failedControls.push("AGENT_REVIEW");
      reasons.push("Agent-authored release requires a named humanReviewer and checksPassed=true.");
    }
  }
  if (typeof snapshot.specRef !== "string" || snapshot.specRef.trim().length === 0) {
    failedControls.push("SPEC_TRACEABILITY");
    reasons.push("Release lacks a non-empty specRef.");
  }

  const decision: FeatureGateDecision = rollback ? "rollback" : failedControls.length > 0 ? "hold" : "ship";
  const nextAction =
    decision === "rollback"
      ? `Rollback ${releaseId} for ${featureKey} and inspect error/latency regression.`
      : decision === "hold"
        ? `Hold ${releaseId} until ${failedControls.join(", ")} pass.`
        : `Ship ${releaseId} for ${featureKey} and keep monitoring merchant feedback (${feedbackCount}).`;

  return {
    featureKey,
    releaseId,
    decision,
    errorRateBps,
    feedbackCount,
    checksPassedCount: 5 - failedControls.length,
    failedControls,
    reasons,
    nextAction,
  };
}

export function evaluateFeatureHealthBatch(
  snapshots: FeatureHealthSnapshot[],
  options: { thresholds?: FeatureHealthThresholds; feedbackLoader?: (featureKey: string) => number } = {}
): FeatureHealthBatchSummary {
  if (!Array.isArray(snapshots) || snapshots.length === 0) {
    throw new FeatureHealthError("EMPTY_INPUT", "At least one feature health snapshot is required.");
  }
  const verdicts = snapshots.map((s) => evaluateFeatureHealthGate(s, options));
  return {
    total: verdicts.length,
    shipCount: verdicts.filter((v) => v.decision === "ship").length,
    holdCount: verdicts.filter((v) => v.decision === "hold").length,
    rollbackCount: verdicts.filter((v) => v.decision === "rollback").length,
    verdicts,
  };
}
