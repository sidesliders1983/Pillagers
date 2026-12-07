import test from 'node:test';
import assert from 'node:assert/strict';
import { loadTypeScript } from '../scripts/load-typescript.mjs';

const { MerchantBoatPresentation } = loadTypeScript(
    new URL('../src/fjord-play/MerchantBoatPresentation.ts', import.meta.url),
);
const { newFjordScenario } = loadTypeScript(
    new URL('../src/fjord-play/FjordScenario.ts', import.meta.url),
);
const { GameplaySession } = loadTypeScript(
    new URL('../src/gameplay-lab/GameplaySession.ts', import.meta.url),
);
const { merchantOffer } = loadTypeScript(
    new URL('../src/simulation/VisitingMerchants.ts', import.meta.url),
);

const berth = {
    position: { x: 12, y: 1.5, z: 18 },
    offshore: { x: 42, y: 1.5, z: 58 },
    rotation: Math.PI / 3,
};
const visit = {
    id: 'merchant-1', profile: 'supply', arrivalTick: 2000, departureTick: 3000,
};
const tick = state => state.time.winter * state.ticksPerWinter + state.time.tick;
const syncSession = (boat, session, context = 'campaign-a') => {
    const state = session.readSnapshot();
    boat.sync(state.trade?.visit ?? null, context, berth, tick(state));
};
const advanceBoth = (session, control, ticks) => {
    session.command({ type: 'AdvanceTicks', ticks });
    control.command({ type: 'AdvanceTicks', ticks });
    assert.equal(session.saveJSON(), control.saveJSON());
};
function observedArrival() {
    const boat = new MerchantBoatPresentation();
    boat.sync(null, 'campaign-a', berth, 1999);
    boat.sync(visit, 'campaign-a', berth, 2000);
    return boat;
}

// A real visit is created only by the approved canonical scenario and its ordinary clock.
// This also gives the presentation an actually frozen read snapshot rather than invented stocks.
test('real merchant presentation preserves exact saves, barter, RNG and owned Longship state', () => {
    const session = newFjordScenario(1);
    const control = newFjordScenario(1);
    const boat = new MerchantBoatPresentation();
    const ownedShips = structuredClone(session.snapshot().landing.longships);
    assert.ok(Object.keys(ownedShips).length > 0);
    syncSession(boat, session);
    assert.equal(boat.inspect(), null);

    advanceBoth(session, control, 1999);
    syncSession(boat, session);
    assert.equal(boat.inspect(), null);
    advanceBoth(session, control, 1);
    syncSession(boat, session);
    assert.equal(boat.inspect().visitId, session.readSnapshot().trade.visit.id);
    assert.equal(boat.inspect().phase, 'arriving');

    const beforeMotion = session.saveJSON();
    const beforeQuote = merchantOffer(session.snapshot(), 'offer-2');
    for (let frame = 0; frame < 60; frame++) {
        syncSession(boat, session);
        boat.advance(1 / 60, true);
        boat.inspect();
    }
    assert.equal(session.saveJSON(), beforeMotion);
    assert.deepEqual(merchantOffer(session.snapshot(), 'offer-2'), beforeQuote);
    assert.deepEqual(session.snapshot().landing.longships, ownedShips);

    session.elapse(60000);
    control.elapse(60000);
    const paused = boat.inspect();
    boat.advance(60000, session.running);
    assert.deepEqual(boat.inspect(), paused);
    assert.equal(session.saveJSON(), beforeMotion);

    assert.equal(beforeQuote.available, true, 'The ordinary campaign can afford this real offer');
    session.commandBatch([beforeQuote.command]);
    control.commandBatch([merchantOffer(control.snapshot(), 'offer-2').command]);
    syncSession(boat, session);
    assert.equal(session.saveJSON(), control.saveJSON());
    assert.equal(boat.inspect().phase, 'arriving', 'A stock change does not replay the visit');
    boat.advance(60, true);
    assert.equal(boat.inspect().phase, 'moored');

    const saved = session.saveJSON();
    const restored = new GameplaySession();
    restored.loadJSON(saved);
    const reloadedBoat = new MerchantBoatPresentation();
    syncSession(reloadedBoat, restored, 'reloaded-campaign');
    assert.equal(reloadedBoat.inspect().phase, 'moored');
    assert.deepEqual(reloadedBoat.inspect().position, berth.position);
    assert.equal(restored.saveJSON(), saved);
    assert.deepEqual(merchantOffer(restored.snapshot(), 'offer-2'),
        merchantOffer(session.snapshot(), 'offer-2'));

    const remaining = session.readSnapshot().trade.visit.departureTick - tick(session.readSnapshot());
    advanceBoth(session, control, remaining);
    syncSession(boat, session);
    assert.equal(session.readSnapshot().trade.visit, null);
    assert.equal(boat.inspect().phase, 'departing');
    assert.equal(boat.inspect().selectable, false);
    assert.equal(merchantOffer(session.snapshot(), 'offer-2').available, false);
    const beforeDeparture = session.saveJSON();
    boat.advance(60, true);
    assert.equal(boat.inspect(), null);
    assert.equal(session.saveJSON(), beforeDeparture);
    assert.equal(session.snapshot().rngState, control.snapshot().rngState);
    assert.deepEqual(session.snapshot().stocks, control.snapshot().stocks);
    assert.deepEqual(session.snapshot().landing.longships, ownedShips);

    const nextArrival = session.readSnapshot().trade.nextArrivalTick;
    advanceBoth(session, control, nextArrival - tick(session.readSnapshot()));
    syncSession(boat, session);
    assert.equal(boat.inspect().visitId, 'merchant-2');
    assert.equal(boat.inspect().phase, 'arriving');
    assert.equal(session.snapshot().events.filter(event => event.type === 'MerchantArrived').length, 2);
    assert.equal(session.snapshot().events.filter(event => event.type === 'MerchantDeparted').length, 1);
});

