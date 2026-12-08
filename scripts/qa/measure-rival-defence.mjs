import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { defenceFixture, advance, rivalOf } from '../../tests/rival-defence-fixture.mjs';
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
for (const [label, options] of [
    ['affordable cliff', {}],
    ['open plain', { barriers: false }],
    ['poor cliff', { materials: 1 }],
]) {
    const start = defenceFixture(options);
    const counters = [],
        planner = [],
        ticks = [];
    Object.freeze(start.context.world);
    const context = { ...start.context, reportDefenceWork: work => counters.push(work) };
    let state = start.state;
    for (let i = 0; i < 1100; i++) {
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
console.log(JSON.stringify({ runtime: process.version, results }, null, 2));
