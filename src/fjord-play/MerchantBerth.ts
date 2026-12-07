import type { FjordTransform } from './FjordProjection';
import { longshipBerth } from './FjordProjection';
import type { Point2, WorldBlueprint } from '../world-generation/WorldBlueprint';

export interface MerchantBoatBerth {
    position: { x: number; y: number; z: number };
    /** Bow towards shore; departure backs out through the same clear approach. */
    rotation: number;
    offshore: { x: number; y: number; z: number };
}
export interface MerchantHullFootprint {
    halfLength: number;
    halfBeam: number;
    draft: number;
}

function segmentDistance(point: Point2, first: Point2, last: Point2): number {
    const dx = last.x - first.x, dz = last.z - first.z;
    const lengthSquared = dx * dx + dz * dz;
    const fraction = lengthSquared ? Math.max(0, Math.min(1,
        ((point.x - first.x) * dx + (point.z - first.z) * dz) / lengthSquared)) : 0;
    return Math.hypot(point.x - first.x - dx * fraction, point.z - first.z - dz * fraction);
}

/** Pure, bounded shore presentation planning. Saved player moorings remain untouched. */
export function findMerchantBerth(world: WorldBlueprint, mooring: FjordTransform,
    hull: MerchantHullFootprint): MerchantBoatBerth | null {
    if (![hull.halfLength, hull.halfBeam, hull.draft].every(value => Number.isFinite(value) && value > 0))
        return null;
    const terrain = world.terrain, bounds = terrain.bounds;
    const player = longshipBerth(mooring);
    const forward = { x: Math.sin(mooring.rotation), z: Math.cos(mooring.rotation) };
    const pier = { x: mooring.x - forward.x * 4.5, z: mooring.z - forward.z * 4.5 };
    // This disk includes the full authored hull and sail/yard overhangs at every heading.
    const radius = Math.hypot(hull.halfLength, hull.halfBeam) + .75;
    // Every terrain triangle touching the swept disk has its vertices inside this
    // additional diagonal. Checking those canonical vertices bounds all interpolated heights.
    const terrainRadius = radius + terrain.spacing * Math.SQRT2;
    const clearCorridor = (first: Point2, last: Point2) => {
        const minX = Math.min(first.x, last.x) - terrainRadius;
        const maxX = Math.max(first.x, last.x) + terrainRadius;
        const minZ = Math.min(first.z, last.z) - terrainRadius;
        const maxZ = Math.max(first.z, last.z) + terrainRadius;
        if (minX < bounds.minX || maxX > bounds.maxX || minZ < bounds.minZ || maxZ > bounds.maxZ ||
            segmentDistance(player, first, last) < radius + 8.5 ||
            segmentDistance(pier, first, last) < radius + 6) return false;
        const firstColumn = Math.max(0, Math.floor((minX - bounds.minX) / terrain.spacing));
        const lastColumn = Math.min(terrain.columns - 1, Math.ceil((maxX - bounds.minX) / terrain.spacing));
        const firstRow = Math.max(0, Math.floor((minZ - bounds.minZ) / terrain.spacing));
        const lastRow = Math.min(terrain.rows - 1, Math.ceil((maxZ - bounds.minZ) / terrain.spacing));
        for (let row = firstRow; row <= lastRow; row++) {
            for (let column = firstColumn; column <= lastColumn; column++) {
                const point = { x: bounds.minX + column * terrain.spacing,
                    z: bounds.minZ + row * terrain.spacing };
                if (segmentDistance(point, first, last) > terrainRadius) continue;
                const height = terrain.heights[row * terrain.columns + column];
                if (!Number.isFinite(height) || height > world.waterLevel - hull.draft - .2) return false;
            }
        }
        return true;
    };
    const offsets = [-Math.PI / 3, Math.PI / 3, -Math.PI / 2, Math.PI / 2, -Math.PI / 6, Math.PI / 6, 0];
    for (const distance of [16, 22, 28, 34, 40]) {
        for (const offset of offsets) {
            const heading = mooring.rotation + offset;
            const direction = { x: Math.sin(heading), z: Math.cos(heading) };
            const position = { x: mooring.x + direction.x * distance, y: world.waterLevel,
                z: mooring.z + direction.z * distance };
            const offshore = { x: position.x + direction.x * 36, y: world.waterLevel,
                z: position.z + direction.z * 36 };
            if (clearCorridor(position, offshore)) return { position, offshore, rotation: heading + Math.PI };
        }
    }
    // The trade panel is still accessible when no safe shore corridor exists.
    return null;
}
