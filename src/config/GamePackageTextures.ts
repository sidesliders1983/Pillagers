import type { PresentationQuality } from './PresentationQuality';

declare const __FJORD_COMPACT_GAME__: boolean;

export const compactGameBuild = typeof __FJORD_COMPACT_GAME__ !== 'undefined' && __FJORD_COMPACT_GAME__;
export const compactPineScene = 'pine-large-low.gltf';
export const compactPinePixels = 512;

export const gameModelTextureSizes = {
    standard: { colour: 512, material: 256 },
    low: { colour: 256, material: 128 },
} as const;

export function modelTextureLabel(quality: PresentationQuality) {
    if (compactGameBuild)
        return gameModelTextureSizes[quality].colour + 'px';
    return quality === 'low' ? '512px' : 'Original';
}
