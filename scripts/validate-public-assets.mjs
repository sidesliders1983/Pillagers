import sharp from 'sharp';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { resolve, dirname, relative, sep } from 'node:path';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { loadTypeScript } from './load-typescript.mjs';
import { terrainIO } from './terrain-io.mjs';
import { getBounds } from '@gltf-transform/functions';
import { validatePreparedAssets } from './validate-prepared-assets.mjs';
import { validateCompactModels } from './validate-compact-models.mjs';
import { validatePineTransport } from './validate-pine-transport.mjs';
import { validatePalisades } from './validate-palisade-kit.mjs';
import { validateMerchantBoat } from './validate-merchant-boat.mjs';
import { validateCulturalAudio } from './audio/culture/validate.mjs';

// Public audio must pass the same retained-file and per-source publication gate on every build.
execFileSync(process.execPath, ['scripts/audio/validate.mjs',
    'public/game-assets/audio/release.json', '--publication'], { stdio: 'inherit' });

validateCulturalAudio();
const root = resolve('public');
const prepared = await validatePreparedAssets();
const palisades = await validatePalisades();
console.log('Validated modular palisades: ' + palisades.bytes + ' bytes.');
const merchantBoat = await validateMerchantBoat();
console.log('Validated visiting merchant boat: ' + merchantBoat.bytes + ' bytes, ' + merchantBoat.triangles + ' triangles.');
const pineTransport = await validatePineTransport();
console.log('Validated ' + pineTransport.images + ' pixel-identical lossless pine images.');
console.log('Validated ' + await validateCompactModels() + ' compact model variants with identical geometry.');
const { generatedHouseFiles } = loadTypeScript(new URL('../src/config/HousingAssets.ts', import.meta.url));
const { terrainModels, longshipModel } = loadTypeScript(new URL('../src/config/TerrainAssets.ts', import.meta.url));
const json = async file => JSON.parse(await readFile(resolve(root, file), 'utf8'));
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
async function verifyEntry(directory, entry) {
    assert.ok(entry && typeof entry.file === 'string' && /^[\w.-]+\.glb$/.test(entry.file),
        'Invalid runtime manifest entry in ' + directory);
    const bytes = await readFile(resolve(root, directory, entry.file));
    if (entry.bytes !== undefined) assert.equal(bytes.length, entry.bytes, directory + '/' + entry.file + ' size');
    if (entry.sha256) assert.equal(sha256(bytes), entry.sha256, directory + '/' + entry.file + ' hash');
    return bytes;
}

// Entry artwork is decorative and uses bounded same-source derivatives.
const startArt = await json('branding/fjordside/start/manifest.json');
for (const entry of startArt.files) {
    assert.match(entry.filename, /^[\w.-]+\.webp$/, 'Start artwork must be a local WebP.');
    const bytes = await readFile(resolve(root, 'branding/fjordside/start', entry.filename));
    assert.equal(bytes.length, entry.bytes, 'Start artwork bytes');
    assert.equal(sha256(bytes), entry.sha256, 'Start artwork hash');
    const metadata = await sharp(bytes).metadata();
    assert.equal(metadata.width, entry.width);
    assert.equal(metadata.height, entry.height);
    assert.ok(entry.width <= startArt.source.width, 'Start artwork must not be enlarged.');
    assert.ok(bytes.length < 512 * 1024, 'Start artwork exceeds its download budget.');
}

const entryMotion = await json('branding/fjordside/start/motion.json');
const motionMask = await readFile(resolve(root, 'branding/fjordside/start', entryMotion.mask.filename));
assert.equal(motionMask.length, entryMotion.mask.bytes, 'Entry motion mask bytes');
assert.equal(sha256(motionMask), entryMotion.mask.sha256, 'Entry motion mask hash');
assert.ok(motionMask.length <= 150 * 1024, 'Entry motion data exceeds its download budget');
const motionMetadata = await sharp(motionMask).metadata();
assert.equal(motionMetadata.width, entryMotion.mask.width);
assert.equal(motionMetadata.height, entryMotion.mask.height);
assert.equal(motionMetadata.channels, 3, 'Entry motion mask stores RGB data');

