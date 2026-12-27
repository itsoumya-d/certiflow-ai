export type TrustTier = "verified_high" | "needs_review" | "low_confidence" | "ungrounded";
export type AnalysisTrustErrorCode = "INVALID_INPUT" | "VERIFIER_FAILED" | "VERIFIER_TIMEOUT";

export class AnalysisTrustError extends Error {
  readonly code: AnalysisTrustErrorCode;
  constructor(code: AnalysisTrustErrorCode, message: string) {
    super(message);
    this.name = "AnalysisTrustError";
    this.code = code;
  }
}

export interface FindingRecord {
  id: string;
  category: string;
  summary: string;
  confidence: number;
  citedSources: string[];
  verified: boolean;
  amount?: number;
}

export interface ClassifiedFinding extends FindingRecord {
  trustTier: TrustTier;
  checkHint: string;
}

export interface CategoryMetric {
  category: string;
  count: number;
  verifiedCount: number;
  ungroundedCount: number;
  avgConfidence: number;
  totalAmount: number;
}

export interface TrustSummaryOptions {
  page?: number;
  pageSize?: number;
  minHighConfidence?: number;
  minReviewConfidence?: number;
  minCitations?: number;
}

export interface AnalysisTrustSummary {
  totalCount: number;
  totalAmount: number;
  groundingRatio: number;
  tierCounts: Record<TrustTier, number>;
  categoryMetrics: CategoryMetric[];
  page: number;
  pageSize: number;
  totalPages: number;
  pageItems: ClassifiedFinding[];
  trustWarnings: string[];
}

export interface SourceVerifierOptions extends TrustSummaryOptions {
  timeoutMs?: number;
  sourceVerifier?: (sources: string[]) => Promise<Record<string, boolean>>;
}

function assertUnit(value: number, name: string): void {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 1) {
    throw new AnalysisTrustError("INVALID_INPUT", `${name} must be a finite number in [0, 1].`);
  }
}

function validateFinding(item: unknown, i: number): FindingRecord {
  if (!item || typeof item !== "object" || Array.isArray(item)) {
    throw new AnalysisTrustError("INVALID_INPUT", `findings[${i}] must be an object.`);
  }
  const f = item as Partial<FindingRecord>;
  for (const key of ["id", "category", "summary"] as const) {
    if (typeof f[key] !== "string" || !f[key]!.trim()) {
      throw new AnalysisTrustError("INVALID_INPUT", `findings[${i}].${key} must be a non-empty string.`);
    }
  }
  assertUnit(f.confidence as number, `findings[${i}].confidence`);
  if (!Array.isArray(f.citedSources) || f.citedSources.some((s) => typeof s !== "string")) {
    throw new AnalysisTrustError("INVALID_INPUT", `findings[${i}].citedSources must be a string array.`);
  }
  if (typeof f.verified !== "boolean") {
    throw new AnalysisTrustError("INVALID_INPUT", `findings[${i}].verified must be a boolean.`);
  }
  if (f.amount !== undefined && (typeof f.amount !== "number" || !Number.isFinite(f.amount) || f.amount < 0)) {
    throw new AnalysisTrustError("INVALID_INPUT", `findings[${i}].amount must be a non-negative finite number.`);
  }
  return {
    id: f.id!.trim(),
    category: f.category!.trim(),
    summary: f.summary!.trim(),
    confidence: f.confidence as number,
    citedSources: f.citedSources.map((s) => s.trim()).filter(Boolean),
    verified: f.verified,
    amount: f.amount,
  };
}

export function classifyFindingTrust(
  finding: FindingRecord,
  minHigh = 0.85,
  minReview = 0.5,
  minCitations = 1
): { trustTier: TrustTier; checkHint: string } {
  if (finding.citedSources.length < minCitations) {
    return { trustTier: "ungrounded", checkHint: "No source cited; inspect primary records before acting." };
  }
  if (finding.confidence >= minHigh && finding.verified) {
    return { trustTier: "verified_high", checkHint: "Cited and verified; spot-check source link if material." };
  }
  if (finding.confidence >= minReview) {
    const hint = finding.verified
      ? "Confidence below high-trust threshold; review supporting evidence."
      : "Source cited but unverified; confirm claim against cited record.";
    return { trustTier: "needs_review", checkHint: hint };
  }
  return { trustTier: "low_confidence", checkHint: "Model confidence is low; require manual verification." };
}

