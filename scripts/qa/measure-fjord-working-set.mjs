import assert from 'node:assert/strict';
import { createReadStream, readFileSync } from 'node:fs';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { cpus } from 'node:os';
import { dirname, extname, join, resolve, sep } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const [build, report] = process.argv.slice(2);
if (!build || !report) throw new Error('Usage: node scripts/qa/measure-fjord-working-set.mjs BUILD_DIR REPORT.json');
const root = resolve(build);
const output = resolve(report);
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PILLAGERS_PLAYWRIGHT_MODULE || 'playwright-core');
const seed = 42;
const durationMs = 30_000;
const viewport = { width: 800, height: 540 };
const reducedMotion = process.env.PILLAGERS_REDUCED_MOTION === 'reduce' ? 'reduce' : 'no-preference';
const sound = process.env.PILLAGERS_SOUND || 'default';
assert.ok(['default', 'on', 'mute'].includes(sound), 'PILLAGERS_SOUND must be default, on or mute');
const types = {
    '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css',
    '.json': 'application/json', '.wasm': 'application/wasm', '.png': 'image/png',
    '.webp': 'image/webp', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml',
};

const server = createServer(async (req, res) => {
    try {
        const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
        const file = ['/', '/fjord-play', '/fjord-play/'].includes(pathname)
            ? join(root, 'index.html') : resolve(root, '.' + pathname);
        assert.ok(file.startsWith(root + sep));
        const metadata = await stat(file);
        assert.ok(metadata.isFile());
        res.setHeader('content-type', types[extname(file)] || 'application/octet-stream');
        const stream = createReadStream(file);
        stream.on('error', () => res.destroy());
        res.on('close', () => stream.destroy());
        stream.pipe(res);
    } catch {
        res.writeHead(404).end();
    }
});

