import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load-source.mjs';
const core = load('../src/simulation/SimulationCore.ts');
const kit = load('../src/fortifications/PalisadeKit.ts');
const forts = load('../src/simulation/Fortifications.ts');
const { planRoute } = load('../src/world-generation/LandRoutes.ts');
const { accessibleRaidPickup } = load('../src/simulation/TransitCargo.ts');
const terrainBounds = { minX: 0, maxX: 128, minZ: 0, maxZ: 128 };
const point = (x, z) => ({ x, z });
function fixture() {
    const grid = { bounds: terrainBounds, spacing: 2, columns: 65, rows: 65 };
    const world = { waterLevel: -2, terrain: { ...grid, heights: Array(65 ** 2).fill(0) },
        navigation: { ...grid, cells: Array(65 ** 2).fill(true) },
        settlement: { center: point(32, 32), harbor: point(6, 32), accessPaths: [] },
        rivalSite: { version: 1, candidateId: 'rival-pocket-1', center: point(100, 100),
            bounds: { minX: 80, maxX: 120, minZ: 80, maxZ: 120 }, foundations: [], buildableArea: 1600 } };
    const worldId = 'carpenter-fixture';
    let state = core.initializeIslandClans(core.createCampaign(32, { initialFood: 500, initialMaterials: 12 },
        { mortalityBands: [{ minAge: 0, chanceBps: 0 }], fertilityChanceBps: 0 }, { enabled: false }), world, worldId);
    const rival = state.world.targetClans['island-rival'];
    const context = { worldId, world, presenceSites: [state, rival].map((s, i) => {
        const center = i ? world.rivalSite.center : world.settlement.center;
        return { clanId: s.clan.id, center, bounds: i ? world.rivalSite.bounds : { minX: 8, maxX: 66, minZ: 8, maxZ: 66 },
            homes: Object.fromEntries(Object.keys(s.personas).sort().map((id, j) => [id, point(center.x + 4 * (j % 4) - 6, center.z + 4 * Math.floor(j / 4))])) };
    }) };
    state = core.initializeTerritorialAwareness(state, context, { ambientRadius: 0 });
    const workerId = Object.keys(state.personas).find(id => !state.residentPresence.residents[id].placement);
    state = core.applyCommand(state, { type: 'AssignOccupation', personaId: workerId, occupation: 'boatbuilder' }, context);
    const command = { type: 'CommissionPalisade', projectId: forts.nextPalisadeId(state), worldId, workerId,
        line: { start: point(34, 44), heading: 0, modules: ['wall', 'gate', 'wall'] } };
    return { state, context, command, workerId };
}
const advance = (s, n, c) => core.applyCommand(s, { type: 'AdvanceTicks', ticks: n }, c);
test('a named Carpenter walks, spends reserved Materials and opens a real passage on completion across save and tick batching', () => {
    const { state, context, command, workerId } = fixture();
    assert.equal(state.fortifications, undefined);
    const build = core.applyCommand(state, command, context), p = build.fortifications.projects[0];
    assert.equal(build.stocks.materials, state.stocks.materials - 7);
    assert.equal(p.progress, 0); assert.equal(p.workerId, workerId);
    assert.equal(forts.fortificationContext(build, context).blocksPassage, undefined);
    const walking = advance(build, 3, context);
    assert.equal(walking.fortifications.projects[0].progress, 0);
    const midway = advance(walking, 27, context);
    const saved = core.reconstructState(core.serializeState(midway));
    assert.deepEqual(saved, midway);
    let single = saved;
    for (let i = 0; i < 140; i++) single = advance(single, 1, context);
    const completed = advance(midway, 140, context);
    assert.deepEqual(completed, single);
    const done = completed.fortifications.projects[0];
    assert.equal(done.status, 'complete'); assert.equal(done.gateOpen, true); assert.equal(done.consumed, 7);
    assert.equal(completed.events.filter(e => e.type === 'PalisadeCompleted').length, 1);
    const through = [point(40, 42), point(40, 46)], wall = [point(36, 42), point(36, 46)];
    const open = forts.fortificationContext(completed, context);
    assert.equal(open.blocksPassage(...through, .4), false); assert.equal(open.blocksPassage(...wall, .4), true);
    assert.deepEqual(planRoute(open, through[1], through[0], true).route, [through[0], point(40, 44), through[1]]);
    const gateCommand = { type: 'SetPalisadeGate', projectId: p.id, segmentId: forts.palisadeSegmentId(p.id, 1), open: false };
    const closed = core.applyCommand(completed, gateCommand, context);
    const closedContext = forts.fortificationContext(closed, context);
    assert.equal(closedContext.blocksPassage(...through, .4), true);
    const party = { memberIds: [workerId], status: 'Exploring', route: [through[0], through[0]], distance: 0, travelled: 0 };
    const pickup = { ...context.world, rivalSite: { ...context.world.rivalSite, center: through[1] } };
    assert.equal(accessibleRaidPickup(closed, party, { ...closedContext, world: pickup }), false);
    assert.equal(accessibleRaidPickup(completed, party, { ...open, world: pickup }), true);
    const around = planRoute(closedContext, through[1], through[0], true).route;
    assert.ok(around.length > 3); assert.ok(around.slice(1).every((v, i) => !closedContext.blocksPassage(around[i], v, .4)));
    assert.deepEqual(core.reconstructState(core.serializeState(closed)), closed);
    // A gate may close across a previous route once the physical doorway is empty.
    const crossing = [point(40, 42), point(40, 44), point(40, 46)];
    for (const travelled of [0, 4]) {
        const restored = core.reconstructState(core.serializeState(closed));
        const resident = restored.residentPresence.residents[workerId];
        const position = crossing[travelled ? 2 : 0];
        Object.assign(resident, { position, previousPosition: position, route: crossing, mode: 'local',
            distance: 4, travelled, previousTravelled: travelled, blockedTicks: 0 });
        const next = advance(restored, 8, context);
        const reached = next.residentPresence.residents[workerId].position;
        if (travelled) assert.deepEqual(reached, position);
        else assert.ok(reached.z < 44 && !closedContext.blocksPassage(position, reached, .48));
    }
    assert.equal(core.applyCommand(closed, { ...gateCommand, open: true }, context).fortifications.projects[0].gateOpen, true);
    const occupied = structuredClone(completed);
    const actor = occupied.residentPresence.residents[workerId];
    Object.assign(actor, { position: point(40, 44), previousPosition: point(40, 44), route: [point(40, 44)], distance: 0, travelled: 0, previousTravelled: 0 });
    assert.throws(() => core.applyCommand(occupied, gateCommand, context), /occupied/);
});
test('failed placement and duplicate commands spend nothing; interrupted work refunds the unused portion exactly once', () => {
    const { state, context, command, workerId } = fixture();
    assert.throws(() => core.applyCommand(state, command, { ...context, exclusions: [{ minX: 35, maxX: 36, minZ: 43, maxZ: 45 }] }), /plot/);
    const committed = core.applyCommand(state, command, context);
    assert.throws(() => core.applyCommand(committed, command, context), /project changed/);
    const working = advance(committed, 48, context), progress = working.fortifications.projects[0].progress;
    assert.ok(progress > 0 && progress < working.fortifications.projects[0].work);
    const reassigned = core.applyCommand(working, { type: 'AssignOccupation', personaId: workerId, occupation: 'woodworker' }, context);
    const paused = advance(reassigned, 6, context);
    assert.equal(paused.fortifications.projects[0].progress, progress);
    const cancel = { type: 'CancelPalisade', projectId: command.projectId };
    const ended = core.applyCommand(paused, cancel, context), p = ended.fortifications.projects[0];
    assert.equal(p.consumed, Math.ceil(p.cost * progress / p.work));
    assert.equal(ended.stocks.materials - paused.stocks.materials, p.refunded);
    assert.throws(() => core.applyCommand(core.reconstructState(core.serializeState(ended)), cancel, context), /already ended/);
    const tampered = structuredClone(ended); tampered.fortifications.projects[0].refunded++;
    assert.throws(() => core.reconstructState(JSON.stringify(tampered)), /fortification/);
});
test('rotated modular joints share posts; a gate has a clear opening and a reserved inward swing', () => {
    for (let heading = 0; heading < 8; heading++) {
        const [wall, gate, half] = kit.palisadeSegments({ start: point(0, 0), heading, modules: ['wall', 'gate', 'half'] });
        assert.deepEqual(wall.b, gate.a); assert.deepEqual(gate.b, half.a);
        const across = [-2.5, 2.5].map(z => kit.palisadePoint(gate.center, gate.angle, 0, z));
        assert.ok(!kit.palisadeBodies(gate, true).some(b => kit.passageIntersects(b, ...across, .4)));
        assert.ok(kit.palisadeBodies(gate, false).some(b => kit.passageIntersects(b, ...across, .4)));
        const nearHinge = kit.palisadePoint(gate.center, gate.angle, 1.8, -1.2);
        assert.ok(kit.passageIntersects(kit.palisadeReservation(gate), nearHinge, nearHinge));
        assert.ok(kit.compatibleJoin(wall, gate)); assert.ok(!kit.compatibleJoin(wall, wall));
    }
});

