import type { Bounds2, Point2, WorldBlueprint } from './WorldBlueprint';
import { createBlueprintSurface } from './TerrainQueries';

export interface NavigationBudget { limit: number; expanded: number }
export class RouteBudgetDeferred extends Error {
    constructor() { super('Navigation proof deferred.'); }
}
export function propagateRouteBudget(error: unknown) {
    if (error instanceof RouteBudgetDeferred) throw error;
}

export interface LandRouteContext {
    navigationBudget?: NavigationBudget;
    world: Pick<WorldBlueprint, 'terrain' | 'waterLevel' | 'navigation' | 'settlement' | 'rivalSite'>;
    exclusions?: readonly Bounds2[];
    blocksPassage?: (from: Point2, to: Point2, clearance: number) => boolean;
}
export const maximumTargetCorrection = 8;
export interface LandRouteOptions {
    strictNavigation?: boolean;
    /** Reject edges that intersect an exclusion between otherwise free grid vertices. */
    strictExclusions?: boolean;
    allowTargetAdjustment?: boolean;
}

/** Closed segment/rectangle intersection with optional caller-supplied clearance. */
export function segmentIntersectsBounds(start: Point2, end: Point2, bounds: Bounds2, clearance = 0) {
    let first = 0, last = 1;
    for (let axis = 0; axis < 2; axis++) {
        const origin = axis === 0 ? start.x : start.z;
        const delta = axis === 0 ? end.x - start.x : end.z - start.z;
        const minimum = (axis === 0 ? bounds.minX : bounds.minZ) - clearance;
        const maximum = (axis === 0 ? bounds.maxX : bounds.maxZ) + clearance;
        if (Math.abs(delta) < 1e-12) {
            if (origin < minimum || origin > maximum) return false;
            continue;
        }
        const a = (minimum - origin) / delta, b = (maximum - origin) / delta;
        first = Math.max(first, Math.min(a, b));
        last = Math.min(last, Math.max(a, b));
        if (first > last) return false;
    }
    return true;
}
/** Bounded search on the existing grid. Diagonals cannot cut blocked cell or building corners. */
export function planRoute(context: LandRouteContext, target: Point2, origin?: Point2, eightWay = false,
    options: LandRouteOptions = {}) {
    const { world } = context, nav = world.navigation, surface = createBlueprintSurface(world);
    const bounds = nav.bounds;
    const inside = (p: Point2) => p && Number.isFinite(p.x) && Number.isFinite(p.z) &&
        p.x >= bounds.minX && p.x < bounds.maxX && p.z >= bounds.minZ && p.z < bounds.maxZ;
    if (!inside(target)) throw new Error('Choose a reachable land destination on this island.');
    const point = (i: number) => ({
        x: bounds.minX + i % nav.columns * nav.spacing,
        z: bounds.minZ + Math.floor(i / nav.columns) * nav.spacing
    });
    const index = (p: Point2) => Math.round((p.z - bounds.minZ) / nav.spacing) * nav.columns +
        Math.round((p.x - bounds.minX) / nav.spacing);
    const supported = (p: Point2) => inside(p) && Boolean(nav.cells[index(p)]);
    const sampleRate = options.strictNavigation ? 2 : 1;
    const free = (p: Point2) => !context.blocksPassage?.(p, p, .4) && !context.exclusions?.some(b =>
        p.x >= b.minX - .4 && p.x <= b.maxX + .4 && p.z >= b.minZ - .4 && p.z <= b.maxZ + .4);
    const tested = new Uint8Array(nav.cells.length);
    const safe = (i: number) => {
        if (i < 0 || i >= nav.cells.length || !nav.cells[i]) return false;
        if (!tested[i]) {
            const p = point(i);
            tested[i] = inside(p) && free(p) && surface.surfaceHeightAt(p.x, p.z) > world.waterLevel + .25 ? 1 : 2;
        }
        return tested[i] === 1;
    };
    let end = index(target);
    const adjusted = !safe(end) || !!context.blocksPassage?.(target, point(end), .4);
    if (surface.surfaceHeightAt(target.x, target.z) <= world.waterLevel + .25)
        throw new Error('Choose a land destination. This spot is in the water.');
    if (adjusted && options.allowTargetAdjustment === false)
        throw new Error('The exact land destination is blocked.');
    if (adjusted) {
        // Touch need not hit one exact free cell. Propose nearby ground without crossing a shore or cliff.
        const radius = maximumTargetCorrection, candidates: number[] = [];
        const containing = context.exclusions?.filter(b => target.x >= b.minX - .4 && target.x <= b.maxX + .4 &&
            target.z >= b.minZ - .4 && target.z <= b.maxZ + .4) ?? [];
        const nearest = point(end), reach = Math.ceil(radius / nav.spacing);
        for (let dz = -reach; dz <= reach; dz++) for (let dx = -reach; dx <= reach; dx++) {
            const p = { x: nearest.x + dx * nav.spacing, z: nearest.z + dz * nav.spacing };
            const distance = Math.hypot(p.x - target.x, p.z - target.z);
            if (!inside(p) || distance > radius || !safe(index(p)) || context.blocksPassage?.(target, p, .4)) continue;
            const samples = Math.max(1, Math.ceil(distance * sampleRate));
            let previous = surface.surfaceHeightAt(target.x, target.z), connected = true;
            for (let step = 1; step <= samples; step++) {
                const q = { x: target.x + (p.x - target.x) * step / samples, z: target.z + (p.z - target.z) * step / samples };
                const height = surface.surfaceHeightAt(q.x, q.z);
                if (height <= world.waterLevel + .25 || Math.abs(height - previous) > .65 * distance / samples ||
                    context.exclusions?.some(b => !containing.includes(b) && q.x >= b.minX - .4 && q.x <= b.maxX + .4 &&
                        q.z >= b.minZ - .4 && q.z <= b.maxZ + .4)) { connected = false; break; }
                previous = height;
            }
            if (connected) candidates.push(index(p));
        }
        candidates.sort((a, b) => Math.hypot(point(a).x - target.x, point(a).z - target.z) -
            Math.hypot(point(b).x - target.x, point(b).z - target.z) || a - b);
        if (!candidates.length)
            throw new Error('No safe destination nearby. Tap open ground away from steep slopes or buildings.');
        end = candidates[0];
    }
    const home = origin ?? world.settlement.center;
    if (!inside(home)) throw new Error('Invalid expedition departure origin on this island.');
    const exits = context.exclusions?.filter(b => home.x >= b.minX - .4 && home.x <= b.maxX + .4 &&
        home.z >= b.minZ - .4 && home.z <= b.maxZ + .4) ?? [];
    const connectorSafe = (p: Point2) => {
        if (context.blocksPassage?.(home, p, .4)) return false;
        if (options.strictExclusions && context.exclusions?.some(bounds =>
            !exits.includes(bounds) && segmentIntersectsBounds(home, p, bounds, .4))) return false;
        const length = Math.hypot(p.x - home.x, p.z - home.z), steps = Math.max(1, Math.ceil(length * sampleRate));
        let previous = surface.surfaceHeightAt(home.x, home.z);
        for (let i = 0; i <= steps; i++) {
            const q = { x: home.x + (p.x - home.x) * i / steps, z: home.z + (p.z - home.z) * i / steps };
            const height = surface.surfaceHeightAt(q.x, q.z);
            if (options.strictNavigation && !supported(q) || height <= world.waterLevel + .25 || i > 0 && Math.abs(height - previous) > .65 * length / steps ||
                context.exclusions?.some(b => !exits.includes(b) && q.x >= b.minX - .4 && q.x <= b.maxX + .4 &&
                    q.z >= b.minZ - .4 && q.z <= b.maxZ + .4)) return false;
            previous = height;
        }
        return true;
    };
    let start = index(home);
    if (!safe(start) || (origin || context.blocksPassage) && !connectorSafe(point(start))) {
        const alternatives = [];
        const reach = Math.max(1, Math.ceil(12 / nav.spacing));
        for (let dz = -reach; dz <= reach; dz++) for (let dx = -reach; dx <= reach; dx++) {
            const p = { x: home.x + dx * nav.spacing, z: home.z + dz * nav.spacing };
            if (inside(p) && safe(index(p)) && (!(origin || context.blocksPassage) || connectorSafe(point(index(p))))) alternatives.push(index(p));
        }
        alternatives.sort((a, b) => Math.hypot(point(a).x - home.x, point(a).z - home.z) -
            Math.hypot(point(b).x - home.x, point(b).z - home.z) || a - b);
        if (!alternatives.length) throw new Error('No accessible settlement departure point.');
        start = alternatives[0];
    }
    // A deterministic heap keeps the 40,000-node search bounded on an 800 m island.
    const parents = new Int32Array(nav.cells.length).fill(-1);
    const costs = new Float64Array(nav.cells.length).fill(Infinity);
    const heap: { id: number; score: number; cost: number }[] = [];
    const less = (a: typeof heap[number], b: typeof heap[number]) =>
        a.score < b.score || a.score === b.score && a.id < b.id;
    const push = (entry: typeof heap[number]) => {
        heap.push(entry);
        let i = heap.length - 1;
        while (i > 0) {
            const parent = (i - 1) >> 1;
            if (!less(heap[i], heap[parent])) break;
            heap[i] = heap[parent]; heap[parent] = entry; i = parent;
        }
    };
    const pop = () => {
        const first = heap[0], last = heap.pop()!;
        if (heap.length) {
            heap[0] = last;
            for (let i = 0; ;) {
                let child = i * 2 + 1;
                if (child >= heap.length) break;
                if (child + 1 < heap.length && less(heap[child + 1], heap[child])) child++;
                if (!less(heap[child], heap[i])) break;
                heap[i] = heap[child]; heap[child] = last; i = child;
            }
        }
        return first;
    };
    const estimate = (i: number) => {
        const dx = Math.abs(i % nav.columns - end % nav.columns);
        const dz = Math.abs(Math.floor(i / nav.columns) - Math.floor(end / nav.columns));
        return eightWay ? Math.max(dx, dz) + (Math.SQRT2 - 1) * Math.min(dx, dz) : dx + dz;
    };
    costs[start] = 0; parents[start] = start; push({ id: start, score: estimate(start), cost: 0 });
    let expanded = 0;
    const neighbours = new Int32Array(8);
    while (heap.length && expanded++ < 40000) {
        const budget = context.navigationBudget;
        if (budget) {
            if (budget.expanded >= budget.limit) throw new RouteBudgetDeferred();
            budget.expanded++;
        }
        const current = pop(), i = current.id;
        if (current.cost !== costs[i]) continue;
        if (i === end) break;
        const col = i % nav.columns, row = Math.floor(i / nav.columns);
        let count = 0;
        if (col > 0) neighbours[count++] = i - 1;
        if (col < nav.columns - 1) neighbours[count++] = i + 1;
        if (row > 0) neighbours[count++] = i - nav.columns;
        if (row < nav.rows - 1) neighbours[count++] = i + nav.columns;
        if (eightWay) {
            for (let dz = -1; dz <= 1; dz += 2) for (let dx = -1; dx <= 1; dx += 2) {
                if (col + dx >= 0 && col + dx < nav.columns && row + dz >= 0 && row + dz < nav.rows &&
                    safe(i + dx) && safe(i + dz * nav.columns)) neighbours[count++] = i + dx + dz * nav.columns;
            }
        }
        const a = point(i);
        for (let j = 0; j < count; j++) {
            const next = neighbours[j];
            if (!safe(next)) continue;
            const diagonal = col !== next % nav.columns && row !== Math.floor(next / nav.columns);
            const nextCost = costs[i] + (diagonal ? Math.SQRT2 : 1);
            if (costs[next] <= nextCost) continue;
            const b = point(next);
            if (context.blocksPassage?.(a, b, .4)) continue;
            if (options.strictExclusions && context.exclusions?.some(bounds =>
                segmentIntersectsBounds(a, b, bounds, .4))) continue;
            let passable = true;
            const distance = Math.hypot(b.x - a.x, b.z - a.z);
            const samples = Math.max(1, Math.ceil(distance * sampleRate));
            let previous = surface.surfaceHeightAt(a.x, a.z);
            for (let step = 1; step <= samples; step++) {
                const h = surface.surfaceHeightAt(a.x + (b.x - a.x) * step / samples,
                    a.z + (b.z - a.z) * step / samples);
                if (h <= world.waterLevel + .25 || Math.abs(h - previous) / (distance / samples) > .65) {
                    passable = false; break;
                }
                previous = h;
            }
            if (!passable) continue;
            costs[next] = nextCost; parents[next] = i;
            push({ id: next, cost: costs[next], score: costs[next] + estimate(next) });
        }
    }
    if (parents[end] < 0 || !Number.isFinite(costs[end]))
        throw new Error('No safe route found within the exploration search limit. Choose a nearer destination.');
    const route = [];
    for (let i = end; ; i = parents[i]) {
        route.push(point(i)); if (i === start) break;
    }
    route.reverse();
    if (origin && Math.hypot(route[0].x - origin.x, route[0].z - origin.z) > 1e-6)
        route.unshift({ ...origin });
    if (route.length < 2) route.push({ ...route[0] });
    return { route, target: point(end), adjusted };
}
