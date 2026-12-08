import test from 'node:test';
import assert from 'node:assert/strict';
import { encounterFixture, latestPhysical } from './encounter-fixture.mjs';
import { advance, core, defenceFixture, rivalOf } from './rival-defence-fixture.mjs';
import { load } from './load-source.mjs';
const { assignClanOccupation } = load('../src/simulation/Mechanics.ts');
const { issueFortification, nextPalisadeId, fortificationContext, stepFortifications } = load(
    '../src/simulation/Fortifications.ts'
);
const { eligibleTerritorialObserver } = load('../src/simulation/ResidentPresence.ts');
const { RouteBudgetDeferred } = load('../src/world-generation/LandRoutes.ts');
const abs = time => time.winter * 1000 + time.tick;
function setupEncounter(kind, warningTicks = 25) {
    const { state, context, target } = encounterFixture({
        defenders: true,
        territoryPolicy: { warningTicks },
        policy: { actionLethalityBps: 0, maximumExchanges: 1 },
    });
    const rival = rivalOf(state),
        workerId = Object.keys(rival.personas)
            .reverse()
            .find(id => eligibleTerritorialObserver(rival, id));
    assignClanOccupation(rival, workerId, 'boatbuilder', false);
    if (kind) {
        const line =
            kind === 'gate'
                ? { start: { x: 144, z: 126 }, heading: 2, modules: ['gate'] }
                : { start: { x: 144, z: 116 }, heading: 2, modules: ['wall', 'wall', 'wall', 'wall'] };
        issueFortification(
            state,
            rival,
            { type: 'CommissionPalisade', worldId: context.worldId, projectId: nextPalisadeId(rival), workerId, line },
            context
        );
    }
    const before = advance(state, 200, context);
    if (kind) assert.equal(rivalOf(before).fortifications.projects[0].status, 'complete');
    return {
        context,
        state: core.applyCommand(
            before,
            { type: 'DispatchIslandMission', groupId: 'group-1', target, mission: 'Pillage', priorities: ['Food'] },
            context
        ),
    };
}
test('a real sight closes the outward gate, lost confirmation restores circulation, and historical alarm decays once', () => {
    const setup = setupEncounter('gate', 5),
        initial = setup.state,
        c = setup.context;
    let s = initial;
    const observed = [];
    for (let t = 0; t < 220; t++) {
        s = advance(s, 1, c);
        const owner = rivalOf(s),
            incident = Object.values(s.world.territory.incidents).at(-1);
        if (incident && !observed.includes(incident.phase)) observed.push(incident.phase);
        if (!owner.fortifications.projects[0].gateOpen) {
            assert.equal(owner.rivalDefence.tier, 'alarm');
            assert.ok(owner.rivalDefence.memory.some(m => m.id === incident.id && m.hostileAt !== null));
        }
    }
    const r = rivalOf(s),
        events = r.events.filter(e => e.type === 'PalisadeGateOpened' || e.type === 'PalisadeGateClosed');
    assert.deepEqual(observed, ['Suspicious', 'Alerted', 'Hostile']);
    assert.deepEqual(
        events.map(e => e.type),
        ['PalisadeGateClosed', 'PalisadeGateOpened']
    );
    assert.ok(abs(events[1].time) - abs(events[0].time) >= 100);
    assert.equal(r.fortifications.projects[0].gateOpen, true);
    assert.equal(r.rivalDefence.memory.length, 1);
    assert.ok(r.rivalDefence.memory[0].encounterEvidence);
    const late = advance(core.reconstructState(core.serializeState(s)), 1000, c);
    const rr = rivalOf(late),
        memory = rr.rivalDefence.memory[0];
    assert.equal(rr.rivalDefence.tier, 'watchful');
    assert.equal(rr.rivalDefence.memory.length, 1);
    assert.equal(rivalOf(advance(late, 2001, c)).rivalDefence.tier, 'calm');
    assert.deepEqual(core.reconstructState(core.serializeState(late)), late);
    assert.equal(
        rr.events.some(e => /ExpeditionStarted|ExpeditionDispatched/.test(e.type)),
        false
    );
    const altered = structuredClone(late);
    rivalOf(altered).rivalDefence.memory[0].hostileEvidence = {
        clanId: rr.clan.id,
        eventId: memory.hostileEvidence.eventId,
    };
    assert.throws(() => core.reconstructState(JSON.stringify(altered)), /rival defence/);
});
test('matched dispatched parties take different physical paths around a completed wall and can still withdraw', () => {
    const outcomes = [];
    for (const kind of [null, 'wall']) {
        const { state, context } = setupEncounter(kind);
        const route = latestPhysical(state).route;
        const result = advance(state, 750, context),
            encounter = Object.values(result.world.encounters.records).at(-1);
        assert.equal(latestPhysical(result).status, 'Returned');
        const c = fortificationContext(result, context);
        for (const exchange of encounter.exchanges)
            for (const attack of exchange.actions)
                assert.ok(!c.blocksPassage?.(attack.actorPosition, attack.targetPosition, 0.1));
        outcomes.push({
            route,
            at: encounter.startedAt,
            crew: encounter.attackerIds,
            policy: latestPhysical(result).task.encounterRules.policy,
        });
    }
    assert.deepEqual(outcomes[0].crew, outcomes[1].crew);
    assert.deepEqual(outcomes[0].policy, outcomes[1].policy);
    assert.notDeepEqual(outcomes[0].route, outcomes[1].route);
    assert.ok(outcomes[1].at > outcomes[0].at);
});
test('unseen stock and player discovery cannot steer the rival, and an unfunded project cannot change occupation history', () => {
    const { state, context } = defenceFixture({ carpenter: false }),
        other = structuredClone(state);
    other.stocks.food += 500;
    other.stocks.materials += 100;
    const mask = other.discovery.clans[other.clan.id];
    mask.visible = '00'.repeat(mask.visible.length / 2);
    const a = advance(state, 280, context),
        b = advance(other, 280, context);
    assert.deepEqual(rivalOf(a), rivalOf(b));
    assert.equal(rivalOf(a).rivalDefence.tier, 'calm');
    const signal = setupEncounter(null);
    const unseen = advance(signal.state, 1, signal.context);
    assert.equal(rivalOf(unseen).rivalDefence.tier, 'calm');
    assert.equal(rivalOf(unseen).rivalDefence.memory.length, 0);
});
test('a later assignment owns its own history; a paid idle job cancels once and a replacement needs no second deposit', () => {
    const { state, context } = defenceFixture({ carpenter: false });
    let started = state;
    for (let i = 0; i < 500; i++) {
        started = advance(started, 1, context);
        if (rivalOf(started).fortifications?.projects[0]?.progress > 0) break;
    }
    const worker = rivalOf(started).rivalDefence.lease.worker;
    const stalled = structuredClone(started),
        owner = rivalOf(stalled),
        job = owner.fortifications.projects[0];
    assert.ok(job.progress > 0 && job.status === 'building');
    assignClanOccupation(owner, worker, 'farmer', true);
    for (const id of Object.keys(owner.personas))
        if (eligibleTerritorialObserver(owner, id)) assignClanOccupation(owner, id, owner.personas[id].occupation, true);
    const noRestoration = advance(stalled, 1, context),
        rr = rivalOf(noRestoration);
    assert.equal(rr.rivalDefence.lease, null);
    assert.ok(rr.rivalDefence.workerBackoff[worker] >= abs(rr.time) + 100);
    const replacement = structuredClone(noRestoration),
        available = rivalOf(replacement);
    const id = Object.keys(available.personas).find(id => id !== worker && eligibleTerritorialObserver(available, id));
    assignClanOccupation(available, id, 'boatbuilder', false);
    const reassigned = rivalOf(advance(replacement, 85, context));
    assert.equal(reassigned.fortifications.projects[0].workerId, id);
    assert.equal(reassigned.events.filter(e => e.type === 'PalisadeCommissioned').length, 1);
    const restored = core.reconstructState(core.serializeState(noRestoration));
    const later = rivalOf(advance(restored, 1200, context)),
        finished = later.fortifications.projects[0];
    assert.equal(finished.status, 'cancelled');
    assert.equal(finished.consumed, Math.ceil((job.cost * job.progress) / job.work));
    assert.equal(finished.consumed + finished.refunded, finished.cost);
    assert.equal(later.events.filter(e => e.type === 'PalisadeCancelled').length, 1);
    assert.equal(later.personas[worker].occupation, 'farmer');
    assert.equal(later.mechanics.people[worker].occupationLocked, true);
});
test('a paid completion keeps full progress when the shared proof budget runs out, and commits only once', () => {
    const { state, context } = defenceFixture();
    let s = state;
    for (let i = 0; i < 450; i++) {
        s = advance(s, 1, context);
        const p = rivalOf(s).fortifications?.projects[0];
        if (p?.progress > 0 && p.status === 'building') break;
    }
    const r = rivalOf(s),
        p = r.fortifications.projects[0];
    p.progress = p.work;
    while (abs(r.time) % r.fortifications.policy.retryTicks) {
        r.time.tick++;
    }
    const b = { expanded: 0, limit: 1 };
    assert.throws(
        () => stepFortifications(s, r, fortificationContext(s, { ...context, navigationBudget: b })),
        RouteBudgetDeferred
    );
    assert.equal(b.expanded, b.limit);
    assert.equal(p.progress, p.work);
    assert.equal(p.status, 'building');
    stepFortifications(s, r, fortificationContext(s, { ...context, navigationBudget: { expanded: 0, limit: 16384 } }));
    assert.equal(p.status, 'complete');
    assert.equal(r.events.filter(e => e.type === 'PalisadeCompleted').length, 1);
});

