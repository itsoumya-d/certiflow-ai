import path from 'path';
import { loadCountryPack, evaluateCompliancePolicy } from '@/lib/country-packs';

describe('Country Packs - Canada (CA)', () => {
  const packsDir = path.resolve(__dirname, '../../packs');

  test('loadCountryPack loads valid Canadian regulatory rules from packs/ca/rules.json', () => {
    const rules = loadCountryPack('ca', packsDir);
    expect(rules.length).toBeGreaterThanOrEqual(4);

    rules.forEach((rule) => {
      expect(rule).toHaveProperty('id');
      expect(rule).toHaveProperty('name');
      expect(rule.jurisdiction).toBe('CA');
      expect(rule).toHaveProperty('standard');
      expect(rule).toHaveProperty('what_it_decides');
      expect(rule).toHaveProperty('values');
      expect(rule).toHaveProperty('source_url');
      expect(rule).toHaveProperty('checked_on');
      expect(rule.source_url).toMatch(/^https:\/\/[^/]+\.(gc\.ca|canada\.ca)/);
    });
  });

  test('evaluateCompliancePolicy enforces CRA GST/HST threshold (CAD 150)', () => {
    // Under 150 without buyer name -> approved
    const resUnder = evaluateCompliancePolicy('issue_invoice', { amountCAD: 149.99 }, 'ca', { packsDir });
    expect(resUnder.approved).toBe(true);

    // Over 150 without buyer name -> rejected
    const resOver = evaluateCompliancePolicy('issue_invoice', { amountCAD: 150.00, buyerName: '' }, 'ca', { packsDir });
    expect(resOver.approved).toBe(false);
    expect(resOver.ruleId).toBe('CA-CRA-GST-001');
    expect(resOver.reason).toContain('CAD 150.00');
    expect(resOver.source_url).toContain('canada.ca');

    // Over 150 with buyer name -> approved
    const resValid = evaluateCompliancePolicy('issue_invoice', { amountCAD: 500.00, buyerName: 'Wealthsimple Technologies Inc.' }, 'ca', { packsDir });
    expect(resValid.approved).toBe(true);
  });

  test('evaluateCompliancePolicy enforces PIPEDA Principle 7 data encryption', () => {
    // Unencrypted PII -> rejected
    const unencrypted = evaluateCompliancePolicy('store_pii', { encrypted: false, userId: 'usr-123' }, 'ca', { packsDir });
    expect(unencrypted.approved).toBe(false);
    expect(unencrypted.ruleId).toBe('CA-PIPEDA-007');
    expect(unencrypted.source_url).toContain('priv.gc.ca');

    // Encrypted PII -> approved
    const encrypted = evaluateCompliancePolicy('store_pii', { encrypted: true, userId: 'usr-123' }, 'ca', { packsDir });
    expect(encrypted.approved).toBe(true);
  });

  test('evaluateCompliancePolicy enforces CCCS ITSG-33 privileged access MFA', () => {
    // Unverified admin session -> rejected
    const unverified = evaluateCompliancePolicy('privileged_admin_session', { mfaVerified: false }, 'ca', { packsDir });
    expect(unverified.approved).toBe(false);
    expect(unverified.ruleId).toBe('CA-CCCS-MFA-002');
    expect(unverified.source_url).toContain('cyber.gc.ca');

    // MFA verified -> approved
    const verified = evaluateCompliancePolicy('privileged_admin_session', { mfaVerified: true }, 'ca', { packsDir });
    expect(verified.approved).toBe(true);
  });

  test('evaluateCompliancePolicy enforces TBS Directive human oversight for high impact', () => {
    // High impact without human review -> rejected
    const unreviewed = evaluateCompliancePolicy('automated_scoring_decision', { impactLevel: 'high', humanAuditorApproved: false }, 'ca', { packsDir });
    expect(unreviewed.approved).toBe(false);
    expect(unreviewed.ruleId).toBe('CA-TBS-ADM-001');
    expect(unreviewed.source_url).toContain('tbs-sct.canada.ca');

    // High impact with human review -> approved
    const approved = evaluateCompliancePolicy('automated_scoring_decision', { impactLevel: 'high', humanAuditorApproved: true }, 'ca', { packsDir });
    expect(approved.approved).toBe(true);
  });

  test('loadCountryPack throws on unknown jurisdiction', () => {
    expect(() => loadCountryPack('xx', packsDir)).toThrow("Country pack 'xx' not found");
  });
});

