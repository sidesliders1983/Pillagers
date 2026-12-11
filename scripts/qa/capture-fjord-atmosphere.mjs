import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { loadTypeScript } from '../load-typescript.mjs';

const load = path => loadTypeScript(new URL('../../src/' + path + '.ts', import.meta.url));
const { GameplaySession } = load('gameplay-lab/GameplaySession');
const { SharedSettlement } = load('play/SharedSettlement');
const { createCampaign, serializeState } = load('simulation/SimulationCore');
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'playwright');
const url = process.env.QA_ORIGIN || 'http://127.0.0.1:5191';
const out = process.env.QA_OUTPUT || 'artifacts/fjord-atmosphere';
const tiers = (process.env.QA_TIERS || 'standard,low').split(',');
const looks = (process.env.QA_LOOKS || 'golden,blue').split(',');
const variants = (process.env.QA_LAYERS || 'none;all').split(';');
const materialLooks = (process.env.QA_MATERIALS || 'off').split(',');
const sampleFrames = Number(process.env.QA_FRAMES || 10);
assert.ok(Number.isInteger(sampleFrames) && sampleFrames >= 0);
const digest = value => createHash('sha256').update(value).digest('hex');

function prepareFixture() {
    const seed = 17;
    const session = new GameplaySession(seed);
    session.loadJSON(serializeState(createCampaign(seed, { initialFood: 3000, initialMaterials: 1000 },
        { fertilityChanceBps: 0, careerReviewWinters: 0, mortalityBands: [{ minAge: 0, chanceBps: 0 }] },
        { enabled: false }, {}, { enabled: true }, {}, 'summer-800-v1')));
    const shared = new SharedSettlement(session, undefined, true, 'island-pool-v3');
    shared.fjord.enableDiscovery();
    shared.fjord.enableTerritorialAwareness();
    for (const [home, profession] of Object.values(session.snapshot().households).slice(0, 3)
        .map((home, index) => [home, ['farmer', 'woodworker', 'fisher'][index]])) {
        session.command({ type: 'AssignOccupation', personaId: home.memberIds[0], occupation: profession });
        session.command({ type: 'BuildHouse', householdId: home.id });
    }
    session.command({ type: 'SetCampfire', lit: true });
    const setup = JSON.parse(shared.persist());
    setup.target = 'fjord';
    setup.pace.running = false;
    return JSON.stringify(setup);
}
const fixture = process.env.QA_SAVE ? (await readFile(process.env.QA_SAVE, 'utf8')).trim() : prepareFixture();
const campaign = JSON.parse(fixture).fjord.campaign;
await mkdir(out, { recursive: true });
await writeFile(out + '/seed-17.json', fixture + '\n');

