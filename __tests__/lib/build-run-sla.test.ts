import { BuildRunSlaError, DEFAULT_SLA_POLICY, evaluateBuildRunSla, type IncidentRecord, type Severity } from "@/lib/build-run-sla";

describe("Build-and-Run SLA Audit", () => {
  const now = "2026-12-29T10:00:00.000Z";
  const healthy: IncidentRecord = {
    id: "INC-101", service: "tender-api", severity: "P2", tier: "L2", status: "resolved",
    openedAt: "2026-12-29T08:00:00.000Z", acknowledgedAt: "2026-12-29T08:20:00.000Z",
    resolvedAt: "2026-12-29T09:30:00.000Z", owner: "oncall-api",
    runbookRef: "docs/runbooks/tender-api.md", changeRef: "CHG-42", dependenciesAssessed: true,
  };

  it("evaluates normal healthy and breached incidents across all 5 controls", () => {
    const breached: IncidentRecord = {
      id: "INC-102", service: "billing-sync", severity: "P1", tier: "L3", status: "open",
      openedAt: "2026-12-29T07:00:00.000Z", changeRef: "CHG-43", dependenciesAssessed: false,
    };
    const r = evaluateBuildRunSla([healthy, breached], {
      nowIso: now,
      dependencyLoader: (s) => (s === "billing-sync" ? ["invoice-worker", "audit-log"] : []),
    });
    expect(r.controlsChecked).toBe(5);
    expect(r.totalChecks).toBe(10);
    expect(r.passedControls).toBe(5);
    expect(r.failedControls).toBe(5);
    expect(r.breachedIds).toEqual(["INC-102"]);
    expect(r.escalations).toContain("INC-102");
    expect(r.affectedDependencies["INC-102"]).toEqual(["invoice-worker", "audit-log"]);
    expect(r.findings.filter((f) => !f.passed).every((f) => Boolean(f.why && f.nextAction))).toBe(true);
  });

  it("rejects empty input with EMPTY_INPUT", () => {
    expect(() => evaluateBuildRunSla([], { nowIso: now })).toThrow(BuildRunSlaError);
    try { evaluateBuildRunSla([], { nowIso: now }); } catch (e) { expect((e as BuildRunSlaError).code).toBe("EMPTY_INPUT"); }
  });

  it("rejects malformed timestamps, severities, and out-of-order ranges", () => {
    expect(() => evaluateBuildRunSla([{ ...healthy, acknowledgedAt: "2026-12-29T07:50:00.000Z" }], { nowIso: now })).toThrow(/out of order/);
    expect(() => evaluateBuildRunSla([{ ...healthy, openedAt: "bad-date" }], { nowIso: now })).toThrow(/unparseable/);
    expect(() => evaluateBuildRunSla([{ ...healthy, severity: "P9" as Severity }], { nowIso: now })).toThrow(/invalid severity/);
  });

  it("passes at exact SLA boundary and fails at target + 1 minute", () => {
    const ok: IncidentRecord = {
      ...healthy, id: "INC-BND-OK", severity: "P1", tier: "L3",
      openedAt: "2026-12-29T08:00:00.000Z", acknowledgedAt: "2026-12-29T08:15:00.000Z", resolvedAt: "2026-12-29T10:00:00.000Z",
    };
    const over: IncidentRecord = { ...ok, id: "INC-BND-FAIL", acknowledgedAt: "2026-12-29T08:16:00.000Z", resolvedAt: "2026-12-29T10:01:00.000Z" };
    expect(evaluateBuildRunSla([ok], { nowIso: now }).breachedIds).toEqual([]);
    const failR = evaluateBuildRunSla([over], { nowIso: now });
    expect(failR.breachedIds).toEqual(["INC-BND-FAIL"]);
    expect(failR.findings.filter((f) => !f.passed).map((f) => f.controlId)).toEqual(["SLA_RESPONSE", "SLA_RESOLUTION"]);
  });

  it("wraps failing or invalid dependencyLoader responses in SOURCE_ERROR", () => {
    const run = (loader: (s: string) => string[]) => {
      try {
        evaluateBuildRunSla([healthy], { nowIso: now, dependencyLoader: loader });
        fail("Expected SOURCE_ERROR");
      } catch (e) {
        expect((e as BuildRunSlaError).code).toBe("SOURCE_ERROR");
        expect((e as BuildRunSlaError).message).toContain("tender-api");
      }
    };
    run(() => { throw new Error("catalog timeout"); });
    run(() => "bad" as unknown as string[]);
  });

  it("rejects invalid SLA policies with INVALID_POLICY", () => {
    const bad = { ...DEFAULT_SLA_POLICY, P4: { responseMinutes: 0, resolutionMinutes: 60 } };
    try { evaluateBuildRunSla([healthy], { nowIso: now, policy: bad }); fail("Expected INVALID_POLICY"); }
    catch (e) { expect((e as BuildRunSlaError).code).toBe("INVALID_POLICY"); }
  });

  it("preserves conservation and bounds invariants across 20 synthetic queues", () => {
    const sevs: Severity[] = ["P1", "P2", "P3", "P4"];
    const tiers = ["L1", "L2", "L3"] as const;
    for (let i = 0; i < 20; i++) {
      const qs: IncidentRecord[] = Array.from({ length: (i % 5) + 1 }, (_, k) => ({
        id: `INC-${i}-${k}`, service: `svc-${k}`, severity: sevs[(i + k) % 4], tier: tiers[(i + k) % 3],
        status: k % 2 === 0 ? "resolved" : "open", openedAt: "2026-12-29T08:00:00.000Z",
        acknowledgedAt: k % 2 === 0 ? "2026-12-29T08:10:00.000Z" : undefined,
        resolvedAt: k % 2 === 0 ? "2026-12-29T09:00:00.000Z" : undefined,
        owner: k % 3 === 0 ? "oncall-team" : undefined, runbookRef: k % 2 === 0 ? `docs/runbooks/svc-${k}.md` : undefined,
      }));
      const r = evaluateBuildRunSla(qs, { nowIso: now });
      expect(r.controlsChecked).toBe(5);
      expect(r.passedControls + r.failedControls).toBe(r.totalChecks);
      expect(r.totalChecks).toBe(qs.length * 5);
      expect(r.complianceRate).toBeGreaterThanOrEqual(0);
      expect(r.complianceRate).toBeLessThanOrEqual(1);
    }
  });
});
