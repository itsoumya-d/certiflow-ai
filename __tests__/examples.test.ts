import { execSync } from "child_process";
import * as path from "path";
import { runEnterpriseVerificationWorkflow } from "../examples/grc-verification";
import { runComplianceWorkflow } from "../examples/quickstart.mjs";

describe("CertiFlow AI Examples Suite", () => {
    it("executes enterprise TypeScript verification workflow successfully", () => {
        const result = runEnterpriseVerificationWorkflow();

        expect(result.entriesIngested).toBe(3);
        expect(result.chainValid).toBe(true);
        expect(result.merkleRoot).toHaveLength(64);
        expect(result.inclusionProofVerified).toBe(true);
        expect(result.tamperDetected).toBe(true);
        expect(result.totalSpendUsd).toBeGreaterThan(0);
    });

    it("executes standalone quickstart compliance workflow module", () => {
        const summary = runComplianceWorkflow();

        expect(summary.evidenceCount).toBe(3);
        expect(summary.chainValid).toBe(true);
        expect(summary.inclusionProofValid).toBe(true);
        expect(summary.tamperDetected).toBe(true);
        expect(summary.merkleRoot).toHaveLength(64);
        expect(summary.totalSpendUsd).toBeGreaterThan(0);
    });

    it("runs examples/quickstart.mjs via CLI and exits cleanly", () => {
        const scriptPath = path.resolve(__dirname, "../examples/quickstart.mjs");
        const stdout = execSync(`node "${scriptPath}"`, { encoding: "utf8" });

        expect(stdout).toContain("CertiFlow AI - Autonomous GRC Compliance & Evidence Ledger");
        expect(stdout).toContain("Auditor Verification Result: PASS");
        expect(stdout).toContain("Tampered Leaf Rejected: YES");
        expect(stdout).toContain("RESULT: All GRC Cryptographic Verification Steps Passed!");
    });
});