test('arrival is continuous, frame partition independent, paused and moored at the actual berth', () => {
    const boat = observedArrival();
    const partitioned = observedArrival();
    assert.deepEqual(boat.inspect().position, berth.offshore);
    boat.advance(1, true);
    for (let frame = 0; frame < 4; frame++) partitioned.advance(.25, true);
    assert.deepEqual(boat.inspect(), partitioned.inspect());
    const midway = boat.inspect();
    assert.equal(midway.phase, 'arriving');
    assert.ok(midway.position.x < berth.offshore.x && midway.position.x > berth.position.x);
    assert.ok(midway.position.z < berth.offshore.z && midway.position.z > berth.position.z);
    assert.equal(midway.position.y, berth.position.y);
    assert.equal(midway.rotation, berth.rotation);
    boat.advance(30, false);
    assert.deepEqual(boat.inspect(), midway);
    boat.advance(60, true);
    assert.equal(boat.inspect().phase, 'moored');
    assert.deepEqual(boat.inspect().position, berth.position);
    assert.equal(boat.inspect().selectable, true);
});

test('canonical visit end interrupts arrival without a jump or selectable ghost', () => {
    const boat = observedArrival();
    boat.advance(1.5, true);
    const before = boat.inspect();
    boat.sync(null, 'campaign-a', berth, 3000);
    assert.deepEqual(boat.inspect().position, before.position);
    assert.equal(boat.inspect().phase, 'departing');
    assert.equal(boat.inspect().selectable, false);
    const paused = boat.inspect();
    boat.advance(100, false);
    assert.deepEqual(boat.inspect(), paused);
    boat.advance(2, true);
    assert.ok(boat.inspect().position.x > before.position.x);
    boat.advance(60, true);
    assert.equal(boat.inspect(), null);
    boat.sync(null, 'campaign-a', berth, 3001);
    assert.equal(boat.inspect(), null);
});

test('restoration, campaign replacement and tick rollback adopt one active moored visit', () => {
    const boat = new MerchantBoatPresentation();
    boat.sync(visit, 'campaign-a', berth, 2500);
    assert.equal(boat.inspect().phase, 'moored');
    assert.deepEqual(boat.inspect().position, berth.position);
    boat.sync({ ...visit, profile: 'craft' }, 'campaign-b', berth, 2500);
    assert.equal(boat.inspect().phase, 'moored');
    assert.equal(boat.inspect().profile, 'craft');
    boat.sync(visit, 'campaign-b', berth, 2001);
    assert.equal(boat.inspect().phase, 'moored');
    boat.reset();
    assert.equal(boat.inspect(), null);
    boat.sync(visit, 'campaign-b', berth, 2500);
    assert.equal(boat.inspect().phase, 'moored');
});

test('repeated visit snapshots and departure-time updates do not restart observed arrival', () => {
    const boat = observedArrival();
    boat.advance(3, true);
    const position = boat.inspect().position;
    for (let repeat = 0; repeat < 20; repeat++) {
        boat.sync({ ...visit, departureTick: 3100 }, 'campaign-a', structuredClone(berth), 2010);
        assert.deepEqual(boat.inspect().position, position);
        assert.equal(boat.inspect().phase, 'arriving');
    }
    boat.sync({ ...visit, departureTick: 3100 }, 'campaign-a', berth, 3100);
    assert.equal(boat.inspect().phase, 'departing');
    assert.equal(boat.inspect().selectable, false);
    assert.deepEqual(boat.inspect().position, position);
});

