import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { getBounds } from '@gltf-transform/functions';
import sharp from 'sharp';
import { terrainIO } from './terrain-io.mjs';
import { loadTypeScript } from './load-typescript.mjs';

export async function validatePalisades() {
    const dir = 'public/game-assets/fortifications/', bytes = await readFile(dir + 'kit.glb');
    const manifest = JSON.parse(await readFile(dir + 'manifest.json'));
    const sha = b => createHash('sha256').update(b).digest('hex');
    assert.equal(bytes.length, manifest.bytes); assert.equal(sha(bytes), manifest.sha256);
    assert.equal(sha(await readFile('public/terrain/palisade-wall.glb')), manifest.source.sha256);
    const { palisadeKit } = loadTypeScript(new URL('../src/fortifications/PalisadeKit.ts', import.meta.url));
    for (const [k, v] of Object.entries(palisadeKit)) assert.deepEqual(manifest[k], v);
    const root = (await (await terrainIO()).readBinary(bytes)).getRoot();
    assert.equal(root.listMaterials().length, 1); assert.equal(root.listTextures().length, 1);
    const atlas = root.listTextures()[0].getImage(), texture = await sharp(atlas).metadata();
    assert.equal(atlas.length, manifest.texture.atlasBytes);
    assert.equal(texture.width, 512); assert.equal(texture.height, 512);
    const parts = ['wall', 'half', 'post', 'gate-frame', 'gate-left', 'gate-right', 'unfinished-wall', 'unfinished-half', 'unfinished-gate'];
    assert.deepEqual(root.listNodes().map(node => node.getName()).sort(), parts.sort());
    for (const node of root.listNodes()) {
        const name = node.getName(), part = manifest.parts[name], [primitive] = node.getMesh().listPrimitives();
        assert.equal(primitive.getIndices().getCount() / 3, part.triangles);
        assert.equal(primitive.getMaterial(), root.listMaterials()[0]);
        assert.deepEqual(getBounds(node), part.bounds);
    }
    const p = manifest.parts;
    assert.ok(p.wall.triangles + 2 * p.post.triangles <= 1500);
    assert.ok(p['gate-frame'].triangles + p['gate-left'].triangles + p['gate-right'].triangles + 2 * p.post.triangles <= 3000);
    assert.ok(bytes.length < 3 * 1024 * 1024);
    return manifest;
}
