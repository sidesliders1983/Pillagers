import assert from 'node:assert/strict';
import test from 'node:test';
import { load } from './load-source.mjs';

const core = load('../src/simulation/SimulationCore.ts');
const { generateWorld } = load('../src/world-generation/GenerateWorld.ts');
const { createFjordLayout, projectFjordSettlement } = load('../src/fjord-play/FjordProjection.ts');
const { LivingWorldController } = load('../src/fjord-play/LivingWorldController.ts');
const advance = (motion, seconds) => {
    for (let frame = 0; frame < Math.round(seconds * 20); frame++) motion.advance(.05, true, true);
};
const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const position = ({ x, z }) => ({ x, z });

let fixture;
function community() {
    if (fixture) return fixture;
    let state = core.createCampaign(32, { initialFood: 100000, initialMaterials: 10000, foundingCoupleChanceBps: 10000 },
        { fertilityChanceBps: 10000, partnershipChanceBps: 0, careerReviewWinters: 0,
            mortalityBands: [{ minAge: 0, chanceBps: 0 }] }, { enabled: false });
    for (let winter = 0; winter < 12; winter++) state = core.applyCommand(state, { type: 'AdvanceWinter' });
    const world = generateWorld({ seed: 32 });
    const view = projectFjordSettlement(state, world, createFjordLayout(world));
    const children = view.entities.filter(e => (e.status.age ?? 16) >= 5 && e.status.age < 16 && e.transform);
    for (const child of children) {
        const sibling = children.find(e => e.id !== child.id && e.status.parentIds.some(id => child.status.parentIds.includes(id)));
        const parent = view.entities.find(e => e.kind === 'persona' && child.status.parentIds.includes(e.id) && e.transform);
        if (sibling && parent) return fixture = { state, world, view, child, sibling, parent };
    }
    throw new Error('Expected naturally born outdoor siblings and their outdoor parent');
}

function settled(entity, point, face = 0) {
    const actor = structuredClone(entity);
    Object.assign(actor.transform, point, { rotation: face });
    actor.status.presence = { position: point, previousPosition: point, route: [point], home: entity.status.homeCenter,
        moving: false, routeComplete: true, rotation: face, updatedAt: 1, mode: 'local', incidentId: null,
        facing: null, suspended: false };
    return actor;
}

function setup(fixture, people, enable = true) {
    const { world, view } = fixture;
    const motion = new LivingWorldController(world);
    if (enable) motion.enableAmbientActivities();
    const environment = view.entities.filter(e => e.kind !== 'persona' && e.kind !== 'cattle');
    const reconcile = (actors, scene = environment) => motion.reconcile([...scene, ...actors], view.ground, [], view.campfire);
    reconcile(people);
    return { motion, reconcile };
}

function familyWalk(kind, first, second, legacy = false) {
    const f = community();
    const goal = position(second.transform);
    for (let step = 0; step < 16; step++) {
        const angle = step * Math.PI / 8;
        const start = { x: goal.x + 2.35 * Math.sin(angle), z: goal.z + 2.35 * Math.cos(angle) };
        const people = [settled(first, start, angle + Math.PI), settled(second, goal)];
        if (legacy) for (const actor of people) delete actor.status.presence;
        const { motion, reconcile } = setup(f, people);
        if (!motion.inspect().every(a => a.walkable)) continue;
        for (let frame = 0; frame < 100; frame++) {
            advance(motion, .05);
            const walker = motion.inspect().find(a => a.key === first.selectionKey);
            if (walker?.activity === kind && walker.state === 'Walk')
                return { motion, reconcile, people, walker, start, goal };
        }
    }
    throw new Error('Expected clear ground at the real household for ' + kind);
}

test('real outdoor relatives reserve a short family visit and return without changing their saved household', () => {
    const f = community(), before = core.serializeState(f.state);
    for (const [kind, initiator] of [['parentCheck', f.parent], ['childPlay', f.sibling]]) {
        const { motion, walker, start, goal } = familyWalk(kind, initiator, f.child);
        const actor = () => motion.inspect().find(a => a.key === walker.key);
        assert.ok(distance(walker, goal) < distance(start, goal), 'The walker approaches their relative');
        const paused = motion.inspect();
        motion.advance(12, false, true);
        motion.advance(12, true, false);
        assert.deepEqual(motion.inspect(), paused);
        let met = false;
        for (let frame = 0; frame < 160; frame++) {
            const prior = actor();
            advance(motion, .05);
            const current = actor();
            met ||= current.activity === kind && current.interactionPhase === 'meet';
            assert.ok(distance(current, prior) <= .045 + 1e-8, 'Only bounded walking steps are allowed');
            assert.ok(distance(current, start) <= 1 + 1e-8);
            assert.equal(motion.inspectMetrics().bodyOverlaps, 0);
            assert.ok(motion.inspect().every(item => !['Talk', 'Listen', 'Run', 'Attack'].includes(item.state)));
        }
        assert.ok(met, 'The pair shares a brief pose after the approach');
        assert.deepEqual(position(actor()), start, 'The approach returns to the original route support');
        assert.equal(actor().partnerKey, null);
    }
    assert.equal(core.serializeState(f.state), before);
    const young = f.view.entities.filter(e => e.kind === 'persona' && e.status.indoorReason === 'young-child');
    assert.ok(young.length);
    assert.ok(young.every(e => e.transform === null));
});