test('occupying a reserved wall delays completion; clearing it lets the paid project finish on a later tick', () => {
    const { state, context, command, workerId } = fixture();
    const active = core.applyCommand(state, command, context);
    const id = Object.keys(active.residentPresence.residents).find(key => key !== workerId && !active.residentPresence.residents[key].placement);
    const actor = active.residentPresence.residents[id], original = structuredClone(actor);
    Object.assign(actor, { position: point(36, 44), previousPosition: point(36, 44), route: [point(36, 44)], distance: 0, travelled: 0, previousTravelled: 0 });
    const waiting = advance(active, 160, context);
    const p = waiting.fortifications.projects[0];
    assert.equal(p.status, 'building'); assert.equal(p.progress, p.work);
    assert.equal(waiting.fortifications.accessRevision, 0); assert.equal(p.consumed, 0);
    Object.assign(waiting.residentPresence.residents[id], original);
    const finished = advance(waiting, 26, context);
    assert.equal(finished.fortifications.projects[0].status, 'complete');
    assert.equal(finished.fortifications.projects[0].consumed, 7);
    const edited = structuredClone(finished);
    edited.fortifications.projects[0].line.start.x++;
    assert.throws(() => core.reconstructState(JSON.stringify(edited)), /fortification/);
    delete edited.fortifications;
    assert.throws(() => core.reconstructState(JSON.stringify(edited)), /fortification/);
});

test('a Carpenter with a commissioned job cannot also accumulate ordinary production in a customized campaign', () => {
    const { state, context, command, workerId } = fixture();
    const occupation = state.mechanics.config.occupations.boatbuilder;
    occupation.resource = 'materials'; occupation.unitsPerWinter = 4;
    const before = state.personas[workerId].workProgress;
    const commissioned = core.applyCommand(state, command, context);
    const during = advance(commissioned, 48, context);
    assert.ok(during.fortifications.projects[0].progress > 0);
    assert.equal(during.personas[workerId].workProgress, before);
});