describe('Country Packs - India (IN)', () => {
  const packsDir = path.resolve(__dirname, '../../packs');

  test('loadCountryPack loads valid Indian regulatory rules from packs/in/rules.json', () => {
    const rules = loadCountryPack('in', packsDir);
    expect(rules.length).toBeGreaterThanOrEqual(4);

    rules.forEach((rule) => {
      expect(rule).toHaveProperty('id');
      expect(rule).toHaveProperty('name');
      expect(rule.jurisdiction).toBe('IN');
      expect(rule).toHaveProperty('standard');
      expect(rule).toHaveProperty('what_it_decides');
      expect(rule).toHaveProperty('values');
      expect(rule).toHaveProperty('source_url');
      expect(rule).toHaveProperty('checked_on');
      expect(rule.source_url).toMatch(/^https:\/\/[^/]+\.(gov\.in|nic\.in|rbi\.org\.in|cert-in\.org\.in)/);
    });
  });

  test('evaluateCompliancePolicy enforces DPDP Act 2023 Sec 8 PII encryption', () => {
    // Unencrypted PII -> rejected
    const unencrypted = evaluateCompliancePolicy('store_pii', { encrypted: false, userId: 'usr-in-1' }, 'in', { packsDir });
    expect(unencrypted.approved).toBe(false);
    expect(unencrypted.ruleId).toBe('IN-DPDP-SEC8-PII');
    expect(unencrypted.reason).toContain('DPDP Act 2023 Section 8(5)');
    expect(unencrypted.source_url).toContain('meity.gov.in');

    // Encrypted PII -> approved
    const encrypted = evaluateCompliancePolicy('store_pii', { encrypted: true, userId: 'usr-in-1' }, 'in', { packsDir });
    expect(encrypted.approved).toBe(true);
  });

  test('evaluateCompliancePolicy enforces DPDP Act 2023 Sec 9 child data protection', () => {
    // Behavioral tracking of children -> rejected
    const trackingChild = evaluateCompliancePolicy(
      'process_child_data',
      { isChild: true, tracking: true, parentalConsent: true },
      'in',
      { packsDir }
    );
    expect(trackingChild.approved).toBe(false);
    expect(trackingChild.ruleId).toBe('IN-DPDP-SEC9-CHILD');
    expect(trackingChild.reason).toContain('tracking');

    // Child data without parental consent -> rejected
    const unconsented = evaluateCompliancePolicy(
      'process_child_data',
      { userAge: 14, tracking: false, parentalConsent: false },
      'in',
      { packsDir }
    );
    expect(unconsented.approved).toBe(false);
    expect(unconsented.ruleId).toBe('IN-DPDP-SEC9-CHILD');
    expect(unconsented.reason).toContain('parental consent');

    // Child data with consent and no tracking -> approved
    const consented = evaluateCompliancePolicy(
      'process_child_data',
      { userAge: 14, tracking: false, parentalConsent: true },
      'in',
      { packsDir }
    );
    expect(consented.approved).toBe(true);
  });

  test('evaluateCompliancePolicy enforces CERT-In Directions 2022 180-day log retention', () => {
    // 90 days retention -> rejected
    const shortLog = evaluateCompliancePolicy('audit_log_retention', { retentionDays: 90 }, 'in', { packsDir });
    expect(shortLog.approved).toBe(false);
    expect(shortLog.ruleId).toBe('IN-CERTIN-DIR2022-LOGS');
    expect(shortLog.reason).toContain('180 days');
    expect(shortLog.source_url).toContain('cert-in.org.in');

    // 180 days retention -> approved
    const validLog = evaluateCompliancePolicy('audit_log_retention', { retentionDays: 180 }, 'in', { packsDir });
    expect(validLog.approved).toBe(true);
  });

  test('evaluateCompliancePolicy enforces RBI IT Governance 2023 explainability and human oversight', () => {
    // High impact without explainability -> rejected
    const noExplain = evaluateCompliancePolicy(
      'automated_scoring_decision',
      { impactLevel: 'high', modelExplainabilityVerified: false, humanAuditorApproved: true },
      'in',
      { packsDir }
    );
    expect(noExplain.approved).toBe(false);
    expect(noExplain.ruleId).toBe('IN-RBI-ITGOV-2023-AI');
    expect(noExplain.reason).toContain('model explainability');
    expect(noExplain.source_url).toContain('rbi.org.in');

    // High impact without human auditor approval -> rejected
    const noHuman = evaluateCompliancePolicy(
      'automated_scoring_decision',
      { impactLevel: 'high', modelExplainabilityVerified: true, humanAuditorApproved: false },
      'in',
      { packsDir }
    );
    expect(noHuman.approved).toBe(false);
    expect(noHuman.ruleId).toBe('IN-RBI-ITGOV-2023-AI');
    expect(noHuman.reason).toContain('human-in-the-loop');

    // High impact with both explainability and human approval -> approved
    const validDecision = evaluateCompliancePolicy(
      'automated_scoring_decision',
      { impactLevel: 'high', modelExplainabilityVerified: true, humanAuditorApproved: true },
      'in',
      { packsDir }
    );
    expect(validDecision.approved).toBe(true);
  });
});

