---
name: certiflow-ai
description: Run CertiFlow AI's GRC compliance packs, Merkle evidence ledger, evidence verify-repair loop, and source drift watch without reading the README.
---

# CertiFlow AI Agent Skill

Use this skill whenever asked to verify compliance packs, audit evidence chains, test evidence verify-and-repair rules, run GRC benchmarks, or inspect regulatory source drift in `certiflow-ai`. Every step uses commands already shipped in this repository. Before saving any modified `watch/` snapshots, editing `packs/` rules, or committing changes to disk, **stop and ask a human for explicit approval** with the diff summary.

## Steps

1. **Type-check and lint the codebase**
   ```bash
   npx tsc --noEmit && npm run lint
   ```
   Good result: exits `0` with zero TypeScript diagnostics and zero ESLint errors.

2. **Verify jurisdiction packs, evidence repair rubric, and source lock freshness**
   ```bash
   npm test -- __tests__/lib/country-packs.test.ts __tests__/verify-repair.test.ts __tests__/lib/source-freshness.test.ts
   ```
   Good result: all Jest suites pass with `0` failures and confirm locked rule packs match official metadata.

3. **Run the cryptographic Merkle ledger & spend governance workflow**
   ```bash
   npm run example
   ```
   Good result: prints `Auditor Verification Result: PASS`, `Tampered Leaf Rejected: YES`, and `RESULT: All GRC Cryptographic Verification Steps Passed!`.

4. **Verify Merkle proofs, OSCAL exports, and cost controls**
   ```bash
   npm test -- __tests__/lib/merkle-ledger.test.ts __tests__/lib/oscal.test.ts __tests__/lib/cost-governance.test.ts
   ```
   Good result: all tests pass cleanly and confirm inclusion proof and OSCAL serialization invariants.

5. **Run regulatory source drift watch on fixtures or locked URLs (approval gate before persisting changes)**
   ```bash
   WATCH_ROOT=/tmp/certiflow-watch WATCH_FIXTURES=/path/to/fixtures python3 scripts/watch.py
   ```
   Good result: exits `0` and writes snapshot hashes to `$WATCH_ROOT/watch/latest.json` (plus `$WATCH_ROOT/watch/<JURISDICTION>/<YYYY-MM-DD>.json` when drift is detected). **Stop and request human approval** before applying any rule or snapshot edits into the repository's `packs/` or `watch/` directories.

6. **Verify production Next.js build before handoff**
   ```bash
   npm run build
   ```
   Good result: Next.js build exits `0` cleanly with no missing modules or route build failures.
