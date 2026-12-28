import { MerkleLedger, canonicalJson, sha256Hex } from "./merkle-ledger";

/**
 * A seal is a commitment to the whole evidence set at one moment: tree size and
 * Merkle root, stored apart from the records. Each seal carries the hash of the
 * seal before it, so the seal file is a chain of its own.
 *
 * Seals are not signed. Anyone who can rewrite both the records and the seal
 * file can still forge a consistent history.
 */
export type EvidenceSeal = {
    version: 1;
    algorithm: "SHA-256";
    /** "first-seal" marks an existing store that was sealed on request. */
    kind: "write" | "first-seal";
    size: number;
    root: string;
    sealedAt: string;
    /**
     * Record hashes that differ from the previous seal, starting at index
     * `leavesFrom`. They only locate the first bad record; `root` decides.
     */
    leavesFrom: number;
    leaves: string[];
    previousSealHash: string;
    sealHash: string;
};

/** The parsed seal file: every seal, plus the record hashes the last one covers. */
export type SealChain = { seals: EvidenceSeal[]; leaves: string[] };

export type SealVerification = {
    valid: boolean;
    /** "empty" means no records and no seal: nothing has been stored yet. */
    status: "verified" | "empty" | "tampered";
    /** Root recomputed from the records as they are stored now. */
    root: string;
    size: number;
    sealedRoot?: string;
    sealedSize?: number;
    sealedAt?: string;
    sealHash?: string;
    /** Index, in manifest order, of the first record that differs from the seal. */
    brokenAt?: number;
    reason?: "seal missing" | "seal chain broken" | "records do not match the seal";
};

const GENESIS_SEAL_HASH = "0".repeat(64);

const leavesOf = (ledger: MerkleLedger) => ledger.records.map((record) => record.recordHash);

function firstDifference(left: readonly string[], right: readonly string[]): number {
    let index = 0;
    while (index < left.length && index < right.length && left[index] === right[index]) index += 1;
    return index;
}

function hashSeal(seal: Record<string, unknown>): string {
    const body = { ...seal };
    delete body.sealHash;
    return sha256Hex(`seal:${canonicalJson(body)}`);
}

/** Parse the seal file (one JSON seal per line). Throws if the chain is broken. */
export function parseSealChain(text: string): SealChain {
    const seals: EvidenceSeal[] = [];
    let leaves: string[] = [];
    if (text === "") return { seals, leaves };
    if (!text.endsWith("\n")) throw new Error("seal file ends in a partial line");

    for (const line of text.slice(0, -1).split("\n")) {
        const seal = JSON.parse(line) as EvidenceSeal;
        const previous = seals.length === 0 ? GENESIS_SEAL_HASH : seals[seals.length - 1].sealHash;
        if (seal === null || typeof seal !== "object"
            || seal.version !== 1
            || seal.algorithm !== "SHA-256"
            || (seal.kind !== "write" && !(seal.kind === "first-seal" && seals.length === 0))
            || typeof seal.root !== "string"
            || !Array.isArray(seal.leaves)
            || !Number.isInteger(seal.leavesFrom) || seal.leavesFrom < 0 || seal.leavesFrom > leaves.length
            || seal.size !== seal.leavesFrom + seal.leaves.length
            || seal.previousSealHash !== previous
            || seal.sealHash !== hashSeal(seal)) {
            throw new Error(`seal ${seals.length} is invalid`);
        }
        leaves = leaves.slice(0, seal.leavesFrom).concat(seal.leaves);
        seals.push(seal);
    }
    return { seals, leaves };
}

/** Build the next seal for `ledger`. The caller must have verified `chain` first. */
export function createSeal(ledger: MerkleLedger, chain: SealChain, kind: EvidenceSeal["kind"]): EvidenceSeal {
    const leaves = leavesOf(ledger);
    const leavesFrom = firstDifference(chain.leaves, leaves);
    const body: Omit<EvidenceSeal, "sealHash"> = {
        version: 1,
        algorithm: "SHA-256",
        kind,
        size: ledger.size,
        root: ledger.root(),
        sealedAt: new Date().toISOString(),
        leavesFrom,
        leaves: leaves.slice(leavesFrom),
        previousSealHash: chain.seals[chain.seals.length - 1]?.sealHash ?? GENESIS_SEAL_HASH,
    };
    return { ...body, sealHash: hashSeal(body) };
}

/**
 * Compare the recomputed ledger with the latest stored seal. `chain` is null
 * when the seal file could not be parsed. Anything unproven is "tampered".
 */
export function verifyAgainstSeal(ledger: MerkleLedger, chain: SealChain | null): SealVerification {
    const current = { root: ledger.root(), size: ledger.size };
    if (chain === null) {
        return { valid: false, status: "tampered", ...current, reason: "seal chain broken" };
    }
    const latest = chain.seals[chain.seals.length - 1];
    if (!latest) {
        return ledger.size === 0
            ? { valid: true, status: "empty", ...current }
            : { valid: false, status: "tampered", ...current, reason: "seal missing" };
    }
    const sealed = {
        sealedRoot: latest.root,
        sealedSize: latest.size,
        sealedAt: latest.sealedAt,
        sealHash: latest.sealHash,
    };
    if (latest.root === current.root && latest.size === current.size) {
        return { valid: true, status: "verified", ...current, ...sealed };
    }
    return {
        valid: false,
        status: "tampered",
        ...current,
        ...sealed,
        brokenAt: firstDifference(chain.leaves, leavesOf(ledger)),
        reason: "records do not match the seal",
    };
}