describe('Country Packs - United Arab Emirates (AE)', () => {
  const packsDir = path.resolve(__dirname, '../../packs');

  test('loadCountryPack loads valid UAE regulatory rules from packs/ae/rules.json', () => {
    const rules = loadCountryPack('ae', packsDir);
    expect(rules.length).toBeGreaterThanOrEqual(4);

    rules.forEach((rule) => {
      expect(rule).toHaveProperty('id');
      expect(rule).toHaveProperty('name');
      expect(rule.jurisdiction).toBe('AE');
      expect(rule).toHaveProperty('standard');
      expect(rule).toHaveProperty('what_it_decides');
      expect(rule).toHaveProperty('values');
      expect(rule).toHaveProperty('source_url');
      expect(rule).toHaveProperty('checked_on');
      expect(rule.source_url).toMatch(/^https:\/\/(?:[^/]+\.)?(gov\.ae|centralbank\.ae)/);
    });
  });

  test('evaluateCompliancePolicy enforces UAE PDPL Article 13 data encryption', () => {
    // Unencrypted PII -> rejected
    const unencrypted = evaluateCompliancePolicy('store_pii', { encrypted: false, userId: 'ae-usr-101' }, 'ae', { packsDir });
    expect(unencrypted.approved).toBe(false);
    expect(unencrypted.ruleId).toBe('AE-PDPL-SEC13-ENC');
    expect(unencrypted.source_url).toContain('tdra.gov.ae');

    // Encrypted PII -> approved
    const encrypted = evaluateCompliancePolicy('store_pii', { encrypted: true, userId: 'ae-usr-101' }, 'ae', { packsDir });
    expect(encrypted.approved).toBe(true);
  });

  test('evaluateCompliancePolicy enforces FTA VAT invoice threshold (AED 10,000)', () => {
    // Under AED 10,000 without buyer TRN -> approved (simplified tax invoice)
    const resUnder = evaluateCompliancePolicy('issue_invoice', { amountAED: 9999.00 }, 'ae', { packsDir });
    expect(resUnder.approved).toBe(true);

    // Over or equal to AED 10,000 without buyer name and TRN -> rejected (full tax invoice required)
    const resOverMissing = evaluateCompliancePolicy(
      'issue_invoice',
      { amountAED: 10000.00, buyerName: 'Emirates Telecom', buyerTRN: '' },
      'ae',
      { packsDir }
    );
    expect(resOverMissing.approved).toBe(false);
    expect(resOverMissing.ruleId).toBe('AE-FTA-VAT-INV10K');
    expect(resOverMissing.reason).toContain('AED 10000.00');
    expect(resOverMissing.source_url).toContain('tax.gov.ae');

    // Over AED 10,000 with valid buyer name and TRN -> approved
    const resValid = evaluateCompliancePolicy(
      'issue_invoice',
      { amountAED: 25000.00, buyerName: 'Emirates Telecom PJSC', buyerTRN: '100234567800003' },
      'ae',
      { packsDir }
    );
    expect(resValid.approved).toBe(true);
  });

  test('evaluateCompliancePolicy enforces NESA IAS privileged access MFA', () => {
    // Unverified admin session -> rejected
    const unverified = evaluateCompliancePolicy('privileged_admin_session', { mfaVerified: false }, 'ae', { packsDir });
    expect(unverified.approved).toBe(false);
    expect(unverified.ruleId).toBe('AE-NESA-IAS-MFA');
    expect(unverified.source_url).toContain('tdra.gov.ae');

    // MFA verified -> approved
    const verified = evaluateCompliancePolicy('privileged_admin_session', { mfaVerified: true }, 'ae', { packsDir });
    expect(verified.approved).toBe(true);
  });

  test('evaluateCompliancePolicy enforces CBUAE high-risk automated decision human oversight and log retention', () => {
    // High impact without human auditor approval -> rejected
    const unreviewed = evaluateCompliancePolicy(
      'automated_scoring_decision',
      { impactLevel: 'high', humanAuditorApproved: false },
      'ae',
      { packsDir }
    );
    expect(unreviewed.approved).toBe(false);
    expect(unreviewed.ruleId).toBe('AE-CBUAE-CPR-AUDIT');
    expect(unreviewed.reason).toContain('Central Bank of the UAE');
    expect(unreviewed.source_url).toContain('centralbank.ae');

    // High impact with human auditor approval -> approved
    const reviewed = evaluateCompliancePolicy(
      'automated_scoring_decision',
      { impactLevel: 'high', humanAuditorApproved: true },
      'ae',
      { packsDir }
    );
    expect(reviewed.approved).toBe(true);

    // Retention less than 1825 days (5 years) -> rejected
    const shortRetention = evaluateCompliancePolicy(
      'audit_log_retention',
      { retentionDays: 365 },
      'ae',
      { packsDir }
    );
    expect(shortRetention.approved).toBe(false);
    expect(shortRetention.ruleId).toBe('AE-CBUAE-CPR-AUDIT');
    expect(shortRetention.reason).toContain('1825 days');

    // Retention of 1825 days -> approved
    const validRetention = evaluateCompliancePolicy(
      'audit_log_retention',
      { retentionDays: 1825 },
      'ae',
      { packsDir }
    );
    expect(validRetention.approved).toBe(true);
  });
});