const houses = await json('game-assets/houses/manifest.json');
for (const [key, file] of Object.entries(generatedHouseFiles)) {
    assert.equal(houses.assets[key]?.file, file, 'Missing house publication: ' + key);
    await verifyEntry('game-assets/houses', houses.assets[key]);
}
const mining = await json('game-assets/mining/manifest.json');
await verifyEntry('game-assets/mining', mining.runtime);
assert.ok(mining.runtime.texturePixelsRGBA <= 6*1024*1024, 'Mine texture budget exceeded.');
const wetland = await json('game-assets/wetlands/manifest.json');
const peatBytes = await readFile(resolve(root,'game-assets/wetlands',wetland.runtime.file));
assert.equal(sha256(peatBytes),wetland.runtime.sha256,'Wetland texture hash');
assert.equal(peatBytes.length,wetland.runtime.bytes,'Wetland texture bytes');
assert.ok(peatBytes.length<32*1024,'Wetland download budget exceeded.');
const peatInfo = await sharp(peatBytes).metadata();
assert.equal(peatInfo.width,256);assert.equal(peatInfo.height,256);
const humans = await json('game-assets/human/manifest.json');
for (const lod of humans.lods) await verifyEntry('game-assets/human', lod);
for (const variant of ['adult-female', 'adult-male', 'baby', 'young-adult']) {
    const directory = 'game-assets/cattle/' + variant;
    await verifyEntry(directory, await json(directory + '/manifest.json'));
}

for (const species of ['goat', 'pig', 'sheep']) {
    const variants = ['baby', 'adult-female', 'adult-male'];
    for (const variant of variants) {
        const directory = 'game-assets/livestock/' + species + '/' + variant;
        await verifyEntry(directory, await json(directory + '/manifest.json'));
    }
}

const cattail = await json('game-assets/wetlands/cattail-manifest.json');
const cattailBytes = await verifyEntry('game-assets/wetlands', cattail.runtime);
assert.ok(cattailBytes.length < 65536, 'Cattail runtime budget');
assert.equal(cattail.source.license, 'CC-BY-3.0');
assert.equal(cattail.runtime.triangles, 473);
assert.ok(cattail.runtime.texturePixelsRGBA <= 65536);
assert.match(await readFile(resolve(root, 'game-assets/wetlands/ATTRIBUTION.txt'), 'utf8'), /Poly by Google/);

const wildlife = await json('wildlife/manifest.json');
for (const entry of wildlife.entries) await verifyEntry('wildlife', entry);

const terrain = await json('terrain/manifest.json');
for (const name of [...Object.values(terrainModels), longshipModel])
    assert.ok(terrain.assets[name], 'Missing Terrain model: ' + name);
const io = await terrainIO();
for (const entry of Object.values(terrain.assets)) {
    const bytes = await verifyEntry('terrain', entry);
    assert.ok(bytes.length <= entry.sourceBytes, 'Terrain publication grew: ' + entry.file);
    const doc = await io.readBinary(bytes);
    const bounds = getBounds(doc.getRoot().listScenes()[0]);
    for (const key of ['min', 'max']) for (let axis = 0; axis < 3; axis++)
        assert.ok(Math.abs(bounds[key][axis] - entry.bounds[key][axis]) <= 1e-6, 'Terrain bounds: ' + entry.file);
}

