import { execSync } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";

const ROOT = path.resolve(__dirname, "..");

describe("CertiFlow AI Agent Skill Workflow", () => {
    it("documents at least 5 executable steps and explicit approval gate in SKILL.md", () => {
        const skillPath = path.join(ROOT, "skills/certiflow-ai/SKILL.md");
        const content = fs.readFileSync(skillPath, "utf8");

        expect(content).toContain("## Steps");
        for (const stepNum of ["1. ", "2. ", "3. ", "4. ", "5. ", "6. "]) {
            expect(content).toContain(stepNum);
        }
        expect(content).toContain("npm run example");
        expect(content).toContain("scripts/watch.py");
        expect(content.toLowerCase()).toContain("approval");
    });

    it("executes the skill quickstart and fixture watch commands end to end", () => {
        const exampleOut = execSync("npm run example", { cwd: ROOT, encoding: "utf8" });
        expect(exampleOut).toContain("Auditor Verification Result: PASS");
        expect(exampleOut).toContain("Tampered Leaf Rejected: YES");
        expect(exampleOut).toContain("RESULT: All GRC Cryptographic Verification Steps Passed!");

        const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "certiflow-skill-e2e-"));
        const fixturesDir = path.join(tmpRoot, "fixtures");
        fs.mkdirSync(fixturesDir, { recursive: true });
        try {
            const lockData = JSON.parse(fs.readFileSync(path.join(ROOT, "sources.lock.json"), "utf8"));
            const url: string = lockData.sources[0].url;
            const ruleId: string = lockData.sources[0].rule_id;
            const slug = url.replace(/[^a-zA-Z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 60);

            fs.writeFileSync(
                path.join(tmpRoot, "sources.lock.json"),
                JSON.stringify({ jurisdiction: lockData.jurisdiction, sources: [lockData.sources[0]] }, null, 2)
            );
            fs.writeFileSync(path.join(fixturesDir, `${slug}.txt`), "<html><body><p>Rule v1</p></body></html>");

            execSync(`python3 "${path.join(ROOT, "scripts/watch.py")}"`, {
                cwd: ROOT,
                env: { ...process.env, WATCH_ROOT: tmpRoot, WATCH_FIXTURES: fixturesDir },
                encoding: "utf8",
            });

            const latestPath = path.join(tmpRoot, "watch/latest.json");
            const latest = JSON.parse(fs.readFileSync(latestPath, "utf8"));
            expect(latest[url].rule_id).toBe(ruleId);
            expect(latest[url].hash).toHaveLength(64);

            // Second run with drifted fixture creates a review diff report instead of mutating rules
            fs.writeFileSync(path.join(fixturesDir, `${slug}.txt`), "<html><body><p>Rule v2 updated</p></body></html>");
            execSync(`python3 "${path.join(ROOT, "scripts/watch.py")}"`, {
                cwd: ROOT,
                env: { ...process.env, WATCH_ROOT: tmpRoot, WATCH_FIXTURES: fixturesDir },
                encoding: "utf8",
            });
            const datedFiles = fs.readdirSync(path.join(tmpRoot, "watch", lockData.jurisdiction));
            expect(datedFiles.length).toBe(1);
            const report = JSON.parse(fs.readFileSync(path.join(tmpRoot, "watch", lockData.jurisdiction, datedFiles[0]), "utf8"));
            expect(report.changes[0].rule_id).toBe(ruleId);
            expect(report.changes[0].old_hash).not.toBe(report.changes[0].new_hash);
        } finally {
            fs.rmSync(tmpRoot, { recursive: true, force: true });
        }
    });
});