describe('Country Packs - New Zealand (NZ)', () => {
  const packsDir = path.resolve(__dirname, '../../packs');

  test('loadCountryPack loads valid New Zealand regulatory rules from packs/nz/rules.json', () => {
    const rules = loadCountryPack('nz', packsDir);
    expect(rules.length).toBeGreaterThanOrEqual(4);

    rules.forEach((rule) => {
      expect(rule).toHaveProperty('id');
      expect(rule).toHaveProperty('name');
      expect(rule.jurisdiction).toBe('NZ');
      expect(rule).toHaveProperty('standard');
      expect(rule).toHaveProperty('what_it_decides');
      expect(rule).toHaveProperty('values');
      expect(rule).toHaveProperty('source_url');
      expect(rule).toHaveProperty('checked_on');
      expect(rule.source_url).toMatch(/^https:\/\/([^/]+\.)?(govt\.nz|parliament\.nz|privacy\.org\.nz)/);
    });
  });

  test('evaluateCompliancePolicy enforces Privacy Act 2020 IPP 5 personal data encryption', () => {
    // Unencrypted PII -> rejected
    const unencrypted = evaluateCompliancePolicy('store_pii', { encrypted: false, userId: 'usr-nz-001' }, 'nz', { packsDir });
    expect(unencrypted.approved).toBe(false);
    expect(unencrypted.ruleId).toBe('NZ-PRIVACY-IPP5-ENC');
    expect(unencrypted.source_url).toContain('legislation.govt.nz');

    // Encrypted PII -> approved
    const encrypted = evaluateCompliancePolicy('store_pii', { encrypted: true, userId: 'usr-nz-001' }, 'nz', { packsDir });
    expect(encrypted.approved).toBe(true);
  });

  test('evaluateCompliancePolicy enforces IRD GST invoicing threshold (NZD 200.00)', () => {
    // Under NZD 200 without buyer name -> approved
    const under = evaluateCompliancePolicy('issue_invoice', { amountNZD: 185.00 }, 'nz', { packsDir });
    expect(under.approved).toBe(true);

    // Over NZD 200 without buyer name -> rejected
    const overNoBuyer = evaluateCompliancePolicy('issue_invoice', { amountNZD: 250.00, buyerName: '' }, 'nz', { packsDir });
    expect(overNoBuyer.approved).toBe(false);
    expect(overNoBuyer.ruleId).toBe('NZ-IRD-GST-INV200');
    expect(overNoBuyer.reason).toContain('NZD 200.00');
    expect(overNoBuyer.source_url).toContain('ird.govt.nz');

    // Over NZD 200 with buyer name -> approved
    const overWithBuyer = evaluateCompliancePolicy(
      'issue_invoice',
      { amountNZD: 1250.00, buyerName: 'Aotearoa Enterprise Systems Limited' },
      'nz',
      { packsDir }
    );
    expect(overWithBuyer.approved).toBe(true);
  });

  test('evaluateCompliancePolicy enforces NZISM Chapter 17 cryptographic floors (600k PBKDF2 iterations)', () => {
    // Below 600,000 PBKDF2 iterations -> rejected
    const weakIterations = evaluateCompliancePolicy(
      'cryptographic_vault_key_derivation',
      { iterations: 100000 },
      'nz',
      { packsDir }
    );
    expect(weakIterations.approved).toBe(false);
    expect(weakIterations.ruleId).toBe('NZ-NZISM-CRYPTO-PBKDF2');
    expect(weakIterations.reason).toContain('600,000 PBKDF2 iterations');
    expect(weakIterations.source_url).toContain('ncsc.govt.nz');

    // 600,000 iterations or above -> approved
    const validIterations = evaluateCompliancePolicy(
      'cryptographic_vault_key_derivation',
      { iterations: 600000 },
      'nz',
      { packsDir }
    );
    expect(validIterations.approved).toBe(true);
  });

  test('evaluateCompliancePolicy enforces Privacy Act 2020 Part 6 notifiable breach notification', () => {
    // Serious harm without Privacy Commissioner notification -> rejected
    const unnotified = evaluateCompliancePolicy(
      'report_privacy_breach',
      { causesSeriousHarm: true, commissionerNotified: false },
      'nz',
      { packsDir }
    );
    expect(unnotified.approved).toBe(false);
    expect(unnotified.ruleId).toBe('NZ-PRIVACY-BREACH-114');
    expect(unnotified.source_url).toContain('privacy.org.nz');

    // Serious harm with Privacy Commissioner notification -> approved
    const notified = evaluateCompliancePolicy(
      'report_privacy_breach',
      { causesSeriousHarm: true, commissionerNotified: true },
      'nz',
      { packsDir }
    );
    expect(notified.approved).toBe(true);

    // Minor non-serious breach -> approved
    const minor = evaluateCompliancePolicy(
      'report_privacy_breach',
      { causesSeriousHarm: false, commissionerNotified: false },
      'nz',
      { packsDir }
    );
    expect(minor.approved).toBe(true);
  });
});

