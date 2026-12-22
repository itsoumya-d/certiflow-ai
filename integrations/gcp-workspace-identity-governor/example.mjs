import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const fixturePath = resolve(here, "fixtures/governor-audit-output.json");
const verdicts = JSON.parse(readFileSync(fixturePath, "utf8"));

if (!Array.isArray(verdicts) || verdicts.length === 0) {
  throw new Error("Expected non-empty governor verdict array");
}

const leaves = verdicts.map((v) =>
  createHash("sha256").update(JSON.stringify(v)).digest("hex")
);
const root = createHash("sha256").update(leaves.join(":")).digest("hex");
const compliant = verdicts.filter((v) => v.compliant === true).length;
const violations = verdicts.length - compliant;

console.log(
  JSON.stringify(
    {
      source: "gcp-workspace-identity-governor",
      fixture: "governor-audit-output.json",
      recordsIn: verdicts.length,
      compliant,
      violations,
      digestRoot: root,
    },
    null,
    2
  )
);
