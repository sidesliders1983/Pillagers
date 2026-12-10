import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js';
import {Vector3} from 'three';
import {load} from './load-source.mjs';

const {FjordWardrobe, fjordClothingSet, fjordClothingSets, fjordHairAsset, fjordHairAssets,
    fjordShortHairAssets, fjordHeadwearAsset, fjordToolAsset, fjordBeardAsset, fjordBeardAssets} = load('../src/fjord-play/FjordWardrobe.ts');
const {MeshyHumanFactory} = load('../src/characters/MeshyHuman.ts');
const {defaultDNA} = load('../src/characters/CharacterDNA.ts');
const {parseCharacterPresentation} = load('../src/characters/CharacterPresentation.ts');
const {validateModule} = load('../src/characters/AttachmentContract.ts');
const {characterAsset} = load('../src/characters/CharacterAssets.ts');
const tunic = 'garment/meshy-grid-trial-001';
const low = 'garment/meshy-low-shoes-005';
const high = 'garment/meshy-high-shoes-005';
const skirt = 'garment/meshy-long-skirt-005';
const shorts = 'garment/meshy-short-trousers-006';
const fisherman = ['garment/meshy-fisherman-tunic-009', 'garment/meshy-fisherman-trousers-009', 'garment/meshy-fisherman-shoe-009'];
const adult = {...defaultDNA(), age: 32};
const entity = (occupation = null, sex = 'male', age = 32) => ({
    kind: 'persona', id: 'resident-1', selectionKey: 'persona:resident-1',
    dna: {...adult, sex, age}, status: {living: true, occupation, sex, age},
});
const buffer = bytes => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
globalThis.self = globalThis;
globalThis.createImageBitmap = async () => ({width: 2048, height: 2048, close() {}});

function fixture(bindingHook = async () => {}) {
    const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    const requests = [];
    const factory = new MeshyHumanFactory(async url => {
        const path = url.split('?')[0];
        requests.push(path);
        return loader.parseAsync(buffer(await readFile('public' + path)), '');
    }, async url => {
        const path = url.split('?')[0];
        await bindingHook(path);
        return buffer(await readFile('public' + path));
    });
    const diagnostics = [];
    return {factory, requests, diagnostics,
        wardrobe: new FjordWardrobe(factory, message => diagnostics.push(message))};
}
function expectSet(human, set, ids, occupation = set.startsWith('farmer') ? 'farmer' : set === 'fisherman' ? 'fisher' : null) {
    assert.equal(human.root.userData.clothingSet.id, set);
    const hair = fjordHairAsset({kind: 'persona', dna: human.dna});
    const beard = fjordBeardAsset({kind: 'persona', dna: human.dna});
    const hat = fjordHeadwearAsset({kind: 'persona', dna: human.dna, status: {occupation}});
    const tool = fjordToolAsset({kind: 'persona', dna: human.dna, status: {occupation}});
    const expected = [...ids, ...[hair, beard, hat, tool].filter(id => id !== 'none')];
    assert.equal(human.root.userData.selectedAssets.beard, beard === 'none' ? null : beard);
    assert.equal(human.root.userData.selectedAssets.equipment, tool === 'none' ? null : tool);
    assert.equal(human.root.userData.selectedAssets.headwear, hat === 'none' ? null : hat);
    assert.deepEqual([...human.fit.modules.keys()].sort(), expected.slice().sort());
    assert.equal(human.root.userData.clothingSet.assets.hair, hair === 'none' ? null : hair);
    for (const [id, group] of human.fit.modules) {
        for (const mesh of group.children) {
            if (id === 'hair/manual-long-braided') {
                assert.equal(mesh.skeleton.bones.length, 50);
                human.fit.nativeSkeleton.bones.forEach((bone, index) =>
                    assert.equal(mesh.skeleton.bones[index], bone));
            } else assert.equal(mesh.skeleton, human.fit.nativeSkeleton);
        }
    }
}

test('Fjordplay selects explicit generic and farmer sets from canonical sex and occupation without mutating identity', () => {
    for (const sex of ['female', 'male']) {
        for (const occupation of [null, 'farmer', 'fisher', 'woodworker']) {
            const person = entity(occupation, sex);
            const original = structuredClone(person);
            const selected = fjordClothingSet(person);
            assert.equal(selected, occupation === 'fisher' ? 'fisherman' : occupation === 'farmer' ? sex === 'female' ? 'farmerFemale' : 'farmerMale' : 'generic');
            assert.deepEqual(person, original);
            assert.doesNotThrow(() => parseCharacterPresentation(fjordClothingSets[selected]));
        }
        assert.equal(fjordClothingSet(entity('farmer', sex, 17)), 'native');
        assert.notEqual(fjordClothingSet(entity('farmer', sex, 18)), 'native');
    }
    const female = entity('farmer', 'female');
    female.status.sex = 'male';
    assert.equal(fjordClothingSet(female), 'farmerFemale', 'Canonical DNA sex governs the clothing set');
    assert.equal(fjordClothingSet({...entity(), kind: 'cattle'}), 'native');
    assert.equal(fjordClothingSet({...entity(), dna: undefined}), 'native');
});

