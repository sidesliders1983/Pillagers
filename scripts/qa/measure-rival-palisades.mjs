import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { loadTypeScript } from '../load-typescript.mjs';

const [url, directory, mode = 'all'] = process.argv.slice(2);
if (!['all', 'captures', 'frames'].includes(mode)) throw Error('Expected all, captures or frames.');
const profileViewport = { width: 600, height: 400 };
if (!url || !directory) throw Error('Usage: measure-rival-palisades.mjs QA_FJORD_PLAY_URL OUTPUT_DIR [all|captures|frames]');
const { chromium } = createRequire(import.meta.url)(process.env.PILLAGERS_PLAYWRIGHT_MODULE || 'playwright-core');
const { SharedSettlement } = loadTypeScript(new URL('../../src/play/SharedSettlement.ts', import.meta.url));
const seed = await readFile(new URL('../../docs/qa/343-rival-defence/saves/observed-rival.json', import.meta.url), 'utf8');
const errors = [],
    rows = [],
    captures = [];
await mkdir(directory, { recursive: true });
const browser = await chromium.launch({
    executablePath: process.env.PILLAGERS_CHROMIUM || '/usr/bin/chromium',
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-renderer-backgrounding'],
});
try {
    for (const [season, ticks] of [
        ['winter', 65],
        ['summer', 555],
    ]) {
        if (mode === 'frames' && season === 'winter') continue;
        const shared = SharedSettlement.restore(seed, 'fjord');
        shared.session.command({ type: 'AdvanceTicks', ticks });
        const camera = shared.presentation.camera;
        const page = await browser.newPage({
            viewport: mode === 'frames' ? profileViewport : { width: 960, height: 640 },
            reducedMotion: 'reduce',
        });
        let kitRequests = 0;
        page.on('request', req => {
            if (new URL(req.url()).pathname.endsWith('/fortifications/kit.glb')) kitRequests++;
        });
        await page.exposeFunction('palisadeRow', async row => {
            console.log('frame sample', row.quality, row.walls, row.gates, row.medianMs, row.p95Ms);
            await writeFile(
                join(directory, 'frame-' + row.quality + '-' + row.walls + '-' + row.gates + '.json'),
                JSON.stringify(row) + '\n'
            );
        });
        page.on('pageerror', e => {
            errors.push(e.message);
            console.error(e.message);
        });
        page.setDefaultTimeout(120000);
        await page.addInitScript(saved => {
            performance.setResourceTimingBufferSize(4000);
            sessionStorage.setItem('pillagers.fjord-play.active.v1', saved);
        }, shared.persist());
        const entry = new URL(url);
        entry.searchParams.set('entry', 'qa-continue');
        await page.goto(entry.href);
        console.log(season, 'loading');
        // Vite can refresh once when it first optimizes a dynamically imported dependency.
        const recoverMenu = setInterval(async () => {
            try {
                const button = page.getByRole('button', { name: /^Continue campaign/ });
                if (await button.isVisible()) await button.click({ timeout: 1500 });
            } catch {
                /* The entry owner can disappear while preparing the scene. */
            }
        }, 1500);
        try {
            await page.waitForSelector('#fjord-canvas[data-ready=true]', { timeout: 240000 });
        } catch (error) {
            console.error(await page.locator('body').innerText());
            await page.screenshot({ path: join(directory, 'load-error.png') });
            throw error;
        } finally {
            clearInterval(recoverMenu);
        }
        console.log(season, 'ready');
        const expedition = page.locator('[aria-controls="expedition-mode"][aria-expanded="true"]');
        if (await expedition.count()) await expedition.first().evaluate(button => button.click());
        await page.waitForFunction(() => window.__fjordAudit?.references?.palisades && window.__fjordAudit.golden);
        if (mode !== 'frames')
            for (const quality of ['low', 'standard']) {
                const result = await page.evaluate(
                    async ({ quality, camera }) => {
                        const audit = window.__fjordAudit,
                            select = document.querySelector('#fjord-quality');
                        if (select.value !== quality) {
                            select.value = quality;
                            select.dispatchEvent(new Event('change', { bubbles: true }));
                        }
                        audit.golden.time = 2;
                        audit.references.controller.setView(camera);
                        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
                        const renderer = audit.references.renderer;
                        const layer = audit.references.palisades;
                        const visible = [...layer.batches.values()]
                            .flatMap(b => b.picks)
                            .filter(p => p?.type === 'observed');
                        return {
                            season: audit.references.campaign.readProjection().calendar.season,
                            quality: select.value,
                            render: {
                                calls: renderer.info.render.calls,
                                triangles: renderer.info.render.triangles,
                                geometries: renderer.info.memory.geometries,
                                textures: renderer.info.memory.textures,
                            },
                            observedPicks: visible.length,
                        };
                    },
                    { quality, camera }
                );
                assert.equal(result.quality, quality);
                assert.equal(result.season.toLowerCase(), season);
                assert.ok(result.observedPicks > 0);
                captures.push(result);
                await page.screenshot({ path: join(directory, season + '-' + quality + '.png') });
                console.log(season, quality, 'capture');
            }
        if (season === 'summer' && mode !== 'captures') await page.setViewportSize(profileViewport);
        if (season === 'summer' && mode !== 'captures')
            for (const quality of ['low', 'standard']) {
                const metrics = await page.evaluate(
                    async ({ quality, camera }) => {
                        const audit = window.__fjordAudit,
                            refs = audit.references,
                            select = document.querySelector('#fjord-quality');
                        select.value = quality;
                        select.dispatchEvent(new Event('change', { bubbles: true }));
                        audit.golden.time = 2;
                        refs.controller.setView(camera);
                        await new Promise(resolve => requestAnimationFrame(resolve));
                        const layer = refs.palisades,
                            world = refs.campaign.blueprint;
                        const state = refs.session.snapshot(),
                            owner = state.world.targetClans[state.world.island.clanId];
                        const { start, heading } = owner.fortifications.projects[0].line;
                        const nextFrame = () => new Promise(resolve => requestAnimationFrame(resolve));
                        const geometry = (count, gates, ownerId = 'observed-fixture') =>
                            Array.from({ length: count + gates }, (_, i) => ({
                                id: ownerId + '-' + i,
                                ownerId,
                                complete: true,
                                module: i < count ? 'wall' : 'gate',
                                gateOpen: i % 2 === 0,
                                start:
                                    i < count
                                        ? { x: start.x + ((i % 12) - 5) * 4.5, z: start.z + (Math.floor(i / 12) - 3) * 4.5 }
                                        : { x: start.x + (i - count) * 5 - 3, z: start.z + 2 },
                                heading,
                            }));
                        const rows = [];
                        for (const [walls, gates] of [
                            [0, 0],
                            [0, 2],
                            [32, 2],
                            [128, 2],
                        ]) {
                            const dto = geometry(walls, gates);
                            await layer.sync(world, 57, undefined, undefined, dto);
                            const meshes = [...layer.root.children];
                            await layer.sync(world, 57, undefined, undefined, structuredClone(dto));
                            if (!meshes.every((m, i) => m === layer.root.children[i]))
                                throw Error('Unchanged layout rebuilt');
                            for (let i = 0; i < 4; i++) await nextFrame();
                            const frames = [];
                            for (let i = 0, last = await nextFrame(); i < 20; i++) {
                                const t = await nextFrame();
                                frames.push(t - last);
                                last = t;
                            }
                            frames.sort((a, b) => a - b);
                            const mats = new Set(),
                                atlases = new Set();
                            refs.scene.traverse(o => {
                                if (o.material)
                                    for (const m of Array.isArray(o.material) ? o.material : [o.material]) mats.add(m);
                            });
                            for (const m of layer.root.children) if (m.material?.map) atlases.add(m.material.map);
                            rows.push({
                                quality,
                                walls,
                                gates,
                                frames: frames.length,
                                width: refs.renderer.domElement.width,
                                height: refs.renderer.domElement.height,
                                medianMs: +frames[9].toFixed(2),
                                p95Ms: +frames[18].toFixed(2),
                                calls: refs.renderer.info.render.calls,
                                triangles: refs.renderer.info.render.triangles,
                                geometries: refs.renderer.info.memory.geometries,
                                materials: mats.size,
                                textures: refs.renderer.info.memory.textures,
                                kitMaterials: new Set(layer.root.children.map(m => m.material)).size,
                                kitAtlases: atlases.size,
                            });
                            await window.palisadeRow(rows.at(-1));
                        }
                        const cycles = [],
                            baseline = geometry(32, 2);
                        for (let i = 0; i < 10; i++) {
                            const other = geometry(32, 2, 'other-owner-' + i);
                            other[0].complete = false;
                            await layer.sync(world, 100 + i, undefined, undefined, other);
                            other[0].complete = true;
                            other.at(-1).gateOpen = false;
                            await layer.sync(world, 100 + i, undefined, undefined, other);
                            await layer.sync(world, 100 + i);
                            if (layer.root.children.length || [...layer.batches.values()].some(b => b.picks.length))
                                throw Error('Hidden picks remain');
                            await layer.sync(world, 100 + i, undefined, undefined, baseline);
                            select.value = quality === 'low' ? 'standard' : 'low';
                            select.dispatchEvent(new Event('change'));
                            select.value = quality;
                            select.dispatchEvent(new Event('change'));
                            await nextFrame();
                            await nextFrame();
                            cycles.push([
                                refs.renderer.info.memory.geometries,
                                refs.renderer.info.memory.textures,
                                layer.root.children.length,
                            ]);
                        }
                        return { rows, cycles };
                    },
                    { quality, camera }
                );
                metrics.kitFetches = kitRequests;
                await writeFile(join(directory, 'series-' + quality + '.json'), JSON.stringify(metrics, null, 2) + '\n');
                assert.equal(metrics.kitFetches, 1);
                assert.deepEqual(metrics.cycles.at(-1), metrics.cycles.at(0));
                rows.push(metrics);
                console.log('measured', quality, JSON.stringify(metrics.rows));
            }
        if (season === 'summer') {
            const race = await page.evaluate(async () => {
                const { PalisadeLayer } = await import('/src/fjord-play/PalisadeLayer.ts');
                const refs = window.__fjordAudit.references,
                    fetchKit = window.fetch.bind(window);
                const layer = new PalisadeLayer('/delayed-rival-fixture/'),
                    world = refs.campaign.blueprint;
                let unblock,
                    requests = 0;
                const hold = new Promise(resolve => {
                    unblock = resolve;
                });
                window.fetch = async (url, options) => {
                    if (!String(url).startsWith('/delayed-rival-fixture/')) return fetchKit(url, options);
                    requests++;
                    await hold;
                    return fetchKit('/game-assets/fortifications/kit.glb', options);
                };
                const at = ownerId => [
                    { id: ownerId + '-1', ownerId, module: 'wall', complete: true, start: { x: -40, z: -150 }, heading: 1 },
                ];
                try {
                    const old = layer.sync(world, 5, undefined, undefined, at('first'));
                    await layer.sync(world, 5);
                    const empty = layer.root.children.length === 0;
                    const current = layer.sync(world, 5, undefined, undefined, at('second'));
                    unblock();
                    await Promise.all([old, current]);
                    const owners = () => [
                        ...new Set([...layer.batches.values()].flatMap(b => b.picks.map(p => p?.segment?.ownerId))),
                    ];
                    const second = owners();
                    await layer.sync({ ...world }, 5, undefined, undefined, at('third'));
                    const third = owners();
                    await layer.sync(world, 5);
                    return { requests, empty, second, third, hidden: layer.root.children.length };
                } finally {
                    unblock();
                    window.fetch = fetchKit;
                    layer.dispose();
                }
            });
            assert.deepEqual(race, { requests: 1, empty: true, second: ['second'], third: ['third'], hidden: 0 });
            await writeFile(join(directory, 'visibility-race.json'), JSON.stringify(race, null, 2) + '\n');
        }
        await page.close();
    }
    assert.deepEqual(errors, []);
    await writeFile(join(directory, 'render.json'), JSON.stringify({ captures, series: rows }, null, 2) + '\n');
} finally {
    await browser.close();
}
