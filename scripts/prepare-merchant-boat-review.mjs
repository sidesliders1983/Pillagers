import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { loadTypeScript } from './load-typescript.mjs';

const { newFjordScenario } = loadTypeScript(new URL('../src/fjord-play/FjordScenario.ts', import.meta.url));
const { SharedSettlement } = loadTypeScript(new URL('../src/play/SharedSettlement.ts', import.meta.url));
const { currentIslandVersion } = loadTypeScript(new URL('../src/fjord-play/CampaignIsland.ts', import.meta.url));
const { findMerchantBerth } = loadTypeScript(new URL('../src/fjord-play/MerchantBerth.ts', import.meta.url));
const { merchantBoatAsset } = loadTypeScript(new URL('../src/fjord-play/MerchantBoatAssets.ts', import.meta.url));
const output = resolve(process.argv[2] ?? 'scratch/merchant-boat-review-294');
mkdirSync(output, { recursive: true });

for (const [name, tick] of [['before-arrival', 1999], ['moored-visitor', 2200], ['before-departure', 2999]]) {
    const session = newFjordScenario(1);
    const owner = new SharedSettlement(session, undefined, true, currentIslandVersion);
    owner.fjord.enableDiscovery();
    session.command({ type: 'AdvanceTicks', ticks: tick });
    session.setRunning(false);
    const berth = findMerchantBerth(owner.fjord.blueprint, owner.fjord.readProjection().layout.mooring,
        merchantBoatAsset.hull);
    if (!berth) throw new Error('The review island has no safe merchant berth.');
    const point = berth.position;
    owner.setPresentation({ hdr: false, quality: 'low', effects: 'low', camera: {
        position: [point.x + 23, point.y + 21, point.z + 27],
        target: [point.x, point.y + 2, point.z],
    } });
    writeFileSync(resolve(output, name + '.json'), owner.persist() + '\n');
    console.log(name, 'visit:', session.snapshot().trade.visit?.id ?? 'absent');
}

writeFileSync(resolve(output, 'index.html'), `<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Merchant boat review · #294</title>
<style>body{font:18px/1.5 system-ui;background:#081c24;color:#edf0e7;max-width:760px;margin:3rem auto;padding:1rem}a{color:#e1b45c}li{margin:1rem 0}</style>
<h1>Merchant boat review</h1>
<p>Download a paused test save, open FjordSide and choose <strong>Load game</strong> to import it.
These are disposable review campaigns. Export your own campaign before replacing it.</p>
<ol><li><a href="before-arrival.json" download>Before arrival</a> — start the clock and watch the boat approach.</li>
<li><a href="moored-visitor.json" download>Moored visitor</a> — select the boat, inspect offers, pause and reload.</li>
<li><a href="before-departure.json" download>Before departure</a> — start the clock and watch the boat back out.</li></ol>
<p><a href="/fjord-play" target="_blank" rel="noopener">Open FjordSide</a></p>
<p>Trade is also available from Settlement. Boat movement must stop while paused.
The player's Longship and its expeditions remain separate.</p></html>`);
