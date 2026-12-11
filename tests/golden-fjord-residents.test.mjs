import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Box3, Vector3 } from 'three';
import { load } from './load-source.mjs';

const { defaultDNA } = load('../src/characters/CharacterDNA.ts');
const { founderFacialIdentity, facialAxes } = load('../src/characters/FacialIdentity.ts');
const { GoldenHumanFactory } = load('../src/characters/golden/GoldenHumanFactory.ts');
const { CulturalMotion } = load('../src/characters/CulturalMotion.ts');
const { fjordWardrobePresentation } = load('../src/fjord-play/FjordWardrobe.ts');
const factory = new GoldenHumanFactory();

function resident(age, sex, status = {}) {
    return { kind: 'persona', dna: { ...defaultDNA(), age, sex, seed: 51684 },
        status: { living: true, ...status } };
}
const headPositions = actor => actor.figure.studyHead.study.meshes.head.geometry.attributes.position.array.slice();

function standingMeasurements(actor) {
    const f = actor.figure, skull = f.studyHead.study.meshes.head;
    f.update(0, 'fit');
    actor.root.updateMatrixWorld(true);
    const crown = new Box3().setFromObject(skull, true).max.y;
    const sole = new Box3().setFromObject(f.meshes.body, true).min.y;
    const chin = skull.localToWorld(new Vector3().fromArray(skull.geometry.userData.landmarks.chinBase[0])).y;
    const neck = f.studyHead.join, rim = neck.geometry.userData.sourceIndices.indexOf(0);
    const collar = neck.localToWorld(neck.getVertexPosition(rim, new Vector3())).y;
    return { stature: crown - sole, heads: (crown - sole) / (crown - chin), neckToBody: (chin - collar) / (collar - sole) };
}

test('the saved adult woodworker fits adult proportions in the world and portrait, including headgear', async () => {
    const { reconstructState } = load('../src/simulation/SimulationCore.ts');
    const { projectResidentAppearance } = load('../src/characters/ResidentAppearance.ts');
    const save = JSON.parse(readFileSync(new URL('../docs/qa/three-r187-323/fixtures/marsh.json', import.meta.url)));
    const state = reconstructState(JSON.stringify(save.fjord.campaign));
    const person = state.personas['founder-2'];
    assert.equal(person.name, 'Lempi');
    const { dna, face } = projectResidentAppearance(state, person.id);
    const presentation = fjordWardrobePresentation({ kind: 'persona', dna, status: { living: true, occupation: person.occupation } });
    const live = await factory.createWorld(dna, undefined, face, undefined, presentation);
    const portrait = await factory.create(dna, undefined, presentation, face);
    try {
        const m = standingMeasurements(live);
        assert.ok(m.heads > 7.3 && m.heads < 7.5, 'Actual crown-to-chin geometry on Lempi');
        assert.ok(Math.abs(m.neckToBody - .04481) < .0001, 'Keep the fitted chin-to-collar length relative to the body');
        assert.ok(Math.abs(m.stature - live.root.userData.universalHumanProfile.height) < 1e-6);
        assert.deepEqual(standingMeasurements(portrait), m);
        const skull = live.rigView.scalp, original = headPositions(live);
        live.figure.setHeadwear('iron-helmet');
        assert.equal(live.figure.headwearMesh.parent, skull.parent);
        assert.deepEqual(standingMeasurements(live), m);
        assert.deepEqual(headPositions(live), original);
    } finally { live.dispose(); portrait.dispose(); }
});

test('reviewed child proportions grow smoothly into adult proportions across the game age boundary', async () => {
    const reviewed = new Map([[4, 4.58], [8, 4.91], [12, 5.32]]);
    let previous = 0;
    for (const age of [4, 8, 12, 13, 14, 15, 16, 17, 18]) {
        const { dna } = resident(age, 'female');
        const actor = await factory.createWorld(dna);
        try {
            const { heads } = standingMeasurements(actor);
            if (reviewed.has(age)) assert.ok(Math.abs(heads - reviewed.get(age)) < .05);
            assert.ok(heads > previous && (age <= 12 || heads - previous < .65), `age ${age}: ${heads} head lengths`);
            if (age === 18) assert.ok(heads > 7.25 && heads < 7.75);
            previous = heads;
        } finally { actor.dispose(); }
    }
});