const executablePath = process.env.QA_CHROMIUM;
const browser = await chromium.launch({ executablePath,
    args: executablePath ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--enable-precise-memory-info'] : [] });
const result = {
    source: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
    trackedDiff: digest(execFileSync('git', ['diff', 'HEAD', '--', 'src', 'scripts/qa'])),
    fixture: { seed: campaign.seed, sha256: digest(fixture), time: campaign.time },
    browser: browser.version(), cases: [], errors: [],
};
const write = () => writeFile(out + '/comparisons.json', JSON.stringify(result, null, 2) + '\n');

try {
    for (const tier of tiers) {
        assert.ok(['standard', 'low'].includes(tier));
        const viewport = tier === 'low' ? { width: 430, height: 840 } : { width: 1280, height: 800 };
        const context = await browser.newContext({ viewport, deviceScaleFactor: 1,
            isMobile: tier === 'low', hasTouch: tier === 'low' });
        let camera, reference, continuedCore;
        try {
            for (const look of looks) for (const layers of variants) for (const materialLook of materialLooks) {
                if (layers === 'none' && materialLook !== 'off') continue;
                const page = await context.newPage();
                const label = tier + '-' + look + '-' + layers.replaceAll(',', '-') + (materialLook === 'off' ? '' : '-' + materialLook);
                console.log('OPEN', label);
                page.setDefaultTimeout(150000);
                page.on('pageerror', error => result.errors.push({ label, message: error.message }));
                page.on('console', message => {
                    if (message.type() === 'error') result.errors.push({ label, message: message.text().slice(0, 500) });
                });
                try {
                    await page.addInitScript(({ fixture, tier }) => {
                        sessionStorage.setItem('pillagers.fjord-play.active.v1', fixture);
                        const observer = new MutationObserver(() => {
                            const quality = document.querySelector('#fjord-quality');
                            if (!quality) return;
                            quality.value = tier;
                            observer.disconnect();
                        });
                        observer.observe(document, { childList: true, subtree: true });
                    }, { fixture, tier });
                    const query = new URLSearchParams({ atmosphereStudy: look });
                    if (layers !== 'all') query.set('atmosphereLayers', layers);
                    if (materialLook !== 'off') query.set('atmosphereMaterials', materialLook);
                    await page.goto(url + '/fjord-play?' + query, { waitUntil: 'domcontentloaded' });
                    await page.getByRole('button', { name: /^Continue campaign/ }).click();
                    await page.waitForFunction(() => window.__fjordAudit?.golden &&
                        document.querySelector('#fjord-canvas')?.dataset.ready === 'true');
                    const initial = await page.evaluate(() => window.__fjordAudit.golden.capture());
                    camera ??= { position: initial.camera.position, target: initial.camera.target };
                    const close = { target: camera.target.map((value, i) => value + [4, 1, 0][i]),
                        position: camera.target.map((value, i) => value + [35, 18, -9][i]) };
                    const startup = await page.evaluate(() => {
                        const raw = document.querySelector('#fjord-canvas').dataset.loadDiagnostics;
                        if (!raw) return null;
                        const { firstFrameMs, playableMs, resources } = JSON.parse(raw);
                        return { firstFrameMs, playableMs, resources };
                    });
                    const entry = { label, look, layers, materialLook, tier, viewport, startup, views: {} };
                    result.cases.push(entry);
                    for (const [view, pose] of Object.entries({ rts: camera, close })) {
                        const frame = await page.evaluate(camera => window.__fjordAudit.golden.capture({ time: 1, camera }), pose);
                        const identity = { core: digest(frame.canonicalJSON), geometry: digest(frame.blueprintJSON),
                            actorPoses: digest(JSON.stringify(frame.actors)), camera: frame.camera, quality: frame.quality,
                            calendar: frame.calendar, placeholders: frame.placeholders };
                        reference ??= {};
                        if (reference[view]) assert.deepEqual(identity, reference[view], label + ' has unmatched content');
                        else reference[view] = identity;
                        assert.equal(frame.quality, tier);
                        const screenshot = label + '-' + view + '.png';
                        await page.screenshot({ path: out + '/' + screenshot, timeout: 45000 });
                        entry.views[view] = { ...identity, screenshot, lighting: frame.lighting, renderer: frame.renderer };
                    }
                    if (sampleFrames && (layers === 'all' || layers === 'none')) {
                        await page.evaluate(camera => window.__fjordAudit.golden.capture({ time: 1, camera }), camera);
                        entry.performance = await page.evaluate(async count => {
                            const audit = window.__fjordAudit;
                            const { renderer, scene } = audit.references;
                            const shadows = renderer.shadowMap.render;
                            const shadowTimes = [], materials = new Set();
                            scene.traverse(node => {
                                for (const surface of [node.material].flat()) if (surface) materials.add(surface);
                            });
                            renderer.shadowMap.render = function (...args) {
                                const start = performance.now();
                                try { return shadows.apply(this, args); }
                                finally { shadowTimes.push(performance.now() - start); }
                            };
                            const gl = renderer.getContext();
                            try {
                                audit.start({ gpu: true });
                                for (let frame = 0; frame < count + 1; frame++)
                                    await new Promise(resolve => requestAnimationFrame(resolve));
                                const sample = audit.stop();
                                return { frames: sample.frames, renderCPU: sample.spans['frame.callback.inclusive'],
                                    shadowCPU: shadowTimes, gpu: sample.gpu, gpuSupported: sample.gpuSupported,
                                    renderer: gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info')?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER),
                                    programs: renderer.info.programs.length, materials: materials.size, heap: sample.heap };
                            } finally {
                                renderer.shadowMap.render = shadows;
                            }
                        }, sampleFrames);
                    }
                    if (layers === 'all' && look === 'golden' && materialLook === 'off') {
                        const target = camera.target.map((value, i) => value + [5, 0, -4][i]);
                        const [x, y, z] = camera.position.map((value, i) => value - camera.target[i]);
                        const angle = .36;
                        const pose = { target, position: [target[0] + x * Math.cos(angle) - z * Math.sin(angle),
                            target[1] + y, target[2] + z * Math.cos(angle) + x * Math.sin(angle)] };
                        const orbit = await page.evaluate(camera => window.__fjordAudit.golden.capture({ time: 1, camera }), pose);
                        assert.equal(digest(orbit.canonicalJSON), reference.rts.core);
                        assert.notDeepEqual(orbit.camera, reference.rts.camera);
                        entry.orbit = { camera: orbit.camera, screenshot: label + '-orbit.png' };
                        await page.screenshot({ path: out + '/' + entry.orbit.screenshot });
                    }
                    const advanced = await page.evaluate(async () => {
                        const refs = window.__fjordAudit.references;
                        await refs.advanceTicks(7);
                        return refs.session.saveJSON();
                    });
                    entry.coreAfterSevenTicks = digest(advanced);
                    continuedCore ??= entry.coreAfterSevenTicks;
                    assert.equal(entry.coreAfterSevenTicks, continuedCore, 'Core must replay identically across the study layers');
                    console.log('CAPTURED', label, entry.views.rts.renderer.callsIncludingShadows);
                    await write();
                } finally {
                    await page.close();
                }
            }
        } finally {
            await context.close();
        }
    }
    assert.deepEqual(result.errors, []);
} finally {
    await write();
    await browser.close();
}
