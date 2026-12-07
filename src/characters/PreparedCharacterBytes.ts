import type { ModuleBindingV2 } from './BodyFitAdapter';
import { assetDigest } from './AssetDigest';
import { preparedCharacterCatalog } from './PreparedCharacterCatalog';
import { characterAsync, type CharacterPreparationObserver } from './CharacterPreparation';
import { unpackPreparedBytes } from '../core/PreparedBytes';

/** The catalog binds each compressed publication to the unchanged original asset identity. */
export async function verifiedCharacterBytes(url: string, originalSha256: string,
    observe?: CharacterPreparationObserver, kind: 'source' | 'binding' = 'source', read: typeof fetch = fetch) {
    const originalPath = url.split('?')[0];
    const entry = preparedCharacterCatalog.entries.find(value => value.originalPath === originalPath);
    if (entry && entry.originalSha256 !== originalSha256)
        throw new Error('Prepared character source is stale: ' + originalPath);
    const path = entry ? entry.path + '?v=' + entry.sha256.slice(0, 12) : url;
    const resource = path.split('?')[0];
    const bytes = await characterAsync(observe, kind + '-fetch-read', async () => {
        const response = await read(path);
        if (!response.ok) throw new Error(`Could not load Meshy asset (HTTP ${response.status}): ` + resource);
        return response.arrayBuffer();
    }, resource);
    const expected = entry?.sha256 ?? originalSha256;
    if ((entry && bytes.byteLength !== entry.bytes) ||
        await characterAsync(observe, kind + '-digest', () => assetDigest(bytes), resource) !== expected)
        throw new Error('Meshy asset bytes differ from the frozen identity: ' + resource);
    if (!entry) return bytes;
    return characterAsync(observe, kind + '-unpack', () => unpackPreparedBytes(bytes, entry.originalBytes), resource);
}

/** The indexed sidecars store independent anchors and weights for each body LOD.
 * Decode only the metadata and active correspondence table after digest verification. */
export function parseCharacterBinding(bytes: ArrayBuffer, sha256: string, lod: number): ModuleBindingV2 {
    const decoder = new TextDecoder();
    const entry = preparedCharacterCatalog.entries.find(item => item.originalSha256 === sha256);
    if (entry && 'bindingLods' in entry) {
        const {prefixEnd, suffixStart, values} = entry.bindingLods;
        const selected = values[lod];
        if (selected) {
            const data = new Uint8Array(bytes);
            const binding = JSON.parse(decoder.decode(data.subarray(0, prefixEnd)) +
                decoder.decode(data.subarray(suffixStart))) as ModuleBindingV2;
            binding.lods[lod] = JSON.parse(decoder.decode(data.subarray(selected[0], selected[1])));
            return binding;
        }
    }
    const binding = JSON.parse(decoder.decode(bytes)) as ModuleBindingV2;
    if (!binding.precomputedNative && binding.lods?.[lod]) binding.lods = {[lod]: binding.lods[lod]};
    return binding;
}
