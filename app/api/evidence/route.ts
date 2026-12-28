import { evidenceAnalysisSchema, evidenceFileKind, type EvidenceAnalysis } from "@/lib/evidence-analysis";
import { buildEvidenceLedger, buildEvidenceManifest } from "@/lib/evidence-manifest";
import { createSeal, parseSealChain, verifyAgainstSeal, type EvidenceSeal, type SealChain, type SealVerification } from "@/lib/evidence-seal";
import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth/next";
import { Session } from "next-auth";
import { authOptions } from "../auth/[...nextauth]/route";
import fs from "fs";
import path from "path";
import { randomUUID } from "crypto";

// Evidence upload metadata type
interface EvidenceMetadata {
    id: string;
    name: string;
    description: string;
    framework: string;
    controlId: string;
    type: "document" | "screenshot" | "configuration" | "log";
    mimeType: string;
    size: number;
    uploadedBy: string;
    uploadedAt: string;
    status: "pending" | "unprocessed" | "analyzing" | "review_required" | "verified" | "failed";
    analysisProvenance?: { source: "document-text"; analyzer: "gemini"; analyzedAt: string };
    analysisResult?: {
        controls: string[];
        controlAssessments?: EvidenceAnalysis["controls"];
        riskLevel: "low" | "medium" | "high";
        summary: string;
    };
}

// Persistence Layer (JSON File) - Replaces In-Memory Map
const DB_PATH = path.join(process.cwd(), "evidence.json");
// Seals live apart from the records they protect, one JSON line per write.
const SEAL_PATH = path.join(process.cwd(), "evidence-seals.jsonl");

interface LoadedEvidence {
    store: Map<string, EvidenceMetadata>;
    sealChain: SealChain | null;
    integrity: SealVerification;
}

class EvidenceTamperedError extends Error {}

const tamperedResponse = (integrity: SealVerification) => NextResponse.json(
    {
        error: integrity.reason === "seal missing"
            ? "Evidence store has no seal, so its integrity cannot be shown"
            : "Evidence store does not match its seal",
        verification: integrity,
    },
    { status: 409 }
);

function readSealChain(): SealChain | null {
    let text: string;
    try {
        text = fs.readFileSync(SEAL_PATH, "utf-8");
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") return { seals: [], leaves: [] };
        throw error;
    }
    try {
        return parseSealChain(text);
    } catch (error) {
        console.error("Evidence seal chain is broken:", error);
        return null;
    }
}

// Reading never writes a seal: a mismatch is reported, not repaired.
function loadEvidence(): LoadedEvidence {
    const store = readEvidenceStore();
    const sealChain = readSealChain();
    const integrity = verifyAgainstSeal(buildEvidenceLedger(Array.from(store.values())), sealChain);
    return { store, sealChain, integrity };
}

function readEvidenceStore(): Map<string, EvidenceMetadata> {
    let data: string;
    try {
        data = fs.readFileSync(DB_PATH, "utf-8");
    } catch (error) {
        // Only first use is empty. Permission/I/O errors must not erase old data.
        if ((error as NodeJS.ErrnoException).code === "ENOENT") return new Map();
        throw error;
    }

    const parsed: unknown = JSON.parse(data);
    if (!Array.isArray(parsed)) throw new Error("Invalid evidence store");
    const store = new Map<string, EvidenceMetadata>();
    for (const entry of parsed) {
        if (!Array.isArray(entry) || entry.length !== 2 || typeof entry[0] !== "string"
            || !entry[1] || typeof entry[1] !== "object" || Array.isArray(entry[1])
            || entry[1].id !== entry[0] || store.has(entry[0])) {
            throw new Error("Invalid evidence entry");
        }
        // Reject malformed records rather than silently replacing their bytes.
        const record = entry[1];
        for (const field of ["name", "description", "framework", "controlId", "type", "mimeType", "uploadedBy", "uploadedAt", "status"]) {
            if (typeof record[field] !== "string") throw new Error("Invalid evidence metadata");
        }
        if (typeof record.size !== "number" || !Number.isFinite(record.size) || record.size < 0) {
            throw new Error("Invalid evidence size");
        }
        store.set(entry[0], record);
    }
    return store;
}

function appendSeal(seal: EvidenceSeal) {
    // Plain appends keep working when an operator makes the file append-only.
    try {
        fs.appendFileSync(SEAL_PATH, `${JSON.stringify(seal)}\n`, { mode: 0o600 });
    } catch (error) {
        // A full disk can leave half a line behind. Drop it, keep whole seals.
        try {
            const text = fs.readFileSync(SEAL_PATH, "utf-8");
            const whole = text.slice(0, text.lastIndexOf("\n") + 1);
            if (whole !== text) fs.truncateSync(SEAL_PATH, Buffer.byteLength(whole));
        } catch (cleanupError) {
            if ((cleanupError as NodeJS.ErrnoException).code !== "ENOENT") {
                console.error("Failed to clean up a partial evidence seal:", cleanupError);
            }
        }
        throw error;
    }
}