const hearthDirectory = 'game-assets/community-hearth';
const hearth = await json(hearthDirectory + '/manifest.json');
const { communityHearthAssets } = loadTypeScript(
    new URL('../src/fjord-play/CommunityHearthAssets.ts', import.meta.url),
);
assert.deepEqual(hearth.assets, communityHearthAssets, 'Community hearth runtime metadata differs');
assert.deepEqual(Object.keys(hearth.assets), ['1', '2']);
assert.equal(hearth.front, '+Z');
assert.equal(hearth.up, '+Y');
assert.equal(hearth.units, 'metres');
assert.equal(hearth.textureLimit, 512);
for (const [tier, file] of Object.entries({ 1: 'gathering-shelter.glb', 2: 'clan-hall.glb' })) {
    const entry = hearth.assets[tier];
    assert.equal(entry.path, hearthDirectory + '/' + file);
    const bytes = await verifyEntry(hearthDirectory, { ...entry, file });
    assert.ok(bytes.length < 1_500_000, 'Community hearth download budget: ' + file);

    const model = (await io.readBinary(bytes)).getRoot();
    const bounds = getBounds(model.listScenes()[0]);
    for (const corner of ['min', 'max']) for (let axis = 0; axis < 3; axis++) {
        assert.ok(Math.abs(bounds[corner][axis] - entry.bounds[corner][axis]) < 1e-6,
            'Community hearth footprint differs: ' + file);
    }
    const triangles = model.listMeshes().reduce((sum, mesh) => sum + mesh.listPrimitives()
        .reduce((count, primitive) => count + (primitive.getIndices()?.getCount() ??
            primitive.getAttribute('POSITION').getCount()) / 3, 0), 0);
    assert.equal(triangles, entry.triangles, 'Community hearth triangle count: ' + file);

    let textureBytes = 0;
    for (const texture of model.listTextures()) {
        const { width, height, format } = await sharp(texture.getImage()).metadata();
        assert.equal(format, 'webp');
        assert.ok(width <= hearth.textureLimit && height <= hearth.textureLimit);
        textureBytes += width * height * 4;
    }
    assert.equal(textureBytes, entry.texturePixelsRGBA, 'Community hearth texture estimate: ' + file);
    assert.ok(textureBytes <= 3 * 1024 * 1024, 'Community hearth texture budget: ' + file);
}


async function filesIn(directory) {
    const entries = await readdir(directory, { withFileTypes: true });
    const groups = await Promise.all(entries.map(entry => entry.isDirectory()
        ? filesIn(resolve(directory, entry.name)) : [resolve(directory, entry.name)]));
    return groups.flat();
}
const files = await filesIn(root);
for (const file of files) {
    if (!/\.(glb|gltf)$/.test(file)) continue;
    const bytes = await readFile(file);
    assert.ok(bytes.length < 100 * 1024 * 1024, 'GLB exceeds GitHub file limit: ' + file);
    let model;
    if (file.endsWith('.glb')) {
        assert.equal(bytes.readUInt32LE(0), 0x46546c67, 'Invalid GLB: ' + file);
        assert.equal(bytes.readUInt32LE(4), 2, 'Unsupported GLB: ' + file);
        assert.equal(bytes.readUInt32LE(8), bytes.length, 'Truncated GLB: ' + file);
        model = JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)).toString());
    } else model = JSON.parse(bytes.toString());
    for (const { uri } of [...model.buffers ?? [], ...model.images ?? []]) {
        if (!uri || uri.startsWith('data:')) continue;
        assert.ok(!/^[a-z]+:/i.test(uri), 'Runtime glTF must use local resources: ' + file);
        const dependency = resolve(dirname(file), decodeURIComponent(uri));
        assert.ok(dependency.startsWith(root + sep), 'glTF resource escapes public/: ' + file);
        await readFile(dependency);
    }
}
if (process.argv.includes('--tracked')) {
    const tracked = new Set(execFileSync('git', ['ls-files', '-z', '--', 'public/'], { encoding: 'utf8' }).split('\0'));
    const missing = files.map(file => 'public/' + relative(root, file).split(sep).join('/'))
        .filter(file => !tracked.has(file));
    assert.deepEqual(missing, [], 'Public runtime files missing from Git');
}
console.log('Validated ' + files.length + ' public files, house/human/cattle/wildlife manifests and ' +
    Object.keys(terrain.assets).length + ' decoded Terrain models without Assets/. ' +
    prepared.islands + ' prepared islands and ' + prepared.characterSources + ' exact character sources.');