describe('Country Packs - United Kingdom (GB)', () => {
  const packsDir = path.resolve(__dirname, '../../packs');

  test('loadCountryPack loads valid UK regulatory rules from packs/gb/rules.json', () => {
    const rules = loadCountryPack('gb', packsDir);
    expect(rules.length).toBeGreaterThanOrEqual(4);

    rules.forEach((rule) => {
      expect(rule).toHaveProperty('id');
      expect(rule).toHaveProperty('name');
      expect(rule.jurisdiction).toBe('GB');
      expect(rule).toHaveProperty('standard');
      expect(rule).toHaveProperty('what_it_decides');
      expect(rule).toHaveProperty('values');
      expect(rule).toHaveProperty('source_url');
      expect(rule).toHaveProperty('checked_on');
      expect(rule.source_url).toMatch(/^https:\/\/(?:[^/]+\.)?(gov\.uk|legislation\.gov\.uk|ico\.org\.uk|ncsc\.gov\.uk)/);
    });
  });

  test('evaluateCompliancePolicy enforces HMRC VAT simplified invoice threshold (£250)', () => {
    // Under £250 without buyer name -> approved
    const resUnder = evaluateCompliancePolicy(
      'issue_invoice',
      { amountGBP: 249.99 },
      'gb',
      { packsDir }
    );
    expect(resUnder.approved).toBe(true);

    // £250 or over without buyer name -> rejected
    const resOverNoBuyer = evaluateCompliancePolicy(
      'issue_invoice',
      { amountGBP: 250.00, buyerName: '' },
      'gb',
      { packsDir }
    );
    expect(resOverNoBuyer.approved).toBe(false);
    expect(resOverNoBuyer.ruleId).toBe('GB-HMRC-VAT-INV250');
    expect(resOverNoBuyer.reason).toContain('£250.00');
    expect(resOverNoBuyer.source_url).toContain('gov.uk');

    // £250 or over with buyer name -> approved
    const resOverWithBuyer = evaluateCompliancePolicy(
      'issue_invoice',
      { amountGBP: 1500.00, buyerName: 'Crown Commercial Services Tech Ltd' },
      'gb',
      { packsDir }
    );
    expect(resOverWithBuyer.approved).toBe(true);
  });

  test('evaluateCompliancePolicy enforces Data Protection Act 2018 Section 40 / UK GDPR encryption', () => {
    // Unencrypted PII -> rejected
    const unencrypted = evaluateCompliancePolicy(
      'store_pii',
      { encrypted: false, userId: 'usr-uk-001' },
      'gb',
      { packsDir }
    );
    expect(unencrypted.approved).toBe(false);
    expect(unencrypted.ruleId).toBe('GB-DPA-SEC40-ENC');
    expect(unencrypted.source_url).toContain('legislation.gov.uk');

    // Encrypted PII -> approved
    const encrypted = evaluateCompliancePolicy(
      'store_pii',
      { encrypted: true, userId: 'usr-uk-001' },
      'gb',
      { packsDir }
    );
    expect(encrypted.approved).toBe(true);
  });

  test('evaluateCompliancePolicy enforces NCSC privileged access MFA', () => {
    // Unverified admin session -> rejected
    const unverified = evaluateCompliancePolicy(
      'privileged_admin_session',
      { mfaVerified: false },
      'gb',
      { packsDir }
    );
    expect(unverified.approved).toBe(false);
    expect(unverified.ruleId).toBe('GB-NCSC-MFA-ACCESS');
    expect(unverified.source_url).toContain('ncsc.gov.uk');

    // Verified admin session -> approved
    const verified = evaluateCompliancePolicy(
      'privileged_admin_session',
      { mfaVerified: true },
      'gb',
      { packsDir }
    );
    expect(verified.approved).toBe(true);
  });

  test('evaluateCompliancePolicy enforces ICO 72-hour personal data breach notification', () => {
    // Over 72 hours without exception -> rejected
    const overdue = evaluateCompliancePolicy(
      'report_privacy_breach',
      { hoursElapsed: 73 },
      'gb',
      { packsDir }
    );
    expect(overdue.approved).toBe(false);
    expect(overdue.ruleId).toBe('GB-ICO-BREACH-72H');
    expect(overdue.reason).toContain('72 hours');
    expect(overdue.source_url).toContain('ico.org.uk');

    // Within 72 hours -> approved
    const timely = evaluateCompliancePolicy(
      'report_privacy_breach',
      { hoursElapsed: 48 },
      'gb',
      { packsDir }
    );
    expect(timely.approved).toBe(true);
  });
});

