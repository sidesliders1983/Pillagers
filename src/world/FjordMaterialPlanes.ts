import { MathUtils, type Color, type MeshStandardMaterial } from 'three';
import type { StudyMaterialFamily } from '../config/FjordAtmosphereStudy';

/** Native comparison in the terrain's existing vertex colour buffer. */
export function tintNativeTerrainPlane(color: Color, x: number, height: number, z: number, up: number) {
    const zone = .5 + .5 * Math.sin(x * .042 + z * .031);
    const upland = MathUtils.smoothstep(height, 6, 32);
    const plane = .55 * zone + .25 * upland + .20 * MathUtils.smoothstep(up, .38, .85);
    color.r *= MathUtils.lerp(.83, 1.24, plane);
    color.g *= MathUtils.lerp(.91, 1.11, plane);
    color.b *= MathUtils.lerp(1.09, .86, plane);
}

const ground = /* glsl */ `
    float zone = 0.5 + 0.5 * sin(dot(vStudyPlanePosition, vec2(0.042, 0.031)));
    float upland = smoothstep(5.0, 29.0, vStudyPlaneHeight);
    float ledge = smoothstep(0.38, 0.88, n.y);
    float plane = 0.53 * zone + 0.27 * upland + 0.20 * ledge;
    vec3 gain = mix(vec3(0.79, 0.91, 1.10), vec3(1.27, 1.13, 0.84), plane);
    // Remap the source albedo's value range while retaining its map and landmark detail.
    float value = dot(base, vec3(0.2126, 0.7152, 0.0722));
    vec3 broad = mix(base, base * (0.63 + 0.37 * inversesqrt(max(value, 0.045)) * 0.52), 0.48);
    return broad * gain;
`;

const facets = {
    canopy: /* glsl */ `
        vec3 gain = mix(vec3(0.82, 0.99, 1.11), vec3(1.28, 1.15, 0.86), plane);
        return base * gain * (0.96 + 0.10 * band);
    `,
    stone: /* glsl */ `
        vec3 gain = mix(vec3(0.83, 0.95, 1.13), vec3(1.20, 1.13, 1.01), plane);
        return base * gain * (0.91 + 0.14 * band);
    `,
    timber: /* glsl */ `
        vec3 gain = mix(vec3(1.06, 1.12, 1.22), vec3(1.23, 1.13, 0.97), plane);
        // Lift dark atlas values gently so fences and house walls keep silhouette detail in blue hour.
        return mix(base, sqrt(max(base, vec3(0.0))) * 0.57, 0.26) * gain;
    `,
};

/** Extend the owner's colour stage. PBR, shadow, emissive, discovery and snow run as before. */
export function addFjordMaterialPlanes(shader: Parameters<MeshStandardMaterial['onBeforeCompile']>[0],
    family: StudyMaterialFamily) {
    if (shader.vertexShader.includes('varying vec3 vStudyPlaneNormal;')) return;
    const terrain = family === 'terrain';
    const varyings = 'varying vec3 vStudyPlaneNormal;\n' +
        (terrain ? 'varying vec2 vStudyPlanePosition; varying float vStudyPlaneHeight;\n' : '');
    shader.vertexShader = varyings + shader.vertexShader.replace('#include <defaultnormal_vertex>',
        '#include <defaultnormal_vertex>\n' +
        'vStudyPlaneNormal = inverseTransformDirection(transformedNormal, viewMatrix);');
    if (terrain) {
        // Only canonical terrain uses the position-based expression. Its vertices are world-aligned.
        shader.vertexShader = shader.vertexShader.replace('#include <project_vertex>', `
            #include <project_vertex>
            vec3 studyPosition = (modelMatrix * vec4(transformed, 1.0)).xyz;
            vStudyPlanePosition = studyPosition.xz;
            vStudyPlaneHeight = studyPosition.y;
        `);
    }
    shader.fragmentShader = varyings + /* glsl */ `
        vec3 fjordMaterialPlane(vec3 base) {
            vec3 n = normalize(vStudyPlaneNormal);
            ${terrain ? ground : `
                // A fixed material orientation keeps planes stable as the sun and camera move.
                float facing = dot(n, vec3(0.46, 0.77, -0.44));
                float band = 0.5 * (smoothstep(-0.45, -0.08, facing) + smoothstep(0.28, 0.63, facing));
                float plane = 0.65 * band + 0.35 * smoothstep(0.15, 0.87, n.y);
                ${facets[family]}
            `}
        }
    ` + shader.fragmentShader.replace('#include <map_fragment>',
        '#include <map_fragment>\ndiffuseColor.rgb = fjordMaterialPlane(diffuseColor.rgb);');
}

export const fjordMaterialPlanesKey = 'fjord-material-planes-v1';
