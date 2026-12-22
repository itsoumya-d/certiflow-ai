import { execFile } from "node:child_process";
import { z } from "zod";
import { MerkleLedger, sha256Hex, type InclusionProof } from "../../lib/merkle-ledger";

export const governorVerdictSchema = z.object({
    jurisdiction: z.string().trim().min(2).max(16),
    rule_id: z.string().trim().min(1),
    compliant: z.boolean(),
    required_min_days: z.number().int().nonnegative().nullable().optional(),
    max_reporting_window_hours: z.number().int().nonnegative().nullable().optional(),
    configured_days: z.number().int().nonnegative(),
    configured_reporting_hours: z.number().int().nonnegative().nullable().optional(),
    source_url: z.string().trim().min(1).optional(),
    action: z.string().trim().min(1),
});

export type GovernorVerdict = z.infer<typeof governorVerdictSchema>;

const governorOutputSchema = z.union([
    z.array(governorVerdictSchema).min(1),
    governorVerdictSchema.transform((v) => [v]),
]);

export interface GovernorIngestSummary {
    recordsIn: number;
    appended: number;
    skippedDuplicates: number;
    compliant: number;
    violations: number;
    root: string;
    chainValid: boolean;
    proofs: Array<{ id: string; proof: InclusionProof }>;
}

export function verdictId(verdict: GovernorVerdict): string {
    const key = [
        verdict.jurisdiction.toLowerCase(),
        verdict.rule_id,
        verdict.configured_days,
        verdict.configured_reporting_hours ?? "none",
        verdict.action,
    ].join(":");
    return `gov-${sha256Hex(key).slice(0, 16)}`;
}

export function parseGovernorVerdicts(raw: unknown): GovernorVerdict[] {
    return governorOutputSchema.parse(raw);
}

export function runGovernorCli(
    command: string,
    args: string[],
    timeoutMs: number = 10_000
): Promise<GovernorVerdict[]> {
    if (!command.trim()) {
        return Promise.reject(new Error("Governor CLI command must not be empty"));
    }
    if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
        return Promise.reject(new Error("timeoutMs must be a positive number"));
    }

    return new Promise((resolve, reject) => {
        execFile(command, args, { timeout: timeoutMs, maxBuffer: 2 * 1024 * 1024 }, (err, stdout, stderr) => {
            if (err) {
                reject(new Error(`Governor CLI failed: ${stderr?.trim() || err.message}`));
                return;
            }
            try {
                resolve(parseGovernorVerdicts(JSON.parse(stdout)));
            } catch (parseErr) {
                reject(new Error(`Invalid JSON from governor CLI: ${parseErr instanceof Error ? parseErr.message : String(parseErr)}`));
            }
        });
    });
}

export function ingestGovernorVerdicts(
    verdicts: GovernorVerdict[],
    ledger: MerkleLedger = new MerkleLedger(),
    collectedAt: string = new Date().toISOString()
): GovernorIngestSummary {
    const seenIds = new Set(ledger.records.map((r) => r.id));
    let appended = 0;
    let skippedDuplicates = 0;
    let compliant = 0;
    let violations = 0;
    const proofs: Array<{ id: string; proof: InclusionProof }> = [];

    for (const verdict of verdicts) {
        if (verdict.compliant) compliant += 1;
        else violations += 1;

        const id = verdictId(verdict);
        if (seenIds.has(id)) {
            skippedDuplicates += 1;
            continue;
        }
        seenIds.add(id);

        const record = ledger.append({
            id,
            controlId: verdict.rule_id,
            framework: `governor-${verdict.jurisdiction.toLowerCase()}`,
            collectedAt,
            collectedBy: "gcp-workspace-identity-governor",
            evidenceType: "iam-logging-verdict",
            payload: verdict,
        });
        appended += 1;
        proofs.push({ id: record.id, proof: ledger.inclusionProof(record.index) });
    }

    const verification = ledger.verifyChain();
    return {
        recordsIn: verdicts.length,
        appended,
        skippedDuplicates,
        compliant,
        violations,
        root: verification.root,
        chainValid: verification.valid,
        proofs,
    };
}