await new Promise((ok, fail) => server.once('error', fail).listen(0, '127.0.0.1', ok));
let browser, timer;
try {
    const executablePath = process.env.PILLAGERS_CHROMIUM || '/usr/bin/chromium';
    browser = await chromium.launch({ executablePath, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
    const cdp = await browser.newBrowserCDPSession();
    const page = await browser.newPage({ viewport, reducedMotion });
    page.setDefaultTimeout(180_000);
    // Fix the campaign seed while retaining the browser's normal random byte generation for other uses.
    await page.addInitScript(({ campaignSeed, sound }) => {
        if (sound !== 'default') localStorage.setItem('fjordside.audio.v1', JSON.stringify({ muted: sound === 'mute' }));
        const original = crypto.getRandomValues.bind(crypto);
        crypto.getRandomValues = function(array) {
            if (array instanceof Uint32Array && array.length === 1) {
                array[0] = campaignSeed;
                return array;
            }
            return original(array);
        };
    }, { campaignSeed: seed, sound });
    const errors = [];
    page.on('pageerror', err => errors.push(err.message));
    page.on('response', r => { if (r.status() >= 400) errors.push(r.status() + ' ' + new URL(r.url()).pathname); });

    const samples = [];
    let phase = 'startup';
    let inFlight;
    async function record() {
        const { processInfo } = await cdp.send('SystemInfo.getProcessInfo');
        const processes = [];
        for (const { id, type, cpuTime } of processInfo) {
            let status, rollup;
            try {
                status = readFileSync('/proc/' + id + '/status', 'utf8');
                rollup = readFileSync('/proc/' + id + '/smaps_rollup', 'utf8');
            } catch (error) {
                if (error.code === 'ENOENT') continue;
                throw error;
            }
            const rssKiB = Number(status.match(/^VmRSS:\s+(\d+)/m)?.[1]);
            const anonKiB = Number(status.match(/^RssAnon:\s+(\d+)/m)?.[1]);
            const pssKiB = Number(rollup.match(/^Pss:\s+(\d+)/m)?.[1]);
            if ([anonKiB, rssKiB, pssKiB].every(Number.isFinite)) processes.push({ id, type, anonKiB, rssKiB, pssKiB, cpuTime });
        }
        assert.ok(processes.some(process => process.type === 'renderer'), 'Missing resident renderer sample');
        samples.push({ time: Date.now(), phase, processes,
            pssKiB: processes.reduce((total, p) => total + p.pssKiB, 0),
            anonKiB: processes.reduce((total, p) => total + p.anonKiB, 0),
            rssKiB: processes.reduce((total, p) => total + p.rssKiB, 0),
            cpuSeconds: processes.reduce((total, p) => total + p.cpuTime, 0) });
    }
    function sample() {
        if (!inFlight) inFlight = record().finally(() => { inFlight = undefined; });
        return inFlight;
    }
    await sample();
    let samplingError;
    timer = setInterval(() => { sample().catch(error => { samplingError = error; }); }, 500);

    console.log('Loading campaign seed', seed);
    await page.goto('http://127.0.0.1:' + server.address().port + '/fjord-play');
    await page.getByRole('button', { name: /^New game/ }).click();
    await page.getByRole('button', { name: /^New arrival/ }).click();
    console.log('Preparing the new arrival');
    await page.waitForFunction(() => document.querySelector('#fjord-canvas')?.dataset.ready === 'true' ||
        Array.from(document.querySelectorAll('h2')).some(h => h.textContent === 'Campaign not opened'), null, { timeout: 280_000 });
    assert.equal(await page.locator('#fjord-canvas[data-ready=true]').count(), 1, await page.locator('body').innerText());
    console.log('Opening the settlement');
    await page.getByRole('button', { name: 'Explore on my own' }).click();
    console.log('Starting the clock');
    await page.locator('#fjord-run').click();
    await page.waitForFunction(() => document.querySelector('#fjord-run')?.getAttribute('aria-label') === 'Pause simulation');
    await sample();
    const clockBefore = await page.evaluate(() => JSON.parse(document.querySelector('#fjord-canvas').dataset.time));
    await page.evaluate(() => {
        window.qaFrames = 0;
        function countFrame() {
            window.qaFrames++;
            requestAnimationFrame(countFrame);
        }
        requestAnimationFrame(countFrame);
    });
    console.log('Sampling the running settlement');
    phase = 'running';
    await sample();
    await delay(durationMs);
    await sample();
    clearInterval(timer);
    if (samplingError) throw samplingError;

    const scene = await page.evaluate(() => ({
        audio: JSON.parse(document.querySelector('#fjord-canvas').dataset.audio),
        seed: Number(document.querySelector('#fjord-seed')?.value),
        frames: window.qaFrames,
        clock: JSON.parse(document.querySelector('#fjord-canvas').dataset.time),
        running: document.querySelector('#fjord-run')?.getAttribute('aria-label') === 'Pause simulation',
        residents: Number(document.querySelector('#fjord-residents')?.textContent),
        livestock: Number(document.querySelector('#fjord-cattle')?.textContent),
    }));
    assert.equal(scene.seed, seed);
    assert.ok(scene.running && scene.residents > 0);
    if (sound === 'mute') {
        assert.equal(scene.audio.enabled, false);
        assert.equal(scene.audio.downloadBytes, 0);
    } else if (sound === 'on' || scene.audio.enabled) {
        assert.equal(scene.audio.state, 'running');
        assert.ok(scene.audio.downloadBytes > 0 && Object.keys(scene.audio.startedCues).length > 0);
    }
    assert.ok(scene.clock.winter > clockBefore.winter || scene.clock.tick > clockBefore.tick, 'Campaign clock must advance');
    const running = samples.filter(s => s.phase === 'running');
    const first = running[0], last = running.at(-1);
    const summarize = rows => ({
        peakPssMiB: Math.max(...rows.map(s => s.pssKiB)) / 1024,
        peakAnonMiB: Math.max(...rows.map(s => s.anonKiB)) / 1024,
        peakSumRssMiB: Math.max(...rows.map(s => s.rssKiB)) / 1024,
    });
    const startCpu = new Map(first.processes.map(p => [p.id, p.cpuTime]));
    const cpuPercentByProcessType = {};
    for (const p of last.processes) {
        const usedSeconds = p.cpuTime - (startCpu.get(p.id) || 0);
        cpuPercentByProcessType[p.type] = (cpuPercentByProcessType[p.type] || 0) +
            100_000 * usedSeconds / (last.time - first.time);
    }
    const summary = { startup: summarize(samples.filter(s => s.phase === 'startup')),
        running: summarize(running), overall: summarize(samples),
        runningCpuPercent: 100_000 * (last.cpuSeconds - first.cpuSeconds) / (last.time - first.time),
        runningSampleSpanMs: last.time - first.time,
        framesPerSecond: 1000 * scene.frames / (last.time - first.time),
        cpuMsPerFrame: 1000 * (last.cpuSeconds - first.cpuSeconds) / scene.frames,
        cpuPercentByProcessType, clockBefore, scene, errors };
    const buildInfo = JSON.parse(await readFile(join(root, 'build-info.json'), 'utf8'));
    const environment = { browser: browser.version(), executablePath, graphics: 'SwiftShader', cpu: cpus()[0]?.model,
        viewport, reducedMotion, sound, seed, sampleMs: 500, durationMs };
    await mkdir(dirname(output), { recursive: true });
    await writeFile(output, JSON.stringify({ environment, buildInfo, summary, samples }) + '\n');
    console.log(JSON.stringify(summary, null, 2));
    await page.screenshot({ path: output.replace(/\.json$/, '') + '.png', timeout: 60_000 });
    assert.deepEqual(errors, []);
} finally {
    clearInterval(timer);
    try { await browser?.close(); } finally { server.close(); }
}
