import fs from 'fs';
import path from 'path';

export interface SourceFreshnessWarning {
  ruleId: string;
  url: string;
  ruleAccessedOn: string;
  sourceLastChecked: string;
  message: string;
}

export interface SourceFreshnessReport {
  jurisdiction: string;
  timezone: string;
  isFresh: boolean;
  warnings: SourceFreshnessWarning[];
}

export function checkSourceFreshness(
  jurisdiction = 'CA',
  timezone = typeof Intl !== 'undefined' ? Intl.DateTimeFormat().resolvedOptions().timeZone : 'UTC'
): SourceFreshnessReport {
  const root = process.cwd();
  const lockPath = path.join(root, 'sources.lock.json');
  const latestPath = path.join(root, 'watch', 'latest.json');

  if (!fs.existsSync(lockPath) || !fs.existsSync(latestPath)) {
    return { jurisdiction, timezone, isFresh: true, warnings: [] };
  }

  try {
    const lockData = JSON.parse(fs.readFileSync(lockPath, 'utf-8'));
    const latestData = JSON.parse(fs.readFileSync(latestPath, 'utf-8'));
    const warnings: SourceFreshnessWarning[] = [];

    for (const src of lockData.sources || []) {
      const entry = latestData[src.url];
      if (entry && entry.last_checked && src.accessed_on) {
        if (entry.last_checked > src.accessed_on) {
          warnings.push({
            ruleId: src.rule_id,
            url: src.url,
            ruleAccessedOn: src.accessed_on,
            sourceLastChecked: entry.last_checked,
            message: `Rule ${src.rule_id} accessed on ${src.accessed_on} may lag behind official source checked on ${entry.last_checked}.`,
          });
        }
      }
    }

    return {
      jurisdiction,
      timezone,
      isFresh: warnings.length === 0,
      warnings,
    };
  } catch {
    return { jurisdiction, timezone, isFresh: true, warnings: [] };
  }
}
