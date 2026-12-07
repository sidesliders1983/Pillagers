import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {load} from './load-source.mjs';

const {fjordHumanFactory, MeshyHumanFactory} = load('../src/characters/MeshyHuman.ts');
const {generateCharacterDNA} = load('../src/characters/generateCharacterDNA.ts');

test('verified world residents share the same fitted garment buffers until the last wearer releases them', async () => {
    const previous = {fetch: globalThis.fetch, self: globalThis.self, createImageBitmap: globalThis.createImageBitmap};
    globalThis.self = globalThis;
    globalThis.createImageBitmap = async () => ({width: 512, height: 512, close() {}});
    globalThis.fetch = async url => String(url).startsWith('blob:') ? previous.fetch(url)
        : new Response(await readFile('public' + String(url).split('?')[0]));
    const humans = [];
    try {
        const factory = fjordHumanFactory('low');
        const shoes = 'garment/meshy-low-shoes-005', outfit = 'garment/meshy-grid-trial-001';
        const presentation = {hair: 'none', beard: 'none', outfit, shoes, equipment: 'none'};
        for (const seed of [32, 42]) {
            const dna = {...generateCharacterDNA(seed), age: 30};
            humans.push(await factory.create(dna, 2, undefined, presentation));
        }
        // Exercise the existing editable path as a reference for interleaved shoes,
        // densely indexed cloth, and the full four native influences.
        const reference = await new MeshyHumanFactory().create(humans[0].dna, 2, undefined, presentation);
        humans.push(reference);
        let disposed = 0;
        for (const asset of [shoes, outfit]) {
            const [a, b, expected] = humans.map(human => human.fit.modules.get(asset).children[0]);
            assert.equal(a.geometry, b.geometry, asset);
            for (const [name, attribute] of Object.entries(a.geometry.attributes)) {
                const source = expected.geometry.getAttribute(name);
                assert.equal(attribute.count, source.count);
                for (let vertex = 0; vertex < source.count; vertex++)
                    for (let component = 0; component < source.itemSize; component++)
                        assert.equal(attribute.getComponent(vertex, component), source.getComponent(vertex, component));
            }
            assert.deepEqual([...a.geometry.index.array], [...expected.geometry.index.array]);
            assert.notEqual(a.skeleton, b.skeleton);
            assert.notEqual(a.material, b.material);
            a.geometry.addEventListener('dispose', () => disposed++);
        }
        humans[0].dispose();
        assert.equal(disposed, 0);
        humans[1].sampleAnimation('Walk', .6);
        humans[1].dispose();
        assert.equal(disposed, 2);
    } finally {
        humans.forEach(human => human.dispose());
        for (const [key, value] of Object.entries(previous)) {
            if (value === undefined) delete globalThis[key];
            else globalThis[key] = value;
        }
    }
});