describe('Country Packs - Singapore (SG)', () => {
  const packsDir = path.resolve(__dirname, '../../packs');

  test('loadCountryPack loads valid Singapore rules from packs/sg/rules.json with .gov.sg URLs', () => {
    const rules = loadCountryPack('sg', packsDir);
    expect(rules.length).toBeGreaterThanOrEqual(4);
    rules.forEach((rule) => {
      expect(rule.jurisdiction).toBe('SG');
      expect(rule.source_url).toMatch(/^https:\/\/[^/]+\.(pdpc\.gov\.sg|iras\.gov\.sg|sso\.agc\.gov\.sg|gov\.sg)(\/|$)/);
      expect(rule.checked_on).toBe('2026-12-16');
    });
  });

  test('evaluateCompliancePolicy enforces PDPA Protection Obligation encryption (pdpc.gov.sg)', () => {
    // Source: https://www.pdpc.gov.sg/data-protection-obligations
    const unencrypted = evaluateCompliancePolicy(
      'store_pii',
      { encrypted: false, userId: 'usr-sg-001' },
      'sg',
      { packsDir }
    );
    expect(unencrypted.approved).toBe(false);
    expect(unencrypted.ruleId).toBe('SG-PDPA-PROT-024');
    expect(unencrypted.source_url).toBe('https://www.pdpc.gov.sg/data-protection-obligations');

    const encrypted = evaluateCompliancePolicy(
      'store_pii',
      { encrypted: true, userId: 'usr-sg-001' },
      'sg',
      { packsDir }
    );
    expect(encrypted.approved).toBe(true);
  });

  test('evaluateCompliancePolicy enforces PDPA 3-calendar-day breach notification (pdpc.gov.sg)', () => {
    // Source: https://www.pdpc.gov.sg/organisations/e-services/report-your-organisations-data-breach
    const overdue = evaluateCompliancePolicy(
      'report_privacy_breach',
      { affectedIndividuals: 700, causesSignificantHarm: true, hoursElapsed: 73 },
      'sg',
      { packsDir }
    );
    expect(overdue.approved).toBe(false);
    expect(overdue.ruleId).toBe('SG-PDPA-DBN-026D');
    expect(overdue.reason).toContain('3 calendar days');
    expect(overdue.source_url).toBe('https://www.pdpc.gov.sg/organisations/e-services/report-your-organisations-data-breach');

    const boundaryOk = evaluateCompliancePolicy(
      'report_privacy_breach',
      { affectedIndividuals: 700, causesSignificantHarm: true, hoursElapsed: 72 },
      'sg',
      { packsDir }
    );
    expect(boundaryOk.approved).toBe(true);
  });

  test('evaluateCompliancePolicy enforces IRAS SGD 1,000 GST tax invoice threshold (iras.gov.sg)', () => {
    // Source: https://www.iras.gov.sg/taxes/goods-services-tax-(gst)/basics-of-gst/invoicing-price-display-and-record-keeping/invoicing-customers
    const simplifiedOk = evaluateCompliancePolicy(
      'issue_invoice',
      { amountSGD: 1000.0 },
      'sg',
      { packsDir }
    );
    expect(simplifiedOk.approved).toBe(true);

    const fullMissingBuyer = evaluateCompliancePolicy(
      'issue_invoice',
      { amountSGD: 1000.01, buyerName: '' },
      'sg',
      { packsDir }
    );
    expect(fullMissingBuyer.approved).toBe(false);
    expect(fullMissingBuyer.ruleId).toBe('SG-IRAS-GST-1000');
    expect(fullMissingBuyer.reason).toContain('SGD 1,000');
    expect(fullMissingBuyer.source_url).toContain('iras.gov.sg');

    const fullValid = evaluateCompliancePolicy(
      'issue_invoice',
      { amountSGD: 1500.0, buyerName: 'Marina Bay Analytics Pte. Ltd.' },
      'sg',
      { packsDir }
    );
    expect(fullValid.approved).toBe(true);
  });

  test('evaluateCompliancePolicy enforces PDPA cross-border transfer protection and unknown errors', () => {
    // Source: https://www.pdpc.gov.sg/data-protection-obligations
    const unsafeTransfer = evaluateCompliancePolicy(
      'transfer_personal_data',
      { crossBorder: true, comparableProtection: false },
      'sg',
      { packsDir }
    );
    expect(unsafeTransfer.approved).toBe(false);
    expect(unsafeTransfer.ruleId).toBe('SG-PDPA-TRANS-026');

    const safeTransfer = evaluateCompliancePolicy(
      'transfer_personal_data',
      { crossBorder: true, comparableProtection: true },
      'sg',
      { packsDir }
    );
    expect(safeTransfer.approved).toBe(true);

    expect(() => evaluateCompliancePolicy('store_pii', { encrypted: true }, 'zz', { packsDir })).toThrow(
      "Country pack 'zz' not found"
    );
  });
});

