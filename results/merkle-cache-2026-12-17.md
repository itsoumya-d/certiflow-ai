# Merkle Tree Cache & Canonical JSON Benchmark (2026-12-17)

**Environment**: Node v22.23.1 (darwin arm64)  
**Command**: `npx jest __tests__/lib/benchmark.test.ts --no-cache`

## What Changed

- **`lib/merkle-ledger.ts` (`MerkleLedger`)**: Added lazy level caching (`cachedLevels`) invalidated on `append()`, eliminating repeated full-tree `O(N)` SHA-256 recomputations inside `root()` and `inclusionProof(index)` while preserving defensive copying in `levels()`.
- **`lib/merkle-ledger.ts` (`canonicalJson`)**: Replaced per-node `.map().join()` closure allocations with direct iterative accumulation and fast paths for empty objects/arrays and single-key objects.

## Before vs After (Measured)

Three consecutive baseline runs before changes recorded medians of **52.35 ms** (proof verification), **18.44 ms** (canonical JSON + SHA-256), **17.02 ms** (append & root), and **32.61 ms** (cost governance).

| Benchmark Suite | Iterations | Before (median) | After | Speedup |
|---|---:|---:|---:|---:|
| Merkle Inclusion Proof Verification | 500 | 52.35 ms (9,551 ops/s) | 3.27 ms (152,792 ops/s) | **16.0x** |
| Canonical JSON Serialization & SHA-256 Hashing | 2,000 | 18.44 ms (108,468 ops/s) | 11.68 ms (171,244 ops/s) | **1.58x** |
| Merkle Ledger Append & Root Calculation | 1,000 | 17.02 ms (58,740 ops/s) | 14.34 ms (69,750 ops/s) | **1.19x** |
| Inference Spend Governance & Budget Check *(unchanged)* | 1,000 | 32.61 ms (30,666 ops/s) | 29.16 ms (34,294 ops/s) | — |
