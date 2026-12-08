import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load-source.mjs';
import { core, advance, defenceFixture, rivalOf } from './rival-defence-fixture.mjs';

const { assignClanOccupation, inspectWork } = load('../src/simulation/Mechanics.ts');
const { defenceReserves, defenceWorkers, canLendWorker } = load('../src/simulation/RivalDefenceEconomy.ts');
const { fortificationSite } = load('../src/simulation/FortificationSite.ts');
const { searchDefenceLine, approachImprovement } = load('../src/simulation/RivalDefenceTerrain.ts');
const { fortificationContext, issueFortification, nextPalisadeId, palisadeSegmentId } = load(
    '../src/simulation/Fortifications.ts'
);
const { RouteBudgetDeferred } = load('../src/world-generation/LandRoutes.ts');
const { observedPalisades } = load('../src/fjord-play/ObservedPalisades.ts');
const { inspectClanDiscovery } = load('../src/simulation/ClanDiscovery.ts');
const { eligibleTerritorialObserver } = load('../src/simulation/ResidentPresence.ts');
const clock = s => s.time.winter * 1000 + s.time.tick;

test('a real paid job starts inside a batch, travels, works at its saved rate and survives every partition', () => {
    const { state, context, workerId } = defenceFixture();
    assert.equal(rivalOf(core.reconstructState(core.serializeState(state))).rivalDefence, undefined);
    let s = state;
    while (!rivalOf(s).fortifications && clock(s) - clock(state) < 1600) s = advance(s, 1, context);
    const r = rivalOf(s),
        job = r.fortifications.projects[0],
        savedController = r.rivalDefence;
    assert.equal(job.line.modules.length, 1);
    assert.equal(job.workerId, workerId);
    assert.equal(job.progress, 0);
    assert.equal(r.stocks.materials, rivalOf(state).stocks.materials - job.cost);
    assert.equal(savedController.gross, job.cost);
    const travelling = advance(s, 1, context);
    assert.equal(rivalOf(travelling).fortifications.projects[0].progress, 0);
    let each = travelling,
        worked = false;
    for (let i = 0; i < 130; i++) {
        const previous = rivalOf(each).fortifications.projects[0],
            next = advance(each, 1, context);
        const after = rivalOf(next).fortifications.projects[0];
        if (after.progress > previous.progress && after.progress < after.work) {
            assert.equal(after.progress - previous.progress, inspectWork(rivalOf(next), workerId, true).productivityBps);
            worked = true;
        }
        each = next;
    }
    assert.ok(worked);
    assert.equal(rivalOf(each).fortifications.projects[0].status, 'complete');
    const ticks = clock(each) - clock(state);
    assert.deepEqual(advance(state, ticks, context), each);
    assert.deepEqual(advance(core.reconstructState(core.serializeState(travelling)), 130, context), each);
    assert.equal(rivalOf(each).events.filter(e => e.type === 'PalisadeCompleted').length, 1);
    assert.equal(rivalOf(each).events.filter(e => e.type === 'RivalDefenceAdopted').length, 1);
    assert.deepEqual(core.reconstructState(core.serializeState(each)), each);
    const later = advance(each, 2000, context),
        clan = rivalOf(later);
    assert.ok(clan.fortifications.projects.length >= 2);
    assert.ok(clan.fortifications.projects.length <= 4);
    assert.ok(!clan.events.some(e => /ExpeditionDispatched|ExpeditionStarted/.test(e.type)));
    assert.ok(clan.fortifications.projects.every(p => p.line.modules.length === 1));
});
test('own food, maintenance, housing and gross window spending protect the economy; no failed assignment', () => {
    for (const [reason, change] of [
        [
            'food-reserve',
            r => {
                r.stocks.food = 1;
            },
        ],
        [
            'materials-reserve',
            r => {
                r.stocks.materials = 1;
            },
        ],
        [
            'upkeep-priority',
            r => {
                const id = Object.keys(r.buildings).find(id => r.mechanics.buildings[id]);
                r.mechanics.buildings[id].debtWinters = 1;
            },
        ],
        [
            'materials-reserve',
            r => {
                Object.values(r.households)[0].residenceId = null;
                r.stocks.materials = defenceReserves(r).floor + 1;
            },
        ],
    ]) {
        const { state, context } = defenceFixture({ carpenter: false }),
            original = rivalOf(state);
        if (reason === 'upkeep-priority' && !Object.keys(original.buildings).length) {
            const id = Object.keys(original.households)[0];
            load('../src/simulation/Mechanics.ts').applyMechanicsCommand(original, {
                type: 'HouseHousehold',
                householdId: id,
            });
        }
        change(original);
        const stock = original.stocks.materials,
            jobs = Object.values(original.personas).map(p => p.occupationHistory);
        const next = rivalOf(advance(state, 26, context));
        assert.equal(next.rivalDefence.reason, reason);
        assert.equal(next.fortifications, undefined);
        assert.equal(next.stocks.materials, stock);
        assert.deepEqual(
            Object.values(next.personas).map(p => p.occupationHistory),
            jobs
        );
        assert.equal(next.rivalDefence.gross, 0);
    }
    const { state, context } = defenceFixture({ carpenter: false }),
        owner = rivalOf(state);
    const before = owner.events.filter(e => e.type === 'OccupationAssigned').length;
    const after = rivalOf(advance(state, 260, context)),
        lease = after.rivalDefence.lease;
    assert.ok(lease);
    assert.equal(after.events.filter(e => e.type === 'OccupationAssigned').length, before + 1);
    assert.equal(after.mechanics.people[lease.worker].occupationLocked, false);
    assert.ok(after.mechanics.people[lease.worker].switchedUntilTick > 0);
    assert.equal(after.events.find(e => e.id === lease.eventId).details.autonomous, true);
});
test('no recruitment on negligible open ground or an exhausted route proof; local access has no invented rival harbor', () => {
    const { state, context } = defenceFixture({ barriers: false, carpenter: false }),
        owner = rivalOf(state);
    assert.equal(fortificationSite(state, owner, context).shoreApproach, undefined);
    assert.deepEqual(fortificationSite(state, state, context).shoreApproach, context.world.settlement.harbor);
    const site = owner.residentPresence.site.center,
        origin = { x: site.x + 44, z: site.z },
        line = { start: { x: site.x + 12, z: site.z + 2 }, heading: 6, modules: ['wall'] };
    assert.ok(approachImprovement(context, origin, site, line) < 2 * context.world.navigation.spacing);
    const next = rivalOf(advance(state, 700, context));
    assert.equal(next.fortifications, undefined);
    assert.deepEqual(
        Object.values(next.personas).map(p => p.occupationHistory),
        Object.values(owner.personas).map(p => p.occupationHistory)
    );
    let calls = 0;
    const cursor = { cursor: 0 },
        navigationBudget = { limit: 1, expanded: 0 };
    assert.throws(
        () =>
            searchDefenceLine(state, owner, { ...context, navigationBudget }, cursor, 3, -1, [], 24, 2, () => {
                calls++;
                return true;
            }),
        RouteBudgetDeferred
    );
    assert.equal(navigationBudget.expanded, 1);
    assert.ok(cursor.cursor > 0);
    assert.equal(calls, 0);
});
test('a sole food or Materials producer is excluded; a Winter debit is tested before a productive loan', () => {
    const { state } = defenceFixture({ carpenter: false }),
        owner = rivalOf(state);
    const ids = Object.keys(owner.personas).filter(id => eligibleTerritorialObserver(owner, id));
    for (const id of ids) assignClanOccupation(owner, id, null, false);
    assignClanOccupation(owner, ids[0], 'farmer', false);
    assignClanOccupation(owner, ids[1], 'woodworker', false);
    const choices = defenceWorkers(owner, {}, clock(owner), 2).map(c => c.id);
    assert.ok(!choices.includes(ids[0]) && !choices.includes(ids[1]));
    assert.ok(choices.length);
    owner.time.tick = 999;
    const need = defenceReserves(owner).need;
    owner.stocks.food = Math.ceil(1.25 * need);
    assert.equal(canLendWorker(owner, ids[0], 2), false);
    owner.stocks.food = need * 4;
    assert.equal(canLendWorker(owner, ids[0], 2), true);
});
test('save validation rejects forged identity, budget, ownership, scheduling or evidence', () => {
    const { state, context } = defenceFixture(),
        baseline = advance(state, 26, context);
    for (const corrupt of [
        s => {
            s.clanId = 'founding-clan';
        },
        s => {
            s.worldId = 'foreign';
        },
        s => {
            s.gross++;
        },
        s => {
            s.activeId = 'foreign/palisade-1';
        },
        s => {
            s.cursor = -1;
        },
        s => {
            s.policy.routeLimit++;
        },
        s => {
            s.memory = [
                {
                    id: 'false',
                    seenAt: clock(baseline),
                    point: { x: 0, z: 0 },
                    sector: 0,
                    evidence: { clanId: 'foreign', eventId: 'event-1' },
                },
            ];
        },
    ]) {
        const edited = structuredClone(baseline);
        corrupt(rivalOf(edited).rivalDefence);
        assert.throws(() => core.reconstructState(JSON.stringify(edited)), /rival defence/);
    }
});
test('both clans share eye-height wall, gate aperture and lintel geometry; reopening discards the old closed context', () => {
    const { state, context } = defenceFixture({ barriers: false });
    const owner = rivalOf(state),
        worker = Object.keys(owner.personas).find(id => owner.personas[id].occupation === 'boatbuilder');
    const line = { start: { x: 92, z: 108 }, heading: 0, modules: ['gate'] },
        id = nextPalisadeId(owner);
    issueFortification(
        state,
        owner,
        { type: 'CommissionPalisade', worldId: context.worldId, projectId: id, workerId: worker, line },
        context
    );
    const a = { x: 94, z: 104, y: 1.7 },
        b = { x: 94, z: 112, y: 1.7 };
    assert.ok(!fortificationContext(state, context).blocksSight?.(a, b));
    const done = advance(state, 160, context),
        rival = rivalOf(done);
    assert.equal(rival.fortifications.projects[0].status, 'complete');
    const open = fortificationContext(done, context);
    assert.equal(open.blocksSight(a, b), false);
    assert.equal(open.blocksSight({ ...a, y: 2.3 }, { ...b, y: 2.3 }), true);
    const gate = openValue => ({
        type: 'SetPalisadeGate',
        projectId: id,
        segmentId: palisadeSegmentId(id, 0),
        open: openValue,
    });
    issueFortification(done, rival, gate(false), open);
    const closed = fortificationContext(done, context);
    assert.equal(closed.blocksSight(a, b), true);
    assert.equal(closed.blocksSight({ ...a, y: 4 }, { ...b, y: 4 }), false);
    issueFortification(done, rival, gate(true), closed);
    const reopened = fortificationContext(done, closed);
    assert.equal(reopened.blocksPassage(a, b, 0.4), false);
});
test('observed segments are indivisible and read-only; mere mapping and a partially visible gate sweep are hidden', () => {
    const { state, context } = defenceFixture({ barriers: false }),
        worldId = context.worldId,
        owner = rivalOf(state).clan.id;
    const registry = {
        clanId: owner,
        worldId,
        accessRevision: 1,
        projects: [
            {
                id: 'private-household-project',
                status: 'complete',
                gateOpen: false,
                workerId: 'private-person',
                cost: 3,
                line: { start: { x: 94, z: 96 }, heading: 0, modules: ['gate'] },
            },
            {
                id: 'private-stakes',
                status: 'building',
                gateOpen: true,
                line: { start: { x: 132, z: 108 }, heading: 2, modules: ['half'] },
            },
        ],
    };
    const view = inspectClanDiscovery(state.discovery, state.clan.id),
        bytes = Buffer.alloc(view.visible.length / 2, 255);
    rivalOf(state).fortifications = registry;
    const world = { ...context.world, settlement: { ...context.world.settlement, center: { x: 106, z: 82 } } };
    const project = visible => observedPalisades(state, world, { ...view, visible, explored: bytes.toString('hex') });
    const all = project(bytes.toString('hex'));
    assert.equal(all.length, 2);
    assert.deepEqual(
        Object.keys(all[0]).sort(),
        ['complete', 'gateOpen', 'heading', 'id', 'module', 'ownerId', 'start'].sort()
    );
    assert.match(all[0].id, /^observed-/);
    assert.equal(all[1].gateOpen, undefined);
    assert.equal(JSON.stringify(all).includes('private'), false);
    assert.deepEqual(project('00'.repeat(bytes.length)), []);
    const i = Math.floor(95 / view.cellSize) * view.grid.columns + Math.floor(95 / view.cellSize);
    bytes[i >> 3] &= ~(1 << (i & 7));
    assert.deepEqual(
        project(bytes.toString('hex')).map(p => p.module),
        ['half']
    );
});