test('only an explicit ensemble without shoes can accept complementary footwear', () => {
    const full = characterAsset(tunic);
    assert.equal(full.metadata.includesFootwear, false);
    assert.doesNotThrow(() => validateModule(full.metadata));
    assert.doesNotThrow(() => parseCharacterPresentation(fjordClothingSets.generic));
    assert.throws(() => parseCharacterPresentation({...fjordClothingSets.generic, trousers: shorts}), /full outfit/);
    assert.throws(() => parseCharacterPresentation({...fjordClothingSets.generic, outfit: 'garment/meshy-tunic-trousers'}), /full outfit/);
    assert.throws(() => validateModule({...full.metadata, includesFootwear: 'false'}), /Separate footwear/);
    assert.throws(() => validateModule({...full.metadata, slot: 'upper'}), /Separate footwear/);
});

test('generic tunic and low shoes compose exact native masks, retain the chest and reuse cached equipment', async () => {
    const owner = fixture();
    const human = await owner.factory.createWorld(adult);
    try {
        await owner.wardrobe.reconcile(human, entity());
        expectSet(human, 'generic', [tunic, low]);
        human.sampleNativeNeutral();
        const geometry = human.fit.mesh.geometry;
        const used = new Set(geometry.index.array);
        const positions = geometry.getAttribute('position');
        let feet = 0, chest = 0;
        for (const vertex of used) {
            const point = new Vector3().fromBufferAttribute(positions, vertex).applyMatrix4(human.fit.encoding);
            if (point.y >= 0 && point.y < .15) feet++;
            if (point.y > 1.16 && point.y < 1.29 && Math.abs(point.x) < .12 && point.z > 0) chest++;
        }
        assert.equal(feet, 0, 'Native feet must not appear through the low shoes');
        assert.ok(chest > 0, 'The actual chest remains below the low tunic neckline');
        const loads = owner.requests.length, fitRuns = human.modules.fitRuns;
        await owner.wardrobe.reconcile(human, entity());
        assert.equal(owner.requests.length, loads);
        assert.equal(human.modules.fitRuns, fitRuns, 'An unchanged occupation does not refit clothing');
        for (const clip of ['Walking', 'Idle_02']) {
            human.sampleAnimation(clip, .75);
            for (const group of human.fit.modules.values()) for (const mesh of group.children) {
                const point = mesh.getVertexPosition(0, new Vector3());
                assert.ok(point.toArray().every(Number.isFinite));
            }
        }
        assert.deepEqual(owner.diagnostics, []);
    } finally {human.dispose();}
});

test('occupation, sex and adult-age changes update clothing on the same owned Human and restore native masks', async () => {
    const owner = fixture();
    const human = await owner.factory.createWorld(adult);
    const root = human.root, source = human.fit.sourceGeometry;
    try {
        for (const [person, set, ids] of [
            [entity(), 'generic', [tunic, low]],
            [entity('farmer', 'female'), 'farmerFemale', [skirt, low]],
            [entity('farmer', 'male'), 'farmerMale', [shorts, high]],
            [entity('farmer', 'male', 17), 'native', []],
            [entity('fisher', 'female', 18), 'fisherman', fisherman],
            [entity('fisher', 'male', 32), 'fisherman', fisherman],
            [entity('fisher', 'male', 17), 'native', []],
            [entity('hunter'), 'generic', [tunic, low]],
            [entity('smith'), 'generic', [tunic, low]],
            [entity('woodworker'), 'generic', [tunic, low]],
        ]) {
            human.applyDNA(person.dna);
            await owner.wardrobe.reconcile(human, person);
            expectSet(human, set, ids, person.status.occupation);
            assert.equal(human.root, root, 'Occupation changes preserve the resident model identity');
            if (set === 'native') assert.equal(human.fit.mesh.geometry, source);
            if (set.startsWith('farmer')) {
                assert.equal(human.root.userData.selectedAssets.outfit, null);
                assert.equal(human.root.userData.selectedAssets.top, null, 'Farmers keep their native undershirt');
            }
        }
        assert.deepEqual(owner.diagnostics, []);
    } finally {human.dispose();}
});

