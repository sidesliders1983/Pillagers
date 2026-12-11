import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { load } from './load-source.mjs';

const { BoxGeometry, Group, Mesh, MeshStandardMaterial, Texture } = createRequire(import.meta.url)('three');
const { FjordEntities } = load('../src/fjord-play/FjordEntities.ts');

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
