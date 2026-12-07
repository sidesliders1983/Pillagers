import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { validateMerchantBoat } from '../scripts/validate-merchant-boat.mjs';
import { merchantGeometryHash } from '../scripts/merchant-boat-tools.mjs';
import { terrainIO } from '../scripts/terrain-io.mjs';

test('the merchant knarr retains its full measured hull and fits the mobile asset budget', async () => {
    const checked = await validateMerchantBoat();
    assert.ok(checked.bytes < 700000);
    assert.equal(checked.triangles, 13051);
    assert.equal(checked.texturePixelsRGBA, 1048576);
    assert.deepEqual((await readdir('public/game-assets/merchant')).sort(), ['knarr.glb', 'manifest.json']);
});

test('changed merchant bytes cannot be accepted under the source identity', async () => {
    const bytes = Buffer.from(await readFile('public/game-assets/merchant/knarr.glb'));
    bytes[bytes.length - 1] ^= 1;
    await assert.rejects(validateMerchantBoat({ read: path => path.endsWith('knarr.glb') ? bytes : readFile(path) }),
        /identity changed/);
});

test('the source geometry guard detects edited hull points independently of encoded file size', async () => {
    const io = await terrainIO();
    const doc = await io.readBinary(await readFile('public/game-assets/merchant/knarr.glb'));
    const before = merchantGeometryHash(doc);
    const position = doc.getRoot().listMeshes()[0].listPrimitives()[0].getAttribute('POSITION');
    const values = position.getArray().slice();
    values[0] += .02;
    position.setArray(values);
    assert.notEqual(merchantGeometryHash(doc), before);
});
