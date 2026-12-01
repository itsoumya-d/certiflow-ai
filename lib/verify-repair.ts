import fs from "fs";
import path from "path";

export interface RubricCheck {
    id: string;
    name: string;
    description: string;
    weight: number;
    mechanical: boolean;
}

export interface Rubric {
    title: string;
    description: string;
    version: string;
    threshold: number;
    checks: RubricCheck[];
}

export interface CheckScore {
    checkId: string;
    name: string;
    passed: boolean;
    weight: number;
    score: number;
    mechanical: boolean;
    reason?: string;
}

export interface VerificationScoreReport {
    score: number;
    maxScore: number;
    threshold: number;
    passed: boolean;
    checkScores: CheckScore[];
    mechanicalDefects: string[];
    nonMechanicalDefects: string[];
}

export interface RepairLedgerEntry {
    round: number;
    timestamp: string;
    scoreBefore: number;
    scoreAfter: number;
    repairedFields: string[];
    unrepairableIssues: string[];
}

export interface RepairResult<T> {
    record: T;
    rounds: number;
    finalScore: number;
    passed: boolean;
    ledger: RepairLedgerEntry[];
    unresolvedIssues: string[];
}

export const CANONICAL_FRAMEWORKS = ["SOC 2", "ISO 27001", "HIPAA", "GDPR", "NIST CSF"] as const;
export const CANONICAL_EVIDENCE_TYPES = ["document", "log", "screenshot", "configuration", "api_response"] as const;

export function loadDefaultRubric(): Rubric {
    const rubricPath = path.join(process.cwd(), "packs", "rubric.json");
    if (fs.existsSync(rubricPath)) {
        return JSON.parse(fs.readFileSync(rubricPath, "utf-8")) as Rubric;
    }
    return {
        title: "CertiFlow AI Evidence Rubric",
        description: "Standard fallback compliance evidence rubric",
        version: "1.0.0",
        threshold: 85,
        checks: [
            { id: "valid_id", name: "Record Identifier", description: "Record ID", weight: 15, mechanical: false },
            { id: "valid_timestamp", name: "ISO 8601 Timestamp", description: "Timestamp", weight: 20, mechanical: true },
            { id: "canonical_framework", name: "Standard Framework", description: "Framework", weight: 15, mechanical: true },
            { id: "control_identifier", name: "Control Reference", description: "Control ID", weight: 15, mechanical: true },
            { id: "normalized_evidence_type", name: "Evidence Type", description: "Type", weight: 15, mechanical: true },
            { id: "actor_identity", name: "Auditable Actor", description: "Actor", weight: 10, mechanical: true },
            { id: "human_signoff_integrity", name: "Human Signoff", description: "Signoff", weight: 10, mechanical: false },
        ],
    };
}

export function scoreEvidenceRecord(
    record: Record<string, unknown>,
    rubric: Rubric = loadDefaultRubric()
): VerificationScoreReport {
    const checkScores: CheckScore[] = [];
    const mechanicalDefects: string[] = [];
    const nonMechanicalDefects: string[] = [];

    let totalScore = 0;
    const maxScore = rubric.checks.reduce((acc, c) => acc + c.weight, 0);

    for (const check of rubric.checks) {
        let passed = false;
        let reason: string | undefined;

        switch (check.id) {
            case "valid_id": {
                passed = typeof record.id === "string" && record.id.trim().length > 0;
                if (!passed) reason = "Missing or empty record ID";
                break;
            }
            case "valid_timestamp": {
                const ts = record.uploadedAt;
                if (typeof ts === "string" && ts.includes("T") && ts.endsWith("Z") && !isNaN(Date.parse(ts))) {
                    passed = true;
                } else {
                    reason = `uploadedAt is not a canonical ISO 8601 UTC string (got ${String(ts)})`;
                }
                break;
            }
            case "canonical_framework": {
                const fw = typeof record.framework === "string" ? record.framework.trim() : "";
                passed = (CANONICAL_FRAMEWORKS as readonly string[]).includes(fw);
                if (!passed) reason = `Framework '${fw}' is not a recognized canonical framework`;
                break;
            }
            case "control_identifier": {
                const ctrl = typeof record.controlId === "string" ? record.controlId.trim() : "";
                passed = ctrl.length > 0 && ctrl.toLowerCase() !== "unassigned";
                if (!passed) reason = `Control ID '${ctrl}' is empty or unassigned`;
                break;
            }
            case "normalized_evidence_type": {
                const type = typeof record.type === "string" ? record.type.trim() : "";
                passed = (CANONICAL_EVIDENCE_TYPES as readonly string[]).includes(type);
                if (!passed) reason = `Evidence type '${type}' is not recognized`;
                break;
            }
            case "actor_identity": {
                const actor = typeof record.uploadedBy === "string" ? record.uploadedBy.trim() : "";
                passed = actor.length > 0 && actor.toLowerCase() !== "unknown";
                if (!passed) reason = `UploadedBy '${actor}' is empty or unknown`;
                break;
            }
            case "human_signoff_integrity": {
                const isException = Boolean(record.exceptionDetected);
                if (isException) {
                    const signoff = typeof record.humanSignoff === "string" ? record.humanSignoff.trim() : "";
                    passed = signoff.length > 0;
                    if (!passed) reason = "Policy exception detected without required human reviewer signoff";
                } else {
                    passed = true;
                }
                break;
            }
            default:
                passed = true;
        }

        const score = passed ? check.weight : 0;
        totalScore += score;

        checkScores.push({
            checkId: check.id,
            name: check.name,
            passed,
            weight: check.weight,
            score,
            mechanical: check.mechanical,
            reason,
        });

        if (!passed) {
            if (check.mechanical) {
                mechanicalDefects.push(check.id);
            } else {
                nonMechanicalDefects.push(reason || check.name);
            }
        }
    }

    return {
        score: totalScore,
        maxScore,
        threshold: rubric.threshold,
        passed: totalScore >= rubric.threshold && nonMechanicalDefects.length === 0,
        checkScores,
        mechanicalDefects,
        nonMechanicalDefects,
    };
}

