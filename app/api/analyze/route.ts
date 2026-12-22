import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { analyzeDocument, GeminiInputError, GeminiTimeoutError, MAX_CONTENT_CHARS } from "@/lib/gemini";

const analyzeRequestSchema = z.object({
    content: z.string().trim().min(1, "Document content is required").max(
        MAX_CONTENT_CHARS,
        `Document content exceeds maximum length of ${MAX_CONTENT_CHARS} characters`
    ),
    framework: z.string().trim().min(1).max(100).default("SOC 2"),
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

    const parsed = analyzeRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
        return NextResponse.json(
            { error: parsed.error.issues[0]?.message ?? "Invalid request payload" },
            { status: 400 }
        );
    }

    const { content, framework } = parsed.data;

    try {
        // Check for API key
        if (!process.env.GEMINI_API_KEY) {
            // Return mock data for demo purposes
            return NextResponse.json({
                controls: [
                    {
                        id: "CC6.1",
                        name: "Logical Access Security",
                        status: "compliant",
                        evidence: "MFA is enabled for all admin accounts",
                        recommendation: null,
                    },
                    {
                        id: "CC6.2",
                        name: "Authentication Mechanisms",
                        status: "partial",
                        evidence: "SSO configured but some legacy apps not integrated",
                        recommendation: "Migrate remaining apps to SSO",
                    },
                    {
                        id: "CC8.1",
                        name: "Change Management",
                        status: "compliant",
                        evidence: "Branch protection rules enforced on main branch",
                        recommendation: null,
                    },
                ],
                summary:
                    "Document analysis indicates strong compliance posture with minor gaps in authentication mechanisms.",
                riskLevel: "low",
                processingTime: "2.3s",
                framework,
                demo: true,
            });
        }

        const start = Date.now();
        const result = await analyzeDocument(content, framework);

        return NextResponse.json({
            ...result,
            processingTime: `${Date.now() - start}ms`,
            framework,
            demo: false,
        });
    } catch (error) {
        if (error instanceof GeminiInputError) {
            return NextResponse.json({ error: error.message }, { status: 400 });
        }
        if (error instanceof GeminiTimeoutError) {
            return NextResponse.json({ error: error.message }, { status: 504 });
        }
        console.error("Analysis error:", error);
        return NextResponse.json(
            { error: "Failed to analyze document" },
            { status: 500 }
        );
    }
}