test('a live return route can reopen a recently closed gate and the resident crosses the opening on foot', () => {
    const { state, context } = setupEncounter('gate', 5);
    let game = state;
    for (let i = 0; i < 100 && rivalOf(game).fortifications.projects[0].gateOpen; i++) game = advance(game, 1, context);
    assert.ok(!rivalOf(game).fortifications.projects[0].gateOpen);
    const closedAt = abs(game.time);
    game = advance(game, 4, context);
    const owner = rivalOf(game),
        gate = owner.fortifications.projects[0];
    const [id, actor] = Object.entries(owner.residentPresence.residents).find(
        ([id, a]) => !a.incidentId && !a.placement && eligibleTerritorialObserver(owner, id)
    );
    // A changed site leaves this worker a single crossing at x=144. Other settlement exits remain open.
    const narrow = {
        ...context,
        blocksPassage(a, b, radius) {
            if (a.x === b.x || (a.x - 144) * (b.x - 144) > 0) return false;
            const z = a.z + ((b.z - a.z) * (144 - a.x)) / (b.x - a.x);
            return Math.abs(z - 128) > 1.7 - radius;
        },
    };
    const origin = { x: 136, z: 128 };
    Object.assign(actor, {
        position: origin,
        previousPosition: origin,
        route: [origin],
        distance: 0,
        travelled: 0,
        previousTravelled: 0,
        mode: 'return',
    });
    const { setPresenceRoute } = load('../src/simulation/ResidentPresence.ts');
    assert.ok(setPresenceRoute(actor, actor.home, fortificationContext(game, narrow, { projectId: gate.id, open: true })));
    const next = advance(game, 1, narrow),
        rr = rivalOf(next);
    assert.equal(rr.rivalDefence.reason, 'access-required');
    assert.equal(rr.fortifications.projects[0].gateOpen, true);
    assert.ok(abs(next.time) - closedAt < rr.rivalDefence.policy.reopenTicks);
    let previous = origin;
    game = next;
    for (let i = 0; i < 18; i++) {
        const point = rivalOf(game).residentPresence.residents[id].position;
        assert.ok(Math.hypot(point.x - previous.x, point.z - previous.z) <= 0.61);
        previous = point;
        game = advance(game, 1, narrow);
    }
    assert.ok(previous.x > 144);
});