test('world and archived residents reconstruct the same saved face and body at each life stage', async () => {
    for (const [age, sex] of [[0, 'male'], [4, 'male'], [8, 'female'], [12, 'male'],
        [16, 'female'], [32, 'male'], [38, 'female'], [75, 'male'], [82, 'female']]) {
        const entity = resident(age, sex);
        const face = founderFacialIdentity(entity.dna.seed);
        const presentation = fjordWardrobePresentation(entity);
        const save = JSON.stringify([entity, face, presentation]);
        const live = await factory.createWorld(entity.dna, undefined, face, undefined, presentation);
        const archived = await factory.create(entity.dna, undefined, presentation, face);
        try {
            assert.equal(live.root.userData.bodySource, 'fjordside-golden-bodyfit-v17');
            assert.equal(live.root.userData.goldenOutfit, archived.root.userData.goldenOutfit);
            assert.deepEqual(headPositions(live), headPositions(archived));
            assert.equal(live.figure.height, live.root.userData.universalHumanProfile.height);
            assert.equal(live.figure.profile.age, age);
            if (age >= 18) {
                const { heads } = standingMeasurements(live);
                assert.ok(heads >= 7.25 - 1e-6 && heads <= 7.75 + 1e-6);
            }
            if (age < 16) assert.equal(live.figure.wardrobe.id, 'child');
            if (age === 4) assert.notEqual(live.figure.studyHead.study.recipe.hairStyle, 'none');
            assert.equal(live.clips.length, 20);
            assert.equal(live.root.userData.clip, 'Idle_11');
            for (const clip of live.clips) {
                live.sampleAnimation(clip.name, clip.duration / 2);
                assert.ok(live.rigView.hand('R').toArray().every(Number.isFinite));
            }
            assert.equal(JSON.stringify([entity, face, presentation]), save);
        } finally { live.dispose(); archived.dispose(); }
    }
});

test('each inherited face measurement changes actual vertices while the entity and its topology persist', async () => {
    const { dna } = resident(32, 'female'), face = founderFacialIdentity(dna.seed);
    const actor = await factory.createWorld(dna, undefined, face);
    const root = actor.root, original = headPositions(actor);
    try {
        for (const key of facialAxes) {
            const changed = { ...face, axes: { ...face.axes, [key]: face.axes[key] > 0 ? -1 : 1 } };
            actor.applyDNA(dna, undefined, { face: changed });
            const positions = headPositions(actor);
            assert.equal(positions.length, original.length);
            assert.notDeepEqual(positions, original, key);
        }
        actor.applyDNA(dna, undefined, { face });
        assert.deepEqual(headPositions(actor), original);
        assert.equal(actor.applyDNA(dna, undefined, { face }), true);
        assert.equal(actor.root, root);
    } finally { actor.dispose(); }
});

test('world head and neck use the same shadow reception after a resident is rebuilt', async () => {
    const entity = resident(34, 'male', { occupation: 'hunter' });
    const presentation = fjordWardrobePresentation(entity);
    const world = await factory.createWorld(entity.dna, undefined, undefined, undefined, presentation);
    const studio = await factory.create(entity.dna, undefined, presentation);
    function checkWorld() {
        const { parts, join } = world.figure.studyHead;
        assert.ok(parts.length > 0);
        assert.ok([...parts, join].every(mesh => !mesh.receiveShadow && mesh.castShadow));
        assert.equal(world.figure.headwearMesh.castShadow, true);
        assert.equal(world.figure.meshes.body.receiveShadow, true);
    }
    try {
        checkWorld();
        assert.equal(studio.rigView.scalp.receiveShadow, true);
        assert.deepEqual(headPositions(world), headPositions(studio));
        const original = world.figure;
        world.applyDNA({ ...entity.dna, age: 48 });
        assert.notEqual(world.figure, original);
        checkWorld();
    } finally { world.dispose(); studio.dispose(); }
});