describe('Country Packs - Germany (DE)', () => {
  const packsDir = path.resolve(__dirname, '../../packs');

  test('loadCountryPack loads valid German rules from packs/de/rules.json with official URLs', () => {
    const rules = loadCountryPack('de', packsDir);
    expect(rules.length).toBeGreaterThanOrEqual(4);
    rules.forEach((rule) => {
      expect(rule.jurisdiction).toBe('DE');
      expect(rule.source_url).toMatch(/^https:\/\/[^/]+\.(gesetze-im-internet\.de|bfdi\.bund\.de|bsi\.bund\.de)(\/|$)/);
      expect(rule.checked_on).toBe('2026-12-19');
    });
  });

  test('evaluateCompliancePolicy enforces BDSG § 38 DPO 20-person threshold (gesetze-im-internet.de)', () => {
    // Source: https://www.gesetze-im-internet.de/bdsg_2018/__38.html
    expect(
      evaluateCompliancePolicy('designate_dpo', { automatedProcessingPersons: 19, dpoDesignated: false }, 'de', { packsDir }).approved
    ).toBe(true);

    const missingDpo = evaluateCompliancePolicy(
      'designate_dpo',
      { automatedProcessingPersons: 20, dpoDesignated: false },
      'de',
      { packsDir }
    );
    expect(missingDpo.approved).toBe(false);
    expect(missingDpo.ruleId).toBe('DE-BDSG-DPO-038');
    expect(missingDpo.source_url).toBe('https://www.gesetze-im-internet.de/bdsg_2018/__38.html');

    const dpiaNoDpo = evaluateCompliancePolicy(
      'designate_dpo',
      { automatedProcessingPersons: 5, requiresArt35Dpia: true, dpoDesignated: false },
      'de',
      { packsDir }
    );
    expect(dpiaNoDpo.approved).toBe(false);
  });

  test('evaluateCompliancePolicy enforces BDSG § 65 72-hour breach notice (gesetze-im-internet.de)', () => {
    // Source: https://www.gesetze-im-internet.de/bdsg_2018/__65.html
    expect(
      evaluateCompliancePolicy('report_privacy_breach', { hoursElapsed: 72, posesRiskToPersons: true }, 'de', { packsDir }).approved
    ).toBe(true);

    const lateNoReason = evaluateCompliancePolicy(
      'report_privacy_breach',
      { hoursElapsed: 73, posesRiskToPersons: true, delayReason: '' },
      'de',
      { packsDir }
    );
    expect(lateNoReason.approved).toBe(false);
    expect(lateNoReason.ruleId).toBe('DE-BDSG-DBN-065');
    expect(lateNoReason.source_url).toBe('https://www.gesetze-im-internet.de/bdsg_2018/__65.html');

    expect(
      evaluateCompliancePolicy(
        'report_privacy_breach',
        { hoursElapsed: 80, posesRiskToPersons: true, delayReason: 'Forensic scope verification pending' },
        'de',
        { packsDir }
      ).approved
    ).toBe(true);
  });

  test('evaluateCompliancePolicy enforces UStDV § 33 EUR 250 simplified invoice ceiling (gesetze-im-internet.de)', () => {
    // Source: https://www.gesetze-im-internet.de/ustdv_1980/__33.html
    expect(evaluateCompliancePolicy('issue_invoice', { amountEUR: 250.0 }, 'de', { packsDir }).approved).toBe(true);

    const missingBuyer = evaluateCompliancePolicy('issue_invoice', { amountEUR: 250.01, buyerName: '' }, 'de', { packsDir });
    expect(missingBuyer.approved).toBe(false);
    expect(missingBuyer.ruleId).toBe('DE-USTDV-INV-033');
    expect(missingBuyer.source_url).toBe('https://www.gesetze-im-internet.de/ustdv_1980/__33.html');

    expect(
      evaluateCompliancePolicy('issue_invoice', { amountEUR: 900.0, buyerName: 'Muster GmbH' }, 'de', { packsDir }).approved
    ).toBe(true);
  });

  test('evaluateCompliancePolicy enforces AO § 147 retention periods 10 / 8 / 6 years (gesetze-im-internet.de)', () => {
    // Source: https://www.gesetze-im-internet.de/ao_1977/__147.html
    const shortVoucher = evaluateCompliancePolicy(
      'retain_accounting_record',
      { recordType: 'booking_voucher', retentionYears: 7 },
      'de',
      { packsDir }
    );
    expect(shortVoucher.approved).toBe(false);
    expect(shortVoucher.ruleId).toBe('DE-AO-RET-147');
    expect(shortVoucher.source_url).toBe('https://www.gesetze-im-internet.de/ao_1977/__147.html');

    expect(
      evaluateCompliancePolicy('retain_accounting_record', { recordType: 'booking_voucher', retentionYears: 8 }, 'de', { packsDir }).approved
    ).toBe(true);
    expect(
      evaluateCompliancePolicy('retain_accounting_record', { recordType: 'books', retentionYears: 9 }, 'de', { packsDir }).approved
    ).toBe(false);
    expect(
      evaluateCompliancePolicy('retain_accounting_record', { recordType: 'other', retentionYears: 6 }, 'de', { packsDir }).approved
    ).toBe(true);
  });
});

