import fs from 'fs';
import path from 'path';

export interface CountryRule {
  id: string;
  name: string;
  jurisdiction: string;
  standard: string;
  what_it_decides: string;
  values: Record<string, unknown>;
  source_url: string;
  checked_on: string;
}

export interface ComplianceEvaluationResult {
  approved: boolean;
  ruleId?: string;
  reason?: string;
  source_url?: string;
}

const OFFICIAL_DOMAIN_PATTERNS: Record<string, { pattern: RegExp; description: string }> = {
  ca: {
    pattern: /\.(gc\.ca|canada\.ca)$/i,
    description: 'an official Canadian government domain (*.gc.ca or *.canada.ca)',
  },
  in: {
    pattern: /(^|\.)(gov\.in|nic\.in|rbi\.org\.in|cert-in\.org\.in)$/i,
    description: 'an official Indian government or statutory regulatory domain (*.gov.in, *.nic.in, *.cert-in.org.in, *.rbi.org.in)',
  },
  ae: {
    pattern: /(^|\.)(gov\.ae|centralbank\.ae)$/i,
    description: 'an official UAE federal government or statutory authority domain (*.gov.ae or *.centralbank.ae)',
  },
  nz: {
    pattern: /(^|\.)(govt\.nz|parliament\.nz|privacy\.org\.nz|ncsc\.govt\.nz|ird\.govt\.nz)$/i,
    description: 'an official New Zealand government, parliament, or statutory regulatory domain (*.govt.nz, *.privacy.org.nz, *.ncsc.govt.nz, *.ird.govt.nz)',
  },
  gb: {
    pattern: /(^|\.)(gov\.uk|legislation\.gov\.uk|ico\.org\.uk|ncsc\.gov\.uk)$/i,
    description: 'an official United Kingdom government, legislation, ICO, or NCSC domain (*.gov.uk, *.legislation.gov.uk, *.ico.org.uk, *.ncsc.gov.uk)',
  },
  sg: {
    pattern: /(^|\.)(pdpc\.gov\.sg|iras\.gov\.sg|sso\.agc\.gov\.sg|gov\.sg)$/i,
    description: 'an official Singapore government or statutory regulatory domain (*.pdpc.gov.sg, *.iras.gov.sg, *.sso.agc.gov.sg, *.gov.sg)',
  },
  de: {
    pattern: /(^|\.)(gesetze-im-internet\.de|bfdi\.bund\.de|bsi\.bund\.de|bundesfinanzministerium\.de)$/i,
    description: 'an official German federal law or statutory authority domain (*.gesetze-im-internet.de, *.bfdi.bund.de, *.bsi.bund.de, *.bundesfinanzministerium.de)',
  },
  nl: {
    pattern: /(^|\.)(ncsc\.nl|rijksoverheid\.nl|overheid\.nl|autoriteitpersoonsgegevens\.nl|belastingdienst\.nl)$/i,
    description: 'an official Netherlands government or statutory authority domain (*.ncsc.nl, *.rijksoverheid.nl, *.overheid.nl, *.autoriteitpersoonsgegevens.nl, *.belastingdienst.nl)',
  },
};

export function loadCountryPack(country: string = 'ca', customBaseDir?: string): CountryRule[] {
  const norm = (country || '').trim().toLowerCase();
  if (!norm) {
    throw new Error('Country code cannot be empty.');
  }

  const baseDir = customBaseDir || path.resolve(process.cwd(), 'packs');
  const packPath = path.join(baseDir, norm, 'rules.json');

  if (!fs.existsSync(packPath)) {
    throw new Error(`Country pack '${norm}' not found at path: ${packPath}`);
  }

  const raw = fs.readFileSync(packPath, 'utf-8');
  let rules: CountryRule[];
  try {
    rules = JSON.parse(raw);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(`Failed to parse rules JSON for country '${norm}': ${msg}`);
  }

  if (!Array.isArray(rules) || rules.length === 0) {
    throw new Error(`Country pack '${norm}' must contain a non-empty array of rules.`);
  }

  const domainConfig = OFFICIAL_DOMAIN_PATTERNS[norm];
  if (!domainConfig) {
    throw new Error(`Country pack '${norm}' is not registered with an official domain verification pattern.`);
  }

  for (const rule of rules) {
    if (!rule.id || !rule.name || !rule.jurisdiction || !rule.source_url) {
      throw new Error(`Rule in country pack '${norm}' is missing required fields (id, name, jurisdiction, source_url).`);
    }
    if (!rule.source_url.startsWith('https://')) {
      throw new Error(`Rule '${rule.id}' source_url must use HTTPS: ${rule.source_url}`);
    }
    const hostname = new URL(rule.source_url).hostname;
    if (!domainConfig.pattern.test(hostname)) {
      throw new Error(`Rule '${rule.id}' source_url hostname '${hostname}' must be ${domainConfig.description}.`);
    }
  }

  return rules;
}