test('the fisher carries the actual rod with its hook below the tip', async () => {
    const entity = resident(34, 'female', { occupation: 'fisher' });
    const actor = await factory.createWorld(entity.dna, undefined, undefined, undefined, fjordWardrobePresentation(entity));
    try {
        const rod = actor.figure.handheldMeshes.find(mesh => mesh.userData.handheldId === 'fisher');
        assert.ok(rod);
        assert.equal(rod.parent, actor.figure.joints.Hand_R);
        const source = JSON.parse(readFileSync(new URL('../src/characters/golden/v17/game-source/handheld-meshes.json', import.meta.url))).items.fisher.parts[0];
        const shaft = new Vector3().fromArray(source.axis).normalize();
        const lineSide = new Vector3().fromArray(source.sourceFront).cross(shaft).normalize();
        const positions = rod.geometry.attributes.position;
        function farthest(direction) {
            let distance = -Infinity, index;
            const point = new Vector3();
            for (let i = 0; i < positions.count; i++) {
                const projection = point.fromBufferAttribute(positions, i).dot(direction);
                if (projection > distance) { distance = projection; index = i; }
            }
            return new Vector3().fromBufferAttribute(positions, index);
        }
        const tip = farthest(shaft), hook = farthest(lineSide);
        const grip = new Vector3().fromArray(source.actualGrip).sub(new Vector3().fromArray(source.grip));
        for (const pose of ['Idle', 'Walking', 'Running', 'Doze']) {
            for (const fraction of [0, .25, .5, .75]) {
                actor.sampleAnimation(pose, 0);
                actor.sampleAnimation(pose, actor.duration * fraction);
                const upper = rod.localToWorld(tip.clone());
                const lower = rod.localToWorld(hook.clone());
                const hand = rod.localToWorld(grip.clone());
                assert.ok(upper.y > hand.y && lower.y < upper.y - .1, `${pose} at ${fraction}`);
                assert.ok(hand.distanceTo(actor.rigView.hand('R')) < 1e-6);
            }
        }
    } finally { actor.dispose(); }
});

test('occupation, expedition gear and canonical encounter poses share one rig and preserve inventory', async () => {
    const equipment = { weapon: 'ironSpear', shield: 'ironShield', headgear: 'ironHelmet', bodyArmor: 'ironBodyArmor' };
    const entity = resident(34, 'male', { occupation: 'hunter', equipment });
    const saved = structuredClone(entity), atHome = fjordWardrobePresentation(entity);
    const actor = await factory.createWorld(entity.dna, undefined, undefined, undefined, atHome);
    const body = actor.figure;
    try {
        assert.equal(body.wardrobe.id, 'hunter');
        assert.equal(body.handheld.left.id, 'hunter');
        const hunting = body.handheldMeshes.filter(mesh => mesh.userData.gameModule === 'equipment/occupation-hunter');
        assert.ok(hunting.length >= 3);
        actor.setOccupationToolsVisible(false);
        assert.ok(hunting.every(mesh => !mesh.visible));
        actor.setOccupationToolsVisible(true);
        assert.ok(hunting.every(mesh => mesh.visible));
        const mission = { ...entity, status: { ...entity.status, expedition: 'party' } };
        await factory.equip(actor, fjordWardrobePresentation(mission));
        assert.equal(actor.figure, body);
        assert.equal(body.headwear.id, 'iron-helmet');
        assert.equal(body.armor.id, 'iron');
        assert.equal(body.handheld.right.id, 'iron-spear');
        assert.equal(body.handheld.left.id, 'iron-shield');
        const encounter = {key:'recorded', action:'spear', startedAt:10, durationTicks:6, tick:13, hasShield:true, hasSpear:true};
        assert.equal(actor.sampleEncounterPose(encounter), true);
        const hand = actor.rigView.hand('R').toArray();
        actor.sampleEncounterPose(encounter);
        assert.deepEqual(actor.rigView.hand('R').toArray(), hand);
        const culture = new CulturalMotion(() => assert.fail('The resident already owns its retargeted clips'));
        try {
            assert.equal(await culture.play(actor, 'Gathering_Applause', {eventId:'gathering',visible:true}), true);
            actor.update(.2);
            assert.equal(actor.root.userData.clip, 'Gathering_Applause');
            actor.update(actor.duration * 2);
            assert.equal(actor.root.userData.clip, 'Idle_11');
        } finally { culture.dispose(); }
        const figure = actor.figure;
        actor.applyDNA({...entity.dna, age: 47});
        assert.notEqual(actor.figure, figure);
        assert.equal(actor.figure.handheld.left.id, 'iron-shield');
        assert.deepEqual(entity, saved);
    } finally { actor.dispose(); }
});
