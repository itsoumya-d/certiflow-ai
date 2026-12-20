export type ProviderHealth = "healthy" | "degraded" | "down";

export interface VoiceModelCandidate {
  modelId: string;
  provider: string;
  p95LatencyMs: number;
  costPer1kTokensUsd: number;
  qualityScore: number;
  health: ProviderHealth;
  consecutiveErrors?: number;
}

export interface VoiceRouteRequest {
  maxLatencyMs: number;
  maxCostPer1kTokensUsd: number;
  minQualityScore: number;
  circuitBreakerErrorThreshold?: number;
}

export interface RoutingWeights {
  latency: number;
  cost: number;
  quality: number;
}

export interface VoiceRouteDecision {
  selected: VoiceModelCandidate;
  fallbackChain: VoiceModelCandidate[];
  degradedSkipped: string[];
  score: number;
  reasons: string[];
}

export interface VoiceRoutingEvalSummary {
  totalCases: number;
  baselinePassed: number;
  afterPassed: number;
  p50EvalMs: number;
  p95EvalMs: number;
}

export class VoiceRoutingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "VoiceRoutingError";
  }
}

export const DEFAULT_ROUTING_WEIGHTS: RoutingWeights = {
  latency: 0.45,
  cost: 0.25,
  quality: 0.3,
};

export const DEFAULT_VOICE_CANDIDATES: VoiceModelCandidate[] = [
  { modelId: "fast-voice-8b", provider: "edge-rt", p95LatencyMs: 145, costPer1kTokensUsd: 0.004, qualityScore: 0.84, health: "healthy", consecutiveErrors: 0 },
  { modelId: "balanced-voice-70b", provider: "cloud-core", p95LatencyMs: 260, costPer1kTokensUsd: 0.011, qualityScore: 0.91, health: "healthy", consecutiveErrors: 0 },
  { modelId: "frontier-voice-pro", provider: "global-tier", p95LatencyMs: 390, costPer1kTokensUsd: 0.018, qualityScore: 0.96, health: "healthy", consecutiveErrors: 0 },
];

function validateRequest(request: VoiceRouteRequest, weights: RoutingWeights): number {
  if (!Number.isFinite(request.maxLatencyMs) || request.maxLatencyMs <= 0) {
    throw new VoiceRoutingError("maxLatencyMs must be a positive finite number");
  }
  if (!Number.isFinite(request.maxCostPer1kTokensUsd) || request.maxCostPer1kTokensUsd < 0) {
    throw new VoiceRoutingError("maxCostPer1kTokensUsd must be a non-negative finite number");
  }
  if (!Number.isFinite(request.minQualityScore) || request.minQualityScore < 0 || request.minQualityScore > 1) {
    throw new VoiceRoutingError("minQualityScore must be in [0, 1]");
  }
  const weightSum = weights.latency + weights.cost + weights.quality;
  if (!Number.isFinite(weightSum) || weightSum <= 0 || weights.latency < 0 || weights.cost < 0 || weights.quality < 0) {
    throw new VoiceRoutingError("routing weights must be non-negative with positive sum");
  }
  return request.circuitBreakerErrorThreshold ?? 3;
}

function validateCandidate(candidate: VoiceModelCandidate): void {
  if (!candidate.modelId.trim() || !candidate.provider.trim()) {
    throw new VoiceRoutingError("candidate modelId and provider must be non-empty");
  }
  if (!Number.isFinite(candidate.p95LatencyMs) || candidate.p95LatencyMs <= 0) {
    throw new VoiceRoutingError(`invalid p95LatencyMs for ${candidate.modelId}`);
  }
  if (!Number.isFinite(candidate.costPer1kTokensUsd) || candidate.costPer1kTokensUsd < 0) {
    throw new VoiceRoutingError(`invalid costPer1kTokensUsd for ${candidate.modelId}`);
  }
  if (!Number.isFinite(candidate.qualityScore) || candidate.qualityScore < 0 || candidate.qualityScore > 1) {
    throw new VoiceRoutingError(`invalid qualityScore for ${candidate.modelId}`);
  }
}

