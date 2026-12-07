import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import sharp from 'sharp';
import { EXTMeshoptCompression, EXTTextureWebP } from '@gltf-transform/extensions';
import { getBounds } from '@gltf-transform/functions';
import { terrainIO } from './terrain-io.mjs';
import { merchantTriangleCount as triangles, merchantGeometryHash as geometryHash } from './merchant-boat-tools.mjs';

const sourceDirectory = process.argv[2];
assert.ok(sourceDirectory, 'Usage: node scripts/prepare-merchant-boat.mjs <owner Merchant directory>');
const file = 'Meshy_AI_viking_knarr_model_20261118_texture.glb';
const sourceSha256 = 'db5926cad9989cac5777e3fff579b51b48a94d7a520e12cdd5e67801ff40b821';
const targetLength = 9.5;
const draft = .85;
const textureLimit = 512;
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const io = await terrainIO();
const original = await readFile(resolve(sourceDirectory, file));
assert.equal(hash(original), sourceSha256, 'Merchant source differs from the owner-supplied knarr.');
const document = await io.readBinary(original);
const root = document.getRoot();
assert.equal(root.listScenes().length, 1);
assert.equal(root.listSkins().length, 0);
assert.equal(root.listAnimations().length, 0);
const scene = root.listScenes()[0];
const beforeBounds = getBounds(scene);
const sourceGeometrySha256 = geometryHash(document);
const sourceTriangles = triangles(document);
const scale = targetLength / (beforeBounds.max[0] - beforeBounds.min[0]);
// The cargo/cabin preview identifies source -X as the bow. Bake canonical +Z and a level waterline.
const frame = document.createNode('Merchant knarr · metres · bow +Z · waterline 0')
    .setScale([scale, scale, scale])
    .setRotation([0, Math.SQRT1_2, 0, Math.SQRT1_2])
    .setTranslation([
        -(beforeBounds.min[2] + beforeBounds.max[2]) * scale / 2,
        -beforeBounds.min[1] * scale - draft,
        (beforeBounds.min[0] + beforeBounds.max[0]) * scale / 2,
    ]);
for (const node of scene.listChildren()) frame.addChild(node);
scene.addChild(frame);
const textures = [];
document.createExtension(EXTTextureWebP).setRequired(true);
for (const texture of root.listTextures()) {
    const source = texture.getImage();
    const before = await sharp(source).metadata();
    const image = await sharp(source).resize({ width: textureLimit, height: textureLimit,
        fit: 'inside', withoutEnlargement: true }).webp({ lossless: true, exact: true, effort: 4 }).toBuffer();
    texture.setImage(image).setMimeType('image/webp');
    const after = await sharp(image).metadata();
    textures.push({ sourceWidth: before.width, sourceHeight: before.height,
        width: after.width, height: after.height, bytes: image.length, sha256: hash(image), lossless: true });
}
const plain = await io.writeBinary(document);
document.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({
    method: EXTMeshoptCompression.EncoderMethod.QUANTIZE,
});
const compressed = await io.writeBinary(document);
const compressedDocument = await io.readBinary(compressed);
const exactCompression = geometryHash(compressedDocument) === sourceGeometrySha256;
const bytes = exactCompression && compressed.length < plain.length ? compressed : plain;
const checked = await io.readBinary(bytes);
assert.equal(geometryHash(checked), sourceGeometrySha256, 'Merchant geometry/UVs/winding changed.');
assert.equal(triangles(checked), sourceTriangles);
assert.ok(bytes.length < 1_000_000, 'Merchant model exceeds its bounded mobile download budget.');
const bounds = getBounds(checked.getRoot().listScenes()[0]);
const length = bounds.max[2] - bounds.min[2], beam = bounds.max[0] - bounds.min[0];
assert.ok(Math.abs(length - targetLength) < 1e-6);
assert.ok(Math.abs(bounds.min[1] + draft) < 1e-6);
const runtime = { path: 'game-assets/merchant/knarr.glb', bytes: bytes.length, sha256: hash(bytes),
    bounds, length, beam, draft, hull: { halfLength: length / 2, halfBeam: beam / 2, draft },
    waterlineY: 0, up: '+Y', forward: '+Z', triangles: sourceTriangles,
    texturePixelsRGBA: textures.reduce((sum, image) => sum + image.width * image.height * 4, 0),
    geometrySha256: sourceGeometrySha256, encoding: bytes === compressed ? 'meshopt-exact' : 'gltf-exact', textures };
const manifest = { version: 1,
    provider: 'Owner-provided Meshy export for issue #294',
    source: { file: 'Assets/Merchant/' + file, bytes: original.length, sha256: sourceSha256,
        bounds: beforeBounds, triangles: sourceTriangles, geometrySha256: sourceGeometrySha256,
        ownership: 'Owner supplied for integration; no independent public-license claim.' },
    runtime,
    fitting: { uniformScale: scale, sourceBow: '-X', rotationYRadians: Math.PI / 2,
        translation: frame.getTranslation(), draft,
        footprintPolicy: 'Conservative full-model length/beam includes bow, cabin and sail overhangs.',
        flotation: 'Rigid level hull at waterlineY 0; no authored wave or support deformation.' },
    notes: 'Original hull, cargo, sail, materials, UVs and winding retained without simplification. Single base-colour map reduced from 2048 to 512px; no original authoring model is published.',
};
await mkdir('public/game-assets/merchant', { recursive: true });
await writeFile('public/' + runtime.path, bytes);
await writeFile('public/game-assets/merchant/manifest.json', JSON.stringify(manifest, null, 2) + '\n');
const { geometrySha256, encoding, textures: maps, ...asset } = runtime;
await writeFile('src/fjord-play/MerchantBoatAssets.ts',
    '// Generated by scripts/prepare-merchant-boat.mjs.\nexport const merchantBoatAsset = ' +
    JSON.stringify(asset, null, 4) + ' as const;\n');
console.log(JSON.stringify({ sourceBytes: original.length, ...runtime }, null, 2));