test('the commission tick pays ordinary custom Carpenter income once; travel and on-site work replace it on subsequent ticks', () => {
    const { state, context, workerId } = defenceFixture();
    const settings = rivalOf(state).mechanics.config;
    settings.occupations.boatbuilder.resource = 'food';
    settings.occupations.boatbuilder.unitsPerWinter = 4;
    let before = state,
        commissioned;
    for (let t = 0; t < 500; t++) {
        const next = advance(before, 1, context);
        if (rivalOf(next).fortifications) {
            commissioned = next;
            break;
        }
        before = next;
    }
    assert.ok(commissioned);
    const clan = rivalOf(before),
        person = clan.personas[workerId];
    person.workProgress = settings.workPerUnit - 1;
    clan.mechanics.people[workerId].progress.boatbuilder = person.workProgress;
    const paid = advance(before, 1, context),
        owner = rivalOf(paid),
        job = owner.fortifications.projects[0];
    const output = owner.events
        .slice(clan.events.length)
        .filter(e => e.type === 'ResourceProduced' && e.personaId === workerId);
    assert.equal(output.length, 1);
    assert.equal(job.progress, 0);
    const end = advance(core.reconstructState(core.serializeState(paid)), 5, context);
    assert.equal(rivalOf(end).personas[workerId].workProgress, owner.personas[workerId].workProgress);
    assert.equal(
        rivalOf(end)
            .events.slice(owner.events.length)
            .some(e => e.type === 'ResourceProduced' && e.personaId === workerId),
        false
    );
});

