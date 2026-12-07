import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { gzipSync, gunzipSync } from 'node:zlib';
import { loadTypeScript } from './load-typescript.mjs';

const { campaignIslandCatalog } = loadTypeScript(new URL('../src/fjord-play/BakedIslandCatalog.ts', import.meta.url));
const { unpackIsland } = loadTypeScript(new URL('../src/fjord-play/PackedIsland.ts', import.meta.url));
const hash = data => createHash('sha256').update(data).digest('hex');

function encodeGrid(values) {
    const count = values.length;
    if (typeof values[0] === 'boolean' && values.every(value => typeof value === 'boolean')) {
        const bytes = Buffer.alloc(Math.ceil(count / 8));
        values.forEach((value, i) => { if (value) bytes[i >>> 3] |= 1 << (i & 7); });
        return { bytes, grid: { count, format: 'bits' } };
    }
    let labels;
    if (typeof values[0] === 'string' && values.every(value => typeof value === 'string')) {
        labels = [...new Set(values)];
        const indices = new Map(labels.map((label, index) => [label, index]));
        values = values.map(value => indices.get(value));
    }
    if (!values.every(Number.isFinite)) return;
    let scale = 1;
    if (!values.every(Number.isInteger) && values.every(value => {
        const scaled = Math.round(value * 1000);
        return scaled >= 0 && scaled <= 65535 && scaled / 1000 === value;
    })) scale = 1000;
    const unsigned = values.every(value => {
        const n = Math.round(value * scale);
        return n / scale === value && n >= 0 && n <= 65535;
    });
    let format, width, write;
    if (unsigned && values.every(value => Math.round(value * scale) <= 255))
        [format, width, write] = ['u8', 1, 'writeUInt8'];
    else if (unsigned) [format, width, write] = ['u16', 2, 'writeUInt16LE'];
    else if (values.every(value => Math.fround(value) === value))
        [format, width, write] = ['f32', 4, 'writeFloatLE'];
    else [format, width, write] = ['f64', 8, 'writeDoubleLE'];
    const bytes = Buffer.alloc(count * width);
    values.forEach((value, i) => bytes[write](unsigned ? Math.round(value * scale) : value, i * width));
    const grid = { count, format, labels, scale: scale === 1 ? undefined : scale };
    if (width === 1) return { bytes, grid };
    // Neighboring cells usually share exponent and high mantissa bytes. Group and
    // difference each byte plane so gzip can encode these repeated values.
    const delta = Buffer.alloc(bytes.length);
    for (let plane = 0; plane < width; plane++) {
        let previous = 0;
        for (let i = 0; i < count; i++) {
            const next = bytes[i * width + plane];
            delta[plane * count + i] = next - previous;
            previous = next;
        }
    }
    return { bytes: delta, grid: { ...grid, bytePlanes: true } };
}

/** The authored gzip JSON remains the reference for authoring, validation and legacy tools. */
export async function packageIslands(publicDirectory, output) {
    const entries = [];
    await mkdir(join(output, 'game-assets/islands'), { recursive: true });
    for (const seed of new Set(campaignIslandCatalog.entries.map(entry => entry.seed))) {
        const group = campaignIslandCatalog.entries.filter(entry => entry.seed === seed);
        const recipes = {}, grids = [], chunks = [], seen = new Map();
        let offset = 0;
        function replace(key, value) {
            if (!Array.isArray(value) || value.length < 512 || typeof value[0] === 'object') return value;
            const encoded = encodeGrid(value);
            if (!encoded) return value;
            const { bytes, grid } = encoded;
            const id = JSON.stringify(grid) + hash(bytes);
            if (!seen.has(id)) {
                seen.set(id, grids.length);
                grids.push({ ...grid, offset });
                chunks.push(bytes);
                offset += bytes.length;
            }
            return { gridIndex: seen.get(id) };
        }
        for (const entry of group) {
            const compressed = await readFile(join(publicDirectory, entry.path));
            assert.equal(hash(compressed), entry.sha256);
            const original = gunzipSync(compressed, { maxOutputLength: entry.jsonBytes });
            assert.equal(hash(original), entry.canonicalSha256);
            recipes[entry.version] = JSON.parse(JSON.stringify(JSON.parse(original), replace));
        }
        const header = Buffer.from(JSON.stringify({ recipes, grids }));
        const prefix = Buffer.alloc(4);
        prefix.writeUInt32LE(header.length);
        const packed = Buffer.concat([prefix, header, ...chunks]);
        const compressed = gzipSync(packed, { level: 9 });
        const sha256 = hash(compressed), path = '/game-assets/islands/' + seed + '-' + sha256.slice(0, 12) + '.bin';
        for (const entry of group) {
            const source = unpackIsland(packed.buffer.slice(packed.byteOffset, packed.byteOffset + packed.byteLength), entry.version);
            assert.equal(hash(JSON.stringify(source)), entry.canonicalSha256, 'Changed island ' + entry.version + '/' + seed);
            entries.push({ ...entry, path, sha256, bytes: compressed.length, packedBytes: packed.length });
        }
        await writeFile(join(output, path), compressed);
    }
    return { ...campaignIslandCatalog, entries };
}
