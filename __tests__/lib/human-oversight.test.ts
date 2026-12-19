import {
  OversightEvent,
  OversightValidationError,
  isOversightMetricsEnabled,
  measureHumanOversight,
} from '@/lib/human-oversight';

const HEALTHY_EVENTS: OversightEvent[] = [
  { eventId: 'e1', agentId: 'a1', riskLevel: 'high', decision: 'approved', reviewerId: 'rev-1', reviewDurationMs: 12000 },
  { eventId: 'e2', agentId: 'a1', riskLevel: 'medium', decision: 'overridden', reviewerId: 'rev-2', reviewDurationMs: 18500 },
  { eventId: 'e3', agentId: 'a1', riskLevel: 'low', decision: 'approved', reviewerId: 'rev-1', reviewDurationMs: 6200 },
  { eventId: 'e4', agentId: 'a1', riskLevel: 'medium', decision: 'approved', reviewerId: 'rev-2', reviewDurationMs: 9000 },
  { eventId: 'e5', agentId: 'a1', riskLevel: 'low', decision: 'auto_executed' },
];

describe('human-oversight metrics (feature-flagged)', () => {
  it('stays disabled by default unless CERTIFLOW_OVERSIGHT_METRICS or enabled option is set', () => {
    expect(isOversightMetricsEnabled({})).toBe(false);
    expect(isOversightMetricsEnabled({ CERTIFLOW_OVERSIGHT_METRICS: '1' })).toBe(true);
    expect(measureHumanOversight(HEALTHY_EVENTS, { enabled: false })).toBeNull();
  });

  it('reports healthy metrics on a balanced human-in-the-loop stream', () => {
    const report = measureHumanOversight(HEALTHY_EVENTS, { enabled: true });
    expect(report).not.toBeNull();
    expect(report).toMatchObject({
      totalActions: 5,
      reviewedActions: 4,
      approvedActions: 3,
      overriddenActions: 1,
      rubberStampedActions: 0,
      unreviewedHighRiskActions: 0,
      oversightCoveragePct: 80,
      overrideRatePct: 25,
      rubberStampRatePct: 0,
      healthy: true,
      alerts: [],
    });
  });

  it('flags rubber-stamp spikes and unreviewed high-risk actions', () => {
    const events: OversightEvent[] = [
      { eventId: 'r1', agentId: 'a1', riskLevel: 'high', decision: 'auto_executed' },
      { eventId: 'r2', agentId: 'a1', riskLevel: 'medium', decision: 'approved', reviewerId: 'rev-1', reviewDurationMs: 400 },
      { eventId: 'r3', agentId: 'a1', riskLevel: 'low', decision: 'approved', reviewerId: 'rev-1', reviewDurationMs: 500 },
    ];
    const report = measureHumanOversight(events, { enabled: true });
    expect(report?.healthy).toBe(false);
    expect(report?.alerts.some((a) => a.startsWith('LOW_OVERSIGHT_COVERAGE'))).toBe(true);
    expect(report?.alerts.some((a) => a.startsWith('RUBBER_STAMP_SPIKE'))).toBe(true);
    expect(report?.alerts.some((a) => a.startsWith('UNREVIEWED_HIGH_RISK'))).toBe(true);
  });

  it('treats exact minReviewMs boundary as deliberate review rather than rubber-stamp', () => {
    const events: OversightEvent[] = [
      { eventId: 'b1', agentId: 'a1', riskLevel: 'high', decision: 'approved', reviewerId: 'rev-1', reviewDurationMs: 3000 },
    ];
    const report = measureHumanOversight(events, { enabled: true, minReviewMs: 3000 });
    expect(report?.rubberStampedActions).toBe(0);
    expect(report?.healthy).toBe(true);
  });

  it('rejects malformed or negative inputs with OversightValidationError', () => {
    expect(() =>
      measureHumanOversight([{ eventId: ' ', agentId: 'a1', riskLevel: 'low', decision: 'approved' }], { enabled: true }),
    ).toThrow(OversightValidationError);
    expect(() =>
      measureHumanOversight(
        [{ eventId: 'x1', agentId: 'a1', riskLevel: 'low', decision: 'approved', reviewerId: 'r', reviewDurationMs: -10 }],
        { enabled: true },
      ),
    ).toThrow(OversightValidationError);
  });
});
