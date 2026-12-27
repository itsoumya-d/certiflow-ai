import {
  AnalysisTrustError,
  FindingRecord,
  summarizeAnalysisTrust,
  summarizeAnalysisWithSourceCheck,
} from "@/lib/analysis-trust-summary";

describe("Analysis trust summary and pagination", () => {
  const sample: FindingRecord[] = [
    { id: "f-1", category: "access", summary: "MFA enforced on admin role", confidence: 0.94, citedSources: ["doc://iam"], verified: true, amount: 1200 },
    { id: "f-2", category: "access", summary: "Legacy service key rotated", confidence: 0.91, citedSources: ["doc://keys"], verified: false, amount: 800 },
    { id: "f-3", category: "billing", summary: "Duplicate vendor charge flagged", confidence: 0.42, citedSources: ["doc://inv-442"], verified: true, amount: 450.5 },
    { id: "f-4", category: "billing", summary: "Unattributed spend anomaly", confidence: 0.98, citedSources: [], verified: true, amount: 200 },
  ];

  test("normal case computes trust tiers, category metrics, warnings, and page slice", () => {
    const res = summarizeAnalysisTrust(sample, { page: 1, pageSize: 2 });
    expect(res.totalCount).toBe(4);
    expect(res.totalAmount).toBe(2650.5);
    expect(res.groundingRatio).toBe(0.75);
    expect(res.tierCounts).toEqual({ verified_high: 1, needs_review: 1, low_confidence: 1, ungrounded: 1 });
    expect(res.totalPages).toBe(2);
    expect(res.pageItems.map((i) => i.id)).toEqual(["f-1", "f-2"]);
    expect(res.categoryMetrics.map((m) => m.category)).toEqual(["access", "billing"]);
    expect(res.trustWarnings).toHaveLength(2);
  });

  test("empty input returns zeroed aggregates without NaN", () => {
    const res = summarizeAnalysisTrust([]);
    expect(res.totalCount).toBe(0);
    expect(res.groundingRatio).toBe(0);
    expect(res.totalPages).toBe(0);
    expect(res.pageItems).toEqual([]);
    expect(res.trustWarnings).toEqual([]);
  });

  test("malformed inputs throw typed INVALID_INPUT errors", () => {
    expect(() => summarizeAnalysisTrust("bad" as unknown)).toThrow(AnalysisTrustError);
    expect(() => summarizeAnalysisTrust([{ ...sample[0], id: "  " }])).toThrow(/non-empty string/);
    expect(() => summarizeAnalysisTrust([{ ...sample[0], confidence: 1.2 }])).toThrow(/\[0, 1\]/);
    expect(() => summarizeAnalysisTrust([{ ...sample[0], confidence: Number.NaN }])).toThrow(/\[0, 1\]/);
    expect(() => summarizeAnalysisTrust(sample, { page: 0 })).toThrow(/positive integer/);
    expect(() => summarizeAnalysisTrust(sample, { minReviewConfidence: 0.9, minHighConfidence: 0.8 })).toThrow(/cannot exceed/);
  });

  test("boundary thresholds enforce exact confidence and citation rules", () => {
    const rows: FindingRecord[] = [
      { id: "b1", category: "c", summary: "s", confidence: 0.85, citedSources: ["s1"], verified: true },
      { id: "b2", category: "c", summary: "s", confidence: 0.849, citedSources: ["s1"], verified: true },
      { id: "b3", category: "c", summary: "s", confidence: 0.5, citedSources: ["s1"], verified: false },
      { id: "b4", category: "c", summary: "s", confidence: 0.499, citedSources: ["s1"], verified: false },
      { id: "b5", category: "c", summary: "s", confidence: 1.0, citedSources: ["  "], verified: true },
    ];
    expect(summarizeAnalysisTrust(rows).pageItems.map((i) => i.trustTier)).toEqual([
      "verified_high", "needs_review", "needs_review", "low_confidence", "ungrounded",
    ]);
  });

  test("sourceVerifier failures and timeouts raise typed errors", async () => {
    await expect(
      summarizeAnalysisWithSourceCheck(sample, { sourceVerifier: async () => { throw new Error("upstream down"); } })
    ).rejects.toMatchObject({ code: "VERIFIER_FAILED" });
    await expect(
      summarizeAnalysisWithSourceCheck(sample, { timeoutMs: 20, sourceVerifier: () => new Promise(() => {}) })
    ).rejects.toMatchObject({ code: "VERIFIER_TIMEOUT" });
    const downgraded = await summarizeAnalysisWithSourceCheck([sample[0]], { sourceVerifier: async () => ({ "doc://iam": false }) });
    expect(downgraded.tierCounts.verified_high).toBe(0);
    expect(downgraded.tierCounts.needs_review).toBe(1);
  });

  test("conservation invariants hold across large 5,000-row datasets", () => {
    const big: FindingRecord[] = Array.from({ length: 5000 }, (_, i) => ({
      id: `row-${i}`, category: `cat-${i % 10}`, summary: `Finding ${i}`,
      confidence: (i % 101) / 100, citedSources: i % 5 === 0 ? [] : [`src://${i}`],
      verified: i % 2 === 0, amount: 10.25,
    }));
    const res = summarizeAnalysisTrust(big, { page: 3, pageSize: 50 });
    expect(Object.values(res.tierCounts).reduce((a, b) => a + b, 0)).toBe(5000);
    expect(res.categoryMetrics.reduce((a, m) => a + m.count, 0)).toBe(5000);
    expect(res.totalAmount).toBe(51250);
    expect(res.pageItems.length).toBe(50);
    expect(res.totalPages).toBe(100);
  });
});