export function evaluateCompliancePolicy(
  action: string,
  payload: Record<string, unknown>,
  country: string = 'ca',
  options?: { packsDir?: string }
): ComplianceEvaluationResult {
  const norm = (country || '').trim().toLowerCase();
  const rules = loadCountryPack(norm, options?.packsDir);

  if (norm === 'ca') {
    if (action === 'store_pii') {
      const pipedaRule = rules.find((r) => r.id === 'CA-PIPEDA-007');
      if (pipedaRule) {
        if (!payload.encrypted) {
          return {
            approved: false,
            ruleId: pipedaRule.id,
            reason: 'PIPEDA Principle 7 requires encryption at rest and in transit for sensitive customer personal information.',
            source_url: pipedaRule.source_url,
          };
        }
      }
    }

    if (action === 'issue_invoice') {
      const craRule = rules.find((r) => r.id === 'CA-CRA-GST-001');
      if (craRule) {
        const amount = typeof payload.amountCAD === 'number' ? payload.amountCAD : 0;
        const threshold = typeof craRule.values.threshold_amount === 'number' ? craRule.values.threshold_amount : 150.0;
        const buyerName = typeof payload.buyerName === 'string' ? payload.buyerName.trim() : '';
        if (amount >= threshold && !buyerName) {
          return {
            approved: false,
            ruleId: craRule.id,
            reason: `CRA GST/HST Memorandum 15.1 requires the buyer's legal name on invoices equal to or exceeding CAD ${threshold.toFixed(2)}.`,
            source_url: craRule.source_url,
          };
        }
      }
    }

    if (action === 'privileged_admin_session') {
      const cccsRule = rules.find((r) => r.id === 'CA-CCCS-MFA-002');
      if (cccsRule) {
        if (!payload.mfaVerified) {
          return {
            approved: false,
            ruleId: cccsRule.id,
            reason: 'CCCS ITSG-33 mandates multi-factor authentication (MFA) verification for privileged admin sessions.',
            source_url: cccsRule.source_url,
          };
        }
      }
    }

    if (action === 'automated_scoring_decision') {
      const tbsRule = rules.find((r) => r.id === 'CA-TBS-ADM-001');
      if (tbsRule) {
        if (payload.impactLevel === 'high' && !payload.humanAuditorApproved) {
          return {
            approved: false,
            ruleId: tbsRule.id,
            reason: 'TBS Directive on Automated Decision-Making requires human-in-the-loop review for high-impact decisions.',
            source_url: tbsRule.source_url,
          };
        }
      }
    }
  }

  if (norm === 'in') {
    if (action === 'store_pii') {
      const dpdpRule = rules.find((r) => r.id === 'IN-DPDP-SEC8-PII');
      if (dpdpRule) {
        if (!payload.encrypted) {
          return {
            approved: false,
            ruleId: dpdpRule.id,
            reason: 'DPDP Act 2023 Section 8(5) requires reasonable security safeguards including encryption at rest and in transit.',
            source_url: dpdpRule.source_url,
          };
        }
      }
    }

    if (action === 'process_child_data') {
      const childRule = rules.find((r) => r.id === 'IN-DPDP-SEC9-CHILD');
      if (childRule) {
        const isChild = payload.isChild === true || (typeof payload.userAge === 'number' && payload.userAge < 18);
        if (isChild) {
          if (payload.tracking || payload.behavioralMonitoring || payload.targetedAdvertising) {
            return {
              approved: false,
              ruleId: childRule.id,
              reason: 'DPDP Act 2023 Section 9 strictly prohibits tracking, behavioral monitoring, or targeted advertising directed at children.',
              source_url: childRule.source_url,
            };
          }
          if (!payload.parentalConsent) {
            return {
              approved: false,
              ruleId: childRule.id,
              reason: 'DPDP Act 2023 Section 9 requires verifiable parental consent before processing child personal data.',
              source_url: childRule.source_url,
            };
          }
        }
      }
    }

    if (action === 'audit_log_retention') {
      const certRule = rules.find((r) => r.id === 'IN-CERTIN-DIR2022-LOGS');
      if (certRule) {
        const retentionDays = typeof payload.retentionDays === 'number' ? payload.retentionDays : 0;
        const minDays = typeof certRule.values.min_retention_days === 'number' ? certRule.values.min_retention_days : 180;
        if (retentionDays < minDays) {
          return {
            approved: false,
            ruleId: certRule.id,
            reason: `CERT-In Cyber Security Directions require system and audit logs to be retained for at least ${minDays} days.`,
            source_url: certRule.source_url,
          };
        }
      }
    }

    if (action === 'automated_scoring_decision') {
      const rbiRule = rules.find((r) => r.id === 'IN-RBI-ITGOV-2023-AI');
      if (rbiRule) {
        if (payload.impactLevel === 'high') {
          if (!payload.modelExplainabilityVerified) {
            return {
              approved: false,
              ruleId: rbiRule.id,
              reason: 'RBI Master Direction on IT Governance mandates model explainability and audit trail for automated scoring and decision systems.',
              source_url: rbiRule.source_url,
            };
          }
          if (!payload.humanAuditorApproved) {
            return {
              approved: false,
              ruleId: rbiRule.id,
              reason: 'RBI Master Direction on IT Governance requires human-in-the-loop oversight for high-risk automated decision systems.',
              source_url: rbiRule.source_url,
            };
          }
        }
      }
    }
  }

  if (norm === 'ae') {
    if (action === 'store_pii') {
      const pdplRule = rules.find((r) => r.id === 'AE-PDPL-SEC13-ENC');
      if (pdplRule) {
        if (!payload.encrypted) {
          return {
            approved: false,
            ruleId: pdplRule.id,
            reason: 'UAE Federal Decree-Law No. 45 of 2021 Article 13 mandates technical safeguards including encryption at rest and in transit.',
            source_url: pdplRule.source_url,
          };
        }
      }
    }

    if (action === 'issue_invoice') {
      const ftaRule = rules.find((r) => r.id === 'AE-FTA-VAT-INV10K');
      if (ftaRule) {
        const amount = typeof payload.amountAED === 'number' ? payload.amountAED : 0;
        const threshold = typeof ftaRule.values.threshold_amount === 'number' ? ftaRule.values.threshold_amount : 10000.0;
        const buyerName = typeof payload.buyerName === 'string' ? payload.buyerName.trim() : '';
        const buyerTRN = typeof payload.buyerTRN === 'string' ? payload.buyerTRN.trim() : '';
        if (amount >= threshold) {
          if (!buyerName || !buyerTRN) {
            return {
              approved: false,
              ruleId: ftaRule.id,
              reason: `Cabinet Decision No. 52 of 2017 Article 59 requires recipient legal name and TRN on tax invoices equal to or exceeding AED ${threshold.toFixed(2)}.`,
              source_url: ftaRule.source_url,
            };
          }
        }
      }
    }

    if (action === 'privileged_admin_session') {
      const nesaRule = rules.find((r) => r.id === 'AE-NESA-IAS-MFA');
      if (nesaRule) {
        if (!payload.mfaVerified) {
          return {
            approved: false,
            ruleId: nesaRule.id,
            reason: 'National Electronic Security Authority (NESA) IAS Section M1.2 mandates MFA verification for privileged administrative access.',
            source_url: nesaRule.source_url,
          };
        }
      }
    }

    if (action === 'automated_scoring_decision') {
      const cbRule = rules.find((r) => r.id === 'AE-CBUAE-CPR-AUDIT');
      if (cbRule) {
        if (payload.impactLevel === 'high' && !payload.humanAuditorApproved) {
          return {
            approved: false,
            ruleId: cbRule.id,
            reason: 'Central Bank of the UAE Consumer Protection Standards mandate human oversight for high-risk automated decision-making.',
            source_url: cbRule.source_url,
          };
        }
      }
    }

    if (action === 'audit_log_retention') {
      const cbRule = rules.find((r) => r.id === 'AE-CBUAE-CPR-AUDIT');
      if (cbRule) {
        const retentionDays = typeof payload.retentionDays === 'number' ? payload.retentionDays : 0;
        const minDays = typeof cbRule.values.min_retention_days === 'number' ? cbRule.values.min_retention_days : 1825;
        if (retentionDays < minDays) {
          return {
            approved: false,
            ruleId: cbRule.id,
            reason: `Central Bank of the UAE regulatory standards require transaction and audit logs to be retained for at least ${minDays} days (5 years).`,
            source_url: cbRule.source_url,
          };
        }
      }
    }
  }

  if (norm === 'nz') {
    if (action === 'store_pii') {
      const ipp5Rule = rules.find((r) => r.id === 'NZ-PRIVACY-IPP5-ENC');
      if (ipp5Rule) {
        if (!payload.encrypted) {
          return {
            approved: false,
            ruleId: ipp5Rule.id,
            reason: 'Privacy Act 2020 IPP 5 mandates reasonable security safeguards including cryptographic encryption at rest and in transit.',
            source_url: ipp5Rule.source_url,
          };
        }
      }
    }

    if (action === 'issue_invoice') {
      const irdRule = rules.find((r) => r.id === 'NZ-IRD-GST-INV200');
      if (irdRule) {
        const amount = typeof payload.amountNZD === 'number' ? payload.amountNZD : 0;
        const threshold = typeof irdRule.values.threshold_amount === 'number' ? irdRule.values.threshold_amount : 200.0;
        const buyerName = typeof payload.buyerName === 'string' ? payload.buyerName.trim() : '';
        if (amount >= threshold) {
          if (!buyerName) {
            return {
              approved: false,
              ruleId: irdRule.id,
              reason: `Inland Revenue Department (IRD) Taxable Supply Information rules mandate recipient legal name on supplies equal to or exceeding NZD ${threshold.toFixed(2)}.`,
              source_url: irdRule.source_url,
            };
          }
        }
      }
    }

    if (action === 'cryptographic_vault_key_derivation' || action === 'cryptographic_security') {
      const nzismRule = rules.find((r) => r.id === 'NZ-NZISM-CRYPTO-PBKDF2');
      if (nzismRule) {
        const iterations = typeof payload.iterations === 'number' ? payload.iterations : 0;
        const minIterations = typeof nzismRule.values.minimum_pbkdf2_iterations === 'number' ? nzismRule.values.minimum_pbkdf2_iterations : 600000;
        if (iterations < minIterations) {
          return {
            approved: false,
            ruleId: nzismRule.id,
            reason: `NZISM Chapter 17 mandates a minimum of ${minIterations.toLocaleString()} PBKDF2 iterations for symmetric cryptographic key derivation.`,
            source_url: nzismRule.source_url,
          };
        }
      }
    }

    if (action === 'report_privacy_breach') {
      const breachRule = rules.find((r) => r.id === 'NZ-PRIVACY-BREACH-114');
      if (breachRule) {
        if (payload.causesSeriousHarm && !payload.commissionerNotified) {
          return {
            approved: false,
            ruleId: breachRule.id,
            reason: 'Privacy Act 2020 Section 114 mandates reporting notifiable privacy breaches causing serious harm to the Privacy Commissioner as soon as practicable.',
            source_url: breachRule.source_url,
          };
        }
      }
    }
  }

  if (norm === 'gb') {
    if (action === 'store_pii') {
      const dpaRule = rules.find((r) => r.id === 'GB-DPA-SEC40-ENC');
      if (dpaRule) {
        if (!payload.encrypted) {
          return {
            approved: false,
            ruleId: dpaRule.id,
            reason: 'Data Protection Act 2018 Section 40 / UK GDPR Article 32 mandates appropriate technical measures including encryption of personal data at rest and in transit.',
            source_url: dpaRule.source_url,
          };
        }
      }
    }

    if (action === 'issue_invoice') {
      const hmrcRule = rules.find((r) => r.id === 'GB-HMRC-VAT-INV250');
      if (hmrcRule) {
        const amount = typeof payload.amountGBP === 'number' ? payload.amountGBP : 0;
        const threshold = typeof hmrcRule.values.threshold_amount === 'number' ? hmrcRule.values.threshold_amount : 250.0;
        const buyerName = typeof payload.buyerName === 'string' ? payload.buyerName.trim() : '';
        if (amount >= threshold) {
          if (!buyerName) {
            return {
              approved: false,
              ruleId: hmrcRule.id,
              reason: `HMRC VAT Notice 700 Section 16 mandates full tax invoices with recipient legal name for supplies equal to or exceeding £${threshold.toFixed(2)}.`,
              source_url: hmrcRule.source_url,
            };
          }
        }
      }
    }

    if (action === 'privileged_admin_session') {
      const ncscRule = rules.find((r) => r.id === 'GB-NCSC-MFA-ACCESS');
      if (ncscRule) {
        if (!payload.mfaVerified) {
          return {
            approved: false,
            ruleId: ncscRule.id,
            reason: 'NCSC Cloud Security Guidance mandates multi-factor authentication (MFA) for administrative and privileged access.',
            source_url: ncscRule.source_url,
          };
        }
      }
    }

    if (action === 'report_privacy_breach') {
      const icoRule = rules.find((r) => r.id === 'GB-ICO-BREACH-72H');
      if (icoRule) {
        const hours = typeof payload.hoursElapsed === 'number' ? payload.hoursElapsed : 0;
        const maxHours = typeof icoRule.values.max_notification_hours === 'number' ? icoRule.values.max_notification_hours : 72;
        if (hours > maxHours) {
          return {
            approved: false,
            ruleId: icoRule.id,
            reason: `UK GDPR Article 33 mandates reporting personal data breaches to the Information Commissioner's Office (ICO) without undue delay and not later than ${maxHours} hours after becoming aware.`,
            source_url: icoRule.source_url,
          };
        }
      }
    }
  }

  if (norm === 'sg') {
    return evaluateSgPolicy(action, payload, rules);
  }

  if (norm === 'de') {
    return evaluateDePolicy(action, payload, rules);
  }

  if (norm === 'nl') {
    return evaluateNlPolicy(action, payload, rules);
  }

  return { approved: true };
}

