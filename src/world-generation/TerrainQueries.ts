import type { TerrainField, WorldBlueprint } from './WorldBlueprint';

export interface TerrainSurface {
    readonly bounds: TerrainField['bounds'];
    readonly waterLevel: number;
    surfaceHeightAt(x: number, z: number): number;
    slopeAt(x: number, z: number): number;
}

/** Triangle interpolation is the physical authority; there is no separate smooth height formula. */
export function createBlueprintSurface(world: Pick<WorldBlueprint, 'terrain' | 'waterLevel'>): TerrainSurface {
    const { terrain, waterLevel } = world;
    const { bounds, spacing, columns, rows, heights } = terrain;
    const surfaceHeightAt = (x: number, z: number) => {
        if (!Number.isFinite(x) || !Number.isFinite(z)) throw new RangeError('Coordinates must be finite.');
        if (x < bounds.minX || x > bounds.maxX || z < bounds.minZ || z > bounds.maxZ) {
            return waterLevel - 7;
        }
        const gx = (x - bounds.minX) / spacing, gz = (z - bounds.minZ) / spacing;
        const col = Math.min(columns - 2, Math.floor(gx));
        const row = Math.min(rows - 2, Math.floor(gz));
        const u = gx - col, v = gz - row, offset = row * columns + col;
        const a = heights[offset], b = heights[offset + columns];
        const c = heights[offset + 1], d = heights[offset + columns + 1];
        if ((row + col) % 2 === 0) {
            return u + v <= 1 ? a * (1-u-v) + b*v + c*u :
                b*(1-u) + c*(1-v) + d*(u+v-1);
        }
        return v >= u ? a*(1-v) + b*(v-u) + d*u : a*(1-u) + d*v + c*(u-v);
    };
    return {
        bounds, waterLevel, surfaceHeightAt,
        slopeAt: (x, z) => Math.hypot(
            surfaceHeightAt(x+1, z) - surfaceHeightAt(x-1, z),
            surfaceHeightAt(x, z+1) - surfaceHeightAt(x, z-1),
        ) / 2,
    };
}

/** Shared mesh topology for rendering and coast extraction. Winding faces +Y. */
export function fillTerrainIndices(terrain: Pick<TerrainField, 'rows' | 'columns'>,
    indices: Uint16Array | Uint32Array) {
    let index = 0;
    for (let row = 0; row < terrain.rows - 1; row++) {
        for (let col = 0; col < terrain.columns - 1; col++) {
            const a = row * terrain.columns + col, b = a + terrain.columns;
            const c = a + 1, d = b + 1, even = (row + col) % 2 === 0;
            indices[index++] = a;
            indices[index++] = b;
            indices[index++] = even ? c : d;
            indices[index++] = even ? c : a;
            indices[index++] = even ? b : d;
            indices[index++] = even ? d : c;
        }
    }
    return index;
}

export function terrainIndices(terrain: TerrainField) {
    const indices = new Uint32Array((terrain.rows - 1) * (terrain.columns - 1) * 6);
    fillTerrainIndices(terrain, indices);
    return indices;
}

/** Historical authoring API. Runtime mesh builders use the contiguous index stream. */
export function terrainTriangles(terrain: TerrainField) {
    const indices = terrainIndices(terrain);
    const triangles: number[][] = [];
    for (let i = 0; i < indices.length; i += 3)
        triangles.push([indices[i], indices[i + 1], indices[i + 2]]);
    return triangles;
}

/** Exact gradient of the same canonical triangle used by surfaceHeightAt. +Z is north. */
export function terrainGradientAt(world: Pick<WorldBlueprint, 'terrain' | 'waterLevel'>, x: number, z: number) {
    const { bounds, spacing, columns, rows, heights } = world.terrain;
    if (!Number.isFinite(x) || !Number.isFinite(z)) throw new RangeError('Coordinates must be finite.');
    if (x < bounds.minX || x > bounds.maxX || z < bounds.minZ || z > bounds.maxZ) return { x: 0, z: 0 };
    const gx = (x - bounds.minX) / spacing, gz = (z - bounds.minZ) / spacing;
    const col = Math.min(columns - 2, Math.floor(gx)), row = Math.min(rows - 2, Math.floor(gz));
    const u = gx - col, v = gz - row, index = row * columns + col;
    const a = heights[index], b = heights[index + columns], c = heights[index + 1], d = heights[index + columns + 1];
    if ((row + col) % 2 === 0) return u + v <= 1 ?
        { x: (c - a) / spacing, z: (b - a) / spacing } :
        { x: (d - b) / spacing, z: (d - c) / spacing };
    return v >= u ? { x: (d - b) / spacing, z: (b - a) / spacing } :
        { x: (c - a) / spacing, z: (d - c) / spacing };
}
