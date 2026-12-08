import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { core, defenceFixture, advance, rivalOf } from '../../tests/rival-defence-fixture.mjs';
import { load } from '../../tests/load-source.mjs';

const api = load('../src/simulation/RivalDefence.ts');
const original = api.stepRivalDefence;
let elapsed = 0;
api.stepRivalDefence = (...args) => {
    const start = performance.now();
    try {
        return original(...args);
    } finally {
        elapsed = performance.now() - start;
    }
};
function distribution(values) {
    const sorted = [...values].sort((a, b) => a - b);
    const q = f => +sorted[Math.ceil(f * sorted.length) - 1].toFixed(3);
    return { median: q(0.5), p95: q(0.95), maximum: q(1) };
}
const results = [];
function measure(label, start, count) {
    const counters = [],
        planner = [],
        ticks = [];
    Object.freeze(start.context.world);
    const context = { ...start.context, reportDefenceWork: work => counters.push(work) };
    let state = start.state;
    for (let i = 0; i < count; i++) {
        const begin = performance.now();
        state = advance(state, 1, context);
        ticks.push(performance.now() - begin);
        planner.push(elapsed);
    }
    const maximum = key => Math.max(...counters.map(c => c[key]));
    assert.ok(
        maximum('expanded') <= 16384 && maximum('candidates') <= 24 && maximum('attempts') <= 2 && maximum('forecasts') <= 4
    );
    results.push({
        fixture: label,
        ticks: ticks.length,
        plannerMs: distribution(planner),
        commandMs: distribution(ticks),
        reviewsWithSearch: counters.filter(c => c.candidates > 0).length,
        maximumCandidates: maximum('candidates'),
        maximumCompleteAttempts: maximum('attempts'),
        maximumForecasts: maximum('forecasts'),
        maximumExpansions: maximum('expanded'),
        completed: rivalOf(state).fortifications?.projects.filter(p => p.status === 'complete').length ?? 0,
    });
}
for (const [label, options] of [
    ['affordable cliff', {}],
    ['open plain', { barriers: false }],
    ['poor cliff', { materials: 1 }],
])
    measure(label, defenceFixture(options), 1100);

// Construct the large comparison layouts through the player commands, independent of CPU policy limits.
const { eligibleTerritorialObserver } = load('../src/simulation/ResidentPresence.ts');
const { nextPalisadeId } = load('../src/simulation/Fortifications.ts');
const fixture = defenceFixture({ barriers: false, materials: 1200, food: 3000 });
let setup = fixture.state;
const actor = Object.keys(setup.personas).find(id => eligibleTerritorialObserver(setup, id));
setup = core.applyCommand(setup, { type: 'AssignOccupation', personaId: actor, occupation: 'boatbuilder' }, fixture.context);
const samples = [{ walls: 0, gates: 0, state: setup }];
function build(start, modules) {
    const projectId = nextPalisadeId(setup);
    setup = core.applyCommand(
        setup,
        {
            type: 'CommissionPalisade',
            worldId: fixture.context.worldId,
            projectId,
            workerId: actor,
            line: { start, heading: 0, modules },
        },
        fixture.context
    );
    for (let i = 0; i < 30 && setup.fortifications.projects.at(-1).status === 'building'; i++)
        setup = advance(setup, 25, fixture.context);
    assert.equal(setup.fortifications.projects.at(-1).status, 'complete', projectId);
    // Let the real builder leave the next row's footprint before admitting its neighbour.
    for (let i = 0; i < 20; i++) {
        const resident = setup.residentPresence.residents[actor];
        if (resident.travelled >= resident.distance) break;
        setup = advance(setup, 25, fixture.context);
    }
}
for (const z of [40, 51]) build({ x: 35, z }, ['gate']);
samples.push({ walls: 0, gates: 2, state: setup });
for (let row = 0; row < 16; row++) {
    build({ x: 47, z: 10 + 4 * row }, Array(8).fill('wall'));
    if (row === 3 || row === 15) samples.push({ walls: (row + 1) * 8, gates: 2, state: setup });
}
const clock = s => s.time.winter * 1000 + s.time.tick;
for (const sample of samples) {
    const state = advance(sample.state, clock(setup) - clock(sample.state), fixture.context);
    measure(sample.walls + ' built walls / ' + sample.gates + ' gates', { state, context: fixture.context }, 250);
}
console.log(JSON.stringify({ runtime: process.version, results }, null, 2));
