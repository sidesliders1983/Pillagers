import { Camera, Color, UniformsLib, UniformsUtils, Vector3 } from 'three';
import { ReferenceWater, REFERENCE_WATER_DEFAULTS } from '../water/ReferenceWater';
import { lightingConfig } from '../config/lightingConfig';
import { presentationProfiles } from '../config/PresentationQuality';
import type { WorldLighting } from '../core/WorldLighting';
import type { DirectionalAtmosphere } from './DirectionalAtmosphere';
import { UnifiedWaterLighting } from './UnifiedWaterLighting';

/** Approved water with native world atmosphere; the wave/detail implementation is unchanged. */
export class FjordsideWater {
    readonly surface: ReferenceWater;
    readonly mesh: ReferenceWater['mesh'];
    private readonly sunDirection = new Vector3();
    private readonly solarColor = new Color();
    private time = 0;
    private unified?: UnifiedWaterLighting;
    private studyBase?: { deep: Color; shallow: Color };

    constructor(level: number, center: { x: number; z: number }, quality: 'standard' | 'low',
        atmosphere?: DirectionalAtmosphere, atmosphereWater = false) {
        this.surface = new ReferenceWater({
            size: 80, extent: 2000, level,
            quality: presentationProfiles[quality].waterQuality,
        });
        this.mesh = this.surface.mesh;
        this.mesh.position.set(center.x, level, center.z);
        // Stock fog joins the sparse horizon to the existing atmosphere without changing the waves.
        const material = this.mesh.material;
        if (atmosphereWater) this.studyBase = {
            deep: material.uniforms.uDeepColor.value.clone(), shallow: material.uniforms.uShallowColor.value.clone(),
        };
        material.fog = true;
        Object.assign(material.uniforms, UniformsUtils.clone(UniformsLib.fog));
        material.vertexShader = '#include <fog_pars_vertex>\n' + material.vertexShader;
        material.vertexShader = material.vertexShader.replace(
            'gl_Position = projectionMatrix * viewMatrix * worldPosition;',
            'vec4 mvPosition = viewMatrix * worldPosition;\n' +
            'gl_Position = projectionMatrix * mvPosition;\n#include <fog_vertex>');
        material.fragmentShader = '#include <fog_pars_fragment>\n' + material.fragmentShader;
        material.fragmentShader = material.fragmentShader.replace(
            '#include <colorspace_fragment>',
            '#include <colorspace_fragment>\n#include <fog_fragment>');
        if (atmosphere) {
            this.unified = new UnifiedWaterLighting(material, atmosphere, quality);
            this.mesh.receiveShadow = true;
        }
    }

    setQuality(quality: 'low' | 'standard') {
        this.surface.setQuality(presentationProfiles[quality].waterQuality);
        this.unified?.setQuality(quality);
    }

    update(time: number, lighting?: WorldLighting, camera?: Camera) {
        this.time = time;
        this.surface.update(time, camera);
        if (lighting) {
            if (this.studyBase) {
                const { uDeepColor, uShallowColor } = this.mesh.material.uniforms;
                lighting.applyAtmosphereWater(uDeepColor.value, uShallowColor.value, this.studyBase.deep, this.studyBase.shallow);
            }
            // Copy the shared, smoothly presented sun into existing uniforms without frame allocations.
            if (!lighting.copySeasonalSolarLight(this.sunDirection, this.solarColor)) {
                this.sunDirection.copy(lighting.directional.position).sub(lighting.directional.target.position);
                this.solarColor.copy(lighting.directional.color);
            }
            this.surface.setLighting({
                sunDirection: this.sunDirection,
                sunColor: this.solarColor,
                skyColor: lighting.skyColor,
                intensity: lighting.ambient.intensity / lightingConfig.day.ambient,
            });
            this.unified?.update(lighting);
        }
    }

    describe() {
        return {
            source: 'reference-water', ...this.surface.getStats(), time: this.time,
            sunlight: this.unified ? 'unified-v1' : 'baseline',
            level: this.mesh.position.y, center: { x: this.mesh.position.x, z: this.mesh.position.z },
            denseSize: 80, extent: 2000,
            parameters: {
                waveAmplitude: REFERENCE_WATER_DEFAULTS.waveAmplitude,
                waveSpeed: REFERENCE_WATER_DEFAULTS.waveSpeed,
                detailStrength: REFERENCE_WATER_DEFAULTS.detailStrength,
            },
        };
    }

    dispose() { this.surface.dispose(); }
}
