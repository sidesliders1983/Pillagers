import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import sharp from 'sharp';
import { loadTypeScript } from '../scripts/load-typescript.mjs';
import { packageCharacterTextures } from '../scripts/package-character-textures.mjs';

const load = name => loadTypeScript(new URL('../src/characters/' + name + '.ts', import.meta.url));

test('Low character images are verified before the real glTF loader decodes the native rig', async () => {
    const { preparedCharacterCatalog } = load('PreparedCharacterCatalog');
    const entry = preparedCharacterCatalog.entries.find(item => item.originalPath.endsWith('/Human_LOD2.glb'));
    const output = await mkdtemp(join(tmpdir(), 'pillagers-character-images-'));
    const originalFetch = globalThis.fetch, savedGlobals = new Map();
    function replaceGlobal(name, value) {
        savedGlobals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
        Object.defineProperty(globalThis, name, { value, writable: true, configurable: true });
    }
    try {
        const { parseWithPackagedImages } = load('PackagedCharacterTextures');
        const variants = await packageCharacterTextures('public', output, [entry], 256);
        const variant = variants[entry.originalSha256];
        const glb = await readFile(join('public', entry.originalPath));
        const source = glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.length);
        const encoded = await readFile(join(output, variant.path));
        let corrupt = false;
        const dimensions = [];
        replaceGlobal('self', globalThis);
        replaceGlobal('ProgressEvent', class { constructor(type, data) { Object.assign(this, data, { type }); } });
        replaceGlobal('createImageBitmap', async blob => {
            const { width, height } = await sharp(Buffer.from(await blob.arrayBuffer())).metadata();
            dimensions.push([width, height]);
            return { width, height, close() {} };
        });
        replaceGlobal('fetch', (input, ...options) => String(input) === variant.path
            ? Promise.resolve(new Response(corrupt ? Buffer.from('wrong image') : encoded))
            : originalFetch(input, ...options));

        const gltf = await parseWithPackagedImages(source, variant);
        assert.equal(dimensions.length, variant.images.length);
        assert.ok(dimensions.every(([w, h]) => w <= 256 && h <= 256));
        assert.ok(gltf.scene.getObjectByProperty('isSkinnedMesh', true));
        assert.ok(gltf.animations.length > 0);
        corrupt = true;
        await assert.rejects(parseWithPackagedImages(source, variant), /frozen identity/);
        assert.equal(dimensions.length, variant.images.length);
    } finally {
        for (const [name, descriptor] of savedGlobals) {
            if (descriptor) Object.defineProperty(globalThis, name, descriptor);
            else delete globalThis[name];
        }
        await rm(output, { recursive: true, force: true });
    }
});

test('Low wardrobes share queued model/binding loads and recover after an individual source fails', async () => {
    const { MeshyHumanFactory } = load('MeshyHuman');
    const { generateCharacterDNA } = load('generateCharacterDNA');
    const { meshyHumanAssetIdentity } = load('MeshyHumanAssetIdentity');
    const { fjordClothingSets } = loadTypeScript(new URL('../src/fjord-play/FjordWardrobe.ts', import.meta.url));
    const counts = new Map();
    let active = 0, peak = 0, failedOnce = false;
    async function read(url, model) {
        const path = url.split('?')[0];
        counts.set(path, (counts.get(path) ?? 0) + 1);
        active++;
        peak = Math.max(peak, active);
        try {
            const bytes = await readFile(join('public', path));
            if (path.endsWith('/low-shoes.glb') && !failedOnce) {
                failedOnce = true;
                throw new Error('test interrupted read');
            }
            return model ? { scene: {}, animations: [] } : bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length);
        } finally { active--; }
    }
    const factory = new MeshyHumanFactory(url => read(url, true), url => read(url, false), { maxTextureSize: 512 });
    function resident(seed) {
        return { lod: 2, fit: { body: { id: 'body/meshy-human', sha256: meshyHumanAssetIdentity[2].sha256 } },
            dna: { ...generateCharacterDNA(seed), age: 30 }, equipRevision: 0, selected: [],
            setNativeModules(items) { this.selected = items.map(item => item.asset.id); } };
    }
    const a = resident(10), b = resident(11);
    await assert.rejects(factory.equip(a, fjordClothingSets.generic), /test interrupted read/);
    await Promise.all([factory.equip(a, fjordClothingSets.generic), factory.equip(b, fjordClothingSets.generic)]);
    assert.deepEqual(a.selected, b.selected);
    assert.ok(a.selected.includes('garment/meshy-low-shoes-005'));
    assert.equal(peak, 2, 'at most one model and its binding can hold source buffers');
    assert.equal(counts.get('/character-lab/candidates/meshy-additional-005/low-shoes.glb'), 2);
    assert.equal(counts.get('/character-lab/candidates/meshy-grid-trial-002/outfit.glb'), 1);
});