test('project admission around Winter is identical across partitioning, reload and a cold terrain cache', () => {
    const { state, context } = defenceFixture({ materials: 1 });
    const waiting = advance(state, 945, context);
    rivalOf(waiting).stocks.materials = 30;
    const warm = { ...context, world: Object.freeze(context.world) };
    const ticks = 360,
        batch = advance(waiting, ticks, warm);
    const cold = { ...context, world: structuredClone(context.world) };
    const restored = core.reconstructState(core.serializeState(advance(waiting, 54, warm)));
    let singles = restored;
    for (let i = 54; i < ticks; i++) singles = advance(singles, 1, cold);
    assert.ok(batch.time.winter > waiting.time.winter);
    assert.equal(rivalOf(batch).fortifications.projects[0].status, 'complete');
    assert.deepEqual(batch, singles);
});

test('an occupied layout discovered during final admission cannot spend the deposit or publish the speculative appointment', () => {
    const { state, context } = defenceFixture({ carpenter: false });
    let before = state,
        expected;
    for (let t = 0; t < 500; t++) {
        const next = advance(before, 1, context);
        if (rivalOf(next).fortifications) {
            expected = rivalOf(next).fortifications.projects[0];
            break;
        }
        before = next;
    }
    assert.ok(expected);
    const original = rivalOf(before);
    const paths = Array.from({ length: 96 }, (_, i) => [
        { x: 48, z: 48 + i },
        { x: 144, z: 48 + i },
    ]);
    let rechecked = 0;
    const newlyReserved = {
        ...context,
        palisadePaths(owner) {
            if (owner.clan.id === original.clan.id && owner.personas[expected.workerId].occupation === 'boatbuilder') {
                rechecked++;
                return paths;
            }
            return [];
        },
    };
    const after = rivalOf(advance(before, 1, newlyReserved));
    assert.ok(rechecked);
    assert.equal(after.fortifications, undefined);
    assert.equal(after.rivalDefence.gross, 0);
    assert.equal(after.rivalDefence.lease, null);
    assert.deepEqual(
        after.personas[expected.workerId].occupationHistory,
        original.personas[expected.workerId].occupationHistory
    );
    assert.equal(
        after.events
            .slice(original.events.length)
            .some(e => ['OccupationAssigned', 'PalisadeCommissioned'].includes(e.type)),
        false
    );
});

