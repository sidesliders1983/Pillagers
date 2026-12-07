import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { load } from './load-source.mjs';

const { BoxGeometry, DoubleSide, Group, Mesh, MeshBasicMaterial, OrthographicCamera,
    PerspectiveCamera, PlaneGeometry, Texture, Vector3 } =
    createRequire(import.meta.url)('three');
const { MerchantBoatLayer } = load('../src/fjord-play/MerchantBoatLayer.ts');
const visit = { id: 'merchant-1', profile: 'supply', arrivalTick: 10, departureTick: 100 };
const berth = {
    position: { x: 0, y: 0, z: 0 },
    rotation: 0,
    offshore: { x: 0, y: 0, z: 36 },
};

function deferred() {
    let resolve;
    const promise = new Promise(finish => { resolve = finish; });
    return { promise, resolve };
}

function boatSource() {
    const root = new Group();
    const geometry = new BoxGeometry(2, 2, 6);
    const texture = new Texture();
    let disposed = 0;
    let closed = 0;
    texture.image = { close: () => { closed++; } };
    const material = new MeshBasicMaterial({ map: texture });
    for (const resource of [geometry, material, texture]) {
        resource.addEventListener('dispose', () => { disposed++; });
    }
    const mesh = new Mesh(geometry, material);
    mesh.position.y = 1;
    root.add(mesh);
    return { root, released: () => ({ disposed, closed }) };
}

function screen(camera, viewport, x, y, z) {
    const point = new Vector3(x, y, z).project(camera);
    return {
        x: viewport.left + (point.x + 1) * viewport.width / 2,
        y: viewport.top + (1 - point.y) * viewport.height / 2,
    };
}

test('no visit, unsafe berth and disabled legacy trade do not load or expose a ship', async () => {
    let requests = 0;
    const layer = new MerchantBoatLayer('/', undefined, async () => {
        requests++;
        return boatSource().root;
    });
    try {
        await layer.sync(null, 'world:1', berth, 0);
        assert.equal(layer.inspect().state, 'absent');
        await layer.sync(visit, 'world:1', null, 10);
        assert.equal(layer.inspect().state, 'absent');
        await layer.sync(null, 'legacy', berth, 20);
        assert.equal(requests, 0);
        assert.equal(layer.root.children.length, 0);
        assert.equal(layer.inspect().selectable, false);
    } finally { layer.dispose(); }
});

test('a delayed shared source attaches only the latest world/visit pose and freezes when paused', async () => {
    const loading = deferred();
    const source = boatSource();
    let requests = 0;
    const layer = new MerchantBoatLayer('/', undefined, () => { requests++; return loading.promise; });
    try {
        await layer.sync(null, 'world:1', berth, 0);
        const pending = layer.sync(visit, 'world:1', berth, 10);
        assert.equal(layer.inspect().phase, 'arriving');
        layer.advance(.5, true);
        const moving = layer.inspect();
        assert.ok(moving.position.z < berth.offshore.z && moving.position.z > berth.position.z);
        layer.advance(100, false);
        assert.deepEqual(layer.inspect(), moving);
        const replacement = { ...visit, id: 'merchant-2', profile: 'craft' };
        const nextBerth = { ...berth, position: { x: 20, y: 2, z: 0 } };
        layer.reset();
        void layer.sync(replacement, 'world:2', nextBerth, 20);
        loading.resolve(source.root);
        await pending;
        assert.equal(requests, 1);
        assert.equal(layer.root.children.length, 1);
        assert.equal(layer.inspect().visitId, replacement.id);
        assert.equal(layer.inspect().phase, 'moored');
        assert.deepEqual(layer.inspect().position, nextBerth.position);
        assert.deepEqual(layer.root.children[0].position.toArray(), [20, 2, 0]);
        assert.equal(layer.root.children[0].children[0].geometry, source.root.children[0].geometry);
        assert.equal(layer.root.children[0].children[0].castShadow, true);
        await layer.sync(null, 'world:2', nextBerth, 100);
        assert.equal(layer.inspect().phase, 'departing');
        assert.equal(layer.inspect().selectable, false);
        layer.advance(100, true);
        assert.equal(layer.root.children.length, 0);
        assert.equal(layer.inspect().state, 'absent');
        await layer.sync(visit, 'world:3', berth, 20);
        assert.equal(requests, 1, 'A later valid visit reuses the scene-owned source');
        assert.equal(layer.root.children.length, 1);
        assert.deepEqual(source.released(), { disposed: 0, closed: 0 });
    } finally { layer.dispose(); }
    assert.deepEqual(source.released(), { disposed: 3, closed: 1 });
});

