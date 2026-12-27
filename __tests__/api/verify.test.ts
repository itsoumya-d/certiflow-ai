/** @jest-environment node */

jest.mock("@/lib/gemini", () => {
    const actual = jest.requireActual("@/lib/gemini");
    return {
        ...actual,
        verifyControl: jest.fn(actual.verifyControl),
    };
});

import { NextRequest } from "next/server";
import { GET, POST } from "@/app/api/verify/route";
import { computerUseAgent } from "@/lib/agents/computer-use";
import * as gemini from "@/lib/gemini";

const mockVerifyControl = gemini.verifyControl as jest.MockedFunction<typeof gemini.verifyControl>;

function makeRequest(body: unknown): NextRequest {
    return new NextRequest("http://localhost:3000/api/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: typeof body === "string" ? body : JSON.stringify(body),
    });
}

describe("/api/verify route robustness", () => {
    const originalApiKey = process.env.GEMINI_API_KEY;

    afterEach(() => {
        jest.restoreAllMocks();
        if (originalApiKey === undefined) {
            delete process.env.GEMINI_API_KEY;
        } else {
            process.env.GEMINI_API_KEY = originalApiKey;
        }
    });

    test("rejects malformed JSON with HTTP 400", async () => {
        const res = await POST(makeRequest("{not-json"));
        expect(res.status).toBe(400);
        const data = await res.json();
        expect(data.error).toMatch(/valid JSON/i);
    });

    test("rejects missing or oversized controlId and controlName with HTTP 400", async () => {
        const missing = await POST(makeRequest({ controlId: "  ", controlName: "Encryption" }));
        expect(missing.status).toBe(400);

        const tooLong = await POST(
            makeRequest({ controlId: "C".repeat(65), controlName: "Encryption" })
        );
        expect(tooLong.status).toBe(400);

        const oversizedConfig = await POST(
            makeRequest({
                controlId: "CC6.1",
                controlName: "Encryption",
                configData: "x".repeat(gemini.MAX_CONTENT_CHARS + 1),
            })
        );
        expect(oversizedConfig.status).toBe(400);
    });

    test("rejects unknown workflowType with HTTP 400 instead of silently passing", async () => {
        const res = await POST(
            makeRequest({
                controlId: "CC6.1",
                controlName: "Logical Access",
                workflowType: "unknownWorkflow",
            })
        );
        expect(res.status).toBe(400);
    });

    test("maps GeminiInputError to 400 and GeminiTimeoutError to 504", async () => {
        process.env.GEMINI_API_KEY = "test-key";

        mockVerifyControl.mockRejectedValueOnce(
            new gemini.GeminiInputError("configData must not be empty")
        );
        const badRes = await POST(
            makeRequest({ controlId: "CC6.1", controlName: "MFA", configData: "enabled: true" })
        );
        expect(badRes.status).toBe(400);

        mockVerifyControl.mockRejectedValueOnce(
            new gemini.GeminiTimeoutError(15_000)
        );
        const timeoutRes = await POST(
            makeRequest({ controlId: "CC6.1", controlName: "MFA", configData: "enabled: true" })
        );
        expect(timeoutRes.status).toBe(504);
    });

    test("executes valid workflow and returns computer-use pass result", async () => {
        jest.spyOn(computerUseAgent, "executeWorkflow").mockResolvedValueOnce({
            sessionId: "session_test_1",
            results: [
                {
                    taskId: "t1",
                    status: "success",
                    timestamp: "2026-12-27T00:00:00.000Z",
                },
            ],
        });

        const res = await POST(
            makeRequest({
                controlId: "CC6.1",
                controlName: "AWS S3 Encryption",
                workflowType: "awsS3Encryption",
            })
        );
        expect(res.status).toBe(200);
        const data = await res.json();
        expect(data.verificationMethod).toBe("computer-use");
        expect(data.status).toBe("pass");
        expect(data.sessionId).toBe("session_test_1");
    });

    test("verifyControl retries transient 503/429 errors with exponential backoff and enforces timeouts", async () => {
        const delays: number[] = [];
        let calls = 0;
        const result = await gemini.verifyControl(
            "CC6.1",
            "S3 Encryption",
            '{"encrypted": true}',
            {
                maxAttempts: 3,
                baseDelayMs: 50,
                timeoutMs: 200,
                sleep: async (ms) => {
                    delays.push(ms);
                },
                generate: async () => {
                    calls += 1;
                    if (calls === 1) {
                        const err = new Error("Service temporarily unavailable") as Error & { status?: number };
                        err.status = 503;
                        throw err;
                    }
                    if (calls === 2) {
                        const err = new Error("Rate limit exceeded") as Error & { status?: number };
                        err.status = 429;
                        throw err;
                    }
                    return JSON.stringify({
                        status: "pass",
                        findings: ["AES-256 enabled"],
                        evidence: "SSE-S3 configured",
                        confidence: 0.96,
                    });
                },
            }
        );

        expect(result.status).toBe("pass");
        expect(calls).toBe(3);
        expect(delays).toEqual([50, 100]);

        await expect(
            gemini.verifyControl("CC6.1", "S3 Encryption", '{"encrypted": true}', {
                maxAttempts: 2,
                baseDelayMs: 1,
                timeoutMs: 20,
                sleep: async () => {},
                generate: () => new Promise(() => {}),
            })
        ).rejects.toThrow(gemini.GeminiTimeoutError);
    });

    test("GET lists available verification workflows and POST demo mode returns pass", async () => {
        const listRes = await GET();
        expect(listRes.status).toBe(200);
        const list = await listRes.json();
        expect(list.availableWorkflows.length).toBeGreaterThanOrEqual(4);

        delete process.env.GEMINI_API_KEY;
        const demoRes = await POST(
            makeRequest({ controlId: "CC6.1", controlName: "Access Control" })
        );
        expect(demoRes.status).toBe(200);
        const demo = await demoRes.json();
        expect(demo.demo).toBe(true);
        expect(demo.status).toBe("pass");
    });
});
