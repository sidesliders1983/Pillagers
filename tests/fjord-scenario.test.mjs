import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load-source.mjs';
import { livestockCandidate } from '../scripts/qa/livestock-candidates.mjs';

test('fresh Fjord scenarios roll only the four supplied species, with saved rules and independent founders', () => {
    const { newFjordScenario } = load('../src/fjord-play/FjordScenario.ts');
    const { GameplaySession } = load('../src/gameplay-lab/GameplaySession.ts');
    const core = load('../src/simulation/SimulationCore.ts');
    const observed = new Set();
    for (let seed = 0; seed < 32; seed++) {
        const session = newFjordScenario(seed);
        const state = session.snapshot();
        const control = new GameplaySession(seed, undefined, true, 'summer-800-v1').snapshot();
        assert.deepEqual(state.personas, control.personas);
        assert.deepEqual(state.stocks, { food: 15, materials: 5 });
        assert.deepEqual(state.time, { winter: 800, tick: 500 });
        assert.equal(state.rngState, control.rngState);
        assert.deepEqual(state.landing.livestock.founding.species, ['cattle', 'pig', 'sheep', 'goat']);
        assert.deepEqual(state.landing.livestock, { ...livestockCandidate,
            founding: { version: 1, species: ['cattle', 'pig', 'sheep', 'goat'] } });
        const animals = Object.values(state.landing.cattle);
        assert.equal(animals.length, 3);
        assert.deepEqual(animals.map(animal => animal.sex), ['female', 'female', 'male']);
        assert.equal(new Set(animals.map(animal => animal.species)).size, 1);
        observed.add(animals[0].species);
        for (const animal of animals) assert.equal(core.inspectLivestock(state, animal.id).stage, 'Adult');
        assert.deepEqual(core.reconstructState(core.serializeState(state)), state);
        assert.deepEqual(session.restartProposal().snapshot(), state);
        for (const target of Object.values(state.world.targetClans))
            assert.ok(['cattle', 'pig', 'sheep', 'goat'].includes(Object.values(target.landing.cattle)[0].species));
    }
    assert.deepEqual([...observed].sort(), ['cattle', 'goat', 'pig', 'sheep']);
    assert.notDeepEqual(newFjordScenario(32).snapshot().personas, newFjordScenario(33).snapshot().personas);
});

test('four-species physical rivals exclude the player species; invalid saved pools fail closed', () => {
    const { newFjordScenario } = load('../src/fjord-play/FjordScenario.ts');
    const core = load('../src/simulation/SimulationCore.ts');
    const bounds = { minX: 0, maxX: 512, minZ: 0, maxZ: 256 };
    // Species policy fixture only: the existing route/terrain tests own physical reachability.
    const landscape = {
        waterLevel: -1,
        terrain: { bounds, spacing: 8, columns: 65, rows: 33, heights: Array(2145).fill(0) },
        navigation: { bounds, spacing: 8, columns: 65, rows: 33, cells: Array(2145).fill(true) },
        settlement: { center: { x: 64, z: 128 }, harbor: null },
        rivalSite: { version: 1, candidateId: 'rival-pocket', center: { x: 352, z: 128 },
            bounds: { minX: 288, maxX: 416, minZ: 64, maxZ: 192 } },
    };
    for (let seed = 1; seed <= 8; seed++) {
        const state = core.initializeIslandClans(newFjordScenario(seed).snapshot(), landscape, 'pool-policy');
        const rival = state.world.targetClans['island-rival'];
        const playerSpecies = Object.values(state.landing.cattle)[0].species;
        const rivalSpecies = Object.values(rival.landing.cattle)[0].species;
        assert.notEqual(rivalSpecies, playerSpecies);
        assert.ok(['cattle', 'pig', 'sheep', 'goat'].includes(rivalSpecies));
        assert.equal(rival.stocks.food, 30);
        assert.equal(rival.landing.livestock.founding.excludedSpecies, playerSpecies);
        assert.deepEqual(core.reconstructState(core.serializeState(state)), state);
    }
    for (const pool of [[], ['cattle'], ['pig', 'pig'], ['cattle', 'dragon']]) {
        const bad = newFjordScenario(1).snapshot();
        bad.landing.livestock.founding.species = pool;
        assert.throws(() => core.serializeState(bad), /species pool/);
    }
});


