import { test } from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load-source.mjs';

const { generateWorld } = load('../src/world-generation/GenerateWorld.ts');
const { createBlueprintTerrain, disposeBlueprintTerrain } = load('../src/world/BlueprintTerrain.ts');

function smallWorld(heights) {
    const world = structuredClone(generateWorld({ seed: 17 }));
    world.terrain = { ...world.terrain, columns: 3, rows: 3, spacing: 1,
        bounds: { minX: 0, maxX: 2, minZ: 0, maxZ: 2 }, heights };
    delete world.environment;
    return world;
}
function near(actual, expected, message) {
    assert.equal(actual.length, expected.length);
    for (let axis = 0; axis < expected.length; axis++)
        assert.ok(Math.abs(actual[axis] - expected[axis]) < 1e-6, message + ': ' + actual);
}

test('smooth terrain shares the area-weighted corner normal without changing its triangles or world', () => {
    const world = smallWorld([0, 0, 0, 0, 1, 0, 0, 0, 0]);
    const canonical = JSON.stringify(world);
    const smooth = createBlueprintTerrain(world);
    try {
        const positions = smooth.geometry.getAttribute('position');
        const normals = smooth.geometry.getAttribute('normal');
        let shared = 0;
        for (let vertex = 0; vertex < positions.count; vertex++) {
            if (positions.getX(vertex) === 1 && positions.getZ(vertex) === 1) {
                near([normals.getX(vertex), normals.getY(vertex), normals.getZ(vertex)], [0, 1, 0],
                    'The symmetric peak has one upward averaged normal at every duplicate');
                shared++;
            }
        }
        assert.ok(shared >= 4);
        for (let vertex = 0; vertex < positions.count; vertex++) {
            const x = positions.getX(vertex), z = positions.getZ(vertex);
            assert.equal(positions.getY(vertex), world.terrain.heights[z * 3 + x]);
        }
        assert.equal(positions.count, 24);
        assert.equal(smooth.geometry.index, null);
        assert.equal(smooth.material.flatShading, false);
        assert.equal(JSON.stringify(world), canonical);
    } finally { disposeBlueprintTerrain(smooth); }
});

test('canonical exposed rock retains face definition while ground materials own their smooth flags', async () => {
    const { MeshStandardMaterial, Texture } = await import('three');
    const world = smallWorld([0, 0, 0, 0, 1, 0, 0, 0, 0]);
    world.environment = structuredClone(generateWorld({ seed: 17, environment: { version: 1 } }).environment);
    world.environment.fields.rockExposure.fill(1);
    world.environment.primary.fill('bedrock');
    const sources = new Map(['Ground037', 'Ground054', 'mossy_rock', 'grass_path_2'].map(id =>
        [id, new MeshStandardMaterial({ name: id, flatShading: true, map: new Texture(), normalMap: new Texture() })]));
    const smooth = createBlueprintTerrain(world, sources, 'none', undefined, 'baseline', false);
    try {
        const geometric = smooth.geometry.clone();
        geometric.computeVertexNormals();
        near(smooth.geometry.getAttribute('normal').array, geometric.getAttribute('normal').array,
            'Fully exposed rock keeps the canonical geometric face normals');
        geometric.dispose();
        for (const material of smooth.material) {
            assert.equal(material.flatShading, false);
            assert.equal(sources.get(material.name).flatShading, true);
            assert.equal(material.normalMap.source, sources.get(material.name).normalMap.source);
        }
    } finally {
        disposeBlueprintTerrain(smooth);
        for (const material of sources.values()) { material.map.dispose(); material.normalMap.dispose(); material.dispose(); }
    }
});

test('smooth island perimeter meets its canonical flat deep-sea continuation without a lighting seam', () => {
    const world = smallWorld([-7, -7, -7, -7, 1, -7, -7, -7, -7]);
    world.config = { ...world.config, preset: 'island', width: 2, depth: 2 };
    world.waterLevel = 0;
    const mesh = createBlueprintTerrain(world, undefined, 'form', undefined, 'baseline', false);
    try {
        const positions = mesh.geometry.getAttribute('position'), normals = mesh.geometry.getAttribute('normal');
        for (let vertex = 0; vertex < positions.count; vertex++)
            if (positions.getY(vertex) === -7)
                near([normals.getX(vertex), normals.getY(vertex), normals.getZ(vertex)], [0, 1, 0],
                    'The existing flat outer sea and matching boundary corners keep an upward normal');
    } finally { disposeBlueprintTerrain(mesh); }
});

