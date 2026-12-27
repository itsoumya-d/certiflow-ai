import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
    computerUseAgent,
    VERIFICATION_WORKFLOWS,
} from "@/lib/agents/computer-use";
import {
    DEFAULT_BASE_DELAY_MS,
    DEFAULT_MAX_ATTEMPTS,
    DEFAULT_TIMEOUT_MS,
    GeminiInputError,
    GeminiTimeoutError,
    MAX_CONTENT_CHARS,
    verifyControl,
} from "@/lib/gemini";

const WORKFLOW_IDS = Object.keys(VERIFICATION_WORKFLOWS) as [
    keyof typeof VERIFICATION_WORKFLOWS,
    ...Array<keyof typeof VERIFICATION_WORKFLOWS>,
];

const verifyRequestSchema = z.object({
    controlId: z
        .string()
        .trim()
        .min(1, "Control ID is required")
        .max(64, "Control ID exceeds maximum length of 64 characters"),
    controlName: z
        .string()
        .trim()
        .min(1, "Control name is required")
        .max(200, "Control name exceeds maximum length of 200 characters"),
    workflowType: z.enum(WORKFLOW_IDS).optional(),
    configData: z
        .string()
        .trim()
        .min(1, "Configuration data must not be empty")
        .max(
            MAX_CONTENT_CHARS,
            `Configuration data exceeds maximum length of ${MAX_CONTENT_CHARS} characters`
        )
        .optional(),
});

export async function POST(request: NextRequest) {
    let rawBody: unknown;
    try {
        rawBody = await request.json();
    } catch {
        return NextResponse.json(
            { error: "Request body must be valid JSON" },
            { status: 400 }
        );
    }

    const parsed = verifyRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
        return NextResponse.json(
            { error: parsed.error.issues[0]?.message ?? "Invalid request payload" },
            { status: 400 }
        );
    }

    const { controlId, controlName, workflowType, configData } = parsed.data;

    try {
        // If workflow type provided, run automated verification
        if (workflowType) {
            const workflow = VERIFICATION_WORKFLOWS[workflowType];
            const result = await computerUseAgent.executeWorkflow(workflow);

            return NextResponse.json({
                controlId,
                controlName,
                verificationMethod: "computer-use",
                sessionId: result.sessionId,
                results: result.results,
                status: result.results.every((r) => r.status === "success")
                    ? "pass"
                    : "fail",
                timestamp: new Date().toISOString(),
            });
        }

        // If config data provided, use Gemini with explicit timeout and retry backoff
        if (configData && process.env.GEMINI_API_KEY) {
            const result = await verifyControl(controlId, controlName, configData, {
                timeoutMs: DEFAULT_TIMEOUT_MS,
                maxAttempts: DEFAULT_MAX_ATTEMPTS,
                baseDelayMs: DEFAULT_BASE_DELAY_MS,
            });
            return NextResponse.json({
                controlId,
                controlName,
                verificationMethod: "gemini-analysis",
                ...result,
                timestamp: new Date().toISOString(),
            });
        }

        // Demo mode response
        return NextResponse.json({
            controlId,
            controlName,
            verificationMethod: "demo",
            status: "pass",
            findings: [
                "Control configuration verified",
                "Required policies are in place",
                "No anomalies detected",
            ],
            evidence: "Automated verification completed successfully",
            confidence: 0.95,
            timestamp: new Date().toISOString(),
            demo: true,
        });
    } catch (error) {
        if (error instanceof GeminiInputError) {
            return NextResponse.json({ error: error.message }, { status: 400 });
        }
        if (error instanceof GeminiTimeoutError) {
            return NextResponse.json({ error: error.message }, { status: 504 });
        }
        console.error("Verification error:", error);
        return NextResponse.json(
            { error: "Failed to verify control" },
            { status: 500 }
        );
    }
}

export async function GET() {
    // Return available verification workflows
    return NextResponse.json({
        availableWorkflows: Object.keys(VERIFICATION_WORKFLOWS).map((key) => ({
            id: key,
            name: key
                .replace(/([A-Z])/g, " $1")
                .replace(/^./, (str) => str.toUpperCase())
                .trim(),
            steps:
                VERIFICATION_WORKFLOWS[key as keyof typeof VERIFICATION_WORKFLOWS]
                    .length,
        })),
    });
}