test('ordinary Fjord starts and restored sessions expose optional ceremonies without a QA flag', () => {
    const { newFjordScenario, useFjordCulturalOccasions } = load('../src/fjord-play/FjordScenario.ts');
    const { GameplaySession } = load('../src/gameplay-lab/GameplaySession.ts');
    const fresh = newFjordScenario(32);
    assert.equal(fresh.inspectCulture().enabled, true);
    assert.equal(fresh.snapshot().contextualSupport, undefined, 'The separate autonomous-help pilot stays opt-in');
    assert.equal(newFjordScenario(32, true).snapshot().contextualSupport.config.enabled, true);
    const legacy = new GameplaySession(32);
    const original = legacy.saveJSON();
    const restored = new GameplaySession();
    restored.loadJSON(original);
    assert.equal(restored.inspectCulture().enabled, false, 'Raw save loading preserves historical rules');
    useFjordCulturalOccasions(restored);
    assert.equal(restored.gatheringOffer('communal_ceremony').allowed, true);
    assert.equal(restored.inspectCulture().supportCount, 0);
    const adopted = restored.saveJSON();
    useFjordCulturalOccasions(restored);
    assert.equal(restored.saveJSON(), adopted);
    restored.loadJSON(adopted);
    assert.equal(restored.inspectCulture().enabled, true);
    assert.equal(legacy.saveJSON(), original);
});

test('default live Fjord hearth adoption preserves new and restored campaign facts and paid fire', () => {
    const { newFjordScenario, useFjordCommunityHearth } = load('../src/fjord-play/FjordScenario.ts');
    const { GameplaySession } = load('../src/gameplay-lab/GameplaySession.ts');
    const fresh = newFjordScenario(32);
    const legacy = new GameplaySession(32);
    legacy.command({ type: 'SetCampfire', lit: true });
    legacy.command({ type: 'AdvanceTicks', ticks: 75 });
    const restored = new GameplaySession();
    restored.loadJSON(legacy.saveJSON());

    for (const session of [fresh, restored]) {
        const original = session.saveJSON();
        const before = session.snapshot();
        assert.equal(before.communityHearth, undefined, 'Raw creation and restore retain their rules');
        useFjordCommunityHearth(session, false);
        assert.equal(session.saveJSON(), original, 'Diagnostics and rollback do not adopt');
        useFjordCommunityHearth(session);
        const after = session.snapshot();
        assert.equal(after.communityHearth.tier, 0);
        assert.deepEqual(after.communityHearth.enabledAt, before.time);
        assert.equal(after.communityHearth.coverage.heatedTicks, 0);
        for (const key of ['stocks', 'time', 'rngState', 'campfire', 'personas', 'buildings', 'world'])
            assert.deepEqual(after[key], before[key], key + ' is preserved');
        assert.deepEqual(after.events.slice(0, -1), before.events);
        assert.equal(after.events.at(-1).type, 'CommunityHearthEnabled');
        const adopted = session.saveJSON();
        useFjordCommunityHearth(session);
        assert.equal(session.saveJSON(), adopted);
    }
});

test('default hearth adoption preserves both paid upgrade tiers exactly across reload', () => {
    const { useFjordCommunityHearth } = load('../src/fjord-play/FjordScenario.ts');
    const { GameplaySession } = load('../src/gameplay-lab/GameplaySession.ts');
    const core = load('../src/simulation/SimulationCore.ts');
    const session = new GameplaySession();
    session.loadJSON(core.serializeState(core.createCampaign(32, { initialMaterials: 100 })));
    session.command({ type: 'SetCampfire', lit: true });
    useFjordCommunityHearth(session);
    const placement = { x: 4, z: 8, rotation: Math.PI, worldId: 'review-world' };
    for (const [expectedTier, quotedMaterials] of [[0, 15], [1, 30]]) {
        session.command({ type: 'UpgradeCommunityHearth', expectedTier, quotedMaterials, placement });
        session.command({ type: 'AdvanceTicks', ticks: 25 });
        const saved = session.saveJSON();
        const restored = new GameplaySession();
        restored.loadJSON(saved);
        useFjordCommunityHearth(restored);
        useFjordCommunityHearth(restored, false);
        assert.equal(restored.saveJSON(), saved, 'Paid tier, fuel, operation and receipts remain exact');
        assert.equal(restored.snapshot().communityHearth.tier, expectedTier + 1);
    }
});
