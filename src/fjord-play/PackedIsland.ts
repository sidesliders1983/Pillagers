import type { GeneratedResult } from '../world-generation/GenerationTask';

type Grid = {
    offset: number; count: number; format: 'bits' | 'u8' | 'u16' | 'f32' | 'f64';
    scale?: number; labels?: string[]; bytePlanes?: boolean;
};

/** Expand only the requested recipe. Several historical recipes share the same geography. */
export function unpackIsland(bytes: ArrayBuffer, version: string): GeneratedResult {
    const view = new DataView(bytes);
    const headerLength = view.getUint32(0, true);
    const header = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(
        new Uint8Array(bytes, 4, headerLength))) as { recipes: Record<string, GeneratedResult>; grids: Grid[] };
    const result = header.recipes[version];
    if (!result) throw new Error('Island package does not contain recipe ' + version);
    const dataStart = 4 + headerLength;
    function expand(value: unknown): unknown {
        if (!value || typeof value !== 'object') return value;
        if ('gridIndex' in value) {
            const grid = header.grids[Number(value.gridIndex)];
            let base = dataStart + grid.offset;
            let source = view;
            if (grid.bytePlanes) {
                const width = grid.format === 'u16' ? 2 : grid.format === 'f32' ? 4 : 8;
                const raw = new Uint8Array(grid.count * width);
                for (let plane = 0; plane < width; plane++) {
                    let previous = 0;
                    for (let i = 0; i < grid.count; i++) {
                        previous = (previous + view.getUint8(base + plane * grid.count + i)) & 255;
                        raw[i * width + plane] = previous;
                    }
                }
                source = new DataView(raw.buffer);
                base = 0;
            }
            const result = new Array(grid.count);
            for (let i = 0; i < result.length; i++) {
                if (grid.format === 'bits') result[i] = !!(view.getUint8(base + (i >>> 3)) & (1 << (i & 7)));
                else {
                    let n: number;
                    switch (grid.format) {
                        case 'u8': n = source.getUint8(base + i); break;
                        case 'u16': n = source.getUint16(base + i * 2, true); break;
                        case 'f32': n = source.getFloat32(base + i * 4, true); break;
                        case 'f64': n = source.getFloat64(base + i * 8, true); break;
                    }
                    result[i] = grid.labels ? grid.labels[n] : n / (grid.scale ?? 1);
                }
            }
            return result;
        }
        for (const [key, child] of Object.entries(value))
            (value as Record<string, unknown>)[key] = expand(child);
        return value;
    }
    return expand(result) as GeneratedResult;
}