test('an expired or disposed delayed load cannot reattach a ghost boat and releases once', async () => {
    for (const ending of ['expired', 'disposed']) {
        const source = boatSource();
        const loading = deferred();
        let signal;
        const layer = new MerchantBoatLayer('/', undefined, (_base, requestedSignal) => {
            signal = requestedSignal;
            return loading.promise;
        });
        const pending = layer.sync(visit, 'world', berth, 10);
        if (ending === 'expired') {
            void layer.sync(null, 'world', berth, 100);
            layer.advance(100, true);
        } else {
            layer.dispose();
            assert.equal(signal.aborted, true);
            await pending;
        }
        loading.resolve(source.root);
        await pending;
        await Promise.resolve();
        assert.equal(layer.root.children.length, 0);
        assert.equal(layer.inspect().rendered, false);
        layer.dispose();
        layer.dispose();
        assert.deepEqual(source.released(), { disposed: 3, closed: 1 });
    }
});

test('a stalled request is bounded, cancellation releases a late decoder and failure does not retry each tick', async t => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const source = boatSource();
    const loading = deferred();
    let signal;
    let requests = 0;
    const layer = new MerchantBoatLayer('/', undefined, (_base, requestedSignal) => {
        requests++;
        signal = requestedSignal;
        return loading.promise;
    });
    try {
        const pending = layer.sync(visit, 'world', berth, 10);
        t.mock.timers.tick(15_000);
        await pending;
        assert.equal(signal.aborted, true);
        assert.equal(layer.inspect().state, 'unavailable');
        await layer.sync(visit, 'world', berth, 11);
        assert.equal(requests, 1);
        loading.resolve(source.root);
        await Promise.resolve();
        await Promise.resolve();
        assert.equal(layer.root.children.length, 0);
        assert.deepEqual(source.released(), { disposed: 3, closed: 1 });
    } finally { layer.dispose(); }
});

test('missing or mismatched public bytes leave trade accessible without a phantom selectable model', async () => {
    const originalFetch = globalThis.fetch;
    try {
        for (const status of [404, 200]) {
            let requests = 0;
            let url;
            globalThis.fetch = async path => {
                requests++;
                url = String(path);
                return new Response(new Uint8Array([0, 1, 2]), { status });
            };
            const layer = new MerchantBoatLayer('/prefix/');
            try {
                await layer.sync(visit, 'world', berth, 10);
                assert.equal(layer.inspect().state, 'unavailable');
                assert.equal(layer.inspect().selectable, false);
                assert.equal(layer.root.children.length, 0);
                await layer.sync(visit, 'world', berth, 11);
                assert.equal(requests, 1);
                assert.match(url, /^\/prefix\/game-assets\/merchant\/knarr\.glb\?v=[a-f0-9]{12}$/);
            } finally { layer.dispose(); }
        }
    } finally { globalThis.fetch = originalFetch; }
});

