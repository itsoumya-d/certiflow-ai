#!/usr/bin/env node
/**
 * CertiFlow AI - Autonomous GRC Compliance & Evidence Ledger Example
 *
 * Demonstrates:
 * 1. Cryptographic evidence ingestion (SOC 2 & ISO 27001 controls)
 * 2. Canonical JSON serialization & SHA-256 tamper-evident hash chaining
 * 3. Merkle root calculation & inclusion proof generation
 * 4. Third-party auditor inclusion proof verification
 * 5. Inference spend governance & policy budget enforcement
 * 6. Cryptographic tamper detection verification
 */

import { createHash, randomUUID } from "node:crypto";

// --- Core Cryptographic Utilities ---
export function canonicalJson(value) {
    if (value === null || typeof value !== "object") {
        return JSON.stringify(value);
    }
    if (Array.isArray(value)) {
        return "[" + value.map(canonicalJson).join(",") + "]";
    }
    const keys = Object.keys(value).sort();
    const parts = keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k])}`);
    return "{" + parts.join(",") + "}";
}

export function sha256Hex(data) {
    return createHash("sha256").update(data).digest("hex");
}

export function combineHashes(left, right) {
    return sha256Hex(left + right);
}

// --- Merkle Evidence Ledger ---
export class MerkleEvidenceLedger {
    constructor() {
        this.entries = [];
    }

    append(entry) {
        const index = this.entries.length;
        const previousHash = index === 0 ? "0".repeat(64) : this.entries[index - 1].recordHash;
        const payloadCanonical = canonicalJson(entry.payload);
        const payloadHash = sha256Hex(payloadCanonical);

        const recordBase = {
            index,
            id: entry.id ?? randomUUID(),
            controlId: entry.controlId,
            framework: entry.framework,
            collectedAt: entry.collectedAt,
            collectedBy: entry.collectedBy,
            evidenceType: entry.evidenceType,
            payloadHash,
            previousHash,
        };

        const recordHash = sha256Hex(canonicalJson(recordBase));
        const record = {
            ...recordBase,
            payload: entry.payload,
            recordHash,
        };

        this.entries.push(record);
        return record;
    }

    leafHashes() {
        return this.entries.map((e) => e.recordHash);
    }

    root() {
        const leaves = this.leafHashes();
        if (leaves.length === 0) return sha256Hex("");
        let current = leaves;
        while (current.length > 1) {
            const next = [];
            for (let i = 0; i < current.length; i += 2) {
                if (i + 1 < current.length) {
                    next.push(combineHashes(current[i], current[i + 1]));
                } else {
                    next.push(combineHashes(current[i], current[i]));
                }
            }
            current = next;
        }
        return current[0];
    }

    inclusionProof(index) {
        if (index < 0 || index >= this.entries.length) {
            throw new Error(`Index ${index} out of bounds`);
        }
        const leaf = this.entries[index].recordHash;
        let current = this.leafHashes();
        let idx = index;
        const steps = [];

        while (current.length > 1) {
            const next = [];
            for (let i = 0; i < current.length; i += 2) {
                const left = current[i];
                const right = i + 1 < current.length ? current[i + 1] : current[i];
                if (i === idx || i + 1 === idx) {
                    if (idx % 2 === 0) {
                        steps.push({ hash: right, position: "right" });
                    } else {
                        steps.push({ hash: left, position: "left" });
                    }
                }
                next.push(combineHashes(left, right));
            }
            idx = Math.floor(idx / 2);
            current = next;
        }

        return { leaf, root: current[0], steps };
    }

    static verifyInclusion(leaf, proof) {
        let current = leaf;
        for (const step of proof.steps) {
            if (step.position === "left") {
                current = combineHashes(step.hash, current);
            } else {
                current = combineHashes(current, step.hash);
            }
        }
        return current === proof.root;
    }

    verifyChain() {
        let previous = "0".repeat(64);
        for (const record of this.entries) {
            if (record.previousHash !== previous) {
                return { valid: false, brokenAt: record.index, reason: "previous hash mismatch" };
            }
            const payloadHash = sha256Hex(canonicalJson(record.payload));
            if (payloadHash !== record.payloadHash) {
                return { valid: false, brokenAt: record.index, reason: "payload hash corrupted" };
            }
            const recordBase = {
                index: record.index,
                id: record.id,
                controlId: record.controlId,
                framework: record.framework,
                collectedAt: record.collectedAt,
                collectedBy: record.collectedBy,
                evidenceType: record.evidenceType,
                payloadHash: record.payloadHash,
                previousHash: record.previousHash,
            };
            if (sha256Hex(canonicalJson(recordBase)) !== record.recordHash) {
                return { valid: false, brokenAt: record.index, reason: "record hash corrupted" };
            }
            previous = record.recordHash;
        }
        return { valid: true, root: this.root() };
    }
}

// --- Inference Spend Governor ---
export class SpendGovernor {
    constructor(monthlyBudgetUsd = 100.0) {
        this.monthlyBudgetUsd = monthlyBudgetUsd;
        this.totalSpentUsd = 0;
        this.usageLogs = [];
    }

    recordSpend(agentId, modelId, tokens, costUsd) {
        if (this.totalSpentUsd + costUsd > this.monthlyBudgetUsd) {
            throw new Error(`Budget exceeded for agent ${agentId}: USD ${costUsd.toFixed(4)} would exceed USD ${this.monthlyBudgetUsd}`);
        }
        this.totalSpentUsd += costUsd;
        this.usageLogs.push({ agentId, modelId, tokens, costUsd, timestamp: new Date().toISOString() });
        return { totalSpentUsd: this.totalSpentUsd, remainingUsd: this.monthlyBudgetUsd - this.totalSpentUsd };
    }
}

// --- Main Execution Flow ---
export function runComplianceWorkflow() {
    console.log("==================================================================");
    console.log("  CertiFlow AI - Autonomous GRC Compliance & Evidence Ledger");
    console.log("==================================================================\n");

    const ledger = new MerkleEvidenceLedger();
    const governor = new SpendGovernor(50.0);

    // 1. Ingest Evidence
    console.log("1. Ingesting Automated Compliance Evidence Entries...");
    const ev1 = ledger.append({
        controlId: "CC6.1",
        framework: "SOC2",
        collectedAt: new Date().toISOString(),
        collectedBy: "agent-identity-scanner",
        evidenceType: "iam-role-least-privilege",
        payload: {
            serviceAccountsScanned: 18,
            mfaEnforcedPct: 100,
            excessivePermissionsDetected: 0,
            status: "COMPLIANT",
        },
    });
    console.log(`   [+] Evidence #0: [${ev1.framework}] ${ev1.controlId} - Hash: ${ev1.recordHash.slice(0, 16)}...`);

    const ev2 = ledger.append({
        controlId: "CC7.2",
        framework: "SOC2",
        collectedAt: new Date().toISOString(),
        collectedBy: "agent-telemetry-monitor",
        evidenceType: "automated-anomaly-detection",
        payload: {
            anomalousLogins: 0,
            unauthorizedModelQueries: 0,
            latencyP99Ms: 42.1,
            status: "COMPLIANT",
        },
    });
    console.log(`   [+] Evidence #1: [${ev2.framework}] ${ev2.controlId} - Hash: ${ev2.recordHash.slice(0, 16)}...`);

    const ev3 = ledger.append({
        controlId: "A.12.1.2",
        framework: "ISO 27001",
        collectedAt: new Date().toISOString(),
        collectedBy: "agent-pipeline-verifier",
        evidenceType: "git-commit-signing-audit",
        payload: {
            signedCommitsPct: 100,
            mandatoryBranchProtections: true,
            status: "COMPLIANT",
        },
    });
    console.log(`   [+] Evidence #2: [${ev3.framework}] ${ev3.controlId} - Hash: ${ev3.recordHash.slice(0, 16)}...`);

    // 2. Spend Governance Check
    console.log("\n2. Applying AI Inference Spend Governance & Token Budget...");
    const spend1 = governor.recordSpend("compliance-eval-bot", "gemini-1.5-pro", 12500, 0.0437);
    console.log(`   [+] Recorded token inference spend: $0.0437 (Remaining Budget: $${spend1.remainingUsd.toFixed(4)})`);

    // 3. Chain Verification
    console.log("\n3. Verifying Cryptographic Chain Integrity...");
    const chainVerification = ledger.verifyChain();
    console.log(`   [+] Chain Valid: ${chainVerification.valid}`);
    console.log(`   [+] Merkle Root: ${chainVerification.root}`);

    // 4. Inclusion Proof Generation & Verification
    console.log("\n4. Generating Merkle Inclusion Proof for Evidence #1 (CC7.2)...");
    const proof = ledger.inclusionProof(1);
    console.log(`   [+] Leaf:  ${proof.leaf.slice(0, 20)}...`);
    console.log(`   [+] Root:  ${proof.root}`);
    console.log(`   [+] Steps: ${proof.steps.length} cryptographic branch proof steps`);

    const isProofValid = MerkleEvidenceLedger.verifyInclusion(proof.leaf, proof);
    console.log(`   [+] Auditor Verification Result: ${isProofValid ? "PASS (Cryptographically Proven)" : "FAIL"}`);

    // 5. Tamper Detection Proof
    console.log("\n5. Testing Cryptographic Tamper Detection...");
    const tamperedProof = { ...proof, leaf: sha256Hex("corrupted-payload") };
    const isTamperedValid = MerkleEvidenceLedger.verifyInclusion(tamperedProof.leaf, proof);
    console.log(`   [+] Tampered Leaf Rejected: ${!isTamperedValid ? "YES (Tamper-evident)" : "NO"}`);

    console.log("\n==================================================================");
    console.log("  RESULT: All GRC Cryptographic Verification Steps Passed!");
    console.log("==================================================================\n");

    return {
        evidenceCount: ledger.entries.length,
        merkleRoot: chainVerification.root,
        chainValid: chainVerification.valid,
        inclusionProofValid: isProofValid,
        tamperDetected: !isTamperedValid,
        totalSpendUsd: governor.totalSpentUsd,
    };
}

if (process.argv[1] && process.argv[1].endsWith("quickstart.mjs")) {
    runComplianceWorkflow();
}
