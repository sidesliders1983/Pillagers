import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { load } from './load-source.mjs';

const { Box3, BoxGeometry, Color, Group, Mesh, MeshStandardMaterial, Texture, Vector3 } = createRequire(import.meta.url)('three');
const { FjordEntities } = load('../src/fjord-play/FjordEntities.ts');
const { christmasTreeCandidates } = load('../src/fjord-play/ChristmasLights.ts');

test('Christmas mode follows inhabited windows and refits to a completed dwelling upgrade', async () => {
    const geometry = new BoxGeometry(4, 3, 5);
    geometry.translate(0, 1.5, 0);
    const material = new MeshStandardMaterial(), mask = new Texture();
    const models = {
        async create(entity) {
            const model = new Group(), house = new Group();
            house.name = entity.asset;
            house.position.y = .3;
            house.scale.setScalar(entity.asset === 'longhouse' ? 1.25 : 1);
            house.add(new Mesh(geometry, material));
            model.add(house);
            return model;
        },
        async reconcile() {},
        release() { return false; },
        boundsShape() { return ''; }
    };
    const layer = new FjordEntities(models, undefined, new Map([['homestead', mask], ['longhouse', mask]]));
    const entity = (inhabited, asset = 'homestead', level = 1) => ({
        kind: 'building', id: 'a', selectionKey: 'building:a', asset,
        transform: { x: 9, y: 1, z: 15, rotation: Math.PI / 3, scale: 1 },
        status: { inhabited, level }
    });
    const strings = () => layer.root.getObjectByName('christmas-lights:building:a');
    const bulbs = () => strings().children.find(child => child.isInstancedMesh);
    await layer.sync([entity(true)]);
    const bounds = layer.bounds('building:a');
    assert.equal(strings(), undefined);
    layer.setChristmasMode(true);
    assert.deepEqual(layer.bounds('building:a'), bounds);
    assert.equal(bulbs().castShadow, false);
    assert.ok(bulbs().instanceColor.count > 4);
    const blue = new Color();
    bulbs().getColorAt(3, blue);
    assert.ok(blue.b > .99 && blue.g < .15 && blue.r < .025);
    assert.equal(bulbs().material.toneMapped, false);
    const day = bulbs().material.color.r;
    layer.setHomeDarkness(1);
    const night = bulbs().material.color.r;
    for (const darkness of [0, .28, .74, 1]) {
        layer.setHomeDarkness(darkness);
        assert.ok(Math.abs((bulbs().material.color.r - day) / (night - day) - darkness) < 1e-8);
        assert.equal(layer.inspectHomeLighting()[0].darkness, darkness);
    }

    await layer.sync([entity(false)]);
    assert.equal(bulbs().material.color.r, day);
    assert.equal(layer.inspectHomeLighting()[0].intensity, 0);
    const old = bulbs();
    let disposed = false;
    old.addEventListener('dispose', () => { disposed = true; });
    await layer.sync([entity(true, 'longhouse', 2)]);
    assert.equal(strings(), undefined);
    assert.equal(disposed, true);
    for (let frame = 0; frame < 60; frame++) layer.updateConstruction(.1);
    const house = layer.root.getObjectByName('longhouse');
    layer.root.updateMatrixWorld(true);
    assert.deepEqual(strings().matrixWorld.elements, house.matrixWorld.elements);
    assert.notEqual(bulbs(), old);
    assert.equal(bulbs().material.color.r, night);

    await layer.sync([]);
    assert.equal(strings(), undefined);
    layer.setChristmasMode(false);
    assert.equal(layer.root.getObjectByName('christmas-lights'), undefined);
    layer.dispose();
    mask.dispose();
    material.dispose();
    geometry.dispose();
});

test('Christmas mode decorates both Hearth upgrades and tracks standing trees without changing their models', () => {
    const layer = new FjordEntities({});
    const key = 'kaykit-conifer-a@3,4';
    const bounds = new Box3(new Vector3(1, 2, 2), new Vector3(5, 8, 6));
    const shelter = new Group(), hall = new Group();
    shelter.position.set(1, 0, 0);
    hall.position.set(10, 3, 5);
    hall.rotation.y = Math.PI / 3;
    hall.scale.setScalar(.9);
    const site = anchor => ({ anchor, lit: true, layout: anchor === shelter ? 'gathering-shelter' : 'clan-hall' });
    const trees = new Map([[key, bounds]]);
    const hearth = () => layer.root.getObjectByName('christmas-lights:community-hearth');
    const tree = () => layer.root.getObjectByName('christmas-lights:tree:' + key);
    layer.setChristmasScenery(site(shelter), trees);
    assert.equal(hearth(), undefined);
    assert.equal(tree(), undefined);
    layer.setChristmasMode(true);
    layer.setChristmasScenery(site(shelter), trees);
    const firstHearth = hearth();
    const firstTree = tree();
    const bulbs = group => group.children.find(child => child.isInstancedMesh);
    assert.ok(bulbs(firstTree).count >= 12);
    const day = bulbs(firstTree).material.color.r;
    layer.setHomeDarkness(.6);
    assert.equal(bulbs(firstHearth).material, bulbs(firstTree).material);
    assert.ok(bulbs(firstHearth).material.color.r > day);
    layer.setChristmasScenery(site(hall), new Map([[key, bounds.clone()]]));
    assert.notEqual(hearth(), firstHearth);
    assert.equal(tree(), firstTree);
    layer.root.updateMatrixWorld(true);
    assert.deepEqual(hearth().matrixWorld.elements, hall.matrixWorld.elements);
    layer.setChristmasScenery(site(hall), new Map());
    assert.equal(tree(), undefined);
    assert.equal(hall.children.length, 0);
    layer.setChristmasMode(false);
    assert.equal(hearth(), undefined);
    layer.dispose();
});

test('Christmas tree selection stays near the settlement, bounded and stable as trees are cleared', () => {
    const conifer = (x, z) => ({ key: 'kaykit-conifer-a@' + x + ',' + z, x, z });
    const close = conifer(12, 0), crowded = conifer(13, 0), others = [
        conifer(-17, 0), conifer(0, 21), conifer(19, 20), conifer(35, 40)
    ];
    const trees = [conifer(0, 100), ...others, crowded, close, { key: 'kaykit-deciduous-a@1,2', x: 1, z: 2 }];
    const center = { x: 0, z: 0 };
    assert.deepEqual(christmasTreeCandidates(trees, center), [close, ...others.slice(0, 3)]);
    assert.deepEqual(christmasTreeCandidates(trees.filter(tree => tree !== close), center), [crowded, ...others.slice(0, 3)]);
});