// Save a changed store and extend the seal chain. The caller loaded and changed
// it in the same synchronous step, so `integrity` describes the data before the change.
function saveEvidence({ store, sealChain, integrity }: LoadedEvidence) {
    // A store with no seal at all still accepts writes but stays unsealed:
    // sealing here would vouch for records nobody has checked.
    const unsealed = integrity.reason === "seal missing";
    if (!unsealed && (!integrity.valid || !sealChain)) {
        throw new EvidenceTamperedError("Evidence store does not match its seal");
    }

    const previous = fs.existsSync(DB_PATH) ? fs.readFileSync(DB_PATH, "utf-8") : null;
    const data = JSON.stringify(Array.from(store.entries()), null, 2);
    writeEvidenceStore(data);
    if (unsealed || !sealChain) return;
    try {
        // Seal what was written, not the in-memory objects it came from.
        const written = (JSON.parse(data) as [string, EvidenceMetadata][]).map(([, record]) => record);
        appendSeal(createSeal(buildEvidenceLedger(written), sealChain, "write"));
    } catch (error) {
        // Without its seal the write would read as tampering, so undo it.
        if (previous === null) fs.unlinkSync(DB_PATH);
        else writeEvidenceStore(previous);
        throw error;
    }
}

function writeEvidenceStore(data: string) {
    // Same-directory rename leaves the previous file intact if writing fails.
    // This is a single-process demo store, not cross-process transaction isolation.
    const temporaryPath = `${DB_PATH}.${randomUUID()}.tmp`;
    let temporaryWritten = false;
    try {
        fs.writeFileSync(temporaryPath, data, { flag: "wx", mode: 0o600 });
        temporaryWritten = true;
        fs.renameSync(temporaryPath, DB_PATH);
    } catch (error) {
        // EEXIST from exclusive creation means the file is not ours.
        // An EEXIST rename failure still needs to clean up our completed write.
        if (temporaryWritten || (error as NodeJS.ErrnoException).code !== "EEXIST") {
            try {
                fs.unlinkSync(temporaryPath);
            } catch (cleanupError) {
                if ((cleanupError as NodeJS.ErrnoException).code !== "ENOENT") {
                    console.error("Failed to clean up evidence temporary file:", cleanupError);
                }
            }
        }
        throw error;
    }
}

