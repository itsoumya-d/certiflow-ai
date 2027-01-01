# CertiFlow AI 🔐

### Autonomous GRC & Agent Telemetry Simulator *(Functional Prototype)*

Automated compliance evidence verification and tamper-evident audit ledger simulator in TypeScript (`Next.js`), running locally against deterministic cloud telemetry fixtures and an in-memory store with no live IAM credentials required.

## Verified Status & Measured Numbers (`main` CI `52493968973`)

- **Test suite:** **`27 / 27` suites, `251 / 251` Jest tests passing** on Node `22.x` & `24.x` (`CI` run `52493968973`).
- **Build-and-run SLA & handover check (`lib/build-run-sla.ts`):** `0 / 5` -> **`5 / 5`** controls verified automatically.
- **Ledger & hashing benchmark (`results/2026-11-27.md`, Node `v22.23.1` arm64):**
  - Merkle ledger append & root calculation (`1,000` ops): **`55.71 ms`** total (`0.0557 ms/op`, `17,951 ops/s`)
  - Merkle inclusion proof verification (`500` ops): **`6.77 ms`** total (`0.0135 ms/op`, `73,865 ops/s`)
  - Inference spend governance & budget check (`1,000` ops): **`166.56 ms`** total (`0.1666 ms/op`, `6,004 ops/s`)
  - Canonical JSON serialization & SHA-256 (`2,000` ops): **`22 ms`** total (`0.011 ms/op`, `90,919 ops/s`)

## Run Locally

```bash
npm ci
npm test                 # 27 suites, 251 tests
npm run example          # runs examples/quickstart.mjs with cryptographic proof check
npm run lint && npm run build
```