test('ten paid build/cancel, gate and reload cycles retain exact stock and stable gate identities', () => {
    const { state, context } = defenceFixture({ barriers: false });
    const id = Object.keys(state.personas).find(id => eligibleTerritorialObserver(state, id));
    let game = core.applyCommand(state, { type: 'AssignOccupation', personaId: id, occupation: 'boatbuilder' }, context);
    const command = cmd => {
        game = core.applyCommand(game, cmd, context);
    };
    const commission = (start, module) => {
        const projectId = nextPalisadeId(game);
        command({
            type: 'CommissionPalisade',
            worldId: context.worldId,
            projectId,
            workerId: id,
            line: { start, heading: 0, modules: [module] },
        });
        return projectId;
    };
    const gateId = commission({ x: 31, z: 42 }, 'gate');
    game = advance(game, 140, context);
    assert.equal(game.fortifications.projects[0].status, 'complete');
    const before = game.stocks.materials,
        segmentId = palisadeSegmentId(gateId, 0);
    for (let i = 0; i < 10; i++) {
        const job = commission({ x: 42, z: 44 }, 'wall');
        command({ type: 'CancelPalisade', projectId: job });
        command({ type: 'SetPalisadeGate', projectId: gateId, segmentId, open: false });
        game = core.reconstructState(core.serializeState(game));
        assert.equal(game.fortifications.projects[0].gateOpen, false);
        command({ type: 'SetPalisadeGate', projectId: gateId, segmentId, open: true });
        assert.equal(game.stocks.materials, before);
    }
    assert.equal(game.events.filter(e => e.type === 'PalisadeCancelled').length, 10);
    assert.equal(game.events.filter(e => e.type === 'PalisadeGateOpened').length, 10);
});