test('a slow previous occupation load cannot overwrite a newer farmer set', async () => {
    let release;
    const gate = new Promise(resolve => {release = resolve;});
    const owner = fixture(async path => {if (path.endsWith('/long-skirt.binding.json')) await gate;});
    const human = await owner.factory.createWorld({...adult, sex: 'female'});
    try {
        const old = owner.wardrobe.reconcile(human, entity('farmer', 'female'));
        human.applyDNA(entity('farmer', 'male').dna);
        await owner.wardrobe.reconcile(human, entity('farmer', 'male'));
        expectSet(human, 'farmerMale', [shorts, high]);
        release();
        await old;
        expectSet(human, 'farmerMale', [shorts, high]);
        assert.deepEqual(owner.diagnostics, []);
    } finally {release(); human.dispose();}
});

test('a failed garment load preserves the live body and can retry without creating a replacement resident', async () => {
    let fail = true;
    const owner = fixture(async path => {
        if (path.endsWith('/low-shoes.binding.json') && fail) {
            fail = false;
            throw new Error('Fixture binding unavailable');
        }
    });
    const human = await owner.factory.createWorld(adult);
    try {
        const body = human.fit.mesh;
        await owner.wardrobe.reconcile(human, entity());
        assert.equal(human.fit.mesh, body);
        assert.equal(human.isDisposed, false);
        assert.equal(owner.diagnostics.length, 1);
        await owner.wardrobe.reconcile(human, entity());
        expectSet(human, 'generic', [tunic, low]);
        assert.equal(human.fit.mesh, body);
    } finally {human.dispose();}
});

test('footwear body masks cannot change DNA height normalization or lift a resident off the ground', async () => {
    const owner = fixture();
    const human = await owner.factory.createWorld(adult);
    try {
        human.sampleAnimation('Idle_02', 0);
        human.root.updateMatrixWorld(true);
        const original = human.fit.mesh.matrixWorld.clone();
        for (const person of [entity(), entity('farmer', 'male')]) {
            await owner.wardrobe.reconcile(human, person);
            human.applyDNA(adult);
            human.sampleAnimation('Idle_02', 0);
            human.root.updateMatrixWorld(true);
            assert.ok(human.fit.mesh.matrixWorld.elements.every((value, index) =>
                Math.abs(value - original.elements[index]) < 1e-6),
            'The full source height is independent of the currently hidden foot triangles');
        }
    } finally {human.dispose();}
});

test('existing male hair variants are stable across occupation and age without consuming Core identity', () => {
    const variants = new Set();
    for (let seed = 0; seed < 40; seed++) {
        const person = entity();
        person.dna.seed = seed;
        const before = structuredClone(person);
        const selected = fjordHairAsset(person);
        assert.ok(fjordHairAssets.includes(selected));
        variants.add(selected);
        assert.deepEqual(person, before);
        assert.equal(fjordHairAsset({...person, status: {...person.status, occupation: 'farmer'}}), selected);
        assert.ok(fjordHairAssets.includes(fjordHairAsset({...person, dna: {...person.dna, sex: 'female', age: 85}})));
        assert.equal(fjordHairAsset({...person, dna: {...person.dna, age: 18}}), selected);
    }
    assert.equal(variants.size, 4);
    assert.equal(fjordHairAsset({...entity(), dna: undefined}), 'none');
    assert.equal(fjordHairAsset({...entity(), kind: 'cattle'}), 'none');
    assert.equal(fjordHairAsset(entity(null, 'male', 2)), 'none');
    assert.ok(fjordShortHairAssets.includes(fjordHairAsset(entity(null, 'male', 4))));
});

test('children keep the existing short-hair selection until adult bindings become eligible', () => {
    const {identitySample} = load('../src/characters/seededRandom.ts');
    for (let seed = 0; seed < 40; seed++) {
        const person = entity(null, 'male', 6);
        person.dna.seed = seed;
        const previous = fjordShortHairAssets[Math.floor(identitySample(seed, 'fjord.hair.short.variant') * 2)];
        for (const age of [6, 12, 17]) {
            assert.equal(fjordHairAsset({...person, dna: {...person.dna, age}}), previous);
        }
    }
});

