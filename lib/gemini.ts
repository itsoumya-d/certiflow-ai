import { evidenceAnalysisSchema } from "./evidence-analysis";
import { GoogleGenerativeAI } from "@google/generative-ai";
import { z } from "zod";

// Initialize the Gemini client
const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY || "");

// Model configurations
export const MODELS = {
    PRO: "gemini-1.5-pro",
    FLASH: "gemini-1.5-flash",
    FLASH_LITE: "gemini-2.0-flash-lite",
} as const;

export const MAX_CONTENT_CHARS = 200_000;
export const DEFAULT_TIMEOUT_MS = 15_000;
export const DEFAULT_MAX_ATTEMPTS = 3;
export const DEFAULT_BASE_DELAY_MS = 200;

export class GeminiInputError extends Error {
    constructor(message: string) {
        super(message);
        this.name = "GeminiInputError";
    }
}

export class GeminiTimeoutError extends Error {
    constructor(timeoutMs: number) {
        super(`Gemini request timed out after ${timeoutMs}ms`);
        this.name = "GeminiTimeoutError";
    }
}

export interface ResilienceOptions {
    timeoutMs?: number;
    maxAttempts?: number;
    baseDelayMs?: number;
    generate?: (modelName: string, prompt: string) => Promise<string>;
    sleep?: (ms: number) => Promise<void>;
}

const controlVerificationSchema = z.object({
    status: z.enum(["pass", "fail", "warning"]),
    findings: z.array(z.string()),
    evidence: z.string(),
    confidence: z.number().min(0).max(1),
});

const remediationSchema = z.object({
    steps: z.array(z.object({
        order: z.number().int().positive(),
        action: z.string().min(1),
        description: z.string().min(1),
        automated: z.boolean(),
    })),
    estimatedTime: z.string().min(1),
    riskIfNotAddressed: z.string().min(1),
});

const frameworkMappingSchema = z.object({
    mappings: z.array(z.object({
        sourceControl: z.string().min(1),
        targetControls: z.array(z.string().min(1)),
        mappingConfidence: z.number().min(0).max(1),
    })),
});

function requireNonEmptyString(value: unknown, field: string, maxLength = MAX_CONTENT_CHARS): string {
    if (typeof value !== "string") {
        throw new GeminiInputError(`${field} must be a string`);
    }
    const trimmed = value.trim();
    if (!trimmed) {
        throw new GeminiInputError(`${field} must not be empty`);
    }
    if (trimmed.length > maxLength) {
        throw new GeminiInputError(`${field} exceeds maximum length of ${maxLength} characters`);
    }
    return trimmed;
}

function isRetryableError(error: unknown): boolean {
    if (error instanceof GeminiTimeoutError) return true;
    if (error instanceof GeminiInputError || error instanceof z.ZodError || error instanceof SyntaxError) return false;
    const message = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
    const status = typeof (error as { status?: unknown })?.status === "number"
        ? (error as { status: number }).status
        : undefined;
    if (status === 429 || (status !== undefined && status >= 500 && status <= 599)) return true;
    if (status !== undefined && status >= 400 && status < 500) return false;
    return /timeout|timed out|429|rate limit|503|502|504|econnreset|etimedout|temporarily unavailable|fetch failed/.test(message);
}

async function callWithTimeout<T>(work: () => Promise<T>, timeoutMs: number): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
        return await Promise.race([
            work(),
            new Promise<T>((_, reject) => {
                timer = setTimeout(() => reject(new GeminiTimeoutError(timeoutMs)), timeoutMs);
            }),
        ]);
    } finally {
        if (timer !== undefined) clearTimeout(timer);
    }
}

export async function generateJsonWithResilience<T>(
    modelName: string,
    prompt: string,
    schema: z.ZodType<T>,
    options: ResilienceOptions = {}
): Promise<T> {
    const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    const maxAttempts = options.maxAttempts ?? DEFAULT_MAX_ATTEMPTS;
    const baseDelayMs = options.baseDelayMs ?? DEFAULT_BASE_DELAY_MS;
    if (!Number.isInteger(maxAttempts) || maxAttempts < 1) {
        throw new GeminiInputError("maxAttempts must be a positive integer");
    }
    if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
        throw new GeminiInputError("timeoutMs must be a positive number");
    }

    const sleep = options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
    const generate = options.generate ?? (async (m: string, p: string) => {
        const model = genAI.getGenerativeModel({ model: m });
        const result = await model.generateContent(p);
        return result.response.text();
    });

    let lastError: unknown;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        try {
            const responseText = await callWithTimeout(() => generate(modelName, prompt), timeoutMs);
            const jsonMatch = responseText.match(/\{[\s\S]*\}/);
            if (!jsonMatch) {
                throw new Error("Failed to parse response");
            }
            return schema.parse(JSON.parse(jsonMatch[0]));
        } catch (error) {
            lastError = error;
            if (attempt >= maxAttempts || !isRetryableError(error)) {
                throw error;
            }
            await sleep(baseDelayMs * 2 ** (attempt - 1));
        }
    }

    throw lastError;
}

/**
 * Analyze a document for compliance-relevant information
 */
