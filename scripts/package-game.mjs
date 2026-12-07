import assert from 'node:assert/strict';
import { createReadStream, openSync, closeSync, writeFileSync } from 'node:fs';
import { cp, mkdir, mkdtemp, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, join, relative } from 'node:path';
import { build, normalizePath } from 'vite';
import sharp from 'sharp';
import { Zip, ZipDeflate } from 'three/addons/libs/fflate.module.js';
import { validatePineTransport } from './validate-pine-transport.mjs';
import { fjordPlayEntry } from './build-info.mjs';
import { loadTypeScript } from './load-typescript.mjs';
import { compactTextures, digest, inspectModel } from './model-texture-tools.mjs';
import { packageIslands } from './package-islands.mjs';
import { packageCharacterTextures } from './package-character-textures.mjs';
import { preparedBindingExclusions } from './sites-prepared-bindings.mjs';
import { preparedModelPublication } from './sites-prepared-models.mjs';

const root = process.cwd(), source = join(root, 'public'), artifacts = join(root, 'artifacts');
const alpha = process.argv[2] === '--alpha';
assert.ok(process.argv.length === 2 || (alpha && process.argv.length === 3), 'Usage: node scripts/package-game.mjs [--alpha]');
const game = alpha ? join(root, 'dist') : join(artifacts, 'pillagers-game'), zip = game + '.zip';
if (alpha) await stat(join(root, '.fjord-build.json'));
await mkdir(artifacts, { recursive: true });
const staging = await mkdtemp(join(artifacts, '.pillagers-package-'));
const output = join(staging, 'web');
const json = async file => JSON.parse(await readFile(file, 'utf8'));
const putJSON = (file, value) => writeFile(file, JSON.stringify(value) + '\n');

async function writeArchive(directory, files, archive) {
    const fd = openSync(archive, 'wx');
    try {
        const writer = new Zip((error, chunk) => {
            if (error) throw error;
            writeFileSync(fd, chunk);
        });
        for (const file of files) {
            const entry = new ZipDeflate(normalizePath(relative(directory, file)), { level: 9 });
            entry.mtime = new Date(1980, 0, 1);
            writer.add(entry);
            for await (const chunk of createReadStream(file)) entry.push(chunk);
            entry.push(new Uint8Array(), true);
        }
        writer.end();
    } finally { closeSync(fd); }
}

