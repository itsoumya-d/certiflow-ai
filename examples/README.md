# CertiFlow AI - Runnable Examples

This directory provides runnable examples illustrating the core capabilities of **CertiFlow AI**:

1. **Autonomous Compliance Evidence Ingestion**: Collect and record automated security control evidence for SOC 2, ISO 27001, and NIST 800-53 frameworks.
2. **Cryptographic Tamper-Evident Ledger**: Uses canonical JSON serialization, SHA-256 hash chaining, and Merkle root calculation to create an immutable audit trail.
3. **Auditor Inclusion Proofs**: Generate zero-knowledge and Merkle inclusion proofs allowing external auditors to independently verify specific evidence without inspecting unrelated records.
4. **AI Inference Spend Governance**: Real-time token tracking and budget enforcement across AI agent evaluation pipelines.
5. **Cryptographic Tamper Detection**: Instant verification failure whenever historical payloads or hashes are altered.

---

## Quickstart

Run the standalone executable example directly:

```bash
# Using npm script:
npm run example

# Or directly with node:
node examples/quickstart.mjs
```

### TypeScript Usage

To integrate the compliance workflow in your TypeScript application:

```typescript
import { runEnterpriseVerificationWorkflow } from "./examples/grc-verification";

const summary = runEnterpriseVerificationWorkflow();
console.log(`Merkle Root: ${summary.merkleRoot}`);
console.log(`Inclusion Proof Valid: ${summary.inclusionProofVerified}`);
console.log(`Tamper Resistance Active: ${summary.tamperDetected}`);
```

---

## Continuous Integration

The runnable example is automatically verified during continuous integration via `.github/workflows/ci.yml`.
