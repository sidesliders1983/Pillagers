import { rivalDefencePolicy, type DefenceTickWork } from './RivalDefencePolicy';
import {
    axisAlignedPlot,
    compatibleJoin,
    overlapsPalisade,
    palisadeBodies,
    palisadeKit,
    palisadePoint,
    palisadeReservation,
    palisadeSegments,
    passageIntersects,
    type PalisadeLine,
} from '../fortifications/PalisadeKit';
import { knownFootprint } from '../fortifications/ObservedFootprint';
import { planRoute, propagateRouteBudget } from '../world-generation/LandRoutes';
import { createBlueprintSurface } from '../world-generation/TerrainQueries';
import type { Point2 } from '../world-generation/WorldBlueprint';
import { discoveryAt, inspectClanDiscovery, type DiscoveryView } from './ClanDiscovery';
import { fortificationSite } from './FortificationSite';
import { palisadePolicy, palisadeQuote } from './Fortifications';
import { approachSector } from './RivalDefenceObservation';
import type { SimulationState } from './SimulationCore';
import type { PhysicalExpeditionContext } from './SpatialExpeditions';

interface Candidate {
    line: PalisadeLine;
    sector: number;
    key: string;
}
const radii = [12, 16, 20, 8, 24, 28, 32, 36];
function exteriorProbes(c: PhysicalExpeditionContext, center: Point2, knowledge: DiscoveryView) {
    const nav = c.world.navigation,
        surface = createBlueprintSurface(c.world);
    const probes = Array.from({ length: 8 }, (_, sector) => {
        for (const radius of [44, 36, 28, 20, 16]) {
            const p = palisadePoint(center, (sector * Math.PI) / 4, radius);
            const col = Math.round((p.x - nav.bounds.minX) / nav.spacing),
                row = Math.round((p.z - nav.bounds.minZ) / nav.spacing);
            if (
                col >= 0 &&
                row >= 0 &&
                col < nav.columns &&
                row < nav.rows &&
                nav.cells[row * nav.columns + col] &&
                discoveryAt(knowledge, p.x, p.z) !== 'unknown' &&
                surface.surfaceHeightAt(p.x, p.z) > c.world.waterLevel + 0.35
            )
                return p;
        }
    });
    return probes;
}
const probeCache = new WeakMap<object, { key: string; probes: ReturnType<typeof exteriorProbes> }>();
function probesFor(c: PhysicalExpeditionContext, center: Point2, siteId: string, knowledge: DiscoveryView) {
    const key = JSON.stringify([c.worldId, siteId, center, knowledge.grid, knowledge.cellSize, knowledge.explored]);
    const old = probeCache.get(c.world);
    if (Object.isFrozen(c.world) && old?.key === key) return old.probes;
    const probes = exteriorProbes(c, center, knowledge);
    if (Object.isFrozen(c.world)) probeCache.set(c.world, { key, probes });
    return probes;
}
function routeLength(c: PhysicalExpeditionContext, from: Point2, target: Point2) {
    try {
        const { route } = planRoute(c, target, from, true, { strictExclusions: true, strictNavigation: true });
        return route.slice(1).reduce((sum, p, i) => sum + Math.hypot(p.x - route[i].x, p.z - route[i].z), 0);
    } catch (error) {
        propagateRouteBudget(error);
        return Infinity;
    }
}
export function approachImprovement(c: PhysicalExpeditionContext, origin: Point2, target: Point2, line: PalisadeLine) {
    const bodies = palisadeSegments(line).flatMap(s => palisadeBodies(s, false));
    const before = routeLength(c, origin, target);
    if (!Number.isFinite(before)) return 0;
    const after = routeLength(
        {
            ...c,
            blocksPassage: (a, b, r) => !!c.blocksPassage?.(a, b, r) || bodies.some(box => passageIntersects(box, a, b, r)),
        },
        origin,
        target
    );
    return Math.max(0, Math.min(80, after - before));
}

function candidatesFor(clan: SimulationState, center: Point2, preferred: number, allowGate: boolean) {
    const existing = (clan.fortifications?.projects ?? [])
        .filter(p => p.status === 'complete')
        .flatMap(p => palisadeSegments(p.line));
    const ends = existing.flatMap(segment =>
        [
            { at: segment.a, turn: 4 },
            { at: segment.b, turn: 0 },
        ]
            .filter(
                end =>
                    !existing.some(
                        other =>
                            other !== segment &&
                            [other.a, other.b].some(p => Math.hypot(p.x - end.at.x, p.z - end.at.z) < 0.001)
                    )
            )
            .map(end => ({ at: end.at, heading: Math.round(segment.angle / (Math.PI / 4)) + end.turn }))
    );
    const kinds =
        allowGate && existing.filter(m => m.kind !== 'gate').length >= 2 && !existing.some(m => m.kind === 'gate')
            ? (['gate', 'wall', 'half'] as const)
            : (['wall', 'half'] as const);
    const offsets = [0, 1, -1, 2, -2, 3, -3, 4],
        turns = [0, 2, -2];
    const extensions = ends.length * turns.length * kinds.length;
    return {
        length: extensions + radii.length * 16,
        at(index: number): Candidate {
            let line: PalisadeLine;
            if (index < extensions) {
                const end = ends[Math.floor(index / (kinds.length * turns.length))];
                const turn = turns[Math.floor(index / kinds.length) % turns.length];
                line = { start: end.at, heading: (end.heading + turn + 8) % 8, modules: [kinds[index % kinds.length]] };
            } else {
                const n = index - extensions,
                    sector = (preferred + offsets[Math.floor(n / 2) % 8] + 8) % 8;
                const heading = (sector + 6) % 8,
                    kind = n % 2 ? 'half' : 'wall';
                const mid = palisadePoint(center, (sector * Math.PI) / 4, radii[Math.floor(n / 16)]);
                line = {
                    start: palisadePoint(mid, (heading * Math.PI) / 4, -palisadeKit.span[kind] / 2),
                    heading,
                    modules: [kind],
                };
            }
            const segment = palisadeSegments(line)[0];
            return {
                line,
                sector: approachSector(center, segment.center),
                key: JSON.stringify([line.start.x, line.start.z, line.heading, ...line.modules]),
            };
        },
    };
}