function evaluateNlPolicy(
  action: string,
  payload: Record<string, unknown>,
  rules: CountryRule[]
): ComplianceEvaluationResult {
  if (action === 'cbw_early_warning') {
    const earlyRule = rules.find((r) => r.id === 'NL-CBW-EARLY-24H');
    if (earlyRule) {
      const hours = typeof payload.hoursElapsed === 'number' ? payload.hoursElapsed : 0;
      const maxHours = typeof earlyRule.values.max_early_warning_hours === 'number' ? earlyRule.values.max_early_warning_hours : 24;
      const isSignificant = payload.significantIncident !== false;
      if (isSignificant && hours > maxHours && !payload.earlyWarningSubmitted) {
        return {
          approved: false,
          ruleId: earlyRule.id,
          reason: `Cyberbeveiligingswet (NIS2) requires submitting an early warning (vroegtijdige waarschuwing) via MijnNCSC within ${maxHours} hours of a significant incident.`,
          source_url: earlyRule.source_url,
        };
      }
    }
  }

  if (action === 'report_security_incident') {
    const notifRule = rules.find((r) => r.id === 'NL-CBW-NOTIF-72H');
    if (notifRule) {
      const hours = typeof payload.hoursElapsed === 'number' ? payload.hoursElapsed : 0;
      const maxHours = typeof notifRule.values.max_notification_hours === 'number' ? notifRule.values.max_notification_hours : 72;
      const months = typeof payload.monthsElapsed === 'number' ? payload.monthsElapsed : 0;
      const maxMonths = typeof notifRule.values.final_report_months === 'number' ? notifRule.values.final_report_months : 1;
      if (hours > maxHours && !payload.notificationSubmitted) {
        return {
          approved: false,
          ruleId: notifRule.id,
          reason: `Cyberbeveiligingswet (NIS2) requires an incident notification (melding) via MijnNCSC within ${maxHours} hours.`,
          source_url: notifRule.source_url,
        };
      }
      if (months > maxMonths && !payload.finalReportSubmitted && !payload.progressReportSubmitted) {
        return {
          approved: false,
          ruleId: notifRule.id,
          reason: `Cyberbeveiligingswet (NIS2) requires a final report (eindverslag) or progress report (voortgangsverslag) within ${maxMonths} month of the notification.`,
          source_url: notifRule.source_url,
        };
      }
    }
  }

  if (action === 'cbw_duty_of_care') {
    const careRule = rules.find((r) => r.id === 'NL-CBW-CARE-010');
    if (careRule) {
      const implemented = typeof payload.implementedMeasures === 'number' ? payload.implementedMeasures : 0;
      const minMeasures = typeof careRule.values.min_care_measures === 'number' ? careRule.values.min_care_measures : 10;
      if (implemented < minMeasures) {
        return {
          approved: false,
          ruleId: careRule.id,
          reason: `Cyberbeveiligingswet (NIS2) zorgplicht requires implementing at least ${minMeasures} mandatory risk-management measures.`,
          source_url: careRule.source_url,
        };
      }
    }
  }

  if (action === 'cbw_entity_registration') {
    const regRule = rules.find((r) => r.id === 'NL-CBW-REG-001');
    if (regRule) {
      const inScope = payload.inScope !== false;
      if (inScope && !payload.registeredOnMijnNcsc) {
        return {
          approved: false,
          ruleId: regRule.id,
          reason: 'Cyberbeveiligingswet (NIS2) registratieplicht legally requires in-scope organizations to register in the national entity register on MijnNCSC.',
          source_url: regRule.source_url,
        };
      }
    }
  }

  return { approved: true };
}

