import { WebGLRenderer, SRGBColorSpace, ACESFilmicToneMapping } from 'three';
import { worldConfig } from '../config/worldConfig';
import { rendererQuality, type PresentationQuality } from '../config/PresentationQuality';

export function createRenderer(canvas: HTMLCanvasElement, initialQuality?: PresentationQuality) {
    // Multisampled color and depth surfaces are fixed for the lifetime of a WebGL context.
    // The Low campaign profile uses a single sample per pixel, including during preparation.
    const renderer = new WebGLRenderer({ canvas, antialias: rendererQuality.antialias && initialQuality !== 'low' });
    renderer.setPixelRatio(initialQuality ? rendererQuality.fjordInitialPixelRatio :
        Math.min(devicePixelRatio, rendererQuality.maximumPixelRatio));
    renderer.shadowMap.enabled = rendererQuality.shadowsEnabled;
    renderer.shadowMap.type = rendererQuality.shadowType;
    renderer.outputColorSpace = SRGBColorSpace;
    renderer.toneMapping = ACESFilmicToneMapping;
    renderer.toneMappingExposure = worldConfig.lighting.exposure;
    return renderer;
}