test('borrowing a housed farmer preserves the exact occupation receipt when the farmyard also changes function', () => {
    const { state, context } = defenceFixture({ carpenter: false, food: 1000, materials: 80 }),
        owner = rivalOf(state);
    const adults = Object.keys(owner.personas).filter(id => eligibleTerritorialObserver(owner, id));
    const worker = adults[0],
        home = Object.values(owner.households).find(h => h.memberIds.includes(worker));
    for (const id of adults) assignClanOccupation(owner, id, id === worker ? 'farmer' : 'fisher', id !== worker);
    // Keep this person the only farmer in the house even when their partner is indoors.
    for (const id of home.memberIds)
        if (id !== worker && owner.personas[id].occupation === 'farmer') assignClanOccupation(owner, id, 'fisher', true);
    for (const [id, p] of Object.entries(owner.mechanics.people)) p.occupationLocked = id !== worker;
    load('../src/simulation/Mechanics.ts').applyMechanicsCommand(owner, { type: 'HouseHousehold', householdId: home.id });
    const { farmyards } = load('../src/simulation/Farmyards.ts');
    assert.ok(farmyards(owner).some(yard => yard.id === owner.residences[home.residenceId].buildingId));
    let game = state;
    for (let i = 0; i < 500 && !rivalOf(game).rivalDefence?.lease; i++) game = advance(game, 1, context);
    const clan = rivalOf(game),
        lease = clan.rivalDefence.lease;
    assert.equal(lease.worker, worker);
    const index = clan.events.findIndex(e => e.id === lease.eventId);
    assert.deepEqual(
        clan.events.slice(index, index + 3).map(e => e.type),
        ['OccupationAssigned', 'FarmyardFunctionChanged', 'PalisadeCommissioned']
    );
    assert.deepEqual(core.reconstructState(core.serializeState(game)), game);
});