test('missing berth suppresses only the visual and late berth recovery restores one moored boat', () => {
    const boat = observedArrival();
    boat.sync(visit, 'campaign-a', null, 2200);
    boat.advance(30, true);
    assert.equal(boat.inspect(), null);
    boat.sync(visit, 'campaign-a', berth, 2300);
    assert.equal(boat.inspect().phase, 'moored');
    assert.equal(boat.inspect().visitId, visit.id);
    boat.sync(visit, 'campaign-a', berth, visit.departureTick);
    assert.equal(boat.inspect().phase, 'departing');
    assert.equal(boat.inspect().selectable, false, 'A stale visit snapshot cannot extend the canonical visit');
});

test('presentation owns its inputs and inspection values and ignores invalid elapsed time', () => {
    const sourceBerth = structuredClone(berth);
    const sourceVisit = structuredClone(visit);
    const boat = new MerchantBoatPresentation();
    boat.sync(sourceVisit, 'campaign-a', sourceBerth, 2200);
    const expected = boat.inspect();
    sourceBerth.position.x = -999;
    sourceBerth.offshore.z = -999;
    sourceVisit.id = 'invented-visit';
    const inspected = boat.inspect();
    inspected.position.x = 999;
    inspected.visitId = 'mutated-inspection';
    assert.deepEqual(boat.inspect(), expected);
    const arriving = observedArrival();
    const beforeInvalidElapsed = arriving.inspect();
    for (const seconds of [NaN, Infinity, -Infinity, -10, 0]) {
        arriving.advance(seconds, true);
        assert.deepEqual(arriving.inspect(), beforeInvalidElapsed);
    }
    boat.reset();
    assert.equal(boat.inspect(), null);
});

for (const expedition of [false, true]) {
    test(`a real ${expedition ? 'ten-minute expedition' : 'one-minute ordinary'} visit docks and stays until canonical departure`, () => {
        const session = newFjordScenario(1);
        session.command({ type: 'AdvanceTicks', ticks: 1999 });
        session.setMinutesPerWinter(1);
        if (expedition) {
            const { expeditionEligible } = loadTypeScript(
                new URL('../src/simulation/WorldExpeditions.ts', import.meta.url),
            );
            const bounds = { minX: 0, maxX: 256, minZ: 0, maxZ: 128 };
            const world = {
                waterLevel: -1,
                terrain: { bounds, spacing: 8, columns: 33, rows: 17, heights: Array(561).fill(0) },
                navigation: { bounds, spacing: 8, columns: 33, rows: 17, cells: Array(561).fill(true) },
                settlement: { center: { x: 16, z: 64 }, harbor: null },
            };
            session.initializeDiscovery(world, 'merchant-pace-fixture');
            const state = session.readSnapshot();
            const member = Object.values(state.personas).find(person => expeditionEligible(state, person.id));
            assert.ok(member);
            session.command({ type: 'CreateExpeditionGroup', name: 'Merchant pace scouts', memberIds: [member.id] });
            session.command({ type: 'StartExpedition', groupId: 'group-1' });
            assert.equal(session.expeditionMode, true);
        }
        assert.equal(session.effectiveMinutesPerWinter, expedition ? 10 : 1);
        const boat = new MerchantBoatPresentation();
        syncSession(boat, session);
        assert.equal(boat.inspect(), null);
        session.setRunning(true);
        const millisecondsPerTick = session.effectiveMinutesPerWinter * 60000 /
            session.readSnapshot().ticksPerWinter;
        session.elapse(millisecondsPerTick);
        syncSession(boat, session);
        assert.equal(boat.inspect().phase, 'arriving');
        const realVisitSeconds = session.effectiveMinutesPerWinter * 60;
        for (let second = 1; second <= realVisitSeconds; second++) {
            session.elapse(1000);
            syncSession(boat, session);
            const beforePresentation = session.saveJSON();
            boat.advance(1, session.running);
            assert.equal(session.saveJSON(), beforePresentation, 'Motion adds no canonical ticks');
            if (second >= realVisitSeconds / 2 && second < realVisitSeconds) {
                assert.equal(boat.inspect().phase, 'moored');
                assert.equal(boat.inspect().selectable, true);
                assert.deepEqual(boat.inspect().position, berth.position);
            }
        }
        assert.equal(session.readSnapshot().trade.visit, null);
        assert.equal(boat.inspect().phase, 'departing');
        assert.equal(boat.inspect().selectable, false);
        assert.equal(session.readSnapshot().events.filter(event => event.type === 'MerchantDeparted').length, 1);
    });
}