try {
    const islands = await packageIslands(source, output);
    const { preparedCharacterCatalog } = loadTypeScript(new URL('../src/characters/PreparedCharacterCatalog.ts', import.meta.url));
    const { compactModelSources, modelTexturePath } = loadTypeScript(new URL('../src/config/ModelTextureAssets.ts', import.meta.url));
    const { gameModelTextureSizes, compactPineScene, compactPinePixels } =
        loadTypeScript(new URL('../src/config/GamePackageTextures.ts', import.meta.url));
    const characterPixels = 256;
    const characterImages = await packageCharacterTextures(source, output, preparedCharacterCatalog.entries, characterPixels);
    const bindings = await preparedBindingExclusions(root, source);
    const models = await preparedModelPublication(root, source);
    const excluded = new Set([...bindings, ...models.excluded]);
    // The fallback loader needs the direct human GLB. The native loader can verify this same file by its original hash.
    const direct = preparedCharacterCatalog.entries.find(entry => entry.originalPath === '/game-assets/human/Human_LOD2.glb');
    assert.ok(direct && models.provenance.retainedFallbacks.some(entry => '/' + entry.path === direct.originalPath));
    excluded.add(direct.path.slice(1));
    const characters = { ...preparedCharacterCatalog, entries: preparedCharacterCatalog.entries.filter(entry => entry !== direct) };
    const catalogModule = (name, value) => 'export const ' + name + ' = ' + JSON.stringify(value) + ';';
    function gameModules() {
        return {
            name: 'compact-fjord-game', enforce: 'pre',
            transform(code, id) {
                if (id === normalizePath(join(root, 'src/main.ts'))) {
                    // The alpha workflow already narrows its stamped source to the game.
                    if (!alpha) return fjordPlayEntry(code);
                    assert.ok(code.includes("if (route === '' || route === '/fjord-play') {"), 'Expected a stamped game-only entry');
                    return code;
                }
                if (id === normalizePath(join(root, 'src/fjord-play/BakedIslandCatalog.ts')))
                    return catalogModule('campaignIslandCatalog', islands);
                if (id === normalizePath(join(root, 'src/characters/PreparedCharacterCatalog.ts')))
                    return catalogModule('preparedCharacterCatalog', characters);
            },
        };
    }
    await build({
        build: { outDir: output, emptyOutDir: false, copyPublicDir: false },
        define: { __FJORD_COMPACT_GAME__: 'true', __FJORD_CHARACTER_IMAGES__: JSON.stringify(characterImages) },
        plugins: [gameModules()], worker: { plugins: () => [gameModules()] },
    });
    const workerFiles = (await readdir(join(output, 'assets'))).filter(name => /^GenerationWorker-.*\.js$/.test(name));
    assert.equal(workerFiles.length, 1, 'Expected one compiled game generation worker');
    const worker = await readFile(join(output, 'assets', workerFiles[0]), 'utf8');
    for (const entry of islands.entries)
        assert.ok(worker.includes(entry.path), 'Generation worker is missing packed island ' + entry.path);

    // These are development and historical preview sets. Both campaign qualities, legacy saves,
    // character preparation, lighting, audio and all current island recipes remain local.
    // FjordScene supplies iceland-v1 for every zoned island; legacy worlds use world-v01.
    const authoringDirectories = ['model-preview/', 'game-assets/characters/', 'sprites/',
        'branding/fjordside/source/', 'ground-materials/v02/', 'ground-materials/v04/', 'ground-materials/blended-v1/',
        'character-lab/candidates/golden-v04/', 'game-assets/islands/'];
    const authoringFile = /^(?:game-assets\/human\/Human_LOD[01]\.glb|universal-human\/UniversalHuman_LOD[01]\.glb|appearance\/.*_LOD[01]\.glb|nature\/ez-tree-pilot\/pine-(?:medium|small)\.(?:bin|gltf))$/;
    const pineDir = 'nature/ez-tree-pilot', pineFile = pineDir + '/pine-large-lossless.gltf';
    const pine = await json(join(source, pineFile));
    await validatePineTransport();
    for (const texture of pine.textures) {
        const fallback = pine.images[texture.source];
        const samePixels = pine.images[texture.extensions.EXT_texture_webp.source];
        assert.equal(samePixels.uri, fallback.uri.replace(/\.png$/, '.webp'));
        excluded.add(pineDir + '/' + fallback.uri);
        Object.assign(fallback, samePixels);
    }
    for (const file of ['pine-large.gltf', 'manifest.json', 'lossless-transport.manifest.json'])
        excluded.add(pineDir + '/' + file);
    for (const file of await readdir(source, { recursive: true, withFileTypes: true })) {
        if (!file.isFile()) continue;
        const path = relative(source, join(file.parentPath, file.name)).split('\\').join('/');
        if (excluded.has(path) || authoringDirectories.some(prefix => path.startsWith(prefix)) || authoringFile.test(path)) continue;
        await cp(join(source, path), join(output, path));
    }

    await putJSON(join(output, pineFile), pine);
    const lowPine = structuredClone(pine), lowPineImages = new Map();
    for (const image of lowPine.images) {
        if (!lowPineImages.has(image.uri)) {
            const data = await sharp(join(source, pineDir, image.uri)).resize({
                width: compactPinePixels, height: compactPinePixels, fit: 'inside', withoutEnlargement: true,
            }).webp({ lossless: true, exact: true }).toBuffer();
            const file = 'pine-low-' + digest(data).slice(0, 20) + '.webp';
            await writeFile(join(output, pineDir, file), data);
            lowPineImages.set(image.uri, file);
        }
        image.uri = lowPineImages.get(image.uri);
    }
    await putJSON(join(output, pineDir, compactPineScene), lowPine);
    const housingPath = join(output, 'game-assets/houses/manifest.json'), housing = await json(housingPath);
    const compactPath = join(output, 'game-assets/compact-models/manifest.json');
    const { standard: standardSize, low: lowSize } = gameModelTextureSizes;
    const compact = { maximumPixels: lowSize.colour, entries: [] };
    for (const path of compactModelSources) {
        const original = await readFile(join(source, path)), lowPath = modelTexturePath(path, 'low');
        const standard = await compactTextures(original, standardSize.colour, { materialMapPixels: standardSize.material });
        const low = await compactTextures(original, lowSize.colour, { materialMapPixels: lowSize.material });
        const before = await inspectModel(standard), after = await inspectModel(low);
        await writeFile(join(output, path), standard);
        await writeFile(join(output, lowPath), low);
        compact.entries.push({ source: path, output: lowPath, before, after });
        const house = Object.values(housing.assets).find(entry => entry.file === basename(path));
        if (house) Object.assign(house, { bytes: before.encodedBytes, textureLimit: standardSize.colour });
        else {
            const metadataPath = join(output, dirname(path), 'manifest.json'), metadata = await json(metadataPath);
            Object.assign(metadata, { bytes: before.encodedBytes, sha256: before.sha256, textureLimit: standardSize.colour });
            await putJSON(metadataPath, metadata);
        }
    }
    const humanPath = join(output, 'game-assets/human/manifest.json'), human = await json(humanPath);
    human.lods = human.lods.filter(entry => entry.level === 2);
    await putJSON(humanPath, human);
    await putJSON(compactPath, compact);
    await putJSON(housingPath, housing);
    await mkdir(join(output, 'fjord-play'), { recursive: true });
    await cp(join(output, 'index.html'), join(output, 'fjord-play/index.html'));
    await putJSON(join(output, 'game-package.json'), { schemaVersion: 1, routes: ['/', '/fjord-play'],
        directCharacterAsset: direct.originalPath, islandRecipes: islands.entries.length, modelTextures: gameModelTextureSizes, lowPinePixels: compactPinePixels,
        lowCharacterImages: { maximumPixels: characterPixels, models: Object.keys(characterImages).length } });
    const files = (await readdir(output, { recursive: true, withFileTypes: true }))
        .filter(file => file.isFile()).map(file => join(file.parentPath, file.name)).sort();
    let bytes = 0;
    for (const file of files) bytes += (await stat(file)).size;
    const archive = join(staging, 'game.zip');
    if (!alpha) await writeArchive(output, files, archive);
    await rm(game, { recursive: true, force: true });
    await rename(output, game);
    if (!alpha) await rename(archive, zip);
    console.log(JSON.stringify({ directory: game, files: files.length, expandedBytes: bytes,
        ...(!alpha && { package: zip, packageBytes: (await stat(zip)).size }) }, null, 2));
} finally {
    await rm(staging, { recursive: true, force: true });
}