[![CI](https://github.com/itsoumya-d/certiflow-ai/actions/workflows/ci.yml/badge.svg)](https://github.com/itsoumya-d/certiflow-ai/actions/workflows/ci.yml)
[![Maturity: Prototype Simulation](https://img.shields.io/badge/Maturity-Prototype%20Simulation-orange.svg)](#-architecture--simulation-boundaries)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](https://opensource.org/licenses/MIT)
[![Next.js](https://img.shields.io/badge/Next.js-14-black?logo=next.js)](https://nextjs.org/)
[![Gemini AI](https://img.shields.io/badge/Gemini-AI-blue?logo=google)](https://ai.google.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.0-blue?logo=typescript)](https://www.typescriptlang.org/)

> [!NOTE]
> **Architecture & Simulation Disclosure:** CertiFlow AI is an engineering prototype evaluating autonomous agentic compliance workflows. To allow zero-dependency local evaluation and immediate reviewer verification without requiring live enterprise AWS/Okta IAM credentials, the current workflows run against simulated cloud telemetry fixtures and an in-memory audit store.

---

## The Problem

Modern engineering teams juggle SOC 2, ISO 27001, HIPAA, and more — each demanding continuous evidence collection, control verification, and audit trails. Most teams still do this manually: screenshots, spreadsheets, and frantic prep before audits.

**CertiFlow AI changes that.** Autonomous agents run your compliance checks 24/7, collect evidence automatically, and keep your trust posture real-time — so audits become a formality, not a fire drill.

---

## ✨ What It Does

| Feature | Description |
|---|---|
| 🤖 **Autonomous Agents** | AI agents powered by Gemini continuously verify your controls (AWS, GitHub, Okta, and more) |
| 📊 **Live Trust Dashboard** | Animated compliance score ring with real-time agent status via Server-Sent Events |
| 📁 **Evidence Library** | Upload, tag, and AI-analyze compliance artifacts — auto-linked to controls |
| 🔐 **Role-Based Access** | Admin, User, and Auditor roles with scoped permissions |
| 🔄 **Continuous Monitoring** | SSE-powered live updates — no polling, no refresh |
| 📱 **Mobile Responsive** | Full compliance visibility from any device |

---

## 🎬 Demo

> **Live demo accounts — no signup required:**

| Role | Email | Password |
|---|---|---|
| Admin | `admin@certiflow.ai` | `admin123` |
| User | `user@certiflow.ai` | `user123` |
| Auditor | `auditor@certiflow.ai` | `auditor123` |

---

## 🚀 Quick Start

### Prerequisites
- Node.js 18+
- A [Gemini API key](https://ai.google.dev/) (free tier works)

### Setup

```bash
git clone https://github.com/itsoumya-d/certiflow-ai.git
cd certiflow-ai
npm install
cp env.example.txt .env.local
```

Edit `.env.local`:
```env
GEMINI_API_KEY=your_gemini_api_key
NEXTAUTH_SECRET=any_random_string_here
NEXTAUTH_URL=http://localhost:3000
```

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) — you're in.

### One-Command Setup (Make & Docker)

Use the root `Makefile` for repeatable local runs, benchmarks, and container builds (`Dockerfile` targets `node:22-bookworm-slim` with Next.js `output: "standalone"` pinned to the repo root and non-root user `nextjs`):

```bash
make install       # npm ci
make dev           # start Next.js dev server
make test          # run Jest unit and integration tests
make bench         # run Merkle ledger & cost-governance benchmarks
make check         # typecheck, lint, test, example, and production build
make docker-build  # build standalone production container image
```

---

## 🤖 Built-In Compliance Workflows

```typescript
awsS3Encryption        // Verify S3 bucket encryption settings
awsMfa                 // Check MFA enforcement for IAM users
githubBranchProtection // Verify branch protection rules
oktaMfa                // Check Okta MFA policy configuration
```

Each workflow models autonomous Gemini agent navigation and telemetry evaluation. In this prototype build, checks execute against structured simulated cloud responses to demonstrate agent computer-use decision trees and automated evidence parsing deterministically.

---

## Evidence failure recovery

See [the metadata persistence contract and credential-free failure/retry demonstration](docs/evidence-persistence.md) for storage behavior, regression commands, and prototype limitations.

## `gcp-workspace-identity-governor` Integration

`integrations/gcp-workspace-identity-governor/` ingests JSON compliance verdicts from [`gcp-workspace-identity-governor`](https://github.com/itsoumya-d/gcp-workspace-identity-governor) (CLI stdout or fixture files — zero copied code), deduplicates replays deterministically, and seals each record in `certiflow-ai`'s SHA-256 `MerkleLedger` with verifiable inclusion proofs.
Run end to end: `node integrations/gcp-workspace-identity-governor/example.mjs` (tested by `npx jest __tests__/lib/governor-integration.test.ts`).

---

## ⚡ Performance Benchmarks & Engine Evaluation

Automated cryptographic ledger, audit trail, and AI governance throughput benchmarks ([results/2026-11-27.md](results/2026-11-27.md)):

| Benchmark Suite | Iterations | Total Time (ms) | Avg Latency (ms/op) | Throughput (ops/sec) |
|---|---|---|---|---|
| Merkle Ledger Append & Root Calculation | 1,000 | 50.02 ms | 0.0500 ms | 19,994 ops/s |
| Merkle Inclusion Proof Verification | 500 | 185.48 ms | 0.3710 ms | 2,696 ops/s |
| Inference Spend Governance & Budget Check | 1,000 | 97.49 ms | 0.0975 ms | 10,257 ops/s |
| Canonical JSON Serialization & SHA-256 Hashing | 2,000 | 96.52 ms | 0.0483 ms | 20,722 ops/s |

Run locally:
```bash
npm test -- __tests__/lib/benchmark.test.ts
```

---

## 🧪 Runnable Examples

Explore the core cryptographic evidence ledger and spend governance engine directly:

```bash
# Run the standalone end-to-end compliance workflow:
npm run example

# Or execute with node directly:
node examples/quickstart.mjs
```

See [`examples/README.md`](examples/README.md) for architecture details, TypeScript integration, and zero-knowledge auditor inclusion proof verification.

---

## ✅ Automated Test Suite

- **Coverage count**: **195 passing tests across 20 Jest suites** (`npm test`), including:
  - `__tests__/lib/gemini-resilience.test.ts` — input validation (`GeminiInputError`, 200k char bound), 15s request timeout (`GeminiTimeoutError`), exponential backoff retries on transient `429`/`5xx`/network errors, fail-fast on `400`/invalid JSON, Zod schema enforcement for all 4 `lib/gemini.ts` entry points, and `POST /api/analyze` `400`/`504`/`200` contract tests.
  - `__tests__/lib/integrations.test.ts` — empty and inherited-prototype lookups, disconnected error paths, fake-timer connection timeout deadlines, and concurrent isolated evidence calls.

---

## 🛠️ Tech Stack

- **Framework**: Next.js 14 (App Router)
- **AI**: Google Gemini Pro/Flash with Computer Use
- **Auth**: NextAuth.js with role-based sessions
- **Real-time**: Server-Sent Events (SSE)
- **Language**: TypeScript throughout

---

## 🗺️ Roadmap

- [ ] Slack/Teams notifications for compliance drift alerts
- [ ] SOC 2 Type II, ISO 27001, HIPAA, PCI DSS frameworks
- [ ] Custom no-code workflow builder
- [ ] Evidence auto-expiry + renewal reminders
- [ ] CI/CD integration (GitHub Actions)
- [ ] Audit report PDF export

---

## 🤝 Contributing

New compliance workflows, bug fixes, UI improvements — open a PR. Let's build the open-source compliance layer together.

---

## 📄 License

MIT — see LICENSE for details.

Built with ❤️ by [itsoumya-d](https://github.com/itsoumya-d) · Powered by Gemini AI

### Evidence authorization and analysis boundaries

Evidence creation and agent execution require an explicit `user` or `admin`
role on the server. Auditors, missing roles and unknown roles cannot write;
ordinary authenticated reads and admin-only deletion remain unchanged. This is
role authorization for a shared demo store, not tenant isolation or production
authentication hardening.

Uploads require matching supported MIME/extension pairs: TXT/LOG, Markdown,
CSV and JSON for text; PDF, PNG and JPEG for binary metadata. Unsupported formats,
mismatches, invalid evidence categories, empty files, malformed multipart and
files over 10 MiB are rejected. The demo stores metadata/analysis, not raw file
bytes. Binary metadata stays `unprocessed`: no filename-based simulated analysis.

Text analysis is awaited and validated at runtime. Successful model output is
`review_required`, never automatically `verified`, regardless of risk or control
assessment. Full control assessments and text-analysis provenance are preserved.
Invalid/provider-failed results remain failed, subject to honest persistence
failure handling. There is no implemented human sign-off workflow. Legacy
`verified` records are presented as review-required on reads without rewriting
historical stored bytes. The UI distinguishes review-required and unprocessed
states. Storage remains single-process JSON, not transactional multi-tenant
production storage; provider and binary extraction integrations are not exercised
by provider-free regression tests.

## Regulatory Country Packs

CertiFlow includes pluggable regulatory and compliance jurisdiction packs under `packs/<country>/rules.json` with cryptographic source tracking in `sources.lock.json`.

| Jurisdiction | Country | Standards Covered | Rules as of | Status |
|---|---|---|---|---|
| `CA` | Canada | PIPEDA Principle 7, CRA Memo 15.1, CCCS ITSG-33, TBS ADM | 2026-11-27 | Active |
| `IN` | India | DPDP Act 2023 Sec 8 & 9, CERT-In Directions 2022, RBI IT Gov 2023 | 2026-11-27 | Active |
| `AE` | United Arab Emirates | UAE PDPL Art 13, FTA VAT Art 59, NESA IAS M1.2, CBUAE CPR 2020 | 2026-11-29 | Active |
| `NZ` | New Zealand | Privacy Act 2020 IPP 5 & s 114, NZISM v3.7 Ch 17, IRD GST s 24BA | 2026-11-29 | Active |
| `GB` | United Kingdom | Data Protection Act 2018 / UK GDPR Art 32 & 33, HMRC VAT Notice 700 s 16.6, NCSC MFA | 2026-11-30 | Active |
| `SG` | Singapore | PDPA Protection, Breach (3 days) & Transfer Obligations, IRAS GST SGD 1,000 | rules as of 2026-12-16 | Active |
| `DE` | Germany | BDSG § 38 DPO (20 persons), BDSG § 65 Breach (72h), UStDV § 33 EUR 250, AO § 147 (10/8/6 yrs) | rules as of 2026-12-19 | Active |
| `NL` | Netherlands | Cyberbeveiligingswet (NIS2): 24h early warning, 72h notification & 1-month report, 10 duty-of-care measures, MijnNCSC registration | rules as of 2026-12-25 | Active |

### New Zealand (NZ) Regulatory Rules

- **NZ-PRIVACY-IPP5-ENC**: Privacy Act 2020 IPP 5 - Security and Storage of Personal Information. Mandates that agencies implement reasonable security safeguards including cryptographic encryption at rest (AES-256) and in transit (TLS 1.3) to prevent unauthorized access or disclosure of personal data. Source: [New Zealand Parliamentary Counsel Office](https://www.legislation.govt.nz/act/public/2020/0031/latest/LMS23223.html).
- **NZ-IRD-GST-INV200**: Inland Revenue Department (IRD) - Taxable Supply Information Threshold (NZD 200). Enforces mandatory recipient legal name requirements for taxable supplies equal to or exceeding NZD 200 for valid GST input tax deductions. Source: [Inland Revenue Department (Te Tari Taake)](https://www.ird.govt.nz/gst/tax-invoices-for-gst).
- **NZ-NZISM-CRYPTO-PBKDF2**: New Zealand Information Security Manual (NZISM) v3.7 Section 17.1. Mandates a cryptographic floor of at least 600,000 PBKDF2 iterations for symmetric key derivation and authenticated ciphers (AES-256-GCM). Source: [National Cyber Security Centre (NCSC) New Zealand](https://www.ncsc.govt.nz/information-security-manual/17-cryptography/).
- **NZ-PRIVACY-BREACH-114**: Privacy Act 2020 Part 6 Section 114 - Mandatory Notifiable Privacy Breach Reporting. Mandates notification to the Privacy Commissioner and affected individuals as soon as practicable for breaches causing serious harm. Source: [Office of the Privacy Commissioner (Te Mana Mātāpono Matatapu)](https://privacy.org.nz/privacy-act-2020/notify-us/).

### Canadian (CA) Regulatory Rules

- **CA-PIPEDA-007**: Personal Information Protection - Security Safeguards (PIPEDA Principle 7). Mandates encryption at rest and in transit for sensitive customer personal information. Source: [Office of the Privacy Commissioner of Canada (OPC)](https://www.priv.gc.ca/en/privacy-topics/privacy-laws-in-canada/the-personal-information-protection-and-electronic-documents-act-pipeda/p_principle/principles/#p7).
- **CA-CRA-GST-001**: CRA GST/HST Invoicing Documentation Threshold (CRA Memorandum 15.1). Mandatory invoice recipient name and registration thresholds for transactions >= CAD 150.00. Source: [Canada Revenue Agency (CRA)](https://www.canada.ca/en/revenue-agency/services/forms-publications/publications/15-1/general-requirements-books-records.html).
- **CA-CCCS-MFA-002**: CCCS Privileged Account Access Authentication (CCCS ITSG-33). Enforces multi-factor authentication (MFA) on all administrative sessions. Source: [Canadian Centre for Cyber Security (CCCS)](https://www.cyber.gc.ca/en/guidance/it-security-risk-management-lifecycle-approach-itsg-33).
- **CA-TBS-ADM-001**: TBS Directive on Automated Decision-Making (ADM) Governance. Requires human oversight checkpoints for high-impact automated and algorithmic decisions. Source: [Treasury Board of Canada Secretariat (TBS)](https://www.tbs-sct.canada.ca/pol/doc-eng.aspx?id=32592).

### Indian (IN) Regulatory Rules

- **IN-DPDP-SEC8-PII**: DPDP Act 2023 Section 8(5) - Technical & Organizational Security Safeguards. Mandates reasonable security safeguards and encryption at rest and in transit to prevent personal data breaches. Source: [Ministry of Electronics and Information Technology (MeitY)](https://www.meity.gov.in/writereaddata/files/Digital_Personal_Data_Protection_Act_2023.pdf).
- **IN-DPDP-SEC9-CHILD**: DPDP Act 2023 Section 9 - Additional Obligations in Relation to Children. Prohibits behavioral monitoring, tracking, or targeted advertising directed at children, and requires verifiable parental consent. Source: [Ministry of Electronics and Information Technology (MeitY)](https://www.meity.gov.in/writereaddata/files/Digital_Personal_Data_Protection_Act_2023.pdf).
- **IN-CERTIN-DIR2022-LOGS**: CERT-In Cyber Security Directions (No. 20(3)/2022-CERT-In) Section 2(v). Mandates that corporate entities maintain system and audit logs securely within India for a rolling 180-day period. Source: [Indian Computer Emergency Response Team (CERT-In)](https://www.cert-in.org.in/PDF/CERT-In_Directions_70B_28.04.2022.pdf).
- **IN-RBI-ITGOV-2023-AI**: Reserve Bank of India Master Direction - IT Governance, Risk, Controls and Assurance Practices (2023). Requires model explainability, verifiable audit trails, and human oversight for high-risk automated decision systems. Source: [Reserve Bank of India (RBI)](https://www.rbi.org.in/Scripts/BS_ViewMasDirections.aspx?id=12562).

### United Arab Emirates (AE) Regulatory Rules

- **AE-PDPL-SEC13-ENC**: UAE Federal Decree-Law No. 45 of 2021 on Personal Data Protection, Article 13. Mandates technical and organizational safeguards including cryptographic encryption at rest and in transit. Source: [Telecommunications and Digital Government Regulatory Authority (TDRA)](https://tdra.gov.ae/en/about/laws-and-regulations/federal-decree-law-no-45-of-2021-on-personal-data-protection).
- **AE-FTA-VAT-INV10K**: Cabinet Decision No. 52 of 2017 on the Executive Regulation of Federal Decree-Law No. 8 of 2017 on VAT, Article 59. Mandates full tax invoice specifying recipient legal name and TRN for supplies >= AED 10,000. Source: [Federal Tax Authority (FTA)](https://tax.gov.ae/en/taxes/vat/vat.topics/tax.invoices.aspx).
- **AE-NESA-IAS-MFA**: National Electronic Security Authority (NESA) UAE Information Assurance Standards Section M1.2. Mandates multi-factor authentication (MFA) for administrative and privileged access sessions. Source: [UAE Cyber Security Council / TDRA](https://tdra.gov.ae/en/about/laws-and-regulations/cybersecurity).
- **AE-CBUAE-CPR-AUDIT**: Central Bank of the UAE Consumer Protection Regulation (Circular No. 8/2020) Article 7 & Standards. Requires human oversight for high-risk automated decisions and mandatory 5-year (1825-day) log retention. Source: [Central Bank of the UAE (CBUAE)](https://centralbank.ae/en/regulations/consumer-protection).

### United Kingdom (GB) Regulatory Rules

- **GB-DPA-SEC40-ENC**: Data Protection Act 2018 Section 40 / UK GDPR Article 32 - Security of Processing. Mandates appropriate technical and organisational measures, including cryptographic encryption of personal data at rest and in transit, to ensure security appropriate to the risk. Source: [The National Archives / UK Legislation](https://www.legislation.govt.uk/ukpga/2018/12/contents/enacted).
- **GB-HMRC-VAT-INV250**: HM Revenue & Customs (HMRC) - Simplified VAT Invoice Ceiling and Full Invoice Threshold (£250). Enforces that supplies equal to or exceeding £250 require a full VAT invoice specifying recipient legal name, address, and VAT registration breakdown (Notice 700 Section 16.6). Source: [HM Revenue & Customs / GOV.UK](https://www.gov.uk/guidance/vat-guide-notice-700).
- **GB-NCSC-MFA-ACCESS**: National Cyber Security Centre (NCSC) - Multi-Factor Authentication for Corporate Online Services. Mandates multi-factor authentication (MFA) verification for all administrative sessions and privileged cloud environment access. Source: [National Cyber Security Centre (NCSC)](https://www.ncsc.gov.uk/collection/mfa-for-your-corporate-online-services).
- **GB-ICO-BREACH-72H**: Information Commissioner's Office (ICO) - Mandatory 72-Hour Personal Data Breach Notification. Requires controllers to notify the ICO of a personal data breach without undue delay and not later than 72 hours after becoming aware of it (UK GDPR Article 33). Source: [Information Commissioner's Office (ICO)](https://ico.org.uk/for-organisations/report-a-breach/personal-data-breach/).

### Singapore (SG) Regulatory Rules (`rules as of 2026-12-16`)

Measured via `npx jest __tests__/lib/country-packs.test.ts` on 4 Singapore regulatory controls: **`0 / 4` Singapore controls checked before -> `4 / 4` Singapore controls checked after** (`5 / 5` SG tests passing).

- **SG-PDPA-PROT-024**: PDPA Protection Obligation — requires reasonable security arrangements (encryption) for personal data. Source: [PDPC Singapore](https://www.pdpc.gov.sg/data-protection-obligations).
- **SG-PDPA-DBN-026D**: PDPA Data Breach Notification Obligation — mandates PDPC notification within 3 calendar days (72 hours) for breaches causing significant harm or affecting 500+ individuals. Source: [PDPC Data Breach Notification](https://www.pdpc.gov.sg/organisations/e-services/report-your-organisations-data-breach).
- **SG-IRAS-GST-1000**: IRAS GST Invoicing (9% GST) — simplified tax invoices allowed only up to SGD 1,000; full tax invoice with recipient details required above SGD 1,000. Source: [IRAS Invoicing Customers](https://www.iras.gov.sg/taxes/goods-services-tax-(gst)/basics-of-gst/invoicing-price-display-and-record-keeping/invoicing-customers).
- **SG-PDPA-TRANS-026**: PDPA Transfer Limitation Obligation — requires comparable data protection safeguards for cross-border transfers outside Singapore. Source: [PDPC Singapore](https://www.pdpc.gov.sg/data-protection-obligations).

#### Not covered yet (SG)
- Monetary Authority of Singapore (MAS) Technology Risk Management (TRM) Guidelines and Cyber Hygiene Notice (financial-sector specific controls not verified directly on MAS pages in this pack).

### Germany (DE) Regulatory Rules (`rules as of 2026-12-19`)

Measured via `npx jest __tests__/lib/country-packs.test.ts` on 4 German federal statutory controls: **`0 / 4` DE controls checked before -> `4 / 4` DE controls checked after** (`5 / 5` DE tests passing).

- **DE-BDSG-DPO-038**: BDSG § 38 Abs. 1 — mandatory DPO at 20+ persons regularly processing personal data automatically (or Art. 35 DPIA / commercial transfer). Source: [gesetze-im-internet.de](https://www.gesetze-im-internet.de/bdsg_2018/__38.html).
- **DE-BDSG-DBN-065**: BDSG § 65 Abs. 1 — notify supervisory authority within 72 hours of a risky personal data breach (or document reasons for delay). Source: [gesetze-im-internet.de](https://www.gesetze-im-internet.de/bdsg_2018/__65.html).
- **DE-USTDV-INV-033**: UStDV § 33 — simplified invoice (*Kleinbetragsrechnung*) ceiling of EUR 250.00 gross. Source: [gesetze-im-internet.de](https://www.gesetze-im-internet.de/ustdv_1980/__33.html).
- **DE-AO-RET-147**: AO § 147 Abs. 3 — statutory tax/accounting retention of 10 years (books), 8 years (booking vouchers), and 6 years (other tax records). Source: [gesetze-im-internet.de](https://www.gesetze-im-internet.de/ao_1977/__147.html).

### Netherlands (NL) Regulatory Rules (`rules as of 2026-12-25`)

Measured via `npx jest __tests__/lib/country-packs.test.ts` on 4 Netherlands statutory controls: **`0 / 4` NL controls checked before -> `4 / 4` NL controls checked after** (`5 / 5` NL tests passing).

- **NL-CBW-EARLY-24H**: Cyberbeveiligingswet (NIS2) — early warning (*vroegtijdige waarschuwing*) via MijnNCSC within 24 hours of a significant incident. Source: [NCSC-NL Meldplicht](https://www.ncsc.nl/cyberbeveiligingswet-nis2/meldplicht).
- **NL-CBW-NOTIF-72H**: Cyberbeveiligingswet (NIS2) — incident notification (*melding*) within 72 hours, plus final report (*eindverslag*) or progress report (*voortgangsverslag*) within 1 month. Source: [NCSC-NL Meldplicht](https://www.ncsc.nl/cyberbeveiligingswet-nis2/meldplicht).
- **NL-CBW-CARE-010**: Cyberbeveiligingswet (NIS2) — duty of care (*zorgplicht*) requiring at least 10 mandatory risk-management measures. Source: [NCSC-NL Zorgplicht](https://www.ncsc.nl/cyberbeveiligingswet-nis2/zorgplicht).
- **NL-CBW-REG-001**: Cyberbeveiligingswet (NIS2) — mandatory registration in the national entity register on MijnNCSC (*registratieplicht*). Source: [NCSC-NL Registreren](https://www.ncsc.nl/cyberbeveiligingswet-nis2/registreren).

#### Not covered yet (NL)
- Autoriteit Persoonsgegevens (AVG/GDPR) 72-hour personal data breach reporting portal rules (official AP pages returned HTTP 403 to automated verification on 2026-12-25 and were excluded rather than assumed).
- Belastingdienst BTW simplified invoice and statutory retention thresholds (tested Belastingdienst URLs returned HTTP 404 on 2026-12-25 and were excluded rather than assumed).

Not legal or tax advice - check the official source.

#### Not covered yet (DE)
- German state-level (*Landesbeauftragte*) supervisory specifics, BSI IT-Grundschutz / KRITIS sector obligations, and UStG § 14 e-invoicing transition dates (not verified on official pages in this pack).
- Cyber Security Agency (CSA) sector-specific Critical Information Infrastructure (CII) codes of practice and Cyber Essentials/Cyber Trust tier criteria.

> **Disclaimer**: Not legal or tax advice - check the official source.

---

## Verify-and-Repair Loop

CertiFlow AI includes an automated verification and repair engine that grades evidence records against a declarative rubric (`packs/rubric.json`), mechanically repairs formatting, missing defaults, and schema discrepancies up to 3 rounds, and records every pass in an auditable JSONL ledger. Non-mechanical policy exceptions are flagged and escalated for human compliance officer review.

### Rubric Table

| Check ID | Check Name | Description | Weight | Mechanical |
|---|---|---|---|---|
| `valid_id` | Record Identifier | Record has a non-empty string identifier | 15 | No (requires valid ID) |
| `valid_timestamp` | ISO 8601 Timestamp | `uploadedAt` is formatted as a valid ISO 8601 UTC timestamp | 20 | Yes (normalizes epoch/date format) |
| `canonical_framework` | Standard Compliance Framework | Matches recognized framework (`SOC 2`, `ISO 27001`, `HIPAA`, `GDPR`, `NIST CSF`) | 15 | Yes (canonicalizes aliases like `soc2`) |
| `control_identifier` | Control Reference | Control ID is defined, trimmed, and not unassigned | 15 | Yes (trims whitespace, assigns fallback) |
| `normalized_evidence_type` | Normalized Evidence Type | One of `document`, `log`, `screenshot`, `configuration`, `api_response` | 15 | Yes (maps synonyms like `pdf_doc` -> `document`) |
| `actor_identity` | Auditable Actor | `uploadedBy` contains an auditable email, system name, or agent ID | 10 | Yes (replaces empty/unknown with service agent) |
| `human_signoff_integrity` | Human Signoff Integrity | Exceptions carry manual reviewer approval note | 10 | No (human approval required) |

*Passing Threshold: &gt;= 85 points with zero unresolved non-mechanical defects.*

### Before and After Example

#### Before Repair (Score: 35 / 100 &mdash; Failed)
```json
{
  "id": "ev-raw-001",
  "controlId": "  Unassigned  ",
  "framework": "soc2",
  "type": "pdf_policy",
  "uploadedAt": 1733036400000,
  "uploadedBy": "unknown"
}
```

#### After Repair (Round 1 &mdash; Score: 100 / 100 &mdash; Passed)
```json
{
  "id": "ev-raw-001",
  "controlId": "CC6.1",
  "framework": "SOC 2",
  "type": "document",
  "uploadedAt": "2026-12-01T06:00:00.000Z",
  "uploadedBy": "service:certiflow-agent"
}
```

#### Ledger Record (`results/repair-ledger.jsonl`)
```json
{"round":1,"timestamp":"2026-12-01T06:00:00.000Z","scoreBefore":35,"scoreAfter":100,"repairedFields":["uploadedAt","framework","controlId","type","uploadedBy"],"unrepairableIssues":[]}
```

---

## How it stays current

- **What is watched**: Official government, tax, and privacy regulations locked in `sources.lock.json` across active jurisdictions (Office of the Privacy Commissioner of Canada, Canada Revenue Agency, Canadian Centre for Cyber Security, Treasury Board of Canada Secretariat).
- **When it runs**: A scheduled GitHub Actions workflow (`.github/workflows/watch.yml`) executes daily at `06:00 UTC` via `scripts/watch.py` without external dependencies.
- **Human approval required**: Automated scripts never mutate compliance rules directly. When upstream content drift or hash divergence is detected, the run records unified diffs to `watch/<jurisdiction>/<YYYY-MM-DD>.json`, updates `watch/latest.json`, and opens an actionable GitHub Issue for an engineer to review and approve rule adjustments. If an upstream host is unreachable, the run captures the error gracefully and exits 0 to prevent spurious CI failures.
- **Runtime freshness checks**: At startup or evaluation time, `lib/source-freshness.ts` verifies that production configurations do not lag unreviewed upstream changes beyond configurable age thresholds.

---

## Use it from an agent

Install `skills/certiflow-ai` into your coding agent in three lines:
```bash
mkdir -p ~/.claude/skills ~/.codex/skills .cursor/skills
cp -r skills/certiflow-ai ~/.claude/skills/certiflow-ai
cp -r skills/certiflow-ai ~/.codex/skills/certiflow-ai   # or .cursor/skills/certiflow-ai for Cursor
```
First prompt to give: `"Use the certiflow-ai skill to verify compliance packs, run the Merkle evidence example, and check source drift in dry-run without editing files until I approve."`

---

## Integration with Document Control API (`document-control-api`)

`document-control-api` exports approved, citation-backed document evidence packets and calls `certiflow-ai`'s public `packs/<country>/rules.json` packs and `POST /api/verify` endpoint to verify statutory controls without duplicating compliance logic.
Run the fixture integration workflow and 12-case eval from `document-control-api`: `npx tsx integrations/certiflow-ai/example.ts`.

---

## Human Oversight Metrics (Feature-Flagged)

Enable `CERTIFLOW_OVERSIGHT_METRICS=1` (or pass `{ enabled: true }` to `measureHumanOversight` in `lib/human-oversight.ts`) to measure human review coverage, override rate, rubber-stamp approvals (approvals faster than `minReviewMs`), and unreviewed high-risk agent actions.
Disabled by default so existing compliance runs remain unchanged.

```bash
CERTIFLOW_OVERSIGHT_METRICS=1 npx jest --watchman=false __tests__/lib/human-oversight.test.ts
```

---

## Voice Model Routing with Degradation Fallback (`lib/voice-model-router.ts`)

`selectVoiceModelRoute(request, candidates, weights?)` scores candidate voice/LLM endpoints against hard latency (`maxLatencyMs`), token cost (`maxCostPer1kTokensUsd`), and quality (`minQualityScore`) bounds while bypassing `down` or circuit-broken providers (`consecutiveErrors >= circuitBreakerErrorThreshold`), penalizing `degraded` providers, and returning a deterministic ordered `fallbackChain`.

Measured via `npx jest --watchman=false __tests__/lib/voice-model-router.test.ts` on the 12-case routing suite (`evaluateVoiceRoutingSuite()`):
- Before (static primary-only candidate selection): `7 / 12` SLA-compliant route outcomes
- After (`selectVoiceModelRoute` with circuit-breaker & fallback ordering): **`12 / 12` compliant outcomes (`7 / 7` tests passing in `0.404 s`; `0.0072 ms` p50 / `0.1317 ms` p95)**

```typescript
import { DEFAULT_VOICE_CANDIDATES, selectVoiceModelRoute } from "@/lib/voice-model-router";

const decision = selectVoiceModelRoute(
  { maxLatencyMs: 320, maxCostPer1kTokensUsd: 0.015, minQualityScore: 0.8 },
  DEFAULT_VOICE_CANDIDATES,
);
console.log(decision.selected.modelId, decision.fallbackChain.map((c) => c.modelId));
```

Limits: evaluates supplied static provider latency, cost, and health snapshots deterministically without probing live external endpoints or storing cross-process circuit-breaker state.

---

## Analysis Trust Summary & Pagination (`lib/analysis-trust-summary.ts`)

`summarizeAnalysisTrust(findings, options?)` and `summarizeAnalysisWithSourceCheck(findings, options?)` aggregate large AI-generated finding datasets into deterministic trust tiers (`verified_high`, `needs_review`, `low_confidence`, `ungrounded`), dynamic per-category metrics, paginated slices (`page`, `pageSize`), and explicit AI-limit warnings telling reviewers when to verify an output.

```typescript
import { summarizeAnalysisTrust } from "@/lib/analysis-trust-summary";

const summary = summarizeAnalysisTrust(findings, { page: 1, pageSize: 25 });
console.log(summary.tierCounts, summary.groundingRatio, summary.trustWarnings);
```

Measured via `npx jest __tests__/lib/analysis-trust-summary.test.ts`: `6 / 6` tests passing (including 5,000-row conservation check in `12 ms`).

Limits: summarizes caller-supplied findings in memory; live source verification requires passing an async `sourceVerifier` callback.

---

## Build-and-Run SLA Audit (`lib/build-run-sla.ts`)

`evaluateBuildRunSla(incidents, options?)` checks production support queues against `DEFAULT_SLA_POLICY` (`P1`–`P4` response and resolution minutes), L3/P1 escalation ownership, change dependency impact sign-off, and handover runbook links. Every failed control returns its clause (`BR-SLA-01`, `BR-SLA-02`, `BR-ESC-01`, `BR-CHG-01`, `BR-OPS-01`), `why`, and `nextAction`.

```typescript
import { evaluateBuildRunSla } from "@/lib/build-run-sla";

const report = evaluateBuildRunSla(incidents, {
  nowIso: "2026-12-29T10:00:00.000Z",
  dependencyLoader: (svc) => dependencyCatalog[svc] ?? [],
});
console.log(report.controlsChecked, report.breachedIds, report.escalations);
```

Measured via `npx jest __tests__/lib/build-run-sla.test.ts`: `0 / 5` -> **`5 / 5`** Build-and-Run controls checked automatically (`7 / 7` tests passing, zero new dependencies).

Limits: evaluates caller-supplied incident snapshots and optional `dependencyLoader` callbacks; live ticket queue polling (Jira/ServiceNow/PagerDuty) is out of scope.

---

## Integration: `certiflow-ai` + `intercoll-repayment-ops`

Together, `certiflow-ai` and `intercoll-repayment-ops` pull public repayment-ops `/health`, `/api/accounts`, and `/api/audit` records (or snapshot JSON), verify them with Zod, flag protected hardship/breathing-space accounts, and seal unique audit events into `MerkleLedger` with inclusion proofs (`4/4` fixture events ingested, `2` protected accounts flagged, `0` duplicates on replay).
Run: `node integrations/intercoll-repayment-ops/example.mjs` (`npx jest __tests__/lib/repayment-ops-integration.test.ts`).
Limits: read-only audit ingestion via public HTTP/JSON contracts; does not mutate repayment plans or execute payments.

---

## Feature Usage & Agent-Change Ship Gate (`lib/feature-health-gate.ts`)

After this, product engineers can evaluate feature-usage telemetry snapshots and agent-authored change review records in one command with `npx jest __tests__/lib/feature-health-gate.test.ts` (or `evaluateFeatureHealthGate(snapshot)` / `evaluateFeatureHealthBatch(snapshots)`).

Checks 5 deterministic controls with integer basis-point math: `EXPOSURE_SAMPLE`, `ERROR_BUDGET`, `LATENCY_BUDGET`, `AGENT_REVIEW` (named `humanReviewer` + `checksPassed: true` when `authoredByAgent`), and `SPEC_TRACEABILITY`. Regressions always return `rollback`, missing signal/review returns `hold`, and `ship` is returned iff zero controls fail.

Measured on the 8-case release/agent-review batch: `0 / 8` before (`Cannot find module '@/lib/feature-health-gate'`) -> **`8 / 8` evaluated** (`1` ship, `3` rollback, `4` hold; `6 / 6` tests passing, zero new dependencies). Limits: evaluates caller-supplied snapshots and optional `feedbackLoader` callbacks; live telemetry/analytics polling is out of scope.