function scoreCandidate(c: VoiceModelCandidate, req: VoiceRouteRequest, w: RoutingWeights): number {
  const latencyNorm = 1 - c.p95LatencyMs / req.maxLatencyMs;
  const costNorm = req.maxCostPer1kTokensUsd === 0 ? 1 : 1 - c.costPer1kTokensUsd / req.maxCostPer1kTokensUsd;
  const base = w.latency * latencyNorm + w.cost * costNorm + w.quality * c.qualityScore;
  const degradationPenalty = c.health === "degraded" ? 0.12 : 0;
  return Number((base - degradationPenalty).toFixed(6));
}

export function selectVoiceModelRoute(
  request: VoiceRouteRequest,
  candidates: readonly VoiceModelCandidate[],
  weights: RoutingWeights = DEFAULT_ROUTING_WEIGHTS,
): VoiceRouteDecision {
  if (!candidates || candidates.length === 0) {
    throw new VoiceRoutingError("at least one voice model candidate is required");
  }
  const breakerLimit = validateRequest(request, weights);
  const degradedSkipped: string[] = [];
  const compliant: Array<{ candidate: VoiceModelCandidate; score: number }> = [];

  for (const candidate of candidates) {
    validateCandidate(candidate);
    const errors = candidate.consecutiveErrors ?? 0;
    if (candidate.health === "down" || errors >= breakerLimit) {
      degradedSkipped.push(candidate.modelId);
      continue;
    }
    if (
      candidate.p95LatencyMs <= request.maxLatencyMs &&
      candidate.costPer1kTokensUsd <= request.maxCostPer1kTokensUsd &&
      candidate.qualityScore >= request.minQualityScore
    ) {
      compliant.push({ candidate, score: scoreCandidate(candidate, request, weights) });
    }
  }

  if (compliant.length === 0) {
    throw new VoiceRoutingError("no healthy candidate meets latency, cost, and quality SLA bounds");
  }

  compliant.sort((a, b) => (b.score !== a.score ? b.score - a.score : a.candidate.modelId.localeCompare(b.candidate.modelId)));
  const [winner, ...rest] = compliant;
  const reasons = [
    `selected ${winner.candidate.modelId} (${winner.candidate.p95LatencyMs}ms p95, $${winner.candidate.costPer1kTokensUsd}/1k, quality ${winner.candidate.qualityScore})`,
  ];
  if (degradedSkipped.length > 0) {
    reasons.push(`bypassed down/circuit-open candidates: ${degradedSkipped.join(", ")}`);
  }

  return {
    selected: winner.candidate,
    fallbackChain: rest.map((r) => r.candidate),
    degradedSkipped: [...degradedSkipped].sort(),
    score: winner.score,
    reasons,
  };
}

