export type Severity = "P1" | "P2" | "P3" | "P4";
export type SupportTier = "L1" | "L2" | "L3";
export type IncidentStatus = "open" | "acknowledged" | "resolved";
export type BuildRunControlId =
  | "SLA_RESPONSE"
  | "SLA_RESOLUTION"
  | "ESCALATION_OWNER"
  | "CHANGE_DEPENDENCY_IMPACT"
  | "HANDOVER_RUNBOOK";

export interface SlaTarget {
  responseMinutes: number;
  resolutionMinutes: number;
}
export type SlaPolicy = Record<Severity, SlaTarget>;

export interface IncidentRecord {
  id: string;
  service: string;
  severity: Severity;
  tier: SupportTier;
  status: IncidentStatus;
  openedAt: string;
  acknowledgedAt?: string;
  resolvedAt?: string;
  owner?: string;
  runbookRef?: string;
  changeRef?: string;
  dependenciesAssessed?: boolean;
}

export interface ControlFinding {
  incidentId: string;
  service: string;
  controlId: BuildRunControlId;
  clause: string;
  passed: boolean;
  elapsedMinutes?: number;
  targetMinutes?: number;
  why?: string;
  nextAction?: string;
}

export interface BuildRunSlaReport {
  evaluatedAt: string;
  controlsChecked: number;
  totalControls: number;
  incidentCount: number;
  totalChecks: number;
  passedControls: number;
  failedControls: number;
  complianceRate: number;
  breachedIds: string[];
  escalations: string[];
  affectedDependencies: Record<string, string[]>;
  findings: ControlFinding[];
}

export type BuildRunSlaErrorCode = "EMPTY_INPUT" | "MALFORMED_INPUT" | "INVALID_POLICY" | "SOURCE_ERROR";

export class BuildRunSlaError extends Error {
  readonly code: BuildRunSlaErrorCode;
  constructor(code: BuildRunSlaErrorCode, message: string) {
    super(message);
    this.name = "BuildRunSlaError";
    this.code = code;
  }
}

export const ALL_BUILD_RUN_CONTROLS: readonly BuildRunControlId[] = [
  "SLA_RESPONSE",
  "SLA_RESOLUTION",
  "ESCALATION_OWNER",
  "CHANGE_DEPENDENCY_IMPACT",
  "HANDOVER_RUNBOOK",
] as const;

export const DEFAULT_SLA_POLICY: SlaPolicy = {
  P1: { responseMinutes: 15, resolutionMinutes: 120 },
  P2: { responseMinutes: 30, resolutionMinutes: 240 },
  P3: { responseMinutes: 120, resolutionMinutes: 1440 },
  P4: { responseMinutes: 480, resolutionMinutes: 2880 },
};

const VALID_SEVERITIES = new Set<string>(["P1", "P2", "P3", "P4"]);
const VALID_TIERS = new Set<string>(["L1", "L2", "L3"]);
const VALID_STATUSES = new Set<string>(["open", "acknowledged", "resolved"]);

function parseIsoMs(value: unknown, field: string, id: string): number {
  if (typeof value !== "string" || !value.trim()) {
    throw new BuildRunSlaError("MALFORMED_INPUT", `Incident ${id} has invalid ${field} timestamp.`);
  }
  const ms = Date.parse(value);
  if (!Number.isFinite(ms)) {
    throw new BuildRunSlaError("MALFORMED_INPUT", `Incident ${id} has unparseable ${field}: ${value}.`);
  }
  return ms;
}

function validatePolicy(policy: SlaPolicy): void {
  for (const sev of VALID_SEVERITIES as Set<Severity>) {
    const t = policy[sev];
    if (!t || !Number.isFinite(t.responseMinutes) || !Number.isFinite(t.resolutionMinutes) || t.responseMinutes <= 0 || t.resolutionMinutes <= 0 || t.responseMinutes > t.resolutionMinutes) {
      throw new BuildRunSlaError("INVALID_POLICY", `SLA policy for ${sev} must have 0 < responseMinutes <= resolutionMinutes.`);
    }
  }
}

