import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { loadTypeScript } from '../scripts/load-typescript.mjs';

const { findMerchantBerth } = loadTypeScript(new URL('../src/fjord-play/MerchantBerth.ts', import.meta.url));
const { longshipBerth } = loadTypeScript(new URL('../src/fjord-play/FjordProjection.ts', import.meta.url));
const { createBlueprintSurface } = loadTypeScript(new URL('../src/world-generation/TerrainQueries.ts', import.meta.url));
const { campaignIslandCatalog } = loadTypeScript(new URL('../src/fjord-play/BakedIslandCatalog.ts', import.meta.url));
const { merchantBoatAsset } = loadTypeScript(new URL('../src/fjord-play/MerchantBoatAssets.ts', import.meta.url));
const hull = merchantBoatAsset.hull;
const anchor = { x: 0, y: 0, z: 0, rotation: 0, scale: 1 };
const landscape = (height = -3, extent = 120) => ({
    waterLevel: 0,
    terrain: {
        bounds: { minX: -extent, maxX: extent, minZ: -extent, maxZ: extent },
        spacing: 2, columns: extent + 1, rows: extent + 1,
        heights: Array((extent + 1) ** 2).fill(height),
    },
});

test('merchant shore planning is bounded, deterministic and refuses land or insufficient active water', () => {
    const water = landscape();
    const before = JSON.stringify([water, anchor, hull]);
    const first = findMerchantBerth(water, anchor, hull);
    assert.ok(first);
    assert.deepEqual(findMerchantBerth(water, anchor, hull), first);
    assert.equal(JSON.stringify([water, anchor, hull]), before);
    assert.equal(findMerchantBerth(landscape(2), anchor, hull), null);
    assert.equal(findMerchantBerth(landscape(-.1), anchor, hull), null);
    assert.equal(findMerchantBerth(landscape(-3, 10), anchor, hull), null,
        'the terrain sampler outside its active bounds must not stand in for validated water');
    assert.equal(findMerchantBerth(water, anchor, { ...hull, halfLength: Infinity }), null);
});

test('every prepared historical and current island has a clear merchant corridor separate from the player berth', () => {
    for (const entry of campaignIslandCatalog.entries) {
        const path = new URL('../public/' + entry.path.replace(/^\//, ''), import.meta.url);
        const { world, plan } = JSON.parse(gunzipSync(readFileSync(path)));
        const saved = plan.berth;
        const sine = Math.sin(saved.rotation), cosine = Math.cos(saved.rotation);
        const mooring = {
            x: saved.center.x - sine * 3.5 - cosine * 4.5,
            z: saved.center.z - cosine * 3.5 + sine * 4.5,
            y: world.waterLevel + .15, rotation: saved.rotation, scale: 1,
        };
        const berth = findMerchantBerth(world, mooring, hull);
        const identity = entry.version + ':' + entry.seed;
        assert.ok(berth, identity + ' has a visible shore berth');
        const surface = createBlueprintSurface(world), player = longshipBerth(mooring);
        const forward = { x: Math.sin(berth.rotation), z: Math.cos(berth.rotation) };
        const side = { x: Math.cos(berth.rotation), z: -Math.sin(berth.rotation) };
        for (let frame = 0; frame <= 48; frame++) {
            const progress = frame / 48;
            const center = {
                x: berth.position.x + (berth.offshore.x - berth.position.x) * progress,
                z: berth.position.z + (berth.offshore.z - berth.position.z) * progress,
            };
            assert.ok(Math.hypot(center.x - player.x, center.z - player.z) > 13, identity);
            for (let length = -hull.halfLength; length <= hull.halfLength; length += .5) {
                for (let beam = -hull.halfBeam; beam <= hull.halfBeam; beam += .4) {
                    const x = center.x + forward.x * length + side.x * beam;
                    const z = center.z + forward.z * length + side.z * beam;
                    assert.ok(x >= surface.bounds.minX && x <= surface.bounds.maxX &&
                        z >= surface.bounds.minZ && z <= surface.bounds.maxZ, identity);
                    assert.ok(surface.surfaceHeightAt(x, z) <= world.waterLevel - hull.draft,
                        identity + ' whole hull remains afloat throughout its approach');
                }
            }
        }
    }
});

test('a narrow dry triangle between regular samples cannot become a merchant berth or sailing corridor', () => {
    const world = landscape(-3, 100);
    // This vertex intersects the original preferred hull but can be missed by sparse 1.5m probing.
    const point = { x: -10, z: 6 };
    const column = (point.x + 100) / 2, row = (point.z + 100) / 2;
    world.terrain.heights[row * 101 + column] = .5;
    const berth = findMerchantBerth(world, anchor, hull);
    assert.ok(berth, 'A different clear shore corridor remains available');
    const dx = berth.offshore.x - berth.position.x, dz = berth.offshore.z - berth.position.z;
    const fraction = Math.max(0, Math.min(1, ((point.x - berth.position.x) * dx +
        (point.z - berth.position.z) * dz) / (dx * dx + dz * dz)));
    const distance = Math.hypot(point.x - berth.position.x - fraction * dx,
        point.z - berth.position.z - fraction * dz);
    assert.ok(distance > Math.hypot(hull.halfLength, hull.halfBeam),
        'A dry canonical terrain vertex cannot hide inside the continuous swept hull');
});