describe('Country Packs - Netherlands (NL)', () => {
  const packsDir = path.resolve(__dirname, '../../packs');

  test('loadCountryPack loads valid Netherlands rules from packs/nl/rules.json with official URLs', () => {
    const rules = loadCountryPack('nl', packsDir);
    expect(rules.length).toBeGreaterThanOrEqual(4);
    rules.forEach((rule) => {
      expect(rule.jurisdiction).toBe('NL');
      expect(rule.source_url).toMatch(/^https:\/\/[^/]+\.(ncsc\.nl|rijksoverheid\.nl|overheid\.nl|autoriteitpersoonsgegevens\.nl|belastingdienst\.nl)(\/|$)/);
      expect(rule.checked_on).toBe('2026-12-25');
    });
  });

  test('evaluateCompliancePolicy enforces Cbw 24-hour early warning (ncsc.nl/cyberbeveiligingswet-nis2/meldplicht)', () => {
    // Source: https://www.ncsc.nl/cyberbeveiligingswet-nis2/meldplicht
    expect(
      evaluateCompliancePolicy('cbw_early_warning', { hoursElapsed: 24, significantIncident: true, earlyWarningSubmitted: false }, 'nl', { packsDir }).approved
    ).toBe(true);

    const lateEarly = evaluateCompliancePolicy(
      'cbw_early_warning',
      { hoursElapsed: 25, significantIncident: true, earlyWarningSubmitted: false },
      'nl',
      { packsDir }
    );
    expect(lateEarly.approved).toBe(false);
    expect(lateEarly.ruleId).toBe('NL-CBW-EARLY-24H');
    expect(lateEarly.source_url).toBe('https://www.ncsc.nl/cyberbeveiligingswet-nis2/meldplicht');

    expect(
      evaluateCompliancePolicy('cbw_early_warning', { hoursElapsed: 30, significantIncident: true, earlyWarningSubmitted: true }, 'nl', { packsDir }).approved
    ).toBe(true);
  });

  test('evaluateCompliancePolicy enforces Cbw 72-hour notification and 1-month report (ncsc.nl/cyberbeveiligingswet-nis2/meldplicht)', () => {
    // Source: https://www.ncsc.nl/cyberbeveiligingswet-nis2/meldplicht
    expect(
      evaluateCompliancePolicy('report_security_incident', { hoursElapsed: 72, notificationSubmitted: false }, 'nl', { packsDir }).approved
    ).toBe(true);

    const lateNotif = evaluateCompliancePolicy(
      'report_security_incident',
      { hoursElapsed: 73, notificationSubmitted: false },
      'nl',
      { packsDir }
    );
    expect(lateNotif.approved).toBe(false);
    expect(lateNotif.ruleId).toBe('NL-CBW-NOTIF-72H');
    expect(lateNotif.source_url).toBe('https://www.ncsc.nl/cyberbeveiligingswet-nis2/meldplicht');

    const lateFinal = evaluateCompliancePolicy(
      'report_security_incident',
      { hoursElapsed: 24, notificationSubmitted: true, monthsElapsed: 2, finalReportSubmitted: false, progressReportSubmitted: false },
      'nl',
      { packsDir }
    );
    expect(lateFinal.approved).toBe(false);
    expect(lateFinal.ruleId).toBe('NL-CBW-NOTIF-72H');

    expect(
      evaluateCompliancePolicy(
        'report_security_incident',
        { hoursElapsed: 24, notificationSubmitted: true, monthsElapsed: 2, progressReportSubmitted: true },
        'nl',
        { packsDir }
      ).approved
    ).toBe(true);
  });

  test('evaluateCompliancePolicy enforces Cbw 10 duty-of-care measures (ncsc.nl/cyberbeveiligingswet-nis2/zorgplicht)', () => {
    // Source: https://www.ncsc.nl/cyberbeveiligingswet-nis2/zorgplicht
    const shortCare = evaluateCompliancePolicy('cbw_duty_of_care', { implementedMeasures: 9 }, 'nl', { packsDir });
    expect(shortCare.approved).toBe(false);
    expect(shortCare.ruleId).toBe('NL-CBW-CARE-010');
    expect(shortCare.source_url).toBe('https://www.ncsc.nl/cyberbeveiligingswet-nis2/zorgplicht');

    expect(evaluateCompliancePolicy('cbw_duty_of_care', { implementedMeasures: 10 }, 'nl', { packsDir }).approved).toBe(true);
  });

  test('evaluateCompliancePolicy enforces Cbw MijnNCSC entity registration (ncsc.nl/cyberbeveiligingswet-nis2/registreren)', () => {
    // Source: https://www.ncsc.nl/cyberbeveiligingswet-nis2/registreren
    const unregistered = evaluateCompliancePolicy('cbw_entity_registration', { inScope: true, registeredOnMijnNcsc: false }, 'nl', { packsDir });
    expect(unregistered.approved).toBe(false);
    expect(unregistered.ruleId).toBe('NL-CBW-REG-001');
    expect(unregistered.source_url).toBe('https://www.ncsc.nl/cyberbeveiligingswet-nis2/registreren');

    expect(evaluateCompliancePolicy('cbw_entity_registration', { inScope: true, registeredOnMijnNcsc: true }, 'nl', { packsDir }).approved).toBe(true);
    expect(evaluateCompliancePolicy('cbw_entity_registration', { inScope: false, registeredOnMijnNcsc: false }, 'nl', { packsDir }).approved).toBe(true);
  });
});