function evaluateDePolicy(
  action: string,
  payload: Record<string, unknown>,
  rules: CountryRule[]
): ComplianceEvaluationResult {
  if (action === 'designate_dpo') {
    const dpoRule = rules.find((r) => r.id === 'DE-BDSG-DPO-038');
    if (dpoRule) {
      const staff = typeof payload.automatedProcessingPersons === 'number' ? payload.automatedProcessingPersons : 0;
      const minPersons = typeof dpoRule.values.min_persons_for_dpo === 'number' ? dpoRule.values.min_persons_for_dpo : 20;
      const requiresDpo = staff >= minPersons || Boolean(payload.requiresArt35Dpia) || Boolean(payload.commercialDataTransfer);
      if (requiresDpo && !payload.dpoDesignated) {
        return {
          approved: false,
          ruleId: dpoRule.id,
          reason: `BDSG § 38 requires designating a Data Protection Officer when at least ${minPersons} persons regularly process personal data automatically (or when Art. 35 DPIA / commercial transfer applies).`,
          source_url: dpoRule.source_url,
        };
      }
    }
  }

  if (action === 'report_privacy_breach') {
    const dbnRule = rules.find((r) => r.id === 'DE-BDSG-DBN-065');
    if (dbnRule) {
      const hours = typeof payload.hoursElapsed === 'number' ? payload.hoursElapsed : 0;
      const maxHours = typeof dbnRule.values.max_notification_hours === 'number' ? dbnRule.values.max_notification_hours : 72;
      const hasRisk = payload.posesRiskToPersons !== false;
      const delayReason = typeof payload.delayReason === 'string' ? payload.delayReason.trim() : '';
      if (hasRisk && hours > maxHours && !delayReason) {
        return {
          approved: false,
          ruleId: dbnRule.id,
          reason: `BDSG § 65 requires notifying the supervisory authority within ${maxHours} hours or documenting reasons for any delay.`,
          source_url: dbnRule.source_url,
        };
      }
    }
  }

  if (action === 'issue_invoice') {
    const invRule = rules.find((r) => r.id === 'DE-USTDV-INV-033');
    if (invRule) {
      const amount = typeof payload.amountEUR === 'number' ? payload.amountEUR : 0;
      const ceiling = typeof invRule.values.simplified_invoice_ceiling_eur === 'number' ? invRule.values.simplified_invoice_ceiling_eur : 250.0;
      const buyerName = typeof payload.buyerName === 'string' ? payload.buyerName.trim() : '';
      if (amount > ceiling && !buyerName) {
        return {
          approved: false,
          ruleId: invRule.id,
          reason: `UStDV § 33 limits simplified invoices (Kleinbetragsrechnungen) to EUR ${ceiling.toFixed(2)} gross; higher invoices require full recipient details.`,
          source_url: invRule.source_url,
        };
      }
    }
  }

  if (action === 'retain_accounting_record') {
    const retRule = rules.find((r) => r.id === 'DE-AO-RET-147');
    if (retRule) {
      const recordType = typeof payload.recordType === 'string' ? payload.recordType : 'other';
      const years = typeof payload.retentionYears === 'number' ? payload.retentionYears : 0;
      const reqYears =
        recordType === 'books'
          ? (typeof retRule.values.books_retention_years === 'number' ? retRule.values.books_retention_years : 10)
          : recordType === 'booking_voucher'
            ? (typeof retRule.values.booking_vouchers_retention_years === 'number' ? retRule.values.booking_vouchers_retention_years : 8)
            : (typeof retRule.values.other_records_retention_years === 'number' ? retRule.values.other_records_retention_years : 6);
      if (years < reqYears) {
        return {
          approved: false,
          ruleId: retRule.id,
          reason: `AO § 147 Abs. 3 requires retaining '${recordType}' records for at least ${reqYears} years.`,
          source_url: retRule.source_url,
        };
      }
    }
  }

  return { approved: true };
}

