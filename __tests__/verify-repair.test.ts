import fs from "fs";
import path from "path";
import {
    loadDefaultRubric,
    repairEvidenceRecord,
    scoreEvidenceRecord,
} from "../lib/verify-repair";

describe("Verify and Repair Loop for Compliance Evidence", () => {
    const tmpLedger = path.join(process.cwd(), "results", "test-repair-ledger.jsonl");

    afterEach(() => {
        if (fs.existsSync(tmpLedger)) {
            fs.unlinkSync(tmpLedger);
        }
    });

    test("1. Normal case: valid evidence record scores 100/100 and passes verification", () => {
        const validRecord = {
            id: "ev-prod-001",
            controlId: "CC6.1",
            framework: "SOC 2",
            type: "log",
            uploadedAt: "2026-12-01T06:00:00.000Z",
            uploadedBy: "compliance-bot@certiflow.ai",
        };

        const result = scoreEvidenceRecord(validRecord);
        expect(result.score).toBe(100);
        expect(result.passed).toBe(true);
        expect(result.mechanicalDefects).toHaveLength(0);
        expect(result.nonMechanicalDefects).toHaveLength(0);
    });

    test("2. Broken fixture with mechanical defects scores below threshold (< 50)", () => {
        const brokenRecord = {
            id: "ev-broken-002",
            controlId: "  Unassigned  ",
            framework: "soc2-type2",
            type: "pdf_doc",
            uploadedAt: 1733036400000, // Epoch millis instead of ISO string
            uploadedBy: "unknown",
        };

        const initialScore = scoreEvidenceRecord(brokenRecord);
        expect(initialScore.score).toBeLessThan(50);
        expect(initialScore.passed).toBe(false);
        expect(initialScore.mechanicalDefects).toEqual(
            expect.arrayContaining(["valid_timestamp", "canonical_framework", "control_identifier", "normalized_evidence_type", "actor_identity"])
        );
    });

    test("3. Broken fixture goes through repair, passes threshold (>= 85) and writes ledger", () => {
        const brokenRecord = {
            id: "ev-repair-003",
            controlId: "  Unassigned  ",
            framework: "soc2",
            type: "policy-document",
            uploadedAt: "2026-11-28 14:30:00", // Non-canonical date format
            uploadedBy: "unknown",
        };

        const repairResult = repairEvidenceRecord(brokenRecord, loadDefaultRubric(), tmpLedger);

        expect(repairResult.passed).toBe(true);
        expect(repairResult.finalScore).toBeGreaterThanOrEqual(85);
        expect(repairResult.rounds).toBeGreaterThanOrEqual(1);
        expect(repairResult.record.framework).toBe("SOC 2");
        expect(repairResult.record.type).toBe("document");
        expect(repairResult.record.controlId).toBe("CC6.1");
        expect(repairResult.record.uploadedBy).toBe("service:certiflow-agent");
        expect(repairResult.record.uploadedAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);

        // Verify JSONL ledger output
        expect(fs.existsSync(tmpLedger)).toBe(true);
        const lines = fs.readFileSync(tmpLedger, "utf-8").trim().split("\n");
        expect(lines.length).toBe(repairResult.rounds);
        const firstEntry = JSON.parse(lines[0]);
        expect(firstEntry.round).toBe(1);
        expect(firstEntry.scoreBefore).toBeLessThan(85);
        expect(firstEntry.scoreAfter).toBeGreaterThanOrEqual(85);
    });

    test("4. Fixture with non-mechanical fault is reported for human review and left alone", () => {
        const nonMechanicalBroken = {
            id: "ev-audit-004",
            controlId: "CC6.8",
            framework: "HIPAA",
            type: "configuration",
            uploadedAt: "2026-12-01T00:00:00.000Z",
            uploadedBy: "auditor@certiflow.ai",
            exceptionDetected: true, // Requires human signoff
            humanSignoff: "", // Missing signoff
        };

        const repairResult = repairEvidenceRecord(nonMechanicalBroken);

        expect(repairResult.passed).toBe(false);
        expect(repairResult.unresolvedIssues).toEqual(
            expect.arrayContaining(["Policy exception detected without required human reviewer signoff"])
        );
        // Ensure the engine did not fabricate a fake human signature
        expect(repairResult.record.humanSignoff).toBe("");
    });

    test("5. Boundary value: repair stops strictly after at most maxRounds (3)", () => {
        const unrepairable = {
            id: "", // Non-mechanical missing ID
            controlId: "Unassigned",
            framework: "unrecognized-custom-framework-xyz",
            type: "unrecognized-alien-data",
            uploadedAt: "invalid-date",
            uploadedBy: "unknown",
        };

        const result = repairEvidenceRecord(unrepairable, loadDefaultRubric(), undefined, 3);
        expect(result.rounds).toBeLessThanOrEqual(3);
        expect(result.passed).toBe(false);
        expect(result.unresolvedIssues.length).toBeGreaterThan(0);
    });

    test("6. Invariant property: valid fields are preserved and timestamps are normalized to ISO UTC", () => {
        const record: Record<string, unknown> = {
            id: "ev-immutable-006",
            controlId: "A.12.1.2",
            framework: "iso-27001",
            type: "log_trail",
            uploadedAt: 1733036400000,
            uploadedBy: "security-team",
            customMetadata: { sensitive: false, cluster: "us-east-1" },
        };

        const result = repairEvidenceRecord(record);
        expect(result.record.id).toBe("ev-immutable-006");
        expect(result.record.controlId).toBe("A.12.1.2");
        expect(result.record.customMetadata).toEqual({ sensitive: false, cluster: "us-east-1" });
        expect(result.record.framework).toBe("ISO 27001");
        expect(result.record.type).toBe("log");
        const repairedTs = String(result.record.uploadedAt);
        expect(repairedTs.endsWith("Z")).toBe(true);
    });
});
