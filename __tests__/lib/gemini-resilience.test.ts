/** @jest-environment node */
import { NextRequest } from "next/server";
import {
    analyzeDocument,
    GeminiInputError,
    GeminiTimeoutError,
    generateRemediation,
    mapControlsAcrossFrameworks,
    MAX_CONTENT_CHARS,
    verifyControl,
} from "@/lib/gemini";
import { POST } from "@/app/api/analyze/route";

describe("lib/gemini resilience (validation, timeouts, retries)", () => {
    const validAnalysisPayload = JSON.stringify({
        controls: [
            {
                id: "CC6.1",
                name: "Logical Access",
                status: "compliant",
                evidence: "MFA enabled",
            },
        ],
        summary: "Controls satisfied",
        riskLevel: "low",
    });

    it("rejects blank, non-string, and oversized inputs before invoking the model", async () => {
        const generate = jest.fn(async () => validAnalysisPayload);

        await expect(analyzeDocument("   ", "SOC 2", { generate })).rejects.toThrow(GeminiInputError);
        await expect(analyzeDocument("" as string, "SOC 2", { generate })).rejects.toThrow(GeminiInputError);
        await expect(analyzeDocument("a".repeat(MAX_CONTENT_CHARS + 1), "SOC 2", { generate })).rejects.toThrow(GeminiInputError);
        await expect(generateRemediation("CC6.1", "Access", [], "AWS", { generate })).rejects.toThrow(GeminiInputError);
        await expect(mapControlsAcrossFrameworks("SOC 2", [], "ISO 27001", { generate })).rejects.toThrow(GeminiInputError);

        expect(generate).not.toHaveBeenCalled();
    });

    it("retries transient 429 and 503 errors with exponential backoff and succeeds", async () => {
        const delays: number[] = [];
        const generate = jest
            .fn()
            .mockRejectedValueOnce(Object.assign(new Error("Rate limit exceeded"), { status: 429 }))
            .mockRejectedValueOnce(Object.assign(new Error("Service unavailable"), { status: 503 }))
            .mockResolvedValueOnce(validAnalysisPayload);

        const result = await analyzeDocument("MFA enforced for admins", "SOC 2", {
            generate,
            baseDelayMs: 25,
            maxAttempts: 3,
            sleep: async (ms) => {
                delays.push(ms);
            },
        });

        expect(result.riskLevel).toBe("low");
        expect(generate).toHaveBeenCalledTimes(3);
        expect(delays).toEqual([25, 50]);
    });

    it("does not retry non-retryable 400 errors or malformed JSON responses", async () => {
        const badReqGenerate = jest
            .fn()
            .mockRejectedValue(Object.assign(new Error("Invalid argument"), { status: 400 }));
        await expect(
            analyzeDocument("content", "SOC 2", {
                generate: badReqGenerate,
                maxAttempts: 3,
                sleep: async () => undefined,
            })
        ).rejects.toThrow("Invalid argument");
        expect(badReqGenerate).toHaveBeenCalledTimes(1);

        const badJsonGenerate = jest.fn().mockResolvedValue("{not-json}");
        await expect(
            verifyControl("CC6.1", "Logical Access", "mfa=true", {
                generate: badJsonGenerate,
                maxAttempts: 3,
                sleep: async () => undefined,
            })
        ).rejects.toThrow(SyntaxError);
        expect(badJsonGenerate).toHaveBeenCalledTimes(1);
    });

    it("times out hanging model calls and surfaces GeminiTimeoutError after max attempts", async () => {
        const delays: number[] = [];
        const generate = jest.fn(() => new Promise<string>(() => undefined));

        await expect(
            analyzeDocument("MFA enabled", "SOC 2", {
                generate,
                timeoutMs: 20,
                maxAttempts: 2,
                baseDelayMs: 10,
                sleep: async (ms) => {
                    delays.push(ms);
                },
            })
        ).rejects.toThrow(GeminiTimeoutError);

        expect(generate).toHaveBeenCalledTimes(2);
        expect(delays).toEqual([10]);
    });

    it("validates structured schemas for verifyControl, generateRemediation, and mapControlsAcrossFrameworks", async () => {
        const vRes = await verifyControl("CC6.1", "MFA", "mfa=true", {
            generate: async () =>
                JSON.stringify({ status: "pass", findings: [], evidence: "mfa=true", confidence: 0.9 }),
        });
        expect(vRes.status).toBe("pass");

        const rRes = await generateRemediation("CC6.1", "MFA", ["Missing MFA"], "AWS", {
            generate: async () =>
                JSON.stringify({
                    steps: [{ order: 1, action: "Enable MFA", description: "Turn on IAM MFA", automated: true }],
                    estimatedTime: "15 minutes",
                    riskIfNotAddressed: "Account takeover",
                }),
        });
        expect(rRes.steps).toHaveLength(1);

        const mRes = await mapControlsAcrossFrameworks("SOC 2", ["CC6.1"], "ISO 27001", {
            generate: async () =>
                JSON.stringify({
                    mappings: [
                        { sourceControl: "CC6.1", targetControls: ["A.9.1.1"], mappingConfidence: 0.9 },
                    ],
                }),
        });
        expect(mRes[0].targetControls).toEqual(["A.9.1.1"]);

        await expect(
            verifyControl("CC6.1", "MFA", "mfa=true", {
                generate: async () =>
                    JSON.stringify({ status: "pass", findings: [], evidence: "ok", confidence: 1.5 }),
            })
        ).rejects.toThrow();
    });
});

describe("POST /api/analyze validation", () => {
    const originalKey = process.env.GEMINI_API_KEY;

    beforeEach(() => {
        delete process.env.GEMINI_API_KEY;
    });

    afterAll(() => {
        process.env.GEMINI_API_KEY = originalKey;
    });

    it("returns 400 for malformed JSON, whitespace-only content, and non-string content", async () => {
        const badJson = new NextRequest("http://localhost/api/analyze", {
            method: "POST",
            body: "{broken",
            headers: { "content-type": "application/json" },
        });
        expect((await POST(badJson)).status).toBe(400);

        const blank = new NextRequest("http://localhost/api/analyze", {
            method: "POST",
            body: JSON.stringify({ content: "   ", framework: "SOC 2" }),
            headers: { "content-type": "application/json" },
        });
        expect((await POST(blank)).status).toBe(400);

        const wrongType = new NextRequest("http://localhost/api/analyze", {
            method: "POST",
            body: JSON.stringify({ content: 12345 }),
            headers: { "content-type": "application/json" },
        });
        expect((await POST(wrongType)).status).toBe(400);
    });

    it("returns 200 demo payload for valid input when GEMINI_API_KEY is unset", async () => {
        const req = new NextRequest("http://localhost/api/analyze", {
            method: "POST",
            body: JSON.stringify({ content: "MFA enabled for all admins", framework: "ISO 27001" }),
            headers: { "content-type": "application/json" },
        });
        const res = await POST(req);
        expect(res.status).toBe(200);
        const body = await res.json();
        expect(body.framework).toBe("ISO 27001");
        expect(body.demo).toBe(true);
    });
});
