import { discoveryAt, type DiscoveryView } from '../simulation/ClanDiscovery';
import { overlapsPalisade, palisadePoint, type PalisadeFootprint } from './PalisadeKit';

/** Every discovery cell touched by the footprint must qualify, including the inward gate sweep. */
export function knownFootprint(view: DiscoveryView, box: PalisadeFootprint, visibleOnly: boolean) {
    const corners = [-1, 1].flatMap(x =>
        [-1, 1].map(z => palisadePoint(box, box.angle, x * box.halfWidth, z * box.halfDepth))
    );
    const bounds = view.grid.bounds,
        size = view.cellSize;
    if (corners.some(p => p.x < bounds.minX || p.z < bounds.minZ || p.x >= bounds.maxX || p.z >= bounds.maxZ)) return false;
    const cols = corners.map(p => Math.floor((p.x - bounds.minX) / size));
    const rows = corners.map(p => Math.floor((p.z - bounds.minZ) / size));
    for (let row = Math.min(...rows); row <= Math.max(...rows); row++) {
        for (let col = Math.min(...cols); col <= Math.max(...cols); col++) {
            const x = bounds.minX + (col + 0.5) * size,
                z = bounds.minZ + (row + 0.5) * size;
            if (!overlapsPalisade(box, { x, z, angle: 0, halfWidth: size / 2, halfDepth: size / 2 })) continue;
            const knowledge = discoveryAt(view, Math.min(x, bounds.maxX - 0.0001), Math.min(z, bounds.maxZ - 0.0001));
            if (knowledge === 'unknown' || (visibleOnly && knowledge !== 'visible')) return false;
        }
    }
    return true;
}