// Generate unique ID
function generateId(): string {
    return `ev-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;
}

// POST - Upload new evidence
export async function POST(request: NextRequest) {
    try {
        const session = (await getServerSession(authOptions)) as Session | null;

        if (!session?.user) {
            return NextResponse.json(
                { error: "Unauthorized" },
                { status: 401 }
            );
        }

        const role = session.user.role;
        if (role !== "admin" && role !== "user") {
            return NextResponse.json({ error: "Evidence write access required" }, { status: 403 });
        }
        let formData: FormData;
        try { formData = await request.formData(); }
        catch { return NextResponse.json({ error: "Invalid multipart form" }, { status: 400 }); }
        const file = formData.get("file");
        const name = formData.get("name");
        const description = formData.get("description");
        const framework = formData.get("framework");
        const controlId = formData.get("controlId");
        const type = formData.get("type");

        if (!file) {
            return NextResponse.json(
                { error: "No file provided" },
                { status: 400 }
            );
        }

        // Multipart text fields can also contain Files. Reject malformed input
        // before persistence so a successful upload cannot poison future reads.
        if (typeof file === "string"
            || (name !== null && typeof name !== "string")
            || (description !== null && typeof description !== "string")
            || (framework !== null && typeof framework !== "string")
            || (controlId !== null && typeof controlId !== "string")
            || (type !== null && typeof type !== "string")) {
            return NextResponse.json(
                { error: "Invalid evidence upload fields" },
                { status: 400 }
            );
        }

        // Validate file size (max 10MB for demo)
        const maxSize = 10 * 1024 * 1024;
        if (file.size > maxSize) {
            return NextResponse.json(
                { error: "File too large. Maximum size is 10MB." },
                { status: 400 }
            );
        }

        if (file.size === 0) return NextResponse.json({ error: "File is empty" }, { status: 400 });
        if (type && !["document", "screenshot", "configuration", "log"].includes(type)) {
            return NextResponse.json({ error: "Invalid evidence type" }, { status: 400 });
        }
        const fileKind = evidenceFileKind(file.name, file.type);
        if (!fileKind) return NextResponse.json({ error: "Unsupported file format or MIME/extension mismatch" }, { status: 415 });

        // Create evidence metadata
        const evidence: EvidenceMetadata = {
            id: generateId(),
            name: name || file.name,
            description: description || "",
            framework: framework || "SOC 2",
            controlId: controlId || "Unassigned",
            type: (type as EvidenceMetadata["type"]) || "document",
            mimeType: file.type,
            size: file.size,
            uploadedBy: session.user.email || "unknown",
            uploadedAt: new Date().toISOString(),
            status: fileKind === "text" ? "pending" : "unprocessed",
        };

        let resultStatus: EvidenceMetadata["status"] = evidence.status;

        // Store metadata
        const evidenceStore = loadEvidence();
        evidenceStore.store.set(evidence.id, evidence);
        saveEvidence(evidenceStore);

        // Await text analysis; never simulate content extraction for binary metadata.
        if (fileKind === "text") await (async () => {
            try {
                // Reload fresh state to minimize race conditions
                let currentStore = loadEvidence();
                const storedEvidence = currentStore.store.get(evidence.id);
                if (!storedEvidence) return;
                storedEvidence.status = "analyzing";
                currentStore.store.set(evidence.id, storedEvidence);
                saveEvidence(currentStore);
                resultStatus = "analyzing";

                const contentToAnalyze = await file.text();
                if (!contentToAnalyze.trim() || contentToAnalyze.includes("\0")) throw new Error("Invalid text evidence content");
                const { analyzeDocument } = await import("@/lib/gemini");
                const analysis = evidenceAnalysisSchema.parse(await analyzeDocument(contentToAnalyze, evidence.framework));

                // Update evidence with result
                currentStore = loadEvidence(); // Reload again
                const finalEvidence = currentStore.store.get(evidence.id);
                if (finalEvidence) {
                    finalEvidence.status = "review_required";
                    finalEvidence.analysisProvenance = { source: "document-text", analyzer: "gemini", analyzedAt: new Date().toISOString() };
                    finalEvidence.analysisResult = {
                        controls: analysis.controls.map(c => c.id),
                        controlAssessments: analysis.controls,
                        riskLevel: analysis.riskLevel,
                        summary: analysis.summary
                    };
                    currentStore.store.set(evidence.id, finalEvidence);
                    saveEvidence(currentStore);
                    resultStatus = "review_required";
                }
            } catch (error) {
                console.error("Async analysis failed:", error);
                try {
                    const currentStore = loadEvidence();
                    const failedEvidence = currentStore.store.get(evidence.id);
                    if (failedEvidence) {
                        failedEvidence.status = "failed";
                        currentStore.store.set(evidence.id, failedEvidence);
                        saveEvidence(currentStore);
                        resultStatus = "failed";
                    }
                } catch (persistenceError) {
                    // Preserve the last confirmed state; failed persistence must not
                    // be presented as a completed analysis or erase prior bytes.
                    console.error("Failed to persist analysis failure:", persistenceError);
                }
            }
        })();

        return NextResponse.json({
            success: true,
            evidence: {
                id: evidence.id,
                name: evidence.name,
                status: resultStatus,
                uploadedAt: evidence.uploadedAt,
            },
            message: fileKind === "text" ? "Evidence metadata registered. Analysis does not constitute human verification." : "Binary metadata registered without content analysis. File bytes are not retained by this demo endpoint.",
        });
    } catch (error) {
        console.error("Evidence upload error:", error);
        if (error instanceof EvidenceTamperedError) return NextResponse.json({ error: error.message }, { status: 409 });
        return NextResponse.json(
            { error: "Failed to upload evidence" },
            { status: 500 }
        );
    }
}

// GET - List all evidence or get specific evidence by ID
export async function GET(request: NextRequest) {
    try {
        const session = (await getServerSession(authOptions)) as Session | null;

        if (!session?.user) {
            return NextResponse.json(
                { error: "Unauthorized" },
                { status: 401 }
            );
        }

        const { store: evidenceStore, integrity } = loadEvidence();
        const { searchParams } = new URL(request.url);
        const id = searchParams.get("id");
        const framework = searchParams.get("framework");
        const status = searchParams.get("status");
        const format = searchParams.get("format");

        if (format === "manifest" || format === "oscal") {
            if (!integrity.valid) return tamperedResponse(integrity);
            const built = buildEvidenceManifest(Array.from(evidenceStore.values()));
            if (!built.verification.valid) {
                return NextResponse.json(
                    { error: "Evidence ledger verification failed" },
                    { status: 500 }
                );
            }
            if (format === "oscal") {
                return NextResponse.json(built.oscal, {
                    headers: {
                        "Content-Disposition": 'attachment; filename="certiflow-oscal-assessment-results.json"',
                    },
                });
            }
            return NextResponse.json({
                manifest: built.manifest,
                verification: integrity,
                oscal: { available: true, endpoint: "/api/evidence?format=oscal" },
            });
        }

        if (id) {
            // Get specific evidence
            const evidence = evidenceStore.get(id);
            if (!evidence) {
                return NextResponse.json(
                    { error: "Evidence not found" },
                    { status: 404 }
                );
            }
            return NextResponse.json({ evidence: evidence.status === "verified" ? { ...evidence, status: "review_required" } : evidence, integrity });
        }

        // List all evidence with optional filters
        let evidenceList = Array.from(evidenceStore.values()).map(e => e.status === "verified" ? { ...e, status: "review_required" as const } : e);

        if (framework) {
            evidenceList = evidenceList.filter((e) => e.framework === framework);
        }

        if (status) {
            evidenceList = evidenceList.filter((e) => e.status === status);
        }

        // Sort by upload date (newest first)
        evidenceList.sort((a, b) =>
            new Date(b.uploadedAt).getTime() - new Date(a.uploadedAt).getTime()
        );

        return NextResponse.json({
            evidence: evidenceList,
            total: evidenceList.length,
            // Omitted only for a brand new store, which has nothing to vouch for.
            ...(integrity.status === "empty" ? {} : { integrity }),
        });
    } catch (error) {
        console.error("Evidence list error:", error);
        return NextResponse.json(
            { error: "Failed to retrieve evidence" },
            { status: 500 }
        );
    }
}

// Give a store that predates seals its first one. Never called by the app itself.
// The caller must name the root they reviewed, so this cannot bless other bytes.
function sealExistingStore(expectedRoot: string): SealVerification | null {
    const { store, sealChain, integrity } = loadEvidence();
    if (integrity.reason !== "seal missing" || integrity.root !== expectedRoot || !sealChain) return null;
    appendSeal(createSeal(buildEvidenceLedger(Array.from(store.values())), sealChain, "first-seal"));
    return loadEvidence().integrity;
}

// PATCH - Seal a store that has records but no seal (admin only, one time)
export async function PATCH(request: NextRequest) {
    try {
        const session = (await getServerSession(authOptions)) as Session | null;
        if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
        if (session.user.role !== "admin") {
            return NextResponse.json({ error: "Only admins can seal the evidence store" }, { status: 403 });
        }

        const body = await request.json().catch(() => null) as { operation?: unknown; expectedRoot?: unknown } | null;
        if (body?.operation !== "seal-existing-store" || typeof body.expectedRoot !== "string") {
            return NextResponse.json(
                { error: 'Expected { "operation": "seal-existing-store", "expectedRoot": "<root you reviewed>" }' },
                { status: 400 }
            );
        }
        const verification = sealExistingStore(body.expectedRoot);
        if (!verification) {
            return NextResponse.json(
                { error: "Not sealed: the store is empty, already has a seal file, or has a different root" },
                { status: 409 }
            );
        }
        return NextResponse.json({ success: true, verification });
    } catch (error) {
        console.error("Evidence seal error:", error);
        return NextResponse.json({ error: "Failed to seal evidence" }, { status: 500 });
    }
}

// DELETE - Remove evidence
export async function DELETE(request: NextRequest) {
    try {
        const session = (await getServerSession(authOptions)) as Session | null;

        if (!session?.user) {
            return NextResponse.json(
                { error: "Unauthorized" },
                { status: 401 }
            );
        }

        // Check for admin role
        const userRole = (session.user as { role?: string }).role;
        if (userRole !== "admin") {
            return NextResponse.json(
                { error: "Only admins can delete evidence" },
                { status: 403 }
            );
        }

        const { searchParams } = new URL(request.url);
        const id = searchParams.get("id");

        if (!id) {
            return NextResponse.json(
                { error: "Evidence ID required" },
                { status: 400 }
            );
        }

        const evidenceStore = loadEvidence();
        const deleted = evidenceStore.store.delete(id);

        if (!deleted) {
            return NextResponse.json(
                { error: "Evidence not found" },
                { status: 404 }
            );
        }

        saveEvidence(evidenceStore);

        return NextResponse.json({
            success: true,
            message: "Evidence deleted successfully",
        });
    } catch (error) {
        console.error("Evidence delete error:", error);
        if (error instanceof EvidenceTamperedError) return NextResponse.json({ error: error.message }, { status: 409 });
        return NextResponse.json(
            { error: "Failed to delete evidence" },
            { status: 500 }
        );
    }
}