export function evaluateBuildRunSla(
  incidents: IncidentRecord[],
  options: { nowIso?: string; policy?: SlaPolicy; dependencyLoader?: (service: string) => string[] } = {}
): BuildRunSlaReport {
  if (!Array.isArray(incidents) || incidents.length === 0) {
    throw new BuildRunSlaError("EMPTY_INPUT", "At least one incident record is required for SLA evaluation.");
  }
  const policy = options.policy ?? DEFAULT_SLA_POLICY;
  validatePolicy(policy);
  const evaluatedAt = options.nowIso ?? new Date().toISOString();
  const nowMs = parseIsoMs(evaluatedAt, "nowIso", "clock");

  const findings: ControlFinding[] = [];
  const breachedSet = new Set<string>();
  const escalationSet = new Set<string>();
  const affectedDependencies: Record<string, string[]> = {};

  for (const rec of incidents) {
    if (!rec || !rec.id?.trim() || !rec.service?.trim()) {
      throw new BuildRunSlaError("MALFORMED_INPUT", "Incident record requires non-empty id and service.");
    }
    if (!VALID_SEVERITIES.has(rec.severity) || !VALID_TIERS.has(rec.tier) || !VALID_STATUSES.has(rec.status)) {
      throw new BuildRunSlaError("MALFORMED_INPUT", `Incident ${rec.id} has invalid severity, tier, or status.`);
    }
    const openedMs = parseIsoMs(rec.openedAt, "openedAt", rec.id);
    const ackMs = rec.acknowledgedAt !== undefined ? parseIsoMs(rec.acknowledgedAt, "acknowledgedAt", rec.id) : undefined;
    const resMs = rec.resolvedAt !== undefined ? parseIsoMs(rec.resolvedAt, "resolvedAt", rec.id) : undefined;
    if ((ackMs !== undefined && ackMs < openedMs) || (resMs !== undefined && resMs < openedMs) || (ackMs !== undefined && resMs !== undefined && resMs < ackMs)) {
      throw new BuildRunSlaError("MALFORMED_INPUT", `Incident ${rec.id} timestamps are out of order.`);
    }

    const target = policy[rec.severity];
    const respElapsed = ((ackMs ?? resMs ?? nowMs) - openedMs) / 60000;
    const respOk = respElapsed <= target.responseMinutes;
    findings.push({ incidentId: rec.id, service: rec.service, controlId: "SLA_RESPONSE", clause: "BR-SLA-01", passed: respOk, elapsedMinutes: respElapsed, targetMinutes: target.responseMinutes, ...(respOk ? {} : { why: `Response took ${respElapsed}m (limit ${target.responseMinutes}m).`, nextAction: `Escalate ${rec.id} to ${rec.tier} lead.` }) });
    if (!respOk) breachedSet.add(rec.id);

    const resElapsed = ((resMs ?? nowMs) - openedMs) / 60000;
    const resOk = resElapsed <= target.resolutionMinutes;
    findings.push({ incidentId: rec.id, service: rec.service, controlId: "SLA_RESOLUTION", clause: "BR-SLA-02", passed: resOk, elapsedMinutes: resElapsed, targetMinutes: target.resolutionMinutes, ...(resOk ? {} : { why: `Resolution elapsed ${resElapsed}m (limit ${target.resolutionMinutes}m).`, nextAction: `Assign L3 root-cause review for ${rec.service}.` }) });
    if (!resOk) breachedSet.add(rec.id);

    const hasOwner = typeof rec.owner === "string" && rec.owner.trim().length > 0;
    const ownerOk = (rec.severity !== "P1" && rec.tier !== "L3") || hasOwner;
    findings.push({ incidentId: rec.id, service: rec.service, controlId: "ESCALATION_OWNER", clause: "BR-ESC-01", passed: ownerOk, ...(ownerOk ? {} : { why: `${rec.severity}/${rec.tier} incident lacks a named owner.`, nextAction: `Assign on-call owner for ${rec.id}.` }) });
    if (!ownerOk || (rec.severity === "P1" && rec.status !== "resolved")) escalationSet.add(rec.id);

    const hasChange = typeof rec.changeRef === "string" && rec.changeRef.trim().length > 0;
    if (options.dependencyLoader && hasChange) {
      let deps: unknown;
      try {
        deps = options.dependencyLoader(rec.service);
      } catch (err) {
        throw new BuildRunSlaError("SOURCE_ERROR", `Dependency lookup failed for ${rec.service} (${rec.id}): ${err instanceof Error ? err.message : String(err)}`);
      }
      if (!Array.isArray(deps) || deps.some((d) => typeof d !== "string")) {
        throw new BuildRunSlaError("SOURCE_ERROR", `Dependency lookup for ${rec.service} (${rec.id}) returned invalid data.`);
      }
      affectedDependencies[rec.id] = [...deps];
    }
    const depOk = !hasChange || rec.dependenciesAssessed === true;
    findings.push({ incidentId: rec.id, service: rec.service, controlId: "CHANGE_DEPENDENCY_IMPACT", clause: "BR-CHG-01", passed: depOk, ...(depOk ? {} : { why: `Change ${rec.changeRef} lacks dependency sign-off.`, nextAction: `Assess dependent services for ${rec.service}.` }) });

    const runbookOk = typeof rec.runbookRef === "string" && rec.runbookRef.trim().length > 0;
    findings.push({ incidentId: rec.id, service: rec.service, controlId: "HANDOVER_RUNBOOK", clause: "BR-OPS-01", passed: runbookOk, ...(runbookOk ? {} : { why: "No runbook linked for handover.", nextAction: `Link recovery runbook for ${rec.service}.` }) });
  }

  const passedControls = findings.filter((f) => f.passed).length;
  return {
    evaluatedAt,
    controlsChecked: ALL_BUILD_RUN_CONTROLS.length,
    totalControls: ALL_BUILD_RUN_CONTROLS.length,
    incidentCount: incidents.length,
    totalChecks: findings.length,
    passedControls,
    failedControls: findings.length - passedControls,
    complianceRate: passedControls / findings.length,
    breachedIds: [...breachedSet],
    escalations: [...escalationSet],
    affectedDependencies,
    findings,
  };
}