test('zoned smoothing preserves source UVs, native masks, layer indices and asynchronous output', async () => {
    const { MeshStandardMaterial, Texture } = await import('three');
    const { createBlueprintTerrainAsync } = load('../src/world/BlueprintTerrain.ts');
    const world = structuredClone(generateWorld({ seed: 17, environment: { version: 1 } }));
    world.environment.fields.snowRetentionPotential.fill(.5);
    const canonical = JSON.stringify(world);
    const sources = new Map(['Ground037', 'Ground054', 'mossy_rock', 'grass_path_2'].map(id =>
        [id, new MeshStandardMaterial({ name: id, flatShading: true, map: new Texture(), normalMap: new Texture(), roughnessMap: new Texture() })]));
    const smooth = createBlueprintTerrain(world, sources, 'none', undefined, 'zoned', true);
    let yields = 0;
    const asynchronous = await createBlueprintTerrainAsync(world, sources, 'none', undefined, 'zoned', true,
        async () => { yields++; });
    try {
        for (const attribute of ['position', 'uv', 'uv1', 'uv2', 'uv3', 'color']) {
            assert.deepEqual(asynchronous.geometry.getAttribute(attribute).array, smooth.geometry.getAttribute(attribute).array);
        }
        assert.deepEqual(smooth.geometry.index.array, asynchronous.geometry.index.array);
        assert.deepEqual(smooth.geometry.groups, asynchronous.geometry.groups);
        assert.deepEqual(asynchronous.geometry.getAttribute('normal').array, smooth.geometry.getAttribute('normal').array);
        assert.equal(smooth.material.length, asynchronous.material.length);
        assert.equal(smooth.material.length, 7, 'The fixture exercises the optional climate snow layer');
        for (const mesh of [smooth, asynchronous]) {
            const range = { ...mesh.geometry.drawRange };
            let shadowDraws = 0;
            for (const group of mesh.geometry.groups) {
                mesh.onBeforeShadow(null, mesh, null, null, mesh.geometry, null, group);
                const { start, count } = mesh.geometry.drawRange;
                if (Math.min(start + count, group.start + group.count) > Math.max(start, group.start))
                    shadowDraws++;
                mesh.onAfterShadow();
                assert.deepEqual(mesh.geometry.drawRange, range,
                    'Every shadow group restores all native colour and navigation indices.');
            }
            assert.equal(shadowDraws, 1, 'Coplanar snow, soil and rock layers share one physical depth draw.');
        }
        smooth.material.forEach((material, index) => {
            assert.equal(material.flatShading, false);
            if (material.alphaMap) assert.deepEqual(material.alphaMap.image.data, asynchronous.material[index].alphaMap.image.data);
        });
        assert.ok(yields > 3, 'Asynchronous preparation continues yielding between CPU batches');
        assert.equal(JSON.stringify(world), canonical);
    } finally {
        for (const mesh of [smooth, asynchronous]) disposeBlueprintTerrain(mesh);
        for (const material of sources.values()) { material.map.dispose(); material.normalMap.dispose(); material.roughnessMap.dispose(); material.dispose(); }
    }
});

test('source-only diagnostic holds normals fixed and isolates the approved grass UV projection', async () => {
    const { MeshStandardMaterial, Texture } = await import('three');
    const world = smallWorld([0, 0, 0, 0, 1, 0, 0, 0, 0]);
    const source = new MeshStandardMaterial({ map: new Texture(), normalMap: new Texture() });
    source.userData.repeatMeters = 24;
    const neutral = createBlueprintTerrain(world, undefined, 'form', undefined, 'baseline', false);
    const diagnostic = createBlueprintTerrain(world, new Map([['Ground037', source]]), 'source-grass', undefined, 'baseline', false);
    try {
        assert.ok(diagnostic.material.map);
        assert.equal(diagnostic.material.map.source, source.map.source);
        assert.equal(diagnostic.material.normalMap, null);
        assert.equal(diagnostic.material.alphaMap, null);
        assert.deepEqual(diagnostic.geometry.getAttribute('normal').array, neutral.geometry.getAttribute('normal').array);
        assert.deepEqual(diagnostic.geometry.getAttribute('position').array, neutral.geometry.getAttribute('position').array);
        assert.deepEqual(diagnostic.geometry.getAttribute('uv').array, neutral.geometry.getAttribute('uv').array);
        assert.equal(diagnostic.material.map.repeat.x, .125);
    } finally { disposeBlueprintTerrain(neutral); disposeBlueprintTerrain(diagnostic); source.map.dispose(); source.normalMap.dispose(); source.dispose(); }
});

