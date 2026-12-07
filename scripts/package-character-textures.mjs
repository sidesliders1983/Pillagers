import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';
import { digest, readGlb } from './model-texture-tools.mjs';

/** Store only the replacement pixels. All quality levels share a single copy of each mesh and rig. */
export async function packageCharacterTextures(publicDirectory, output, entries, maximumPixels) {
    const variants = {};
    const directory = 'game-assets/character-textures';
    await mkdir(join(output, directory), { recursive: true });
    for (const entry of entries.filter(value => value.originalPath.endsWith('.glb'))) {
        const original = await readFile(join(publicDirectory, entry.originalPath));
        assert.equal(digest(original), entry.originalSha256);
        const { document, binary } = readGlb(original);
        const chunks = [], images = [];
        let offset = 0;
        for (const [index, image] of (document.images ?? []).entries()) {
            const view = document.bufferViews[image.bufferView];
            assert.equal(view.buffer, 0, 'Expected embedded character image');
            const start = view.byteOffset ?? 0;
            const source = binary.subarray(start, start + view.byteLength);
            const { width, height } = await sharp(source).metadata();
            if (Math.max(width, height) <= maximumPixels) continue;
            const encoded = await sharp(source).resize({ width: maximumPixels, height: maximumPixels,
                fit: 'inside', withoutEnlargement: true }).webp({ lossless: true, effort: 4 }).toBuffer();
            chunks.push(encoded);
            images.push({ index, offset, length: encoded.length });
            offset += encoded.length;
        }
        if (!images.length) continue;
        const payload = Buffer.concat(chunks), sha256 = digest(payload);
        const path = '/' + directory + '/' + sha256.slice(0, 20) + '.bin';
        await writeFile(join(output, path), payload);
        variants[entry.originalSha256] = { path, sha256, bytes: payload.length, maximumPixels, images };
    }
    return variants;
}
