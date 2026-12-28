import {
    MerkleLedger,
    canonicalJson,
    sha256Hex,
    type EvidenceEntry,
} from '@/lib/merkle-ledger';

const entries: EvidenceEntry[] = [
    {
        id: 'ev-0',
        controlId: 'CC6.1',
        framework: 'SOC2',
        collectedAt: '2026-10-01T00:00:00.000Z',
        collectedBy: 'soumya',
        evidenceType: 'configuration',
        payload: { resource: 's3://evidence/0', result: 'pass', index: 0 },
    },
    {
        id: 'ev-1',
        controlId: 'A.5.15',
        framework: 'ISO27001',
        collectedAt: '2026-10-02T00:00:00.000Z',
        collectedBy: 'soumya',
        evidenceType: 'access-review',
        payload: { resource: 'iam://review/1', result: 'pass', index: 1 },
    },
    {
        id: 'ev-2',
        controlId: 'CC6.1',
        framework: 'SOC2',
        collectedAt: '2026-10-03T00:00:00.000Z',
        collectedBy: 'soumya',
        evidenceType: 'log-review',
        payload: { resource: 'logs://audit/2', result: 'pass', index: 2 },
    },
    {
        id: 'ev-3',
        controlId: 'A.5.15',
        framework: 'ISO27001',
        collectedAt: '2026-10-04T00:00:00.000Z',
        collectedBy: 'soumya',
        evidenceType: 'configuration',
        payload: { resource: 's3://evidence/3', result: 'pass', index: 3 },
    },
];

function buildLedger(): MerkleLedger {
    const ledger = new MerkleLedger();
    for (const entry of entries) ledger.append(entry);
    return ledger;
}

describe('MerkleLedger', () => {
    it('canonicalizes JSON deterministically', () => {
        const value = { z: 'last', a: [1, { c: 3, b: 2 }] };
        expect(canonicalJson(value)).toBe('{"a":[1,{"b":2,"c":3}],"z":"last"}');
    });

    it('hashes with SHA-256', () => {
        expect(sha256Hex('abc')).toBe(
            'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'
        );
    });

    it('builds a deterministic root and record chain', () => {
        const first = buildLedger();
        const second = buildLedger();

        expect(first.root()).toBe(second.root());
        expect(first.root()).toMatch(/^[0-9a-f]{64}$/);
        expect(first.records.map((record) => record.recordHash)).toEqual(
            second.records.map((record) => record.recordHash)
        );
    });

    it('verifies an inclusion proof for every record', () => {
        const ledger = buildLedger();

        ledger.records.forEach((record, index) => {
            const proof = ledger.inclusionProof(index);
            expect(MerkleLedger.verifyInclusion(record.recordHash, proof)).toBe(true);
        });
    });

    it('rejects a tampered inclusion proof', () => {
        const ledger = buildLedger();
        const proof = ledger.inclusionProof(1);
        proof.steps[0].hash = '0'.repeat(64);

        expect(MerkleLedger.verifyInclusion(ledger.records[1].recordHash, proof)).toBe(false);
    });

    it('verifies a valid chain', () => {
        const ledger = buildLedger();
        const result = ledger.verifyChain();

        expect(result.valid).toBe(true);
        expect(result.root).toBe(ledger.root());
    });

    it('rejects a tampered payload on reload', () => {
        const ledger = buildLedger();
        const snapshot = JSON.parse(JSON.stringify(ledger.toJSON()));
        snapshot.records[1].payload.result = 'fail';

        expect(() => MerkleLedger.fromJSON(snapshot)).toThrow(/verification failed/);
    });

    it('rejects a tampered root on reload', () => {
        const ledger = buildLedger();
        const snapshot = JSON.parse(JSON.stringify(ledger.toJSON()));
        snapshot.root = '0'.repeat(64);

        expect(() => MerkleLedger.fromJSON(snapshot)).toThrow(/root does not match/);
    });

    it.each([
        ['root', undefined, /root does not match/],
        ['root', '', /root does not match/],
        ['algorithm', undefined, /unsupported ledger algorithm/],
        ['algorithm', 'MD5', /unsupported ledger algorithm/],
        ['size', undefined, /size does not match/],
        ['size', 3, /size does not match/],
        ['size', '4', /size does not match/],
    ])('rejects a snapshot whose %s is %p', (field, value, message) => {
        const snapshot = JSON.parse(JSON.stringify(buildLedger().toJSON()));
        snapshot[field] = value;

        expect(() => MerkleLedger.fromJSON(snapshot)).toThrow(message);
    });

    it('round-trips a snapshot and manifest', () => {
        const ledger = buildLedger();
        const restored = MerkleLedger.fromJSON(ledger.toJSON());
        const manifest = ledger.manifest();

        expect(restored.size).toBe(ledger.size);
        expect(restored.root()).toBe(ledger.root());
        expect(manifest.algorithm).toBe('SHA-256');
        expect(manifest.size).toBe(ledger.size);
        expect(manifest.generatedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    });

    it('has a stable empty root', () => {
        const first = new MerkleLedger();
        const second = new MerkleLedger();

        expect(first.root()).toBe(second.root());
        expect(first.root()).toMatch(/^[0-9a-f]{64}$/);
        expect(() => first.inclusionProof(0)).toThrow(/out of range/);
    });

    it('invalidates cached levels across interleaved appends and protects against external mutation', () => {
        const ledger = new MerkleLedger();
        const fresh = new MerkleLedger();

        for (let i = 0; i < 5; i += 1) {
            const entry = entries[i % entries.length];
            const item: EvidenceEntry = { ...entry, id: `interleaved-${i}` };
            ledger.append(item);
            fresh.append(item);

            // Query root and proof at every size (1..5), including odd counts.
            expect(ledger.root()).toBe(fresh.root());
            const proof = ledger.inclusionProof(i);
            expect(MerkleLedger.verifyInclusion(proof.leaf, proof)).toBe(true);
        }

        // Mutating the array returned by levels() must not poison internal cache.
        const snapshotRoot = ledger.root();
        const exportedLevels = ledger.levels();
        exportedLevels[0][0] = '0'.repeat(64);
        exportedLevels.push(['f'.repeat(64)]);
        expect(ledger.root()).toBe(snapshotRoot);
        expect(MerkleLedger.verifyInclusion(ledger.records[0].recordHash, ledger.inclusionProof(0))).toBe(true);
    });

    it('canonicalizes empty and special-value JSON inputs consistently', () => {
        expect(canonicalJson({})).toBe('{}');
        expect(canonicalJson([])).toBe('[]');
        expect(canonicalJson({ single: 1 })).toBe('{"single":1}');
        expect(canonicalJson({ n: NaN, inf: Infinity, u: undefined, nil: null })).toBe(
            '{"inf":null,"n":null,"nil":null,"u":null}'
        );
    });
});
