import fs from 'fs';
import path from 'path';
import { execSync } from 'child_process';
import { checkSourceFreshness } from '@/lib/source-freshness';

describe('Source Freshness & Daily Source Watch', () => {
  const tmpDir = path.join(process.cwd(), '.tmp-watch-test');
  const fixturesDir = path.join(tmpDir, 'fixtures');
  const watchDir = path.join(tmpDir, 'watch');

  beforeAll(() => {
    fs.mkdirSync(fixturesDir, { recursive: true });
    fs.mkdirSync(watchDir, { recursive: true });
  });

  afterAll(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('evaluates freshness report without throwing on missing files', () => {
    const report = checkSourceFreshness('CA', 'America/Toronto');
    expect(report.jurisdiction).toBe('CA');
    expect(report.timezone).toBe('America/Toronto');
    expect(Array.isArray(report.warnings)).toBe(true);
  });

  it('runs watch script without network and writes dated change file on drift', () => {
    const testLock = {
      jurisdiction: 'TEST',
      country_name: 'Testland',
      sources: [
        {
          rule_id: 'TEST-001',
          url: 'https://example.gov/rule1',
          accessed_on: '2026-01-01',
        },
      ],
    };
    fs.writeFileSync(path.join(tmpDir, 'sources.lock.json'), JSON.stringify(testLock));

    const fixtureFile = path.join(fixturesDir, 'https_example_gov_rule1.txt');
    fs.writeFileSync(fixtureFile, '<html><body>Initial Official Rule Text</body></html>');

    const scriptPath = path.join(process.cwd(), 'scripts', 'watch.py');

    // First run creates baseline latest.json
    execSync(`python3 ${scriptPath}`, {
      env: { ...process.env, WATCH_FIXTURES: fixturesDir, WATCH_ROOT: tmpDir },
      cwd: tmpDir,
    });

    const latestJsonPath = path.join(tmpDir, 'watch', 'latest.json');
    expect(fs.existsSync(latestJsonPath)).toBe(true);

    // Second run with unchanged fixture: no dated diff file written
    const testWatchCountryDir = path.join(tmpDir, 'watch', 'TEST');
    const filesBefore = fs.existsSync(testWatchCountryDir) ? fs.readdirSync(testWatchCountryDir) : [];
    expect(filesBefore.length).toBe(0);

    execSync(`python3 ${scriptPath}`, {
      env: { ...process.env, WATCH_FIXTURES: fixturesDir, WATCH_ROOT: tmpDir },
      cwd: tmpDir,
    });

    const filesUnchanged = fs.existsSync(testWatchCountryDir) ? fs.readdirSync(testWatchCountryDir) : [];
    expect(filesUnchanged.length).toBe(0);

    // Third run with one-line modification: writes dated diff file
    fs.writeFileSync(fixtureFile, '<html><body>Updated Official Rule Text With One Changed Line</body></html>');
    execSync(`python3 ${scriptPath}`, {
      env: { ...process.env, WATCH_FIXTURES: fixturesDir, WATCH_ROOT: tmpDir },
      cwd: tmpDir,
    });

    const filesChanged = fs.readdirSync(testWatchCountryDir);
    expect(filesChanged.length).toBe(1);
    expect(filesChanged[0]).toMatch(/^\d{4}-\d{2}-\d{2}\.json$/);

    const diffContent = JSON.parse(fs.readFileSync(path.join(testWatchCountryDir, filesChanged[0]), 'utf-8'));
    expect(diffContent.jurisdiction).toBe('TEST');
    expect(diffContent.changes.length).toBe(1);
    expect(diffContent.changes[0].rule_id).toBe('TEST-001');
  });
});