function evaluateSgPolicy(
  action: string,
  payload: Record<string, unknown>,
  rules: CountryRule[]
): ComplianceEvaluationResult {
  if (action === 'store_pii') {
    const protRule = rules.find((r) => r.id === 'SG-PDPA-PROT-024');
    if (protRule && !payload.encrypted) {
      return {
        approved: false,
        ruleId: protRule.id,
        reason: 'PDPA Protection Obligation requires reasonable security arrangements including encryption to protect personal data.',
        source_url: protRule.source_url,
      };
    }
  }

  if (action === 'report_privacy_breach') {
    const dbnRule = rules.find((r) => r.id === 'SG-PDPA-DBN-026D');
    if (dbnRule) {
      const affected = typeof payload.affectedIndividuals === 'number' ? payload.affectedIndividuals : 0;
      const scaleFloor = typeof dbnRule.values.significant_scale_individuals === 'number' ? dbnRule.values.significant_scale_individuals : 500;
      const hours = typeof payload.hoursElapsed === 'number' ? payload.hoursElapsed : 0;
      const maxHours = typeof dbnRule.values.max_notification_hours === 'number' ? dbnRule.values.max_notification_hours : 72;
      const isNotifiable = Boolean(payload.causesSignificantHarm) || affected >= scaleFloor;
      if (isNotifiable && hours > maxHours) {
        return {
          approved: false,
          ruleId: dbnRule.id,
          reason: 'PDPA Data Breach Notification Obligation requires notifying PDPC no later than 3 calendar days (72 hours) after determining a breach is notifiable.',
          source_url: dbnRule.source_url,
        };
      }
    }
  }

  if (action === 'issue_invoice') {
    const gstRule = rules.find((r) => r.id === 'SG-IRAS-GST-1000');
    if (gstRule) {
      const amount = typeof payload.amountSGD === 'number' ? payload.amountSGD : 0;
      const ceiling = typeof gstRule.values.simplified_invoice_ceiling_sgd === 'number' ? gstRule.values.simplified_invoice_ceiling_sgd : 1000.0;
      const buyerName = typeof payload.buyerName === 'string' ? payload.buyerName.trim() : '';
      if (amount > ceiling && !buyerName) {
        return {
          approved: false,
          ruleId: gstRule.id,
          reason: `IRAS GST Invoicing requires a full tax invoice with recipient details for supplies exceeding SGD ${ceiling.toLocaleString('en-US')}.`,
          source_url: gstRule.source_url,
        };
      }
    }
  }

  if (action === 'transfer_personal_data') {
    const transRule = rules.find((r) => r.id === 'SG-PDPA-TRANS-026');
    if (transRule && payload.crossBorder && !payload.comparableProtection) {
      return {
        approved: false,
        ruleId: transRule.id,
        reason: 'PDPA Transfer Limitation Obligation requires a comparable standard of protection before transferring personal data outside Singapore.',
        source_url: transRule.source_url,
      };
    }
  }

  return { approved: true };
}
