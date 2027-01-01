import {
  FeatureHealthError,
  evaluateFeatureHealthBatch,
  evaluateFeatureHealthGate,
  type FeatureHealthSnapshot,
} from "@/lib/feature-health-gate";

const HEALTHY: FeatureHealthSnapshot = {
  featureKey: "returns-exchange-flow",
  releaseId: "rel-2027-01-01",
  exposures: 500,
  successes: 495,
  errors: 5,
  p95LatencyMs: 320,
  merchantFeedbackCount: 4,
  authoredByAgent: true,
  humanReviewer: "alex",
  checksPassed: true,
  specRef: "docs/specs/exchange-flow.md",
};

describe("feature-health-gate", () => {
  it("normal case: approves healthy reviewed agent-authored release", () => {
    const verdict = evaluateFeatureHealthGate(HEALTHY);
    expect(verdict.decision).toBe("ship");
    expect(verdict.errorRateBps).toBe(100);
    expect(verdict.failedControls).toEqual([]);
    expect(verdict.checksPassedCount).toBe(5);
  });

  it("empty input: rejects empty batch and blank identifiers", () => {
    expect(() => evaluateFeatureHealthBatch([])).toThrow(FeatureHealthError);
    expect(() => evaluateFeatureHealthGate({ ...HEALTHY, featureKey: "   " })).toThrow(
      expect.objectContaining({ name: "FeatureHealthError", code: "EMPTY_INPUT" })
    );
  });

  it("malformed input: rejects non-integer counts, overflowed successes, and negative latency", () => {
    expect(() => evaluateFeatureHealthGate({ ...HEALTHY, exposures: 12.5 })).toThrow("integer");
    expect(() => evaluateFeatureHealthGate({ ...HEALTHY, successes: 501 })).toThrow("exceed");
    expect(() => evaluateFeatureHealthGate({ ...HEALTHY, errors: -1 })).toThrow("integer");
    expect(() => evaluateFeatureHealthGate({ ...HEALTHY, p95LatencyMs: -5 })).toThrow("latency");
    expect(() => evaluateFeatureHealthGate(HEALTHY, { thresholds: { minExposures: 10, maxErrorRateBps: 15000, maxP95LatencyMs: 800 } })).toThrow(FeatureHealthError);
  });

  it("boundary values: ships at exact threshold and fails 1 unit past", () => {
    const exact = evaluateFeatureHealthGate({ ...HEALTHY, exposures: 50, successes: 49, errors: 1, p95LatencyMs: 800 });
    expect(exact.decision).toBe("ship");
    expect(exact.errorRateBps).toBe(200);

    const lowSample = evaluateFeatureHealthGate({ ...HEALTHY, exposures: 49, successes: 49, errors: 0 });
    expect(lowSample.decision).toBe("hold");
    expect(lowSample.failedControls).toContain("EXPOSURE_SAMPLE");

    const oneMsOver = evaluateFeatureHealthGate({ ...HEALTHY, p95LatencyMs: 801 });
    expect(oneMsOver.decision).toBe("rollback");
    expect(oneMsOver.failedControls).toContain("LATENCY_BUDGET");
  });

  it("dependency failure: surfaces clear SOURCE_ERROR when feedbackLoader throws or returns invalid data", () => {
    expect(() =>
      evaluateFeatureHealthGate(HEALTHY, {
        feedbackLoader: () => {
          throw new Error("analytics store timeout");
        },
      })
    ).toThrow(FeatureHealthError);
    expect(() => evaluateFeatureHealthGate(HEALTHY, { feedbackLoader: () => -3 })).toThrow(
      expect.objectContaining({ name: "FeatureHealthError", code: "SOURCE_ERROR" })
    );
  });

  it("invariant & batch separation: ship iff 0 failed controls; rollback overrides hold", () => {
    const cases: FeatureHealthSnapshot[] = [
      HEALTHY,
      { ...HEALTHY, releaseId: "r-err", errors: 25, successes: 475 },
      { ...HEALTHY, releaseId: "r-lat", p95LatencyMs: 1200 },
      { ...HEALTHY, releaseId: "r-no-rev", humanReviewer: "" },
      { ...HEALTHY, releaseId: "r-fail-ci", checksPassed: false },
      { ...HEALTHY, releaseId: "r-no-spec", specRef: "" },
      { ...HEALTHY, releaseId: "r-low-exp", exposures: 10, successes: 10, errors: 0 },
      { ...HEALTHY, releaseId: "r-both", errors: 20, successes: 480, humanReviewer: "" },
    ];
    const batch = evaluateFeatureHealthBatch(cases);
    expect(batch.total).toBe(8);
    expect(batch.shipCount).toBe(1);
    expect(batch.rollbackCount).toBe(3);
    expect(batch.holdCount).toBe(4);
    for (const v of batch.verdicts) {
      expect(v.errorRateBps).toBeGreaterThanOrEqual(0);
      expect(v.errorRateBps).toBeLessThanOrEqual(10000);
      expect(v.decision === "ship").toBe(v.failedControls.length === 0);
    }
  });
});
