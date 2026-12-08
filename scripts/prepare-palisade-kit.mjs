import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { Document } from '@gltf-transform/core';
import { getBounds, weld } from '@gltf-transform/functions';
import { BoxGeometry, BufferGeometry, Float32BufferAttribute, Vector3 } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import sharp from 'sharp';
import { terrainIO } from './terrain-io.mjs';
import { loadTypeScript } from './load-typescript.mjs';

const { palisadeKit: kit } = loadTypeScript(new URL('../src/fortifications/PalisadeKit.ts', import.meta.url));
const file = 'public/terrain/palisade-wall.glb', output = 'public/game-assets/fortifications';
const io = await terrainIO(), source = await io.read(file);
const sourcePrim = source.getRoot().listMeshes()[0].listPrimitives()[0];
const positions = sourcePrim.getAttribute('POSITION'), indices = sourcePrim.getIndices().getArray();
// This source's outer upright and its cap lie in the same narrow column. Find
// connected components first, so the adjacent bands and horizontal rails are omitted.
const vertices = new Map(), vertexIds = [], parents = [];
for (let i = 0; i < positions.getCount(); i++) {
    const key = positions.getElement(i, []).map(v => Math.round(v * 10000)).join('/');
    if (!vertices.has(key)) { parents.push(vertices.size); vertices.set(key, vertices.size); }
    vertexIds.push(vertices.get(key));
}
function root(id) { return parents[id] === id ? id : parents[id] = root(parents[id]); }
for (let i = 0; i < indices.length; i += 3) {
    const [a, b, c] = indices.subarray(i, i + 3).map(v => vertexIds[v]);
    parents[root(b)] = root(a); parents[root(c)] = root(a);
}
const groups = new Map();
for (const index of indices) {
    const id = root(vertexIds[index]);
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id).push(...positions.getElement(index, []));
}
function bounds(points) {
    const g = new BufferGeometry().setAttribute('position', new Float32BufferAttribute(points, 3));
    g.computeBoundingBox();
    return { g, box: g.boundingBox, size: g.boundingBox.getSize(new Vector3()) };
}
const upright = [...groups.values()].map(bounds).filter(({ box, size }) =>
    box.min.x > 1.65 && box.max.x < 2.1 && (size.y > 2.5 || box.min.y > 2.5));
if (upright.length !== 2) throw Error('Source upright or cap changed.');
const shaft = mergeGeometries(upright.map(p => p.g));
shaft.computeBoundingBox();
const center = shaft.boundingBox.getCenter(new Vector3()), size = shaft.boundingBox.getSize(new Vector3());
shaft.translate(-center.x, -shaft.boundingBox.min.y, -center.z).scale(1 / size.x, 1 / size.y, 1 / size.z);

