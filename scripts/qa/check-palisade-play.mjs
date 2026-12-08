import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';

const [url, directory, mode = 'desktop'] = process.argv.slice(2);
if (!url || !directory || !['desktop', 'touch'].includes(mode))
    throw new Error('Usage: node scripts/qa/check-palisade-play.mjs URL OUTPUT_DIR [desktop|touch]');
const { chromium } = createRequire(import.meta.url)(process.env.PILLAGERS_PLAYWRIGHT_MODULE || 'playwright-core');
const touch = mode === 'touch';
await mkdir(directory, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.PILLAGERS_CHROMIUM || '/usr/bin/chromium',
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: touch ? { width: 393, height: 852 } : { width: 1152, height: 760 },
    reducedMotion: 'reduce', hasTouch: touch });
const errors = [];
page.on('pageerror', e => errors.push(e.message));
const tap = button => touch ? button.tap() : button.click();
page.setDefaultTimeout(90000);
await page.addInitScript(() => {
    const random = crypto.getRandomValues.bind(crypto);
    crypto.getRandomValues = function(array) {
        if (array instanceof Uint32Array && array.length === 1) { array[0] = 42; return array; }
        return random(array);
    };
});
const panel = page.getByRole('region', { name: 'Fortifications' });
const control = name => panel.getByRole('button', { name, exact: true });
const ready = () => page.locator('#fjord-canvas[data-ready=true]').waitFor({ timeout: 240000 });
async function screenshot(phase) {
    if (phase !== 'failure') {
        await page.waitForFunction(() => performance.getEntriesByType('resource').some(r => r.name.includes('/fortifications/kit.glb')));
        // Wait for the ordinary camera glide and shared kit decode before capturing the proposed site.
        await page.evaluate(() => new Promise((resolve, reject) => {
            const timeout = setTimeout(() => reject(new Error('The review camera did not settle.')), 30000);
            let previous, stableFrames = 0;
            function sample() {
                const pose = JSON.parse(document.querySelector('#fjord-canvas').dataset.camera).world;
                stableFrames = previous && Math.hypot(...[12, 13, 14].map(i => pose[i] - previous[i])) < .01 ? stableFrames + 1 : 0;
                previous = pose;
                if (stableFrames >= 6) { clearTimeout(timeout); resolve(); }
                else requestAnimationFrame(sample);
            }
            requestAnimationFrame(sample);
        }));
    }
    await page.screenshot({ path: join(directory, mode + '-' + phase + '.png') });
}
async function verifyClock() {
    const run = page.locator('#fjord-run');
    const before = await page.locator('#fjord-canvas').getAttribute('data-time');
    if (await run.getAttribute('aria-label') === 'Start simulation') await tap(run);
    await page.waitForFunction(snapshot => {
        const current = JSON.parse(document.querySelector('#fjord-canvas').dataset.time);
        const start = JSON.parse(snapshot);
        return (current.winter - start.winter) * current.ticksPerWinter + current.tick - start.tick >= 2;
    }, before, { timeout: 30000 });
    assert.doesNotMatch(await page.locator('#fjord-notice').innerText(), /^(Error:|Presentation update failed)/i);
}
async function openPanel() {
    if (touch) await tap(page.locator('#fjord-mobile-menu'));
    await tap(page.locator('button[data-surface=settlement]'));
    await tap(page.getByRole('button', { name: 'Homes', exact: true }));
    await tap(page.locator('#fjord-directory .fjord-link[data-kind=household]').first());
    await tap(page.getByRole('button', { name: 'Fortifications', exact: true }));
}
try {
    await page.goto(url);
    await tap(page.getByRole('button', { name: /^New game/ }));
    await tap(page.getByRole('button', { name: /^New arrival/ }));
    await ready();
    await tap(page.getByRole('button', { name: 'Explore on my own' }));
    await openPanel();
    await tap(control('Appoint Carpenter'));
    await tap(control('Find clear ground'));
    await panel.getByText('Clear footprint · ready to build').waitFor();
    await screenshot('preview');
    await tap(control('Confirm construction'));
    await panel.getByText('5 Materials reserved', { exact: false }).waitFor();
    const id = await panel.locator('strong').innerText();
    const run = page.locator('#fjord-run');
    if (await run.getAttribute('aria-label') === 'Start simulation') await tap(run);
    await control('Close gate').waitFor({ timeout: 240000 });
    assert.match(await panel.innerText(), /5 Materials used · 0 refunded/);
    await tap(control('Close gate'));
    await panel.getByText('Gate closed', { exact: true }).waitFor();
    await verifyClock();
    await screenshot('closed');
    await tap(control('Close'));
    if (await run.getAttribute('aria-label') === 'Pause simulation') await tap(run);
    await page.reload();
    await tap(page.getByRole('button', { name: /^Continue (game|campaign)/i }));
    await ready();
    await openPanel();
    await tap(panel.locator('[data-project]').filter({ hasText: id }));
    await panel.getByText('Gate closed', { exact: true }).waitFor();
    await verifyClock();
    await tap(control('Open gate'));
    await panel.getByText('Gate open', { exact: true }).waitFor();
    await screenshot('restored');
    assert.deepEqual(errors, []);
    console.log(JSON.stringify({ mode, seed: 42, id, result: await panel.innerText() }));
} catch (error) {
    await screenshot('failure');
    console.error((await page.locator('body').innerText()).slice(-3000));
    throw error;
} finally {
    await browser.close();
}