test('grassy grid corners remain continuous even where the saved rock influence is nonzero', () => {
    const world = smallWorld([0, 0, 0, 0, 1, 0, 0, 0, 0]);
    world.environment = structuredClone(generateWorld({ seed: 17, environment: { version: 1 } }).environment);
    world.environment.primary.fill('grass');
    world.environment.fields.rockExposure.fill(.5);
    const mesh = createBlueprintTerrain(world, undefined, 'form', undefined, 'baseline', false);
    try {
        const p = mesh.geometry.getAttribute('position'), n = mesh.geometry.getAttribute('normal');
        for (let vertex = 0; vertex < p.count; vertex++)
            if (p.getX(vertex) === 1 && p.getZ(vertex) === 1)
                near([n.getX(vertex), n.getY(vertex), n.getZ(vertex)], [0, 1, 0],
                    'Canonical grass receives the shared normal rather than residual per-face faceting');
    } finally { disposeBlueprintTerrain(mesh); }
});

test('indexed island preserves smooth and exposed corners, sea joins and physical picks after wear updates', async () => {
    const { Box3, Frustum, Matrix4, MeshStandardMaterial, PerspectiveCamera, Ray, Raycaster, Vector3 } = await import('three');
    const { intersectNavigationTerrain } = load('../src/world/TerrainNavigation.ts');
    const { updateBlueprintWear } = load('../src/world/BlueprintTerrain.ts');
    const world = structuredClone(generateWorld({ seed: 17, environment: { version: 1 } }));
    world.config.preset = 'island';
    // Exercise both split rock corners and shared soft corners on a non-flat surface.
    world.environment.primary = world.environment.primary.map((_, i) => i % 4 ? 'grass' : 'bedrock');
    world.environment.fields.rockExposure.fill(.65);
    const sources = new Map(['Ground037', 'Ground054', 'mossy_rock', 'grass_path_2'].map(id =>
        [id, new MeshStandardMaterial({ name: id })]));
    const original = createBlueprintTerrain(world, sources);
    const indexed = createBlueprintTerrain(world, sources, 'none', undefined, 'zoned');
    try {
        const geometry = indexed.geometry, corners = geometry.userData.terrainCornerVertices;
        assert.ok(geometry.attributes.position.count < original.geometry.attributes.position.count);
        assert.equal(corners.length, original.geometry.attributes.position.count);
        for (const name of ['position', 'normal', 'uv', 'uv1', 'color']) {
            const reference = original.geometry.attributes[name], result = geometry.attributes[name];
            for (let corner = 0; corner < corners.length; corner++)
                for (let component = 0; component < reference.itemSize; component++)
                    assert.ok(Math.abs(reference.getComponent(corner, component)
                        - result.getComponent(corners[corner], component)) < 1e-6,
                    name + ' differs at corner ' + corner);
        }
        const camera = new PerspectiveCamera(35, 1, .1, 200);
        const point = new Vector3(), triangle = new Box3(), frustum = new Frustum();
        const projection = new Matrix4(), position = geometry.attributes.position;
        for (const x of [0, world.config.width * .65]) {
            camera.position.set(x, 32, 0);
            camera.lookAt(x, 0, 1);
            camera.updateMatrixWorld();
            frustum.setFromProjectionMatrix(projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
            const initial = {...geometry.drawRange};
            let skipped = 0;
            for (const group of geometry.groups) {
                indexed.onBeforeRender(null, null, camera, geometry, null, group);
                const range = geometry.drawRange;
                for (let i = group.start; i < group.start + group.count; i += 3) {
                    if (i >= range.start && i < range.start + range.count) continue;
                    triangle.makeEmpty();
                    for (let j = 0; j < 3; j++)
                        triangle.expandByPoint(point.fromBufferAttribute(position, geometry.index.getX(i + j)));
                    assert.equal(frustum.intersectsBox(triangle), false, 'Every omitted triangle lies outside the view');
                    skipped++;
                }
                const colorRange = {...range};
                indexed.onAfterRender(null, null, camera, geometry);
                indexed.onBeforeShadow(null, null, camera, camera, geometry, null, group);
                if (group === geometry.groups[0]) assert.deepEqual(geometry.drawRange, colorRange);
                else assert.equal(geometry.drawRange.count, 0, 'Only the base casts terrain shadows');
                indexed.onAfterShadow();
                assert.deepEqual(geometry.drawRange, initial, 'Picking and subsequent cameras see the complete range');
            }
            assert.ok(skipped > 0);
        }
        for (const wear of [0, 1]) {
            updateBlueprintWear(indexed, world.biomes.worn.map(() => wear));
            assert.deepEqual(geometry.index.array.slice(0, corners.length), new geometry.index.array.constructor(corners));
            const ray = new Ray(new Vector3(0, 500, 0), new Vector3(0, -1, 0));
            const picked = intersectNavigationTerrain(indexed, ray, new Vector3());
            const originalHit = new Raycaster(ray.origin, ray.direction).intersectObject(original)[0].point;
            assert.ok(picked.distanceTo(originalHit) < 1e-8);
        }
    } finally {
        disposeBlueprintTerrain(original);
        disposeBlueprintTerrain(indexed);
        for (const material of sources.values()) material.dispose();
    }
});