export function searchDefenceLine(
    root: SimulationState,
    clan: SimulationState,
    context: PhysicalExpeditionContext,
    cursor: { cursor: number },
    allowance: number,
    preferred: number,
    hostile: readonly { position: Point2 }[],
    maxCheap: number,
    maxAttempts: number,
    onCandidate: (line: PalisadeLine) => boolean,
    workerPosition?: Point2,
    counters?: DefenceTickWork
) {
    const policy = clan.rivalDefence?.policy ?? rivalDefencePolicy;
    const view = inspectClanDiscovery(root.discovery!, clan.clan.id),
        site = fortificationSite(root, clan, context);
    const probes = probesFor(context, site.center, site.siteId, view),
        radius = root.world!.territory!.policy.sightRadius;
    const candidates = candidatesFor(clan, site.center, Math.max(0, preferred), true),
        surface = createBlueprintSurface(context.world);
    const knownContext = {
        ...context,
        blocksPassage: (a: Point2, b: Point2, r: number) =>
            discoveryAt(view, a.x, a.z) === 'unknown' ||
            discoveryAt(view, b.x, b.z) === 'unknown' ||
            !!context.blocksPassage?.(a, b, r),
    };
    const old = (clan.fortifications?.projects ?? [])
        .filter(p => p.status !== 'cancelled')
        .flatMap(p => palisadeSegments(p.line));
    const usable: { candidate: Candidate; benefit: number; effort: number }[] = [];
    let cheap = 0,
        attempts = 0,
        unsafe = false,
        wrapped = false;
    cursor.cursor %= candidates.length;
    while (cheap < maxCheap && attempts < maxAttempts && !wrapped) {
        const candidate = candidates.at(cursor.cursor),
            { line, sector } = candidate;
        cursor.cursor = (cursor.cursor + 1) % candidates.length;
        wrapped = cursor.cursor === 0;
        cheap++;
        if (counters) counters.candidates++;
        const probe = probes[sector],
            s = palisadeSegments(line)[0],
            box = palisadeReservation(s);
        const quote = palisadeQuote(line, clan.fortifications?.policy ?? palisadePolicy);
        if (!probe || quote.cost > allowance || !knownFootprint(view, box, false)) continue;
        if (
            s.kind === 'gate' &&
            (s.center.x - site.center.x) * -Math.sin(s.angle) + (s.center.z - site.center.z) * Math.cos(s.angle) <= 0
        )
            continue;
        if (hostile.some(h => Math.hypot(h.position.x - s.center.x, h.position.z - s.center.z) <= radius + 5)) {
            unsafe = true;
            continue;
        }
        if (
            old.some(other => overlapsPalisade(box, palisadeReservation(other)) && !compatibleJoin(s, other)) ||
            context.exclusions?.some(p => overlapsPalisade(box, axisAlignedPlot(p), 0.4)) ||
            site.protectedPaths.some(path => path.some((p, i) => i > 0 && passageIntersects(box, path[i - 1], p, 0.6)))
        )
            continue;
        const heights = [s.a, s.center, s.b].map(p => surface.surfaceHeightAt(p.x, p.z));
        if (
            Math.min(...heights) <= context.world.waterLevel + 0.35 ||
            Math.max(...heights) - Math.min(...heights) > palisadeKit.maximumRise
        )
            continue;
        attempts++;
        if (counters) counters.attempts++;
        const gain = approachImprovement(knownContext, probe, site.center, line);
        if (gain + 1e-8 < policy.minimumGainSpacings * context.world.navigation.spacing) continue;
        const origin = workerPosition ?? site.center;
        // Score the walk to the near side; the shared commission subsequently proves its exact worksite.
        const side = (origin.x - s.center.x) * -Math.sin(s.angle) + (origin.z - s.center.z) * Math.cos(s.angle);
        const travel = routeLength(knownContext, origin, palisadePoint(s.center, s.angle, 0, side >= 0 ? 3 : -3));
        if (!Number.isFinite(travel)) continue;
        usable.push({
            candidate,
            benefit: (gain * (sector === preferred ? policy.threatenedApproachWeight : 1)) / quote.cost,
            effort: quote.work + travel,
        });
    }
    usable.sort((a, b) => b.benefit - a.benefit || a.effort - b.effort || a.candidate.key.localeCompare(b.candidate.key));
    for (const { candidate } of usable)
        if (onCandidate(candidate.line)) return { built: true, wrapped, unsafe, cheap, attempts };
    return { built: false, wrapped, unsafe, cheap, attempts };
}
