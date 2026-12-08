import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { loadTypeScript } from '../load-typescript.mjs';
const [base, output] = process.argv.slice(2);
if (!base || !output) throw Error('Usage: profile-palisade-kit.mjs VITE_URL OUTPUT_JSON');
const { chromium } = createRequire(import.meta.url)(process.env.PILLAGERS_PLAYWRIGHT_MODULE || 'playwright-core');
const { SharedSettlement } = loadTypeScript(new URL('../../src/play/SharedSettlement.ts', import.meta.url));
const saved = await readFile(new URL('../../docs/qa/343-rival-defence/saves/observed-rival.json', import.meta.url), 'utf8');
const shared = SharedSettlement.restore(saved, 'fjord'),
    camera = shared.presentation.camera,
    terrain = shared.fjord.blueprint.terrain;
const b = await chromium.launch({
    executablePath: process.env.PILLAGERS_CHROMIUM || '/usr/bin/chromium',
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
try {
    const p = await b.newPage({ viewport: { width: 640, height: 400 } });
    await p.route('**/rival-layer-profile', r =>
        r.fulfill({ contentType: 'text/html', body: '<!doctype html><meta charset="utf-8"><canvas></canvas>' })
    );
    await p.goto(new URL('/rival-layer-profile', base).href);
    const result = await p.evaluate(
        async ({ camera, terrain }) => {
            const { PalisadeLayer } = await import('/src/fjord-play/PalisadeLayer.ts');
            const { rendererQuality, presentationShadowSize } = await import('/src/config/PresentationQuality.ts');
            const THREE = await import('/node_modules/three/build/three.module.js');
            const { Scene, PerspectiveCamera, WebGLRenderer, DirectionalLight, AmbientLight } = THREE;
            const world = { terrain },
                layer = new PalisadeLayer('/'),
                scene = new Scene(),
                view = new PerspectiveCamera(45, 1.6, 0.1, 2400);
            const renderer = new WebGLRenderer({ canvas: document.querySelector('canvas'), antialias: true });
            renderer.setSize(640, 400);
            renderer.setPixelRatio(1);
            renderer.info.autoReset = false;
            view.position.fromArray(camera.position);
            view.lookAt(...camera.target);
            view.updateMatrixWorld(true);
            const sun = new DirectionalLight(0xffedcc, 2);
            sun.position.set(camera.target[0] + 12, 32, camera.target[2] - 14);
            sun.target.position.fromArray(camera.target);
            sun.castShadow = true;
            sun.shadow.camera.left = -35;
            sun.shadow.camera.right = 35;
            sun.shadow.camera.bottom = -35;
            sun.shadow.camera.top = 35;
            sun.shadow.camera.far = 100;
            scene.add(layer.root, sun, sun.target, new AmbientLight(0xffffff, 1));
            const rows = [],
                gl = renderer.getContext(),
                pixel = new Uint8Array(4),
                frame = () => {
                    renderer.info.reset();
                    renderer.render(scene, view);
                    gl.readPixels(320, 200, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
                };
            try {
                for (const quality of ['low', 'standard']) {
                    renderer.shadowMap.enabled = rendererQuality.shadowsEnabled;
                    renderer.shadowMap.type = rendererQuality.shadowType;
                    const size = presentationShadowSize(quality, 2048);
                    sun.shadow.mapSize.set(size, size);
                    sun.shadow.map?.dispose();
                    sun.shadow.map = null;
                    sun.shadow.needsUpdate = true;
                    for (const [walls, gates] of [
                        [0, 0],
                        [0, 2],
                        [32, 2],
                        [128, 2],
                    ]) {
                        const pieces = [];
                        for (let i = 0; i < walls; i++)
                            pieces.push({
                                id: 'w' + i,
                                ownerId: 'stress',
                                complete: true,
                                module: 'wall',
                                heading: 1,
                                start: {
                                    x: camera.target[0] + ((i % 12) - 5) * 4.5,
                                    z: camera.target[2] + (Math.floor(i / 12) - 3) * 4.5,
                                },
                            });
                        for (let i = 0; i < gates; i++)
                            pieces.push({
                                id: 'g' + i,
                                ownerId: 'stress',
                                complete: true,
                                module: 'gate',
                                gateOpen: !!i,
                                heading: 1,
                                start: { x: camera.target[0] + i * 5 - 3, z: camera.target[2] + 2 },
                            });
                        await layer.sync(world, 7, undefined, undefined, pieces);
                        for (let i = 0; i < 4; i++) frame();
                        const times = [];
                        for (let i = 0; i < 30; i++) {
                            const t = performance.now();
                            frame();
                            times.push(performance.now() - t);
                        }
                        times.sort((a, b) => a - b);
                        const mats = new Set(layer.root.children.map(m => m.material)),
                            textures = new Set([...mats].map(m => m.map).filter(Boolean));
                        rows.push({
                            quality,
                            walls,
                            gates,
                            frames: times.length,
                            p50Ms: +times[14].toFixed(2),
                            p95Ms: +times[28].toFixed(2),
                            calls: renderer.info.render.calls,
                            triangles: renderer.info.render.triangles,
                            shadowPass: renderer.shadowMap.enabled,
                            shadowSize: size,
                            geometries: renderer.info.memory.geometries,
                            materials: mats.size,
                            textures: renderer.info.memory.textures,
                            atlases: textures.size,
                        });
                    }
                }
                const cycles = [],
                    base = Array.from({ length: 34 }, (_, i) => ({
                        id: 'c' + i,
                        ownerId: 'stress',
                        complete: true,
                        module: i < 32 ? 'wall' : 'gate',
                        gateOpen: false,
                        heading: 1,
                        start: {
                            x: camera.target[0] + ((i % 8) - 3) * 4,
                            z: camera.target[2] + (Math.floor(i / 8) - 2) * 4,
                        },
                    }));
                for (let i = 0; i < 10; i++) {
                    const restored = JSON.parse(JSON.stringify(base));
                    restored[0].complete = false;
                    await layer.sync(world, 100 + i, undefined, undefined, restored);
                    restored[0].complete = true;
                    restored.at(-1).gateOpen = true;
                    await layer.sync(world, 100 + i, undefined, undefined, restored);
                    await layer.sync(world, 100 + i);
                    if (layer.root.children.length || [...layer.batches.values()].some(b => b.picks.length))
                        throw Error('Hidden pick or mesh retained');
                    await layer.sync(world, 100 + i, undefined, undefined, base);
                    const meshes = layer.root.children.map(m => m.uuid);
                    await layer.sync(world, 100 + i, undefined, undefined, JSON.parse(JSON.stringify(base)));
                    if (meshes.join() !== layer.root.children.map(m => m.uuid).join())
                        throw Error('Unchanged layout rebuilt');
                    const size = presentationShadowSize(i % 2 ? 'standard' : 'low', 2048);
                    sun.shadow.mapSize.set(size, size);
                    sun.shadow.map?.dispose();
                    sun.shadow.map = null;
                    sun.shadow.needsUpdate = true;
                    frame();
                    cycles.push([
                        renderer.info.memory.geometries,
                        renderer.info.memory.textures,
                        layer.root.children.length,
                    ]);
                }
                const kitRequests = performance
                    .getEntriesByType('resource')
                    .filter(entry => entry.name.endsWith('/fortifications/kit.glb')).length;
                return {
                    viewport: [640, 400],
                    method: 'Isolated completed palisade kit, fixed terrain and camera, synchronous full draw and 1-pixel readback',
                    rows,
                    cycles,
                    kitRequests,
                };
            } finally {
                layer.dispose();
                renderer.dispose();
            }
        },
        { camera, terrain }
    );
    for (const row of result.rows.filter(r => r.gates)) {
        assert.equal(row.materials, 1);
        assert.equal(row.atlases, 1);
    }
    assert.equal(result.kitRequests, 1);
    assert.deepEqual(result.cycles.at(0), result.cycles.at(-1));
    await writeFile(output, JSON.stringify(result, null, 2) + '\n');
    console.log(JSON.stringify(result.rows));
} finally {
    await b.close();
}