test('mouse and bounded touch picking respect exact foreground terrain, buildings and hidden ancestors', async () => {
    const source = boatSource();
    const layer = new MerchantBoatLayer('/', undefined, async () => source.root);
    const obstacle = new Group();
    const wall = new Mesh(new BoxGeometry(8, 8, 1), new MeshBasicMaterial());
    wall.position.set(0, 1, 10);
    obstacle.add(wall);
    try {
        await layer.sync(visit, 'world', berth, 10);
        const camera = new OrthographicCamera(-10, 10, 10, -10, .1, 100);
        camera.position.set(0, 1, 20);
        camera.lookAt(0, 1, 0);
        camera.updateMatrixWorld(true);
        const viewport = { left: 40, top: 60, width: 600, height: 600 };
        const center = screen(camera, viewport, 0, 1, 0);
        const left = screen(camera, viewport, -1, 1, 0);
        const pick = (x, pointer = 'mouse', roots = []) =>
            layer.pick(camera, x, center.y, viewport, roots, pointer);
        assert.equal(pick(center.x), true);
        assert.equal(pick(left.x - 12), false);
        assert.equal(pick(left.x - 12, 'touch'), true);
        assert.equal(pick(left.x - 35, 'touch'), false);
        assert.equal(pick(center.x, 'mouse', [obstacle]), false);
        assert.equal(pick(left.x - 12, 'touch', [obstacle]), false);
        obstacle.visible = false;
        assert.equal(pick(center.x, 'mouse', [obstacle]), true);
        obstacle.visible = true;
        wall.material.visible = false;
        assert.equal(pick(center.x, 'mouse', [obstacle]), true);
        wall.material.visible = true;
        wall.position.z = -10;
        assert.equal(pick(center.x, 'mouse', [obstacle]), true, 'Scenery behind the boat does not block it');
        layer.root.visible = false;
        assert.equal(pick(center.x), false);
        layer.root.visible = true;
        assert.equal(layer.pick(camera, center.x, center.y, { ...viewport, width: 0 }, []), false);
        assert.equal(layer.pick(camera, NaN, center.y, viewport, []), false);
        await layer.sync(null, 'world', berth, 100);
        assert.equal(pick(center.x), false, 'A departing ship cannot open an expired visit');
    } finally {
        layer.dispose();
        wall.geometry.dispose();
        wall.material.dispose();
    }
});

test('distant mouse and touch misses never traverse unrelated scene occluders', async () => {
    const source = boatSource();
    const layer = new MerchantBoatLayer('/', undefined, async () => source.root);
    try {
        await layer.sync(visit, 'world', berth, 10);
        const camera = new OrthographicCamera(-10, 10, 10, -10, .1, 100);
        camera.position.set(0, 1, 20);
        camera.lookAt(0, 1, 0);
        camera.updateMatrixWorld(true);
        let traversals = 0;
        const distantWorld = new Group();
        distantWorld.updateWorldMatrix = () => { traversals++; };
        const viewport = { left: 0, top: 0, width: 600, height: 600 };
        for (const pointer of ['mouse', 'touch']) {
            assert.equal(layer.pick(camera, 20, 20, viewport, [distantWorld], pointer), false);
        }
        assert.equal(traversals, 0);
    } finally { layer.dispose(); }
});

test('the actual water surface occludes submerged hull hits without blocking its visible sail and hull', async () => {
    const source = boatSource();
    source.root.children[0].position.y = 0;
    const layer = new MerchantBoatLayer('/', undefined, async () => source.root);
    const water = new Mesh(new PlaneGeometry(100, 100), new MeshBasicMaterial({ side: DoubleSide }));
    water.rotation.x = -Math.PI / 2;
    try {
        await layer.sync(visit, 'world', berth, 10);
        const camera = new PerspectiveCamera(45, 1, .1, 100);
        camera.position.set(0, 5, 20);
        camera.lookAt(0, 0, 0);
        camera.updateMatrixWorld(true);
        const viewport = { left: 0, top: 0, width: 600, height: 600 };
        for (const [height, expected] of [[.7, true], [-.7, false]]) {
            const point = screen(camera, viewport, 0, height, 3);
            assert.equal(layer.pick(camera, point.x, point.y, viewport, [], 'mouse'), true);
            assert.equal(layer.pick(camera, point.x, point.y, viewport, [water], 'mouse'), expected);
        }
    } finally {
        layer.dispose();
        water.geometry.dispose();
        water.material.dispose();
    }
});

test('disposal between decode resolution and ownership handoff releases the unclaimed source', async () => {
    const source = boatSource();
    const loading = deferred();
    const layer = new MerchantBoatLayer('/', undefined, () => loading.promise);
    const pending = layer.sync(visit, 'world', berth, 10);
    loading.resolve(source.root);
    await Promise.resolve();
    layer.dispose();
    await pending;
    assert.equal(layer.inspect().state, 'disposed');
    assert.equal(layer.root.children.length, 0);
    assert.deepEqual(source.released(), { disposed: 3, closed: 1 });
});