export function evaluateVoiceRoutingSuite(): VoiceRoutingEvalSummary {
  const scenarios: Array<{ req: VoiceRouteRequest; pool: VoiceModelCandidate[]; expectedHealthy: boolean }> = [
    { req: { maxLatencyMs: 300, maxCostPer1kTokensUsd: 0.015, minQualityScore: 0.8 }, pool: DEFAULT_VOICE_CANDIDATES, expectedHealthy: true },
    { req: { maxLatencyMs: 420, maxCostPer1kTokensUsd: 0.02, minQualityScore: 0.8 }, pool: [{ ...DEFAULT_VOICE_CANDIDATES[0], health: "down", consecutiveErrors: 5 }, DEFAULT_VOICE_CANDIDATES[1], DEFAULT_VOICE_CANDIDATES[2]], expectedHealthy: true },
    { req: { maxLatencyMs: 420, maxCostPer1kTokensUsd: 0.02, minQualityScore: 0.8 }, pool: [{ ...DEFAULT_VOICE_CANDIDATES[0], health: "degraded", consecutiveErrors: 3 }, { ...DEFAULT_VOICE_CANDIDATES[1], health: "down", consecutiveErrors: 4 }, DEFAULT_VOICE_CANDIDATES[2]], expectedHealthy: true },
    { req: { maxLatencyMs: 180, maxCostPer1kTokensUsd: 0.01, minQualityScore: 0.84 }, pool: DEFAULT_VOICE_CANDIDATES, expectedHealthy: true },
    { req: { maxLatencyMs: 400, maxCostPer1kTokensUsd: 0.02, minQualityScore: 0.95 }, pool: DEFAULT_VOICE_CANDIDATES, expectedHealthy: true },
    { req: { maxLatencyMs: 260, maxCostPer1kTokensUsd: 0.011, minQualityScore: 0.91 }, pool: [{ ...DEFAULT_VOICE_CANDIDATES[0], health: "down" }, DEFAULT_VOICE_CANDIDATES[1], DEFAULT_VOICE_CANDIDATES[2]], expectedHealthy: true },
    { req: { maxLatencyMs: 145, maxCostPer1kTokensUsd: 0.004, minQualityScore: 0.84 }, pool: DEFAULT_VOICE_CANDIDATES, expectedHealthy: true },
    { req: { maxLatencyMs: 100, maxCostPer1kTokensUsd: 0.02, minQualityScore: 0.8 }, pool: DEFAULT_VOICE_CANDIDATES, expectedHealthy: false },
    { req: { maxLatencyMs: 400, maxCostPer1kTokensUsd: 0.001, minQualityScore: 0.8 }, pool: DEFAULT_VOICE_CANDIDATES, expectedHealthy: false },
    { req: { maxLatencyMs: 400, maxCostPer1kTokensUsd: 0.02, minQualityScore: 0.99 }, pool: DEFAULT_VOICE_CANDIDATES, expectedHealthy: false },
    { req: { maxLatencyMs: 400, maxCostPer1kTokensUsd: 0.02, minQualityScore: 0.8 }, pool: DEFAULT_VOICE_CANDIDATES.map((c) => ({ ...c, health: "down" })), expectedHealthy: false },
    { req: { maxLatencyMs: 390, maxCostPer1kTokensUsd: 0.02, minQualityScore: 0.9 }, pool: [{ ...DEFAULT_VOICE_CANDIDATES[0], health: "down" }, { ...DEFAULT_VOICE_CANDIDATES[1], consecutiveErrors: 4 }, DEFAULT_VOICE_CANDIDATES[2]], expectedHealthy: true },
  ];

  let baselinePassed = 0;
  let afterPassed = 0;
  const times: number[] = [];

  for (const sc of scenarios) {
    const first = sc.pool[0];
    const baselineOk = first.health === "healthy" && first.p95LatencyMs <= sc.req.maxLatencyMs && first.costPer1kTokensUsd <= sc.req.maxCostPer1kTokensUsd && first.qualityScore >= sc.req.minQualityScore;
    if (baselineOk === sc.expectedHealthy) baselinePassed += 1;

    const t0 = performance.now();
    let routerOk = true;
    try {
      const dec = selectVoiceModelRoute(sc.req, sc.pool);
      routerOk = dec.selected.health !== "down";
    } catch {
      routerOk = false;
    }
    times.push(performance.now() - t0);
    if (routerOk === sc.expectedHealthy) afterPassed += 1;
  }

  times.sort((a, b) => a - b);
  return {
    totalCases: scenarios.length,
    baselinePassed,
    afterPassed,
    p50EvalMs: Number((times[Math.floor(times.length * 0.5)] ?? 0).toFixed(4)),
    p95EvalMs: Number((times[Math.max(0, Math.ceil(times.length * 0.95) - 1)] ?? 0).toFixed(4)),
  };
}