test('both long hairstyles equip on male world residents across generic and farmer sets and survive aging', async () => {
    const owner = fixture();
    const human = await owner.factory.createWorld(adult);
    human.root.position.set(21, 3, -18);
    human.root.rotation.y = .7;
    try {
        for (const hair of ['hair/manual-long-braided', 'hair/manual-long-2']) {
            const person = entity();
            while (fjordHairAsset(person) !== hair) person.dna.seed++;
            for (const [occupation, sex, set, garments] of [
                [null, 'male', 'generic', [tunic, low]],
                ['farmer', 'male', 'farmerMale', [shorts, high]],
            ]) {
                person.status.occupation = occupation;
                person.dna.sex = sex;
                human.applyDNA(person.dna);
                await owner.wardrobe.reconcile(human, person);
                expectSet(human, set, garments);
                assert.equal(human.root.userData.selectedAssets.hair, hair);
                const mesh = human.fit.modules.get(hair).children[0];
                for (const [clip, time] of [['Idle_02', .6], ['Walking', .3], ['Walking', .8]]) {
                    human.sampleAnimation(clip, time);
                    human.root.updateMatrixWorld(true);
                    const head = human.fit.nativeSkeleton.bones[5].getWorldPosition(new Vector3());
                    for (let vertex = 0; vertex < mesh.geometry.attributes.position.count; vertex += 19) {
                        const point = mesh.localToWorld(mesh.getVertexPosition(vertex, new Vector3()));
                        assert.ok(point.toArray().every(Number.isFinite));
                        assert.ok(point.distanceTo(head) < .9, hair + ' detached from its translated resident');
                    }
                }
                const loads = owner.requests.length;
                const fitRuns = human.modules.fitRuns;
                await owner.wardrobe.reconcile(human, person);
                assert.equal(owner.requests.length, loads);
                assert.equal(human.modules.fitRuns, fitRuns);
            }
            const young = {...person, dna: {...person.dna, age: 17}};
            human.applyDNA(young.dna);
            await owner.wardrobe.reconcile(human, young);
            expectSet(human, 'native', []);
            assert.ok(fjordShortHairAssets.includes(human.root.userData.selectedAssets.hair));
            assert.equal(human.fit.nativeSkeleton.bones.length, 44);
            assert.ok(!human.fit.nativeSkeleton.bones[5].children.some(bone => bone.name.startsWith('Hair_')));
        }
        assert.deepEqual(owner.diagnostics, []);
    } finally {human.dispose();}
});

test('changing resident DNA on the same model updates its hair variant and retains outfit caching', async () => {
    const owner = fixture();
    const first = entity();
    const second = entity();
    while (fjordHairAsset(second) === fjordHairAsset(first)) second.dna.seed++;
    const human = await owner.factory.createWorld(first.dna);
    try {
        const root = human.root;
        await owner.wardrobe.reconcile(human, first);
        const firstHair = human.root.userData.selectedAssets.hair;
        human.applyDNA(second.dna);
        await owner.wardrobe.reconcile(human, second);
        assert.notEqual(human.root.userData.selectedAssets.hair, firstHair);
        expectSet(human, 'generic', [tunic, low]);
        assert.equal(human.root, root);
        const loadCount = owner.requests.length;
        const fitCount = human.modules.fitRuns;
        await owner.wardrobe.reconcile(human, second);
        assert.equal(owner.requests.length, loadCount);
        assert.equal(human.modules.fitRuns, fitCount);
        assert.deepEqual(owner.diagnostics, []);
    } finally {human.dispose();}
});


test('approved beards preserve DNA presence, derived sex and adult eligibility without mutating identity', () => {
    const {characterAppearance} = load('../src/characters/CharacterAppearance.ts');
    const styles = new Set();
    for (let seed = 0; seed < 200; seed++) {
        const person = entity('farmer');
        person.dna.seed = seed;
        const before = structuredClone(person);
        const selected = fjordBeardAsset(person);
        const present = characterAppearance(person.dna).beardStyle !== 'none';
        assert.equal(selected !== 'none', present);
        if (present) {
            assert.ok(fjordBeardAssets.includes(selected));
            styles.add(selected);
        }
        assert.deepEqual(person, before);
        for (const occupation of [null, 'fisher', 'hunter', 'smith', 'woodworker']) {
            assert.equal(fjordBeardAsset({...person, status: {...person.status, occupation}}), selected);
        }
        for (const age of [18, 60, 100]) {
            assert.equal(fjordBeardAsset({...person, dna: {...person.dna, age}}), selected);
        }
        assert.equal(fjordBeardAsset({...person, dna: {...person.dna, age: 17}}), 'none');
        assert.equal(fjordBeardAsset({...person, dna: {...person.dna, sex: 'female'}}), 'none');
        assert.equal(fjordBeardAsset({...person, dna: {...person.dna,
            morphology: {masculinity: .15, height: 1.4}}}), 'none');
    }
    assert.equal(styles.size, 4);
    assert.equal(fjordBeardAsset({...entity(), dna: undefined}), 'none');
    assert.equal(fjordBeardAsset({...entity(), kind: 'cattle'}), 'none');
});

