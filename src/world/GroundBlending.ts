import { terrainGradientAt } from '../world-generation/TerrainQueries';
import { BufferAttribute, BufferGeometry, DataTexture, RGBAFormat, UnsignedByteType, LinearFilter, ClampToEdgeWrapping } from 'three';
import { sampleEnvironment, type EnvironmentSample } from '../world-generation/EnvironmentZoning';
import type { WorldBlueprint } from '../world-generation/WorldBlueprint';

export const blendedMaterialIds = ['Ground037', 'Ground054', 'grass_path_2', 'mossy_rock', 'mossy_rock', 'mossy_rock'] as const;

/** Presentation only: normalize the saved influences, then apply the existing clearing/path wear. */
export function groundBlendWeights(world: WorldBlueprint, x: number, z: number, wear = 0): number[] {
    const zone = sampleEnvironment(world, x, z);
    if (!zone) throw new Error('Ground blending requires existing environment zoning.');
    return fillGroundWeights(zone, wear, []);
}

function fillGroundWeights(zone: EnvironmentSample, wear: number, weights: number[]) {
    const total = zone.grass + zone.sand + zone.mud + zone.rockExposure;
    // Underwater samples have no land influences; keep the approved sandy seabed.
    const worn = Math.max(0, Math.min(1, wear));
    weights[0] = total ? zone.grass / total * (1 - worn) : 0;
    weights[1] = total ? zone.sand / total * (1 - worn) : 1;
    weights[2] = total ? zone.mud / total * (1 - worn) + worn : 0;
    weights[3] = total ? zone.rockExposure / total * (1 - worn) : 0;
    return weights;
}

export function createGroundBlendMasks(...args: Parameters<typeof groundBlendMaskSteps>): DataTexture[] {
    const steps = groundBlendMaskSteps(...args);
    let step = steps.next();
    while (!step.done) step = steps.next();
    return step.value;
}
export function* groundBlendMaskSteps(world: WorldBlueprint, wear = world.biomes.worn, snow = false): Generator<void, DataTexture[]> {
    const { terrain } = world;
    const buffers = blendedMaterialIds.map(() => new Uint8Array(terrain.heights.length * 4));
    const snowEnabled = snow && world.environment!.fields.snowRetentionPotential.some(value => value > 0);
    if (snowEnabled) buffers.push(new Uint8Array(terrain.heights.length * 4));
    let zone: EnvironmentSample | null = null;
    const weights = new Array<number>(6);
    for (let index = 0; index < terrain.heights.length; index++) {
        if (index % 2048 === 0) yield;
        const x = terrain.bounds.minX + index % terrain.columns * terrain.spacing;
        const z = terrain.bounds.minZ + Math.floor(index / terrain.columns) * terrain.spacing;
        zone = sampleEnvironment(world, x, z, zone ?? undefined);
        if (!zone) throw new Error('Ground blending requires existing environment zoning.');
        fillGroundWeights(zone, wear[index], weights);
        const rock = weights[3];
        const gradient = terrainGradientAt(world, x, z);
        // Native axis projections share the same rock source; blend by surface orientation.
        const sideX = gradient.x ** 4, sideZ = gradient.z ** 4;
        const total = 1 + sideX + sideZ;
        weights[3] = rock / total;
        weights[4] = rock * sideX / total;
        weights[5] = rock * sideZ / total;
        if (snowEnabled) {
            const value = Math.round(zone.snowRetentionPotential * 255);
            const data = buffers[6], offset = index * 4;
            data[offset] = data[offset + 1] = data[offset + 2] = value;
            data[offset + 3] = 255;
        }
        let cumulative = 0;
        for (let layer = 0; layer < weights.length; layer++) {
            cumulative += weights[layer];
            // Native over-composition: raw weights as opacity would darken/misweight earlier layers.
            const alpha = cumulative > 0 ? weights[layer] / cumulative : 0;
            const value = Math.round(alpha * 255);
            const data = buffers[layer], offset = index * 4;
            data[offset] = data[offset + 1] = data[offset + 2] = value;
            data[offset + 3] = 255;
        }
    }
    return buffers.map(data => {
        const texture = new DataTexture(data, terrain.columns, terrain.rows, RGBAFormat, UnsignedByteType);
        texture.channel = 1;
        texture.minFilter = texture.magFilter = LinearFilter;
        texture.wrapS = texture.wrapT = ClampToEdgeWrapping;
        texture.generateMipmaps = false;
        texture.needsUpdate = true;
        return texture;
    });
}

/** Keep one draw group per material, omitting only quads whose bilinear alpha is entirely zero. */
export function indexGroundLayers(...args: Parameters<typeof groundLayerIndexSteps>) {
    for (const _ of groundLayerIndexSteps(...args)) { /* Synchronous contract for live wear updates. */ }
}
export function* groundLayerIndexSteps(geometry: BufferGeometry, world: WorldBlueprint, masks: DataTexture[]) {
    const vertexCount = geometry.getAttribute('position').count;
    const cornerVertices: Uint32Array | undefined = geometry.userData.terrainCornerVertices;
    const count = cornerVertices?.length ?? vertexCount;
    const { columns, rows } = world.terrain;
    const gridVertices = (columns - 1) * (rows - 1) * 6;
    const quadCount = gridVertices / 6;
    const apronCount = count - gridVertices;
    const visible = new Uint8Array(quadCount);
    const lengths = masks.map(() => apronCount);
    lengths[0] += gridVertices;
    // At most seven material layers. Keep one visibility byte per quad so the
    // final index can be allocated exactly once, including sparse detail layers.
    for (let layer = 1; layer < masks.length; layer++) {
        const data = masks[layer].image.data!;
        for (let row = 0; row < rows - 1; row++) {
            if (row % 8 === 0) yield;
            for (let col = 0; col < columns - 1; col++) {
                const green = (row * columns + col) * 4 + 1;
                if (data[green] || data[green + 4] || data[green + columns * 4] ||
                    data[green + columns * 4 + 4]) {
                    visible[row * (columns - 1) + col] |= 1 << layer;
                    lengths[layer] += 6;
                }
            }
        }
    }
    const length = lengths.reduce((sum, size) => sum + size, 0);
    const indices = vertexCount < 65536 ? new Uint16Array(length) : new Uint32Array(length);
    let offset = 0;
    for (let layer = 0; layer < masks.length; layer++) {
        for (let quad = 0; quad < quadCount; quad++) {
            if (quad % 8192 === 0) yield;
            if (layer && !(visible[quad] & (1 << layer))) continue;
            for (let corner = quad * 6; corner < quad * 6 + 6; corner++)
                indices[offset++] = cornerVertices ? cornerVertices[corner] : corner;
        }
        for (let corner = gridVertices; corner < count; corner++)
            indices[offset++] = cornerVertices ? cornerVertices[corner] : corner;
    }
    // Publish groups and indices together after the last yield on live wear updates.
    geometry.clearGroups();
    let start = 0;
    lengths.forEach((size, layer) => {
        if (size) geometry.addGroup(start, size, layer);
        start += size;
    });
    const previous = geometry.getIndex();
    if (previous && previous.count >= indices.length) {
        previous.array.set(indices);
        previous.needsUpdate = true;
    } else {
        // Release a superseded GPU index buffer before growing it on an occasional wear update.
        if (previous) geometry.dispose();
        geometry.setIndex(new BufferAttribute(indices, 1));
    }
    geometry.setDrawRange(0, indices.length);
}