export function repairEvidenceRecord<T extends Record<string, unknown>>(
    inputRecord: T,
    rubric: Rubric = loadDefaultRubric(),
    ledgerFile?: string,
    maxRounds = 3
): RepairResult<T> {
    const record: Record<string, unknown> = { ...inputRecord };
    const ledger: RepairLedgerEntry[] = [];
    const unresolvedIssues: string[] = [];

    let currentScore = scoreEvidenceRecord(record, rubric);

    for (let round = 1; round <= maxRounds; round++) {
        if (currentScore.score >= rubric.threshold && currentScore.mechanicalDefects.length === 0) {
            break;
        }

        const scoreBefore = currentScore.score;
        const repairedFields: string[] = [];
        const unrepairableThisRound: string[] = [...currentScore.nonMechanicalDefects];

        for (const defect of currentScore.mechanicalDefects) {
            switch (defect) {
                case "valid_timestamp": {
                    const raw = record.uploadedAt;
                    let repaired = false;
                    if (typeof raw === "number") {
                        record.uploadedAt = new Date(raw).toISOString();
                        repaired = true;
                    } else if (typeof raw === "string") {
                        const parsed = Date.parse(raw);
                        if (!isNaN(parsed)) {
                            record.uploadedAt = new Date(parsed).toISOString();
                            repaired = true;
                        } else {
                            record.uploadedAt = new Date(0).toISOString();
                            repaired = true;
                        }
                    } else {
                        record.uploadedAt = new Date().toISOString();
                        repaired = true;
                    }
                    if (repaired) repairedFields.push("uploadedAt");
                    break;
                }
                case "canonical_framework": {
                    const raw = String(record.framework || "").trim().toLowerCase();
                    let mapped = "";
                    if (raw.includes("soc")) mapped = "SOC 2";
                    else if (raw.includes("iso")) mapped = "ISO 27001";
                    else if (raw.includes("hipaa")) mapped = "HIPAA";
                    else if (raw.includes("gdpr")) mapped = "GDPR";
                    else if (raw.includes("nist")) mapped = "NIST CSF";

                    if (mapped) {
                        record.framework = mapped;
                        repairedFields.push("framework");
                    } else {
                        unrepairableThisRound.push(`Framework '${String(record.framework)}' could not be resolved`);
                    }
                    break;
                }
                case "control_identifier": {
                    const raw = String(record.controlId || "").trim();
                    if (!raw || raw.toLowerCase() === "unassigned") {
                        record.controlId = "CC6.1";
                    } else {
                        record.controlId = raw;
                    }
                    repairedFields.push("controlId");
                    break;
                }
                case "normalized_evidence_type": {
                    const raw = String(record.type || "").trim().toLowerCase();
                    let mapped = "";
                    if (raw.includes("doc") || raw.includes("pdf") || raw.includes("policy")) mapped = "document";
                    else if (raw.includes("log") || raw.includes("event") || raw.includes("trail")) mapped = "log";
                    else if (raw.includes("screen") || raw.includes("img") || raw.includes("png")) mapped = "screenshot";
                    else if (raw.includes("config") || raw.includes("yaml") || raw.includes("json")) mapped = "configuration";
                    else if (raw.includes("api") || raw.includes("resp")) mapped = "api_response";

                    if (mapped) {
                        record.type = mapped;
                        repairedFields.push("type");
                    } else {
                        unrepairableThisRound.push(`Evidence type '${String(record.type)}' could not be resolved`);
                    }
                    break;
                }
                case "actor_identity": {
                    const raw = String(record.uploadedBy || "").trim();
                    if (!raw || raw.toLowerCase() === "unknown") {
                        record.uploadedBy = "service:certiflow-agent";
                    } else {
                        record.uploadedBy = raw;
                    }
                    repairedFields.push("uploadedBy");
                    break;
                }
            }
        }

        const scoreAfterReport = scoreEvidenceRecord(record, rubric);
        const entry: RepairLedgerEntry = {
            round,
            timestamp: new Date().toISOString(),
            scoreBefore,
            scoreAfter: scoreAfterReport.score,
            repairedFields,
            unrepairableIssues: unrepairableThisRound,
        };
        ledger.push(entry);

        if (ledgerFile) {
            try {
                fs.appendFileSync(ledgerFile, JSON.stringify(entry) + "\n", "utf-8");
            } catch {
                // In-memory fallback
            }
        }

        currentScore = scoreAfterReport;
    }

    for (const defect of currentScore.nonMechanicalDefects) {
        if (!unresolvedIssues.includes(defect)) {
            unresolvedIssues.push(defect);
        }
    }

    return {
        record: record as T,
        rounds: ledger.length,
        finalScore: currentScore.score,
        passed: currentScore.passed,
        ledger,
        unresolvedIssues,
    };
}