test('all four beards equip on world residents, follow Head and reconcile aging and removal', async () => {
    const owner = fixture();
    const person = entity('fisher');
    const human = await owner.factory.createWorld(person.dna);
    const root = human.root;
    try {
        for (const beard of fjordBeardAssets) {
            person.dna.seed = 0;
            while (fjordBeardAsset(person) !== beard) person.dna.seed++;
            human.applyDNA(person.dna);
            await owner.wardrobe.reconcile(human, person);
            expectSet(human, 'fisherman', fisherman);
            assert.equal(human.root.userData.selectedAssets.beard, beard);
            const mesh = human.fit.modules.get(beard).children[0];
            assert.equal(mesh.material.map, null);
            const head = human.fit.nativeSkeleton.bones[5];
            const points = () => {
                human.root.updateMatrixWorld(true);
                return [0, 101, mesh.geometry.attributes.position.count - 1].map(vertex =>
                    head.worldToLocal(mesh.localToWorld(mesh.getVertexPosition(vertex, new Vector3()))));
            };
            human.sampleAnimation('Idle_02', .6);
            const reference = points();
            for (const time of [0, .3, .8, 1.1]) {
                human.sampleAnimation('Walking', time);
                points().forEach((point, index) => assert.ok(point.distanceTo(reference[index]) < 1e-5));
            }
            const loads = owner.requests.length, fitRuns = human.modules.fitRuns;
            await owner.wardrobe.reconcile(human, person);
            assert.equal(owner.requests.length, loads);
            assert.equal(human.modules.fitRuns, fitRuns);
            const elder = {...person, dna: {...person.dna, age: 85}};
            human.applyDNA(elder.dna);
            await owner.wardrobe.reconcile(human, elder);
            expectSet(human, 'fisherman', fisherman);
            assert.equal(human.root.userData.selectedAssets.beard, beard);
            const young = {...person, dna: {...person.dna, age: 17}};
            human.applyDNA(young.dna);
            await owner.wardrobe.reconcile(human, young);
            expectSet(human, 'native', []);
            assert.ok(!human.fit.modules.has(beard));
            assert.equal(human.root, root);
        }
        assert.deepEqual(owner.diagnostics, []);
    } finally {human.dispose();}
});


test('expedition residents use their neutral tunic without occupation hat or tools and recover their work outfit at home', () => {
    const { fjordWardrobePresentation } = load('../src/fjord-play/FjordWardrobe.ts');
    for (const sex of ['female', 'male']) for (const occupation of ['farmer', 'fisher', 'hunter', 'smith', 'woodworker']) {
        const home = entity(occupation, sex), before = structuredClone(home);
        const away = { ...home, status: { ...home.status, expedition: 'explore-1' } };
        const neutral = fjordWardrobePresentation(entity(null, sex));
        assert.deepEqual(fjordWardrobePresentation(away), neutral);
        assert.equal(fjordWardrobePresentation(away).headwear, 'none');
        assert.equal(fjordWardrobePresentation(away).equipment, 'none');
        assert.equal(fjordClothingSet(away), 'generic');
        assert.deepEqual(home, before);
        assert.deepEqual(fjordWardrobePresentation(home), fjordWardrobePresentation(before));
    }
});


test('the live wardrobe removes the entire occupation ensemble on departure and restores it at home', async () => {
    const owner = fixture(), person = entity('fisher', 'female');
    const human = await owner.factory.createWorld(person.dna);
    try {
        await owner.wardrobe.reconcile(human, person);
        expectSet(human, 'fisherman', fisherman);
        const root = human.root, hair = human.root.userData.selectedAssets.hair;
        await owner.wardrobe.reconcile(human, { ...person,
            status: { ...person.status, expedition: 'explore-1' } });
        expectSet(human, 'generic', [tunic, low]);
        assert.equal(human.root.userData.selectedAssets.headwear, null);
        assert.equal(human.root.userData.selectedAssets.equipment, null);
        assert.equal(human.root.userData.selectedAssets.hair, hair);
        assert.equal(human.root, root);
        assert.deepEqual(human.dna, person.dna);
        await owner.wardrobe.reconcile(human, person);
        expectSet(human, 'fisherman', fisherman);
        assert.deepEqual(owner.diagnostics, []);
    } finally { human.dispose(); }
});