const document = new Document(), buffer = document.createBuffer(), scene = document.createScene();
const width = 512, pixels = Buffer.alloc(width * width * 3);
for (let x = 0; x < width; x++) for (let y = 0; y < width; y++) {
    const grain = 5 * Math.sin(x * .18 + .3 * Math.sin(y * .031)) + 3 * Math.sin(x * .64 + .5 * Math.cos(y * .016));
    const band = [0, -12, 8, -5][Math.floor(x / 128)];
    [153, 110, 75].forEach((base, c) => { pixels[(y * width + x) * 3 + c] = base + band + grain; });
}
const atlas = await sharp(pixels, { raw: { width, height: width, channels: 3 } }).png().toBuffer();
const texture = document.createTexture('Pine wood').setImage(atlas).setMimeType('image/png');
const material = document.createMaterial('Weathered pine').setBaseColorTexture(texture).setMetallicFactor(0).setRoughnessFactor(.93);
const timber = (x, y, z, w, h, d) => shaft.clone().scale(w, h, d).translate(x, y, z);
const beam = (x, y, z, w, h, d) => {
    const g = new BoxGeometry(w, h, d).toNonIndexed();
    return new BufferGeometry().setAttribute('position', g.getAttribute('position')).translate(x, y, z);
};
const parts = {};
function addPart(name, partsGeometry) {
    const meshGeometry = mergeGeometries(partsGeometry);
    meshGeometry.computeVertexNormals();
    const pos = meshGeometry.getAttribute('position'), norm = meshGeometry.getAttribute('normal'), uv = [];
    for (let i = 0; i < pos.count; i++) {
        const along = Math.abs(norm.getX(i)) > Math.abs(norm.getZ(i)) ? pos.getZ(i) : pos.getX(i);
        uv.push(along * .64 + .5, pos.getY(i) * .34 + .06);
    }
    const accessor = (type, array) => document.createAccessor().setBuffer(buffer).setType(type).setArray(array);
    const primitive = document.createPrimitive().setMaterial(material)
        .setAttribute('POSITION', accessor('VEC3', pos.array)).setAttribute('NORMAL', accessor('VEC3', norm.array))
        .setAttribute('TEXCOORD_0', accessor('VEC2', new Float32Array(uv)));
    const node = document.createNode(name).setMesh(document.createMesh(name).addPrimitive(primitive));
    scene.addChild(node);
    parts[name] = { triangles: pos.count / 3, bounds: getBounds(node) };
}
addPart('post', [timber(0, -kit.groundEmbed, 0, kit.postWidth, kit.height + kit.groundEmbed, kit.postWidth)]);
for (const kind of ['wall', 'half']) {
    const span = kit.span[kind], count = kind === 'wall' ? 10 : 4;
    const width = (span - kit.postWidth) / count;
    const stakes = Array.from({ length: count }, (_, i) =>
        timber(-span / 2 + kit.postWidth / 2 + (i + .5) * width, -kit.groundEmbed, 0,
            width * .98, kit.height + kit.groundEmbed - [.08, .02, .13, .05][i % 4], .27));
    for (const y of [.66, 1.66]) stakes.push(beam(0, y, -.14, span, .14, .12));
    addPart(kind, stakes);
}
const half = kit.gateClearWidth / 2;
addPart('gate-frame', [beam(0, kit.height - .13, 0, kit.span.gate, .24, .26)]);
for (const [part, sign] of [['gate-left', 1], ['gate-right', -1]]) {
    const leaf = [];
    for (let i = 0; i < 5; i++) leaf.push(timber(sign * (i + .5) * half / 5, .05, 0,
        half / 5 - .018, 1.8 + (i % 2) * .05, .095));
    for (const y of [.46, 1.44]) leaf.push(beam(sign * half / 2, y, -.045, half - .01, .12, .05));
    addPart(part, leaf);
}
for (const kind of ['wall', 'half', 'gate']) {
    const span = kit.span[kind];
    addPart('unfinished-' + kind, [timber(-span / 2, -.1, 0, .17, .87, .17),
        timber(span / 2, -.1, 0, .17, .87, .17), beam(0, .26, 0, span, .13, .13)]);
}
await document.transform(weld());
const binary = await io.writeBinary(document), sha = bytes => createHash('sha256').update(bytes).digest('hex');
const manifest = { version: 1, axes: 'metres, +Y up, +X from A to B, +Z outside; origin at ground center',
    source: { file, sha256: sha(await readFile(file)), uprightTriangles: shaft.getAttribute('position').count / 3 },
    ...kit, connectors: Object.fromEntries(Object.entries(kit.span).map(([k, span]) => [k, { a: [-span / 2, 0, 0], b: [span / 2, 0, 0] }])),
    hinges: { left: [-half, 0, 0], right: [half, 0, 0], swingSide: '-Z', openDegrees: [90, -90] },
    texture: { width, height: width, atlasBytes: atlas.length, rgbaBytes: width ** 2 * 4, rgbaMipBytes: 1398100 },
    parts, bytes: binary.byteLength, sha256: sha(binary) };
await mkdir(output, { recursive: true });
await writeFile(output + '/kit.glb', binary);
await writeFile(output + '/manifest.json', JSON.stringify(manifest, null, 2) + '\n');
console.log(manifest.bytes, manifest.sha256, 'atlas', atlas.length, 'triangles', Object.fromEntries(Object.entries(parts).map(([k, p]) => [k, p.triangles])));
