import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const fixturePath = resolve(here, "fixtures/repayment-ops-snapshot.json");
const snapshot = JSON.parse(readFileSync(fixturePath, "utf8"));

if (snapshot?.health?.status !== "ok" || !Array.isArray(snapshot.accounts) || !Array.isArray(snapshot.audit)) {
  throw new Error("Invalid intercoll-repayment-ops snapshot fixture");
}

const protectedStatuses = new Set(["BreathingSpace", "FinancialHardship", "Vulnerability"]);
const protectedAccounts = snapshot.accounts
  .filter((a) => protectedStatuses.has(a.hardship))
  .map((a) => a.accountId)
  .sort();

const leaves = snapshot.audit.map((evt) =>
  createHash("sha256").update(JSON.stringify(evt)).digest("hex")
);
const digestRoot = createHash("sha256").update(leaves.join(":")).digest("hex");

console.log(
  JSON.stringify(
    {
      source: "intercoll-repayment-ops",
      fixture: "repayment-ops-snapshot.json",
      accountsChecked: snapshot.accounts.length,
      protectedAccounts,
      recordsIn: snapshot.audit.length,
      digestRoot,
    },
    null,
    2
  )
);