test('a new defence route interrupts a family visit and both actors release their reservation', () => {
    const f = community();
    const { motion, reconcile, people, walker, start } = familyWalk('parentCheck', f.parent, f.child);
    const defence = structuredClone(people);
    const person = defence[0];
    const destination = { x: start.x + .2, z: start.z };
    Object.assign(person.transform, destination);
    Object.assign(person.status.presence, { position: destination, route: [start, destination], moving: true,
        routeComplete: false, updatedAt: 2, mode: 'watch', incidentId: 'incident-1' });
    reconcile(defence);
    assert.ok(motion.inspect().every(a => a.partnerKey === null));
    assert.equal(motion.inspect().find(a => a.key === walker.key).cancellationReason, 'resident-unavailable');
    assert.deepEqual(position(motion.inspect().find(a => a.key === walker.key)), position(walker));
    advance(motion, 3.5);
    assert.deepEqual(position(motion.inspect().find(a => a.key === walker.key)), destination);
    assert.equal(motion.inspectMetrics().reservations, 0);
});

test('a waiting family visit cancels when a child leaves and a new walk proceeds without a stale pose', () => {
    const f = community();
    const { motion, reconcile, people, walker, start } = familyWalk('parentCheck', f.parent, f.child);
    reconcile([people[0]]);
    assert.equal(motion.inspect().length, 1);
    assert.equal(motion.inspect()[0].partnerKey, null);
    assert.equal(motion.inspect()[0].cancellationReason, 'actor-removed');
    assert.deepEqual(position(motion.inspect()[0]), position(walker));
    advance(motion, 2);
    assert.deepEqual(position(motion.inspect()[0]), start);
});

test('older campaigns can schedule an outdoor family check during an idle gap', () => {
    const f = community();
    const { motion, walker, goal } = familyWalk('parentCheck', f.parent, f.child, true);
    assert.equal(walker.state, 'Walk');
    assert.ok(distance(walker, goal) < 2.35);
    assert.equal(motion.inspectMetrics().reservations, 1);
});

test('an existing couple greets after separation and a lit campfire hosts a short ambient pause', () => {
    let state = core.createCampaign(17, { initialMaterials: 500, foundingCoupleChanceBps: 10000 },
        { fertilityChanceBps: 0 }, { enabled: false });
    state = core.applyCommand(state, { type: 'SetCampfire', lit: true });
    const before = core.serializeState(state);
    const world = generateWorld({ seed: 17 });
    const view = projectFjordSettlement(state, world, createFjordLayout(world));
    const people = view.entities.filter(e => e.kind === 'persona' && e.transform);
    const first = people.find(e => e.status.partnerId);
    const partner = people.find(e => e.id === first.status.partnerId);
    const neighbor = people.find(e => e.id !== partner.id && e.id !== first.id);
    assert.equal(partner.status.partnerId, first.id);
    const ring = angle => ({ x: view.campfire.transform.x + 6.2 * Math.sin(angle),
        z: view.campfire.transform.z + 6.2 * Math.cos(angle) });
    let hearth, reunion;
    for (let i = 0; i < 16 && (!hearth || !reunion); i++) {
        const angle = i * Math.PI / 8;
        const a = settled(first, ring(angle)), b = settled(neighbor, ring(angle + .22));
        if (!hearth) {
            const scene = setup({ world, view }, [a, b]);
            advance(scene.motion, 4);
            if (scene.motion.inspect().some(item => item.activity === 'hearthPause')) hearth = { ...scene, actors: [a, b] };
        }
        if (!reunion) {
            const apart = settled(partner, ring(angle + 1.2));
            const scene = setup({ world, view }, [a, apart]);
            advance(scene.motion, 4);
            assert.equal(scene.motion.inspectMetrics().reservations, 0);
            // A replacement snapshot with a new update time arrives on the real scene sync.
            const closer = settled(partner, ring(angle + .22));
            closer.status.presence.updatedAt = 2;
            scene.reconcile([a, closer]);
            advance(scene.motion, 1.5);
            if (scene.motion.inspect().some(item => item.activity === 'partnerGreeting')) reunion = scene;
        }
    }
    assert.ok(hearth, 'The same pair scheduler can reserve one pair at an existing fire');
    assert.ok(reunion, 'Only the persisted partners can have the reunion');
    const extinguished = view.entities.filter(e => e.kind !== 'persona' && e.kind !== 'cattle').map(e =>
        e.kind === 'campfire' ? { ...e, status: { ...e.status, campfireLit: false } } : e);
    hearth.reconcile(hearth.actors, extinguished);
    assert.equal(hearth.motion.inspectMetrics().reservations, 0);
    assert.equal(core.serializeState(state), before);
});
