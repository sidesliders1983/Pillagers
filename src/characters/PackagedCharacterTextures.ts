import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { verifiedCharacterBytes } from './PreparedCharacterBytes';
import type { CharacterPreparationObserver } from './CharacterPreparation';

interface PackagedImages {
    path: string; sha256: string; bytes: number; maximumPixels: number;
    images: { index: number; offset: number; length: number }[];
}
declare const __FJORD_CHARACTER_IMAGES__: Record<string, PackagedImages>;

export function packagedImagesFor(originalSha256: string, maximumPixels?: number) {
    if (!maximumPixels || typeof __FJORD_CHARACTER_IMAGES__ === 'undefined') return;
    const variant = __FJORD_CHARACTER_IMAGES__[originalSha256];
    if (variant && variant.maximumPixels <= maximumPixels) return variant;
}

/** Replace the glTF images before the browser decodes them. Geometry, skins and animations
 * still come from the same verified source bytes as the Standard character. */
export async function parseWithPackagedImages(model: ArrayBuffer, variant: PackagedImages,
    observe?: CharacterPreparationObserver) {
    const images = await verifiedCharacterBytes(variant.path, variant.sha256, observe);
    if (images.byteLength !== variant.bytes) throw new Error('Incomplete packaged character images.');
    const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    const urls: string[] = [];
    loader.register(parser => {
        for (const { index, offset, length } of variant.images) {
            const image = parser.json.images[index];
            if (!image || !Number.isInteger(image.bufferView) || offset < 0 || offset + length > images.byteLength)
                throw new Error('Packaged character images do not match the model.');
            const blob = new Blob([new Uint8Array(images, offset, length)], { type: 'image/webp' });
            const uri = URL.createObjectURL(blob);
            urls.push(uri);
            delete image.bufferView;
            Object.assign(image, { uri, mimeType: 'image/webp' });
        }
        return { name: 'FjordPackagedCharacterImages' };
    });
    try { return await loader.parseAsync(model, ''); }
    finally { for (const url of urls) URL.revokeObjectURL(url); }
}
