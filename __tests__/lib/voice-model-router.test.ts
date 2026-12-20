import {
  DEFAULT_VOICE_CANDIDATES,
  evaluateVoiceRoutingSuite,
  selectVoiceModelRoute,
  VoiceModelCandidate,
  VoiceRoutingError,
} from "@/lib/voice-model-router";

describe("Voice Model Routing Strategy", () => {
  it("selects the optimal healthy model balancing latency, cost, and quality", () => {
    const decision = selectVoiceModelRoute(
      { maxLatencyMs: 320, maxCostPer1kTokensUsd: 0.015, minQualityScore: 0.8 },
      DEFAULT_VOICE_CANDIDATES,
    );
    expect(decision.selected.modelId).toBe("fast-voice-8b");
    expect(decision.fallbackChain.map((c) => c.modelId)).toEqual(["balanced-voice-70b"]);
    expect(decision.degradedSkipped).toHaveLength(0);
  });

  it("throws VoiceRoutingError on empty candidate list", () => {
    expect(() =>
      selectVoiceModelRoute({ maxLatencyMs: 300, maxCostPer1kTokensUsd: 0.02, minQualityScore: 0.7 }, []),
    ).toThrow(VoiceRoutingError);
  });

  it("throws VoiceRoutingError on malformed candidate or request values", () => {
    const badCandidate: VoiceModelCandidate = {
      modelId: "broken-model",
      provider: "provider-a",
      p95LatencyMs: -10,
      costPer1kTokensUsd: 0.01,
      qualityScore: 0.9,
      health: "healthy",
    };
    expect(() =>
      selectVoiceModelRoute({ maxLatencyMs: 300, maxCostPer1kTokensUsd: 0.02, minQualityScore: 0.7 }, [badCandidate]),
    ).toThrow(VoiceRoutingError);
    expect(() =>
      selectVoiceModelRoute(
        { maxLatencyMs: 0, maxCostPer1kTokensUsd: 0.02, minQualityScore: 0.7 },
        DEFAULT_VOICE_CANDIDATES,
      ),
    ).toThrow(VoiceRoutingError);
  });

  it("enforces exact SLA boundary values cleanly", () => {
    const boundaryCandidate: VoiceModelCandidate = {
      modelId: "edge-sla",
      provider: "provider-b",
      p95LatencyMs: 250,
      costPer1kTokensUsd: 0.01,
      qualityScore: 0.85,
      health: "healthy",
    };
    const ok = selectVoiceModelRoute(
      { maxLatencyMs: 250, maxCostPer1kTokensUsd: 0.01, minQualityScore: 0.85 },
      [boundaryCandidate],
    );
    expect(ok.selected.modelId).toBe("edge-sla");
    expect(() =>
      selectVoiceModelRoute(
        { maxLatencyMs: 249, maxCostPer1kTokensUsd: 0.01, minQualityScore: 0.85 },
        [boundaryCandidate],
      ),
    ).toThrow(VoiceRoutingError);
  });

  it("falls back deterministically when primary provider degrades or goes down, and fails clearly when none survive", () => {
    const withDegraded: VoiceModelCandidate[] = [
      { ...DEFAULT_VOICE_CANDIDATES[0], health: "down", consecutiveErrors: 5 },
      { ...DEFAULT_VOICE_CANDIDATES[1], health: "degraded", consecutiveErrors: 2 },
      DEFAULT_VOICE_CANDIDATES[2],
    ];
    const res = selectVoiceModelRoute(
      { maxLatencyMs: 400, maxCostPer1kTokensUsd: 0.02, minQualityScore: 0.8 },
      withDegraded,
    );
    expect(res.selected.modelId).toBe("balanced-voice-70b");
    expect(res.degradedSkipped).toEqual(["fast-voice-8b"]);
    expect(res.fallbackChain.map((c) => c.modelId)).toEqual(["frontier-voice-pro"]);

    const allDown = withDegraded.map((c) => ({ ...c, health: "down" as const }));
    expect(() =>
      selectVoiceModelRoute({ maxLatencyMs: 400, maxCostPer1kTokensUsd: 0.02, minQualityScore: 0.8 }, allDown),
    ).toThrow(VoiceRoutingError);
  });

  it("preserves routing invariants regardless of candidate ordering", () => {
    const req = { maxLatencyMs: 360, maxCostPer1kTokensUsd: 0.02, minQualityScore: 0.8 };
    const forward = selectVoiceModelRoute(req, DEFAULT_VOICE_CANDIDATES);
    const reversed = selectVoiceModelRoute(req, [...DEFAULT_VOICE_CANDIDATES].reverse());

    expect(forward.selected.modelId).toBe(reversed.selected.modelId);
    expect(forward.selected.p95LatencyMs).toBeLessThanOrEqual(req.maxLatencyMs);
    expect(forward.selected.costPer1kTokensUsd).toBeLessThanOrEqual(req.maxCostPer1kTokensUsd);
    expect(forward.selected.qualityScore).toBeGreaterThanOrEqual(req.minQualityScore);
    expect(forward.fallbackChain.every((f) => f.modelId !== forward.selected.modelId && f.health !== "down")).toBe(true);
  });

  it("improves 12-case voice routing suite over static primary-only routing", () => {
    const report = evaluateVoiceRoutingSuite();
    expect(report.totalCases).toBe(12);
    expect(report.baselinePassed).toBeLessThan(report.afterPassed);
    expect(report.afterPassed).toBe(12);
    expect(report.p95EvalMs).toBeGreaterThanOrEqual(0);
  });
});
