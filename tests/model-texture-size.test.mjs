import test from 'node:test';
import assert from 'node:assert/strict';
import {Group, Mesh, MeshStandardMaterial, Texture} from 'three';
import {load} from './load-source.mjs';

const {sizeModelTextures} = load('../src/core/ModelTextureSize.ts');

test('world model maps share their resized image and preserve small maps and failed decodes', async () => {
    const previous = {ImageBitmap: globalThis.ImageBitmap, createImageBitmap: globalThis.createImageBitmap};
    class Bitmap {
        constructor(width, height) { this.width = width; this.height = height; this.closed = false; }
        close() { this.closed = true; }
    }
    const large = new Bitmap(2048, 1024), small = new Bitmap(32, 32), failed = new Bitmap(1024, 1024);
    const diffuse = new Texture(large), normal = new Texture(large), mask = new Texture(small), roughness = new Texture(failed);
    const scene = new Group();
    scene.add(new Mesh(undefined, new MeshStandardMaterial({map: diffuse, normalMap: normal,
        alphaMap: mask, roughnessMap: roughness})));
    const calls = [];
    globalThis.ImageBitmap = Bitmap;
    globalThis.createImageBitmap = async (original, options) => {
        calls.push(original);
        if (original === failed) throw new Error('Unsupported resize');
        assert.equal(options.colorSpaceConversion, 'none');
        assert.equal(options.premultiplyAlpha, 'none');
        return new Bitmap(options.resizeWidth, options.resizeHeight);
    };
    try {
        await sizeModelTextures(scene, 512);
        assert.equal(calls.length, 2);
        assert.equal(diffuse.image, normal.image);
        assert.deepEqual([diffuse.image.width, diffuse.image.height], [512, 256]);
        assert.equal(large.closed, true);
        assert.equal(mask.image, small);
        assert.equal(roughness.image, failed);
        assert.equal(failed.closed, false);
    } finally {
        for (const [key, value] of Object.entries(previous)) {
            if (value === undefined) delete globalThis[key];
            else globalThis[key] = value;
        }
    }
});
