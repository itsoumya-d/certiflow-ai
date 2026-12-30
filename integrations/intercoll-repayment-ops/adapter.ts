import { z } from "zod";
import { MerkleLedger, sha256Hex, type InclusionProof } from "../../lib/merkle-ledger";

const PROTECTED_HARDSHIP_STATUSES = new Set(["BreathingSpace", "FinancialHardship", "Vulnerability"]);

export const healthSchema = z.object({
    status: z.literal("ok"),
});

export const accountSummarySchema = z.object({
    accountId: z.string().trim().min(1),
    balance: z.number().finite(),
    arrears: z.number().finite(),
    hardship: z.enum(["None", "BreathingSpace", "FinancialHardship", "Vulnerability"]),
    hasActivePlan: z.boolean(),
    daysSinceContact: z.number().int().nonnegative(),
    nextAction: z.string().trim().min(1),
});

export const auditEventSchema = z.object({
    accountId: z.string().trim().min(1),
    action: z.string().trim().min(1),
    detail: z.string().trim().min(1),
    at: z.string().trim().min(1),
});

export const repaymentSnapshotSchema = z.object({
    health: healthSchema,
    accounts: z.array(accountSummarySchema),
    audit: z.array(auditEventSchema),
});

export type RepaymentAccountSummary = z.infer<typeof accountSummarySchema>;
export type RepaymentAuditEvent = z.infer<typeof auditEventSchema>;
export type RepaymentOpsSnapshot = z.infer<typeof repaymentSnapshotSchema>;

export interface RepaymentIngestSummary {
    recordsIn: number;
    appended: number;
    skippedDuplicates: number;
    protectedAccounts: string[];
    root: string;
    chainValid: boolean;
    proofs: Array<{ id: string; proof: InclusionProof }>;
}

export function eventId(event: RepaymentAuditEvent): string {
    const key = [event.accountId, event.action, event.detail, event.at].join("|");
    return `rep-${sha256Hex(key).slice(0, 16)}`;
}

export function parseRepaymentSnapshot(raw: unknown): RepaymentOpsSnapshot {
    return repaymentSnapshotSchema.parse(raw);
}

async function fetchJson(url: string, timeoutMs: number): Promise<unknown> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
        const res = await fetch(url, {
            headers: { Accept: "application/json" },
            signal: controller.signal,
        });
        if (!res.ok) {
            throw new Error(`intercoll-repayment-ops HTTP ${res.status} for ${url}`);
        }
        return await res.json();
    } finally {
        clearTimeout(timer);
    }
}

export async function fetchRepaymentOpsState(
    baseUrl: string,
    country: string = "nz",
    timeoutMs: number = 5_000
): Promise<RepaymentOpsSnapshot> {
    const trimmed = baseUrl.trim().replace(/\/+$/, "");
    if (!trimmed || !/^https?:\/\//.test(trimmed)) {
        throw new Error("baseUrl must be an http(s) URL");
    }
    const cc = country.trim().toLowerCase();
    if (!cc) {
        throw new Error("country must be a non-empty code");
    }
    if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
        throw new Error("timeoutMs must be a positive number");
    }

    const health = await fetchJson(`${trimmed}/health`, timeoutMs);
    const accounts = await fetchJson(`${trimmed}/api/accounts?country=${encodeURIComponent(cc)}`, timeoutMs);
    const audit = await fetchJson(`${trimmed}/api/audit`, timeoutMs);
    return parseRepaymentSnapshot({ health, accounts, audit });
}

export function ingestRepaymentEvents(
    snapshot: RepaymentOpsSnapshot,
    ledger: MerkleLedger = new MerkleLedger()
): RepaymentIngestSummary {
    const parsed = parseRepaymentSnapshot(snapshot);
    const protectedAccounts = parsed.accounts
        .filter((a) => PROTECTED_HARDSHIP_STATUSES.has(a.hardship))
        .map((a) => a.accountId)
        .sort();
    const protectedSet = new Set(protectedAccounts);

    const seenIds = new Set(ledger.records.map((r) => r.id));
    let appended = 0;
    let skippedDuplicates = 0;
    const proofs: Array<{ id: string; proof: InclusionProof }> = [];

    for (const evt of parsed.audit) {
        const id = eventId(evt);
        if (seenIds.has(id)) {
            skippedDuplicates += 1;
            continue;
        }
        seenIds.add(id);

        const record = ledger.append({
            id,
            controlId: evt.action,
            framework: "intercoll-repayment-ops",
            collectedAt: evt.at,
            collectedBy: "intercoll-repayment-ops",
            evidenceType: protectedSet.has(evt.accountId) ? "protected-account-audit" : "account-audit",
            payload: { ...evt, protectedAccount: protectedSet.has(evt.accountId) },
        });
        appended += 1;
        proofs.push({ id: record.id, proof: ledger.inclusionProof(record.index) });
    }

    const verification = ledger.verifyChain();
    return {
        recordsIn: parsed.audit.length,
        appended,
        skippedDuplicates,
        protectedAccounts,
        root: verification.root,
        chainValid: verification.valid,
        proofs,
    };
}