export function summarizeAnalysisTrust(findings: unknown, options: TrustSummaryOptions = {}): AnalysisTrustSummary {
  if (!Array.isArray(findings)) throw new AnalysisTrustError("INVALID_INPUT", "findings must be an array.");
  const page = options.page ?? 1;
  const pageSize = options.pageSize ?? 25;
  const minHigh = options.minHighConfidence ?? 0.85;
  const minReview = options.minReviewConfidence ?? 0.5;
  const minCitations = options.minCitations ?? 1;

  if (!Number.isInteger(page) || page < 1) throw new AnalysisTrustError("INVALID_INPUT", "page must be a positive integer.");
  if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > 500) {
    throw new AnalysisTrustError("INVALID_INPUT", "pageSize must be an integer between 1 and 500.");
  }
  assertUnit(minHigh, "minHighConfidence");
  assertUnit(minReview, "minReviewConfidence");
  if (minReview > minHigh) throw new AnalysisTrustError("INVALID_INPUT", "minReviewConfidence cannot exceed minHighConfidence.");
  if (!Number.isInteger(minCitations) || minCitations < 1) {
    throw new AnalysisTrustError("INVALID_INPUT", "minCitations must be a positive integer.");
  }

  const tierCounts: Record<TrustTier, number> = { verified_high: 0, needs_review: 0, low_confidence: 0, ungrounded: 0 };
  if (findings.length === 0) {
    return { totalCount: 0, totalAmount: 0, groundingRatio: 0, tierCounts, categoryMetrics: [], page, pageSize, totalPages: 0, pageItems: [], trustWarnings: [] };
  }

  const classified: ClassifiedFinding[] = [];
  const categories = new Map<string, { count: number; verifiedCount: number; ungroundedCount: number; confSum: number; amountSum: number }>();
  let totalAmount = 0;
  let groundedCount = 0;

  for (let i = 0; i < findings.length; i += 1) {
    const clean = validateFinding(findings[i], i);
    const { trustTier, checkHint } = classifyFindingTrust(clean, minHigh, minReview, minCitations);
    tierCounts[trustTier] += 1;
    if (trustTier !== "ungrounded") groundedCount += 1;
    const amt = clean.amount ?? 0;
    totalAmount += amt;
    const b = categories.get(clean.category) ?? { count: 0, verifiedCount: 0, ungroundedCount: 0, confSum: 0, amountSum: 0 };
    b.count += 1;
    if (clean.verified) b.verifiedCount += 1;
    if (trustTier === "ungrounded") b.ungroundedCount += 1;
    b.confSum += clean.confidence;
    b.amountSum += amt;
    categories.set(clean.category, b);
    classified.push({ ...clean, trustTier, checkHint });
  }

  const categoryMetrics: CategoryMetric[] = Array.from(categories.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([category, b]) => ({
      category,
      count: b.count,
      verifiedCount: b.verifiedCount,
      ungroundedCount: b.ungroundedCount,
      avgConfidence: Number((b.confSum / b.count).toFixed(4)),
      totalAmount: Number(b.amountSum.toFixed(2)),
    }));

  const warnings: string[] = [];
  if (tierCounts.ungrounded > 0) warnings.push(`${tierCounts.ungrounded} finding(s) lack required citations and must not be auto-accepted.`);
  const unverifiedHigh = classified.filter((c) => c.confidence >= minHigh && !c.verified).length;
  if (unverifiedHigh > 0) warnings.push(`${unverifiedHigh} high-confidence finding(s) remain unverified; confirm before approval.`);

  const start = (page - 1) * pageSize;
  return {
    totalCount: classified.length,
    totalAmount: Number(totalAmount.toFixed(2)),
    groundingRatio: Number((groundedCount / classified.length).toFixed(4)),
    tierCounts,
    categoryMetrics,
    page,
    pageSize,
    totalPages: Math.ceil(classified.length / pageSize),
    pageItems: classified.slice(start, start + pageSize),
    trustWarnings: warnings,
  };
}

export async function summarizeAnalysisWithSourceCheck(
  findings: unknown,
  options: SourceVerifierOptions = {}
): Promise<AnalysisTrustSummary> {
  const initial = summarizeAnalysisTrust(findings, options);
  if (!options.sourceVerifier || initial.totalCount === 0) return initial;
  const timeoutMs = options.timeoutMs ?? 5_000;
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    throw new AnalysisTrustError("INVALID_INPUT", "timeoutMs must be a positive finite number.");
  }

  const all = findings as FindingRecord[];
  const sources = Array.from(new Set(all.flatMap((f) => f.citedSources)));
  let timer: ReturnType<typeof setTimeout> | undefined;
  let verifiedMap: Record<string, boolean>;
  try {
    verifiedMap = await Promise.race([
      options.sourceVerifier(sources),
      new Promise<Record<string, boolean>>((_, reject) => {
        timer = setTimeout(() => reject(new AnalysisTrustError("VERIFIER_TIMEOUT", `sourceVerifier timed out after ${timeoutMs}ms.`)), timeoutMs);
      }),
    ]);
  } catch (err) {
    if (err instanceof AnalysisTrustError) throw err;
    throw new AnalysisTrustError("VERIFIER_FAILED", `sourceVerifier failed: ${err instanceof Error ? err.message : String(err)}`);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }

  const refreshed = all.map((f) => ({
    ...f,
    verified: f.verified && f.citedSources.length > 0 && f.citedSources.every((s) => verifiedMap[s] === true),
  }));
  return summarizeAnalysisTrust(refreshed, options);
}