export async function analyzeDocument(
    content: string,
    framework: string = "SOC 2",
    options?: ResilienceOptions
): Promise<{
    controls: Array<{
        id: string;
        name: string;
        status: "compliant" | "non-compliant" | "partial" | "unknown";
        evidence: string;
        recommendation?: string;
    }>;
    summary: string;
    riskLevel: "low" | "medium" | "high";
}> {
    const cleanContent = requireNonEmptyString(content, "content");
    const cleanFramework = requireNonEmptyString(framework, "framework", 100);

    const prompt = `You are a compliance expert analyzing documents for ${cleanFramework} compliance.

Analyze the following document and extract:
1. Any security controls mentioned or evidenced
2. Compliance status for each control
3. Supporting evidence quotes
4. Recommendations for gaps

Document content:
${cleanContent}

Respond in JSON format:
{
  "controls": [
    {
      "id": "CC6.1",
      "name": "Logical Access Security",
      "status": "compliant" | "non-compliant" | "partial" | "unknown",
      "evidence": "Quote from document supporting this assessment",
      "recommendation": "Optional recommendation if gaps found"
    }
  ],
  "summary": "Brief overall assessment",
  "riskLevel": "low" | "medium" | "high"
}`;

    return generateJsonWithResilience(MODELS.PRO, prompt, evidenceAnalysisSchema, options);
}

/**
 * Verify a specific control based on configuration data
 */
export async function verifyControl(
    controlId: string,
    controlName: string,
    configData: string,
    options?: ResilienceOptions
): Promise<{
    status: "pass" | "fail" | "warning";
    findings: string[];
    evidence: string;
    confidence: number;
}> {
    const cleanId = requireNonEmptyString(controlId, "controlId", 64);
    const cleanName = requireNonEmptyString(controlName, "controlName", 200);
    const cleanConfig = requireNonEmptyString(configData, "configData");

    const prompt = `You are a security auditor verifying compliance control ${cleanId}: ${cleanName}

Analyze the following configuration data and determine if this control is satisfied:

Configuration Data:
${cleanConfig}

Respond in JSON format:
{
  "status": "pass" | "fail" | "warning",
  "findings": ["List of specific findings"],
  "evidence": "Specific evidence from the configuration that supports your assessment",
  "confidence": 0.95
}`;

    return generateJsonWithResilience(MODELS.FLASH, prompt, controlVerificationSchema, options);
}

/**
 * Generate remediation steps for a failed control
 */
export async function generateRemediation(
    controlId: string,
    controlName: string,
    findings: string[],
    platform: string = "AWS",
    options?: ResilienceOptions
): Promise<{
    steps: Array<{
        order: number;
        action: string;
        description: string;
        automated: boolean;
    }>;
    estimatedTime: string;
    riskIfNotAddressed: string;
}> {
    const cleanId = requireNonEmptyString(controlId, "controlId", 64);
    const cleanName = requireNonEmptyString(controlName, "controlName", 200);
    const cleanPlatform = requireNonEmptyString(platform, "platform", 64);
    if (!Array.isArray(findings) || findings.length === 0) {
        throw new GeminiInputError("findings must be a non-empty array");
    }
    const cleanFindings = findings.map((f, i) => requireNonEmptyString(f, `findings[${i}]`, 2_000));

    const prompt = `You are a cloud security engineer providing remediation guidance.

Control: ${cleanId} - ${cleanName}
Platform: ${cleanPlatform}
Findings:
${cleanFindings.map((f, i) => `${i + 1}. ${f}`).join("\n")}

Provide step-by-step remediation guidance:

Respond in JSON format:
{
  "steps": [
    {
      "order": 1,
      "action": "Short action title",
      "description": "Detailed description of what to do",
      "automated": true | false
    }
  ],
  "estimatedTime": "Estimated time to complete (e.g., '30 minutes')",
  "riskIfNotAddressed": "Description of risk if this remains unfixed"
}`;

    return generateJsonWithResilience(MODELS.PRO, prompt, remediationSchema, options);
}

/**
 * Map controls between frameworks
 */
export async function mapControlsAcrossFrameworks(
    sourceFramework: string,
    sourceControls: string[],
    targetFramework: string,
    options?: ResilienceOptions
): Promise<
    Array<{
        sourceControl: string;
        targetControls: string[];
        mappingConfidence: number;
    }>
> {
    const cleanSource = requireNonEmptyString(sourceFramework, "sourceFramework", 100);
    const cleanTarget = requireNonEmptyString(targetFramework, "targetFramework", 100);
    if (!Array.isArray(sourceControls) || sourceControls.length === 0) {
        throw new GeminiInputError("sourceControls must be a non-empty array");
    }
    const cleanControls = sourceControls.map((c, i) => requireNonEmptyString(c, `sourceControls[${i}]`, 200));

    const prompt = `You are a compliance expert mapping controls between frameworks.

Map the following ${cleanSource} controls to ${cleanTarget}:

Source Controls:
${cleanControls.join("\n")}

Respond in JSON format:
{
  "mappings": [
    {
      "sourceControl": "SOC 2 CC6.1",
      "targetControls": ["ISO 27001 A.9.1.1", "ISO 27001 A.9.4.1"],
      "mappingConfidence": 0.95
    }
  ]
}`;

    const parsed = await generateJsonWithResilience(MODELS.PRO, prompt, frameworkMappingSchema, options);
    return parsed.mappings;
}
