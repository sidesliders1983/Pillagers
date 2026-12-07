import type {Mesh, Object3D, Texture} from 'three';

/** Resize each scene-owned decoded image once, before the first upload. The material slots,
 * texture transforms and colour-space metadata stay on their original textures. */
export async function sizeModelTextures(scene: Object3D, maxSize: number) {
    if (typeof createImageBitmap !== 'function') return;
    const textures = new Map<ImageBitmap | HTMLImageElement, Set<Texture>>();
    scene.traverse(node => {
        if (!(node as Mesh).isMesh) return;
        const material = (node as Mesh).material;
        for (const part of Array.isArray(material) ? material : [material]) {
            for (const value of Object.values(part)) {
                if (!value?.isTexture) continue;
                const texture = value as Texture;
                const image = texture.image;
                if (!(typeof ImageBitmap !== 'undefined' && image instanceof ImageBitmap)
                    && !(typeof HTMLImageElement !== 'undefined' && image instanceof HTMLImageElement)) continue;
                if (Math.max(image.width, image.height) <= maxSize) continue;
                let group = textures.get(image);
                if (!group) textures.set(image, group = new Set());
                group.add(texture);
            }
        }
    });
    for (const [image, group] of textures) {
        const scale = maxSize / Math.max(image.width, image.height);
        let reduced: ImageBitmap;
        try {
            reduced = await createImageBitmap(image, {
                resizeWidth: Math.max(1, Math.round(image.width * scale)),
                resizeHeight: Math.max(1, Math.round(image.height * scale)),
                resizeQuality: 'high', premultiplyAlpha: 'none', colorSpaceConversion: 'none',
            });
        } catch {
            // Browsers without bitmap-to-bitmap resizing can upload the original image.
            continue;
        }
        for (const texture of group) {
            texture.image = reduced;
            texture.needsUpdate = true;
        }
        if ('close' in image) image.close();
    }
}
