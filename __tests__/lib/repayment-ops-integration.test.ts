/** @jest-environment node */
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { MerkleLedger } from "@/lib/merkle-ledger";
import {
    fetchRepaymentOpsState,
    ingestRepaymentEvents,
    parseRepaymentSnapshot,
} from "@/integrations/intercoll-repayment-ops/adapter";

describe("integrations/intercoll-repayment-ops adapter", () => {
    const fixturePath = resolve(
        process.cwd(),
        "integrations/intercoll-repayment-ops/fixtures/repayment-ops-snapshot.json"
    );
    const loadFixture = () => parseRepaymentSnapshot(JSON.parse(readFileSync(fixturePath, "utf8")));

    it("ingests the 4-event fixture into MerkleLedger with valid inclusion proofs and flags protected accounts", () => {
        const snapshot = loadFixture();
        const ledger = new MerkleLedger();
        const summary = ingestRepaymentEvents(snapshot, ledger);

        expect(summary.recordsIn).toBe(4);
        expect(summary.appended).toBe(4);
        expect(summary.skippedDuplicates).toBe(0);
        expect(summary.protectedAccounts).toEqual(["DM-2087", "DM-3311"]);
        expect(summary.chainValid).toBe(true);
        expect(summary.proofs).toHaveLength(4);
        for (const item of summary.proofs) {
            expect(MerkleLedger.verifyInclusion(item.proof.leaf, item.proof)).toBe(true);
        }
    });

    it("is idempotent when the same repayment-ops audit events are replayed", () => {
        const snapshot = loadFixture();
        const ledger = new MerkleLedger();
        const first = ingestRepaymentEvents(snapshot, ledger);
        const second = ingestRepaymentEvents(snapshot, ledger);

        expect(first.appended).toBe(4);
        expect(second.appended).toBe(0);
        expect(second.skippedDuplicates).toBe(4);
        expect(ledger.size).toBe(4);
        expect(second.root).toBe(first.root);
    });

    it("fetches public /health, /api/accounts, and /api/audit endpoints over HTTP", async () => {
        const fixture = loadFixture();
        const seen: string[] = [];
        const server = createServer((req, res) => {
            const url = req.url ?? "/";
            seen.push(url);
            res.setHeader("Content-Type", "application/json");
            if (url === "/health") {
                res.end(JSON.stringify(fixture.health));
            } else if (url.startsWith("/api/accounts?country=de")) {
                res.end(JSON.stringify(fixture.accounts));
            } else if (url === "/api/audit") {
                res.end(JSON.stringify(fixture.audit));
            } else {
                res.statusCode = 404;
                res.end(JSON.stringify({ error: "not found" }));
            }
        });

        await new Promise<void>((resolveListen) => server.listen(0, "127.0.0.1", resolveListen));
        try {
            const addr = server.address();
            if (!addr || typeof addr === "string") {
                throw new Error("Expected TCP server address");
            }
            const fetched = await fetchRepaymentOpsState(`http://127.0.0.1:${addr.port}`, "de");
            expect(fetched.audit).toHaveLength(4);
            expect(seen).toEqual(["/health", "/api/accounts?country=de", "/api/audit"]);
        } finally {
            await new Promise<void>((resolveClose) => server.close(() => resolveClose()));
        }
    });

    it("rejects malformed snapshots, invalid base URLs, and failing HTTP endpoints", async () => {
        expect(() => parseRepaymentSnapshot({ health: { status: "down" } })).toThrow();
        await expect(fetchRepaymentOpsState("ftp://invalid")).rejects.toThrow("http(s)");
        await expect(fetchRepaymentOpsState("http://127.0.0.1:9", "de", 300)).rejects.toThrow();
    });

    it("handles empty audit streams cleanly", () => {
        const fixture = loadFixture();
        const summary = ingestRepaymentEvents({ ...fixture, audit: [] });
        expect(summary.recordsIn).toBe(0);
        expect(summary.appended).toBe(0);
        expect(summary.skippedDuplicates).toBe(0);
        expect(summary.chainValid).toBe(true);
    });
});
