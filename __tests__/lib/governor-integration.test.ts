/** @jest-environment node */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { MerkleLedger } from "@/lib/merkle-ledger";
import {
    ingestGovernorVerdicts,
    parseGovernorVerdicts,
    runGovernorCli,
} from "@/integrations/gcp-workspace-identity-governor/adapter";

describe("integrations/gcp-workspace-identity-governor adapter", () => {
    const fixturePath = resolve(
        process.cwd(),
        "integrations/gcp-workspace-identity-governor/fixtures/governor-audit-output.json"
    );
    const loadFixture = () => parseGovernorVerdicts(JSON.parse(readFileSync(fixturePath, "utf8")));

    it("ingests the 4-jurisdiction fixture into MerkleLedger with valid inclusion proofs", () => {
        const verdicts = loadFixture();
        const ledger = new MerkleLedger();
        const summary = ingestGovernorVerdicts(verdicts, ledger, "2026-12-22T00:00:00.000Z");

        expect(summary.recordsIn).toBe(4);
        expect(summary.appended).toBe(4);
        expect(summary.skippedDuplicates).toBe(0);
        expect(summary.compliant).toBe(3);
        expect(summary.violations).toBe(1);
        expect(summary.chainValid).toBe(true);
        expect(summary.proofs).toHaveLength(4);
        for (const item of summary.proofs) {
            expect(MerkleLedger.verifyInclusion(item.proof.leaf, item.proof)).toBe(true);
        }
    });

    it("is idempotent when the same governor verdicts are replayed", () => {
        const verdicts = loadFixture();
        const ledger = new MerkleLedger();
        const first = ingestGovernorVerdicts(verdicts, ledger, "2026-12-22T00:00:00.000Z");
        const second = ingestGovernorVerdicts(verdicts, ledger, "2026-12-22T00:05:00.000Z");

        expect(first.appended).toBe(4);
        expect(second.appended).toBe(0);
        expect(second.skippedDuplicates).toBe(4);
        expect(ledger.size).toBe(4);
        expect(second.root).toBe(first.root);
    });

    it("consumes public JSON stdout from an external governor CLI command", async () => {
        const sample = loadFixture().slice(0, 1);
        const verdicts = await runGovernorCli(process.execPath, [
            "-e",
            `process.stdout.write(${JSON.stringify(JSON.stringify(sample))})`,
        ]);
        expect(verdicts).toHaveLength(1);
        expect(verdicts[0].jurisdiction).toBe("gb");
    });

    it("rejects malformed schemas and non-zero CLI exits", async () => {
        expect(() => parseGovernorVerdicts([{ jurisdiction: "gb" }])).toThrow();
        await expect(runGovernorCli("", [])).rejects.toThrow("must not be empty");
        await expect(
            runGovernorCli(process.execPath, ["-e", "process.stderr.write('boom'); process.exit(2);"])
        ).rejects.toThrow("boom");
    });
});
