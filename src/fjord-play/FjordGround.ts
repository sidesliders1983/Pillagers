import { settlementCampfire, type SettlementCampfire } from './SettlementCampfire';
import type { FjordEntity, FjordPlot } from './FjordProjection';
import type { Point2, WorldBlueprint } from '../world-generation/WorldBlueprint';
import { createBlueprintSurface } from '../world-generation/TerrainQueries';
import { suitability } from '../world-generation/PlanSettlement';
import { communityHearthContains } from './CommunityHearthGeometry';
export interface FjordGround {
    plots: {
        id: string;
        plot: FjordPlot;
    }[];
    paths: {
        from: string;
        to: string;
        points: Point2[];
    }[];
}
const maxCachedSettlements = 8;
const cached = new WeakMap<WorldBlueprint, Map<string, {
    signature: string;
    ground: FjordGround;
}>>();
/** Presentation paths use the authoritative terrain and the existing walking thresholds.
 * They never alter geography, navigation, household assignments or simulation rules. */
export function projectFjordGround(world: WorldBlueprint, entities: readonly FjordEntity[],
    campfire: SettlementCampfire = settlementCampfire(world), reservations: readonly FjordPlot[] = []): FjordGround {
    const parcels = entities.filter(e => e.plot);
    const plots = parcels.filter(e => e.kind === 'building').map(e => ({ id: e.id, plot: e.plot! }));
    const signature = JSON.stringify([campfire, parcels.map(e => [e.selectionKey, e.plot]), reservations]);
    // Home and rival projections alternate on the same island. Each nucleus keeps its latest layout.
    const known = cached.get(world)?.get(campfire.id);
    if (known?.signature === signature)
        return structuredClone(known.ground);
    const ground: FjordGround = { plots, paths: [] };
    if (plots.length > 0) {
        const surface = createBlueprintSurface(world);
        const bounds = world.terrain.bounds;
        const columns = Math.floor(bounds.maxX - bounds.minX) + 1;
        const rows = Math.floor(bounds.maxZ - bounds.minZ) + 1;
        const point = (i: number): Point2 => ({ x: bounds.minX + i % columns,
            z: bounds.minZ + Math.floor(i / columns) });
        const index = (p: Point2) => Math.round(p.z - bounds.minZ) * columns + Math.round(p.x - bounds.minX);
        // A village route usually visits only a small fraction of the island.
        // Cache passability on first visit, preserving the original BFS ordering.
        const cellCount = columns * rows;
        const passability = new Uint8Array(cellCount);
        const walkable = (i: number) => {
            if (i < 0 || i >= cellCount) return false;
            if (passability[i]) return passability[i] === 2;
            const p = point(i);
            const allowed = Math.hypot(p.x - campfire.transform.x, p.z - campfire.transform.z) > campfire.obstacleRadius + .65 &&
                surface.surfaceHeightAt(p.x, p.z) >= world.waterLevel + suitability.walkingElevation &&
                surface.slopeAt(p.x, p.z) <= suitability.walkingSlope &&
                reservations.every(plot => !communityHearthContains(plot, p, 1.5)) &&
                parcels.every(e => Math.abs(p.x - e.plot!.x) > e.plot!.halfWidth + .65 ||
                    Math.abs(p.z - e.plot!.z) > e.plot!.halfDepth + .65);
            passability[i] = allowed ? 2 : 1;
            return allowed;
        };
        const door = (plot: FjordPlot) => {
            const preferred = { x: plot.x + Math.sin(plot.rotation) * (plot.halfDepth + 2),
                z: plot.z + Math.cos(plot.rotation) * (plot.halfDepth + 2) };
            // A rotated entrance may face a neighbouring parcel. Start from its nearest
            // safe exterior approach instead of drawing a path through that neighbour.
            const approaches = [preferred,
                { x: plot.x, z: plot.z - plot.halfDepth - 2 },
                { x: plot.x, z: plot.z + plot.halfDepth + 2 },
                { x: plot.x - plot.halfWidth - 2, z: plot.z },
                { x: plot.x + plot.halfWidth + 2, z: plot.z }];
            approaches.sort((a, b) => Math.hypot(a.x - preferred.x, a.z - preferred.z) -
                Math.hypot(b.x - preferred.x, b.z - preferred.z));
            const approach = approaches.find(p => p.x >= bounds.minX && p.x <= bounds.maxX &&
                p.z >= bounds.minZ && p.z <= bounds.maxZ && walkable(index(p)));
            return index(approach ?? preferred);
        };
        const connected = new Map<number, string>();
        const radius = campfire.clearingRadius - 1;
        const cx = campfire.transform.x - bounds.minX, cz = campfire.transform.z - bounds.minZ;
        for (let row = Math.max(0, Math.ceil(cz - radius)); row <= Math.min(rows - 1, cz + radius); row++) {
            for (let col = Math.max(0, Math.ceil(cx - radius)); col <= Math.min(columns - 1, cx + radius); col++) {
                const i = row * columns + col;
                if (Math.hypot(col - cx, row - cz) <= radius && walkable(i)) connected.set(i, campfire.id);
            }
        }
        // Zero marks an unvisited cell. Reset only the visited cells between doors.
        const parent = new Int32Array(cellCount);
        const queue: number[] = [];
        for (const home of plots) {
            for (const visited of queue) parent[visited] = 0;
            queue.length = 0;
            const start = door(home.plot);
            if (!walkable(start))
                continue;
            parent[start] = start + 1;
            queue.push(start);
            let end = -1;
            for (let cursor = 0; cursor < queue.length; cursor++) {
                const i = queue[cursor];
                if (connected.has(i)) {
                    end = i;
                    break;
                }
                const column = i % columns, row = Math.floor(i / columns);
                const neighbors = [column > 0 ? i - 1 : -1, row < rows - 1 ? i + columns : -1,
                    column < columns - 1 ? i + 1 : -1, row > 0 ? i - columns : -1];
                for (const next of neighbors) {
                    if (next < 0 || parent[next] !== 0 || !walkable(next))
                        continue;
                    parent[next] = i + 1;
                    queue.push(next);
                }
            }
            if (end < 0)
                continue;
            const points: Point2[] = [];
            for (let i = end;; i = parent[i] - 1) {
                points.push(point(i));
                if (i === start)
                    break;
            }
            ground.paths.push({ from: home.id, to: connected.get(end)!, points: points.reverse() });
            connected.set(start, home.id);
        }
    }
    // Each consumer owns its presentation result; never expose the shared cache.
    const settlements = cached.get(world) ?? new Map();
    if (!settlements.has(campfire.id) && settlements.size >= maxCachedSettlements)
        settlements.delete(settlements.keys().next().value!);
    settlements.set(campfire.id, { signature, ground: structuredClone(ground) });
    cached.set(world, settlements);
    return ground;
}
/** Soil appears only at permanent parcels and their connecting paths. */
export function fjordGroundWeights(world: WorldBlueprint, ground: FjordGround, grassPlots: readonly FjordPlot[] = []): number[] {
    const { bounds, heights, columns, rows, spacing } = world.terrain;
    const weights = new Array<number>(heights.length).fill(0);
    const visit = (center: Point2, halfWidth: number, halfDepth: number,
        paint: (index: number, dx: number, dz: number) => void) => {
        const firstCol = Math.max(0, Math.ceil((center.x - halfWidth - bounds.minX) / spacing));
        const lastCol = Math.min(columns - 1, Math.floor((center.x + halfWidth - bounds.minX) / spacing));
        const firstRow = Math.max(0, Math.ceil((center.z - halfDepth - bounds.minZ) / spacing));
        const lastRow = Math.min(rows - 1, Math.floor((center.z + halfDepth - bounds.minZ) / spacing));
        for (let row = firstRow; row <= lastRow; row++) for (let col = firstCol; col <= lastCol; col++) {
            const index = row * columns + col;
            if (heights[index] >= world.waterLevel + suitability.walkingElevation)
                paint(index, bounds.minX + col * spacing - center.x, bounds.minZ + row * spacing - center.z);
        }
    };
    for (const { plot } of ground.plots) {
        visit(plot, plot.halfWidth + 1, plot.halfDepth + 1, (index, dx, dz) => {
            const distance = Math.max(Math.abs(dx) - plot.halfWidth, Math.abs(dz) - plot.halfDepth, 0);
            weights[index] = Math.max(weights[index], 1 - distance);
        });
    }
    const paintPath = (index: number, dx: number, dz: number) => {
        weights[index] = Math.max(weights[index], 1 - Math.hypot(dx, dz) / 1.5);
    };
    for (const path of ground.paths) for (const p of path.points) visit(p, 1.5, 1.5, paintPath);
    for (const plot of grassPlots) visit(plot, plot.halfWidth, plot.halfDepth, index => { weights[index] = 0; });
    return weights;
}
