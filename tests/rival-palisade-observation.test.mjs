import test from 'node:test';
import assert from 'node:assert/strict';
import { OrthographicCamera } from 'three';
import { geometryGLTF, readGLB } from '../scripts/characters/glb-inspection.mjs';
import { core, advance, defenceFixture, rivalOf } from './rival-defence-fixture.mjs';
import { load } from './load-source.mjs';

const { assignClanOccupation } = load('../src/simulation/Mechanics.ts');
const { eligibleTerritorialObserver } = load('../src/simulation/ResidentPresence.ts');
const { canonicalDiscoveryObservers } = load('../src/simulation/SpatialExpeditions.ts');
const { discoveryAt, inspectClanDiscovery } = load('../src/simulation/ClanDiscovery.ts');
const { issueFortification, nextPalisadeId, fortificationContext, palisadeSegmentId } = load('../src/simulation/Fortifications.ts');
const { inspectRivalSettlement } = load('../src/fjord-play/RivalSettlement.ts');
const { PalisadeLayer } = load('../src/fjord-play/PalisadeLayer.ts');

function walkTo(state, context, target) {
    state = core.applyCommand(state, { type: 'ExploreArea', groupId: 'group-1', target }, context);
    const mission = s => Object.values(s.world.spatial.missions)[0];
    for (let i = 0; i < 160 && mission(state).status === 'Traveling'; i++) state = advance(state, 1, context);
    assert.equal(mission(state).status, 'Exploring');
    return state;
}

function commissionRows({ state: initial, context, workerId }, middle) {
    const owner = rivalOf(initial);
    const second = Object.keys(owner.personas).find(id => id !== workerId && eligibleTerritorialObserver(owner, id));
    assignClanOccupation(owner, second, 'boatbuilder', false);
    const commission = (worker, x, z, modules) => {
        const projectId = nextPalisadeId(owner);
        issueFortification(initial, owner, { type: 'CommissionPalisade', worldId: context.worldId, projectId,
            workerId: worker, line: { start: { x, z }, heading: 0, modules } }, context);
        return projectId;
    };
    const rear = commission(workerId, 92, 116, ['gate']);
    const front = commission(second, 88, 108, ['wall', middle, 'wall']);
    return { front, rear };
}

function behindPalisade(middle) {
    const fixture = defenceFixture({ barriers: false }), { context } = fixture;
    const { front, rear } = commissionRows(fixture, middle);
    let state = advance(fixture.state, 230, context);
    assert.deepEqual(rivalOf(state).fortifications.projects.map(p => p.status), ['complete', 'complete']);
    const scout = Object.keys(state.personas).find(id => eligibleTerritorialObserver(state, id));
    state = core.applyCommand(state, { type: 'CreateExpeditionGroup', name: 'Lookout', memberIds: [scout] }, context);
    state = core.applyCommand(state, { type: 'StartExpedition', groupId: 'group-1' }, context);
    state = walkTo(state, context, { x: 94, z: 100 });
    const observer = canonicalDiscoveryObservers(state, context.world).find(o => o.kind === 'expedition');
    assert.deepEqual([observer.x, observer.z], [94, 100]);
    return { state, context, front, rear };
}

function gate(state, context, projectId, index, open) {
    issueFortification(state, rivalOf(state), { type: 'SetPalisadeGate', projectId,
        segmentId: palisadeSegmentId(projectId, index), open }, fortificationContext(state, context));
}

function visibleSections(state, context) {
    const domestic = { entities: [], livestockDeaths: [], ground: { plots: [], paths: [] } };
    return inspectRivalSettlement(state, context.world, domestic).fortifications ?? [];
}

test('discovery and real ray picks conceal the gate behind a paid wall until a scout sees around it', async () => {
    const fixture = behindPalisade('wall'), { context, rear } = fixture;
    let state = fixture.state;
    const terrain = inspectClanDiscovery(state.discovery, state.clan.id);
    assert.equal(discoveryAt(terrain, 94, 116), 'visible');
    assert.equal(fortificationContext(state, context).blocksSight({ x: 94, z: 100, y: 1.7 }, { x: 94, z: 116, y: 1.7 }), true);

    // Use the published meshes and the normal instance/raycast path. Node only omits the texture decode.
    const layer = new PalisadeLayer('');
    const asset = await geometryGLTF(readGLB('/game-assets/fortifications/kit.glb'));
    layer.load = async () => asset.scene.traverse(mesh => { if (mesh.isMesh) layer.parts.set(mesh.name, mesh); });
    const pick = (x, z) => {
        const camera = new OrthographicCamera(-1, 1, 1, -1, .1, 30);
        camera.up.set(0, 0, -1);
        camera.position.set(x, 12, z);
        camera.lookAt(x, 0, z);
        camera.updateMatrixWorld();
        return layer.pick(camera, 1, 1, { left: 0, top: 0, width: 2, height: 2 });
    };
    const sync = async () => {
        const observed = visibleSections(state, context);
        await layer.sync(context.world, 1, undefined, undefined, observed);
        layer.root.updateMatrixWorld(true);
        return observed;
    };
    try {
        for (const open of [true, false, true]) {
            gate(state, context, rear, 0, open);
            assert.deepEqual((await sync()).map(p => p.module), ['wall', 'wall', 'wall']);
            assert.equal(pick(94.18, 108)?.segment.module, 'wall');
            assert.equal(pick(92, 116), undefined);
        }
        state = walkTo(state, context, { x: 108, z: 102 });
        for (const open of [true, false]) {
            gate(state, context, rear, 0, open);
            const observed = (await sync()).find(p => p.module === 'gate');
            assert.equal(observed?.gateOpen, open);
            assert.deepEqual(pick(92, 116), { type: 'observed', segment: observed });
        }
        state = core.applyCommand(state, { type: 'RecallExpedition', groupId: 'group-1' }, context);
        state = advance(state, 250, context);
        assert.equal(Object.values(state.world.spatial.missions)[0].status, 'Returned');
        assert.ok(!(await sync()).some(p => p.module === 'gate'));
        assert.equal(pick(92, 116), undefined);
    } finally { layer.dispose(); }
});

test('a stationary scout loses and regains sight of a second gate as the nearer aperture closes and opens', () => {
    const { state, context, rear, front } = behindPalisade('gate');
    const before = structuredClone(state.discovery);
    gate(state, context, rear, 0, false);
    for (const open of [true, false, true]) {
        gate(state, context, front, 1, open);
        const observed = visibleSections(state, context);
        assert.equal(observed.find(p => p.module === 'gate' && p.start.z === 108)?.gateOpen, open);
        const behind = observed.find(p => p.start.z === 116);
        if (open) assert.equal(behind?.gateOpen, false);
        else assert.equal(behind, undefined);
    }
    assert.deepEqual(state.discovery, before);
});

test('a newly finished wall hides the rear structure from the same founding lookout on its completion tick', () => {
    const fixture = defenceFixture({ barriers: false, harbor: { x: 94, z: 100 } }), { context } = fixture;
    const { front } = commissionRows(fixture, 'wall');
    let state = fixture.state, before = state;
    const finished = s => rivalOf(s).fortifications.projects.find(p => p.id === front).status === 'complete';
    for (let t = 0; t < 230 && !finished(state); t++) {
        before = state;
        state = advance(state, 1, context);
    }
    assert.ok(finished(state));
    assert.ok(visibleSections(before, context).some(p => p.start.z === 116));
    assert.deepEqual(visibleSections(state, context).map(p => [p.module, p.complete]),
        [['wall', true], ['wall', true], ['wall', true]]);
    assert.deepEqual(state.discovery, before.discovery);
});
