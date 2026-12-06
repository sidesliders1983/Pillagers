import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { gzipSync, gunzipSync } from 'node:zlib';
import { resolve } from 'node:path';
import { verifyPreparedModel, preparedModelPublication, reviewedModelPaths, reviewedModelCatalog } from '../scripts/sites-prepared-models.mjs';

const digest = bytes => createHash('sha256').update(bytes).digest('hex');
function fixture() {
    const original = Buffer.from('glTF frozen source geometry, materials and images');
    const prepared = gzipSync(original);
    const hash = digest(prepared);
    const entry = { originalPath: '/character-lab/modules/native-combat-equipment/wooden-spear.glb',
        originalSha256: digest(original), originalBytes: original.length,
        path: '/game-assets/character-sources/' + hash.slice(0, 20) + '.bin',
        sha256: hash, bytes: prepared.length };
    const files = new Map([[entry.originalPath, original], [entry.path, prepared]]);
    const read = path => { assert.ok(files.has(path), 'Missing publication asset.'); return files.get(path); };
    const decode = async fetch => gunzipSync(Buffer.from(await (await fetch(entry.path + '?v=' + hash.slice(0, 12))).arrayBuffer()));
    return { original, prepared, entry, files, read, decode };
}

test('a reviewed model is omitted only after exact reconstruction through the prepared URL', async () => {
    const f = fixture();
    assert.equal(await verifyPreparedModel(f.entry, f.read, f.decode), f.entry.originalPath.slice(1));
});

test('missing, corrupt and substituted original or prepared models fail closed', async () => {
    for (const damage of ['missing original', 'changed original', 'missing prepared', 'corrupt prepared', 'substituted decoded']) {
        const f = fixture();
        if (damage === 'missing original') f.files.delete(f.entry.originalPath);
        if (damage === 'changed original') f.files.set(f.entry.originalPath, Buffer.from('different source'));
        if (damage === 'missing prepared') f.files.delete(f.entry.path);
        if (damage === 'corrupt prepared') f.files.set(f.entry.path, Buffer.from('broken archive'));
        if (damage === 'substituted decoded') f.decode = async fetch => {
            await fetch(f.entry.path);
            return Buffer.from('different decoded GLB');
        };
        await assert.rejects(verifyPreparedModel(f.entry, f.read, f.decode), damage);
    }
});

test('an original-URL fallback or an unexecuted prepared read cannot certify publication', async () => {
    const f = fixture();
    await assert.rejects(verifyPreparedModel(f.entry, f.read, async fetch =>
        (await fetch(f.entry.originalPath)).arrayBuffer()), /original GLB/);
    await assert.rejects(verifyPreparedModel(f.entry, f.read, async () => f.original), /must read/);
});

test('publication rejects unreviewed paths and stale sizes, hashes or prepared path identities', async () => {
    const changes = [
        { originalPath: '/other/model.glb' },
        { originalPath: '/character-lab/modules/../secret.glb' },
        { originalPath: '/character-lab/modules/native-combat-equipment/new-unreviewed.glb' },
        { path: '/character-lab/modules/original.glb' },
        { path: '/game-assets/character-sources/' + '0'.repeat(20) + '.bin' },
        { originalSha256: '0'.repeat(64) }, { sha256: '0'.repeat(64) },
        { originalBytes: 0 }, { originalBytes: 1 }, { bytes: 0 }, { bytes: 1 },
    ];
    for (const change of changes) {
        const f = fixture();
        await assert.rejects(verifyPreparedModel({ ...f.entry, ...change }, f.read, f.decode));
    }
});

test('all38 actual catalogue GLBs reconstruct exactly;37 may be omitted and the direct persona fallback stays', async () => {
    const result = await preparedModelPublication(resolve('.'), resolve('public'));
    assert.equal(reviewedModelPaths.length, 38);
    assert.equal(result.provenance.verifiedCount, 38);
    assert.equal(result.excluded.size, 37);
    assert.equal(result.provenance.omittedOriginalBytes, 36_965_868);
    assert.equal(result.provenance.preparedCatalogEntriesRetained, 74);
    assert.deepEqual(result.provenance.retainedFallbacks.map(entry => entry.path), ['game-assets/human/Human_LOD2.glb']);
    assert.equal(result.excluded.has('game-assets/human/Human_LOD2.glb'), false);
    assert.equal(result.excluded.has('game-assets/human/Human_ExtraAnimations.glb'), true);
    for (const entry of result.provenance.entries) {
        assert.equal(result.excluded.has(entry.originalPath.slice(1)), entry.omitted);
        assert.equal(result.excluded.has(entry.path.slice(1)), false);
    }
});

test('new or duplicate catalogue model identities require an explicit publication review', () => {
    const entries = reviewedModelPaths.map((originalPath, index) => ({ originalPath,
        path: '/game-assets/character-sources/' + index.toString(16).padStart(20, '0') + '.bin' }));
    assert.equal(reviewedModelCatalog(entries).length, 38);
    assert.throws(() => reviewedModelCatalog([...entries, entries[0]]), /publication paths/);
    assert.throws(() => reviewedModelCatalog(entries.slice(1)), /publication paths/);
    const duplicatePrepared = structuredClone(entries);
    duplicatePrepared[1].path = duplicatePrepared[0].path;
    assert.throws(() => reviewedModelCatalog(duplicatePrepared), /Duplicate prepared/);
});

test('a swallowed original-URL failure cannot be hidden by a subsequent successful prepared read', async () => {
    const f = fixture();
    const decode = async fetch => {
        try { await fetch(f.entry.originalPath); } catch { /* Simulate a loader's swallowed fallback failure. */ }
        return gunzipSync(Buffer.from(await (await fetch(f.entry.path)).arrayBuffer()));
    };
    await assert.rejects(verifyPreparedModel(f.entry, f.read, decode), /must read only/);
});
