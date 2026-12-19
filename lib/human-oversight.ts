/**
 * Feature-flagged human oversight measurement for agent-mediated compliance actions.
 * Enable via CERTIFLOW_OVERSIGHT_METRICS=1 (or pass { enabled: true }).
 */

export type ActionRiskLevel = 'low' | 'medium' | 'high';
export type OversightDecision = 'approved' | 'rejected' | 'overridden' | 'auto_executed';

export interface OversightEvent {
  eventId: string;
  agentId: string;
  riskLevel: ActionRiskLevel;
  decision: OversightDecision;
  reviewerId?: string;
  reviewDurationMs?: number;
}

export interface OversightThresholds {
  enabled?: boolean;
  minCoveragePct?: number;
  minReviewMs?: number;
  maxRubberStampRatePct?: number;
}

export interface HumanOversightReport {
  enabled: true;
  totalActions: number;
  reviewedActions: number;
  approvedActions: number;
  overriddenActions: number;
  rubberStampedActions: number;
  unreviewedHighRiskActions: number;
  oversightCoveragePct: number;
  overrideRatePct: number;
  rubberStampRatePct: number;
  healthy: boolean;
  alerts: string[];
}

export class OversightValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'OversightValidationError';
  }
}

export const DEFAULT_OVERSIGHT_THRESHOLDS = {
  minCoveragePct: 80,
  minReviewMs: 3000,
  maxRubberStampRatePct: 25,
} as const;

export function isOversightMetricsEnabled(env: Record<string, string | undefined> = process.env): boolean {
  const raw = (env.CERTIFLOW_OVERSIGHT_METRICS ?? '').trim().toLowerCase();
  return raw === '1' || raw === 'true' || raw === 'yes';
}

function pct(numerator: number, denominator: number): number {
  if (denominator === 0) return 0;
  return Number(((numerator / denominator) * 100).toFixed(2));
}

export function measureHumanOversight(
  events: OversightEvent[],
  options: OversightThresholds = {},
): HumanOversightReport | null {
  const enabled = options.enabled ?? isOversightMetricsEnabled();
  if (!enabled) return null;

  if (!Array.isArray(events)) {
    throw new OversightValidationError('events must be an array.');
  }
  const minCoveragePct = options.minCoveragePct ?? DEFAULT_OVERSIGHT_THRESHOLDS.minCoveragePct;
  const minReviewMs = options.minReviewMs ?? DEFAULT_OVERSIGHT_THRESHOLDS.minReviewMs;
  const maxRubberStampRatePct = options.maxRubberStampRatePct ?? DEFAULT_OVERSIGHT_THRESHOLDS.maxRubberStampRatePct;

  if (minCoveragePct < 0 || minCoveragePct > 100) {
    throw new OversightValidationError('minCoveragePct must be between 0 and 100.');
  }
  if (!Number.isFinite(minReviewMs) || minReviewMs < 0) {
    throw new OversightValidationError('minReviewMs must be a non-negative finite number.');
  }
  if (maxRubberStampRatePct < 0 || maxRubberStampRatePct > 100) {
    throw new OversightValidationError('maxRubberStampRatePct must be between 0 and 100.');
  }

  let reviewedActions = 0;
  let approvedActions = 0;
  let overriddenActions = 0;
  let rubberStampedActions = 0;
  let unreviewedHighRiskActions = 0;

  for (const ev of events) {
    if (!ev || typeof ev.eventId !== 'string' || !ev.eventId.trim()) {
      throw new OversightValidationError('Each event must include a non-empty eventId.');
    }
    if (!['low', 'medium', 'high'].includes(ev.riskLevel)) {
      throw new OversightValidationError(`Unsupported riskLevel for event ${ev.eventId}.`);
    }
    if (!['approved', 'rejected', 'overridden', 'auto_executed'].includes(ev.decision)) {
      throw new OversightValidationError(`Unsupported decision for event ${ev.eventId}.`);
    }
    if (ev.reviewDurationMs !== undefined && (!Number.isFinite(ev.reviewDurationMs) || ev.reviewDurationMs < 0)) {
      throw new OversightValidationError(`Invalid reviewDurationMs for event ${ev.eventId}.`);
    }

    const hasHumanReviewer = typeof ev.reviewerId === 'string' && ev.reviewerId.trim().length > 0 && ev.decision !== 'auto_executed';
    if (hasHumanReviewer) reviewedActions += 1;
    if (ev.decision === 'approved') approvedActions += 1;
    if (ev.decision === 'overridden') overriddenActions += 1;
    if (ev.decision === 'approved' && hasHumanReviewer && ev.reviewDurationMs !== undefined && ev.reviewDurationMs < minReviewMs) {
      rubberStampedActions += 1;
    }
    if (ev.riskLevel === 'high' && !hasHumanReviewer) {
      unreviewedHighRiskActions += 1;
    }
  }

  const totalActions = events.length;
  const oversightCoveragePct = totalActions === 0 ? 100 : pct(reviewedActions, totalActions);
  const overrideRatePct = pct(overriddenActions, reviewedActions);
  const rubberStampRatePct = pct(rubberStampedActions, approvedActions);

  const alerts: string[] = [];
  if (totalActions > 0 && oversightCoveragePct < minCoveragePct) {
    alerts.push(`LOW_OVERSIGHT_COVERAGE: ${oversightCoveragePct}% < ${minCoveragePct}%`);
  }
  if (rubberStampRatePct > maxRubberStampRatePct) {
    alerts.push(`RUBBER_STAMP_SPIKE: ${rubberStampRatePct}% > ${maxRubberStampRatePct}%`);
  }
  if (unreviewedHighRiskActions > 0) {
    alerts.push(`UNREVIEWED_HIGH_RISK: ${unreviewedHighRiskActions} high-risk action(s) lacked human review`);
  }

  return {
    enabled: true,
    totalActions,
    reviewedActions,
    approvedActions,
    overriddenActions,
    rubberStampedActions,
    unreviewedHighRiskActions,
    oversightCoveragePct,
    overrideRatePct,
    rubberStampRatePct,
    healthy: alerts.length === 0,
    alerts,
  };
}
