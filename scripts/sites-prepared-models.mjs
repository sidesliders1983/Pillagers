import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const digest = bytes => createHash('sha256').update(bytes).digest('hex');

// A new prepared model requires an explicit publication/dependency review, not a wider regex.
export const reviewedModelPaths = Object.freeze([
    '/character-lab/candidates/meshy-additional-005/high-shoes.glb',
    '/character-lab/candidates/meshy-additional-005/long-skirt.glb',
    '/character-lab/candidates/meshy-additional-005/low-shoes.glb',
    '/character-lab/candidates/meshy-fisherman-009/shoe.glb',
    '/character-lab/candidates/meshy-fisherman-009/trousers.glb',
    '/character-lab/candidates/meshy-fisherman-009/tunic.glb',
    '/character-lab/candidates/meshy-grid-trial-002/outfit.glb',
    '/character-lab/candidates/meshy-short-trousers-006/short-trousers.glb',
    '/character-lab/modules/female-hair/knotted-braid.glb',
    '/character-lab/modules/female-hair/mid-hair-knotted.glb',
    '/character-lab/modules/female-hair/mid-wavy-long.glb',
    '/character-lab/modules/manual-beards/braid.glb',
    '/character-lab/modules/manual-beards/double.glb',
    '/character-lab/modules/manual-beards/normal.glb',
    '/character-lab/modules/manual-beards/pointed.glb',
    '/character-lab/modules/manual-braided-hair/braided.glb',
    '/character-lab/modules/manual-hair/short.glb',
    '/character-lab/modules/manual-hair/short2.glb',
    '/character-lab/modules/manual-long-hair/long-2.glb',
    '/character-lab/modules/native-combat-equipment/iron-shield.glb',
    '/character-lab/modules/native-combat-equipment/iron-spear.glb',
    '/character-lab/modules/native-combat-equipment/leather-shield.glb',
    '/character-lab/modules/native-combat-equipment/wooden-shield.glb',
    '/character-lab/modules/native-combat-equipment/wooden-spear.glb',
    '/character-lab/modules/native-personal-armor/iron-body-armor.glb',
    '/character-lab/modules/native-personal-armor/iron-helmet.glb',
    '/character-lab/modules/native-personal-armor/leather-body-armor.glb',
    '/character-lab/modules/native-personal-armor/leather-helmet.glb',
    '/character-lab/modules/occupation-hats/farmer.glb',
    '/character-lab/modules/occupation-hats/fisher.glb',
    '/character-lab/modules/occupation-hats/hunter.glb',
    '/character-lab/modules/occupation-hats/smith.glb',
    '/character-lab/modules/occupation-tools/farmer.glb',
    '/character-lab/modules/occupation-tools/fisher.glb',
    '/character-lab/modules/occupation-tools/hunter.glb',
    '/character-lab/modules/occupation-tools/smith.glb',
    '/game-assets/human/Human_ExtraAnimations.glb',
    '/game-assets/human/Human_LOD2.glb',
]);

const directFallbacks = Object.freeze({
    '/game-assets/human/Human_LOD2.glb':
        'FjordModels.load(persona) directly loads this static fallback after native DNA preparation fails.',
});

/** Prove the current game loader uses only the exact prepared representation of a reviewed GLB. */
export async function verifyPreparedModel(entry, read, decode) {
    assert.ok(reviewedModelPaths.includes(entry.originalPath), 'Model path has not been reviewed for publication.');
    assert.match(entry.originalSha256, /^[a-f0-9]{64}$/);
    assert.match(entry.sha256, /^[a-f0-9]{64}$/);
    assert.ok(Number.isSafeInteger(entry.originalBytes) && entry.originalBytes > 0);
    assert.ok(Number.isSafeInteger(entry.bytes) && entry.bytes > 0);
    assert.equal(entry.path, '/game-assets/character-sources/' + entry.sha256.slice(0, 20) + '.bin',
        'Prepared model path must match its frozen identity.');
    const original = read(entry.originalPath);
    assert.equal(original.byteLength, entry.originalBytes, 'Original model size changed.');
    assert.equal(digest(original), entry.originalSha256, 'Original model identity changed.');
    const prepared = read(entry.path);
    assert.equal(prepared.byteLength, entry.bytes, 'Prepared model size changed.');
    assert.equal(digest(prepared), entry.sha256, 'Prepared model identity changed.');
    const attemptedPaths = [];
    const decoded = await decode(async requested => {
        const path = String(requested).split('?')[0];
        attemptedPaths.push(path);
        assert.equal(path, entry.path,
            'The game tried to read an original GLB instead of its prepared replacement.');
        return new Response(prepared);
    });
    assert.deepEqual(attemptedPaths, [entry.path],
        'The current game loader must read only the exact prepared representation once.');
    assert.equal(Buffer.compare(Buffer.from(decoded), original), 0,
        'The current game loader must reproduce the original model bytes exactly.');
    return entry.originalPath.slice(1);
}

/** Reject new or duplicate catalogue identities until their callers have been reviewed. */
export function reviewedModelCatalog(entries) {
    const models = entries.filter(entry => entry.originalPath.endsWith('.glb'));
    assert.deepEqual(models.map(entry => entry.originalPath).sort(), [...reviewedModelPaths].sort(),
        'Review changed, missing or duplicate model publication paths.');
    assert.equal(new Set(models.map(entry => entry.path)).size, models.length,
        'Duplicate prepared model identities require publication review.');
    return models;
}

/** Game-only publication: retain direct fallback URLs even when reconstruction itself succeeds. */
export async function preparedModelPublication(sourceDirectory, buildDirectory) {
    const { loadTypeScript } = await import(pathToFileURL(join(sourceDirectory, 'scripts/load-typescript.mjs')).href);
    const { preparedCharacterCatalog } = loadTypeScript(
        pathToFileURL(join(sourceDirectory, 'src/characters/PreparedCharacterCatalog.ts')));
    const { verifiedCharacterBytes } = loadTypeScript(
        pathToFileURL(join(sourceDirectory, 'src/characters/PreparedCharacterBytes.ts')));
    assert.equal(preparedCharacterCatalog.version, 1, 'Review the prepared model publication contract.');
    const models = reviewedModelCatalog(preparedCharacterCatalog.entries);
    const read = path => readFileSync(join(buildDirectory, path.slice(1)));
    const excluded = new Set();
    const entries = [];
    const retainedFallbacks = [];
    for (const entry of models) {
        const path = await verifyPreparedModel(entry, read, fetch =>
            verifiedCharacterBytes(entry.originalPath, entry.originalSha256, undefined, 'source', fetch));
        const reason = directFallbacks[entry.originalPath];
        if (reason) retainedFallbacks.push({ path, reason, bytes: entry.originalBytes, sha256: entry.originalSha256 });
        else excluded.add(path);
        entries.push({ ...entry, omitted: !reason, ...(reason ? { retentionReason: reason } : {}) });
    }
    for (const entry of preparedCharacterCatalog.entries)
        assert.ok(!excluded.has(entry.path.slice(1)), 'A prepared payload must remain published.');
    return { excluded, provenance: { version: 1, verifiedCount: entries.length,
        omittedCount: excluded.size,
        omittedOriginalBytes: entries.filter(entry => entry.omitted).reduce((sum, entry) => sum + entry.originalBytes, 0),
        preparedCatalogEntriesRetained: preparedCharacterCatalog.entries.length,
        retainedFallbacks, entries } };
}
