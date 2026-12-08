import { knownFootprint } from '../fortifications/ObservedFootprint';
import { palisadePanels, palisadeSightEntry, palisadeKit, palisadePoint, palisadeReservation, palisadeSegments,
    type PalisadeSightSolid, type PalisadeModule, type PalisadeSegment } from '../fortifications/PalisadeKit';
import { discoveryViewpoint, type DiscoveryView } from '../simulation/ClanDiscovery';
import { physicalRival } from '../simulation/FortificationSite';
import { fortificationContext } from '../simulation/Fortifications';
import type { SimulationState } from '../simulation/SimulationCore';
import { canonicalDiscoveryObservers, type PhysicalExpeditionContext } from '../simulation/SpatialExpeditions';
import { traceTerrainSightline, type ViewPoint } from '../world-generation/SettlementVisibility';
import { createBlueprintSurface } from '../world-generation/TerrainQueries';
import type { Point2 } from '../world-generation/WorldBlueprint';

export interface ObservedPalisade {
    id: string;
    ownerId: string;
    start: Point2;
    heading: number;
    module: PalisadeModule;
    complete: boolean;
    gateOpen?: boolean;
}
function opaqueId(source: string) {
    let a = 2166136261,
        b = 5381;
    for (let i = 0; i < source.length; i++) {
        a = Math.imul(a ^ source.charCodeAt(i), 16777619);
        b = Math.imul(b, 33) ^ source.charCodeAt(i);
    }
    return 'observed-' + (a >>> 0).toString(36) + '-' + (b >>> 0).toString(36);
}
/** Sample the actual panel, both gate leaves in their present pose, or the two unfinished stakes. */
function sightTargets(segment: PalisadeSegment, complete: boolean, open: boolean, ground: number) {
    const { a, b, center, angle } = segment;
    if (!complete) return [a, b].map(point => ({ point, height: .45, body: undefined }));
    const panels = palisadePanels(segment, open, ground);
    if (segment.kind !== 'gate') return [a, center, b].map(point => ({ point, height: 1.2, body: panels[0] }));
    return [-1, 1].map((side, i) => {
        const body = panels[open ? i : 0];
        const point = open ? body.box : palisadePoint(center, angle, side * palisadeKit.gateClearWidth / 4);
        return { point, height: 1.2, body };
    });
}

/** End just before the timber's facing surface so that the timber itself cannot obscure the sample. */
function facingSurface(from: ViewPoint, sample: ViewPoint, body?: PalisadeSightSolid): ViewPoint {
    if (!body) return sample;
    const entry = palisadeSightEntry(body, from, sample) ?? 1;
    const dx = sample.x - from.x, dy = sample.y - from.y, dz = sample.z - from.z;
    const t = Math.max(0, entry - .0001 / Math.max(.0001, Math.hypot(dx, dy, dz)));
    return { x: from.x + t * dx, y: from.y + t * dy, z: from.z + t * dz };
}

export function observedPalisades(state: SimulationState, world: PhysicalExpeditionContext['world'], view: DiscoveryView): ObservedPalisade[] {
    const registry = physicalRival(state)?.fortifications;
    if (!registry?.projects.length || !state.discovery || registry.worldId !== view.worldId) return [];
    const context = fortificationContext(state, { world, worldId: view.worldId })!;
    const surface = createBlueprintSurface(world);
    const observers = canonicalDiscoveryObservers(state, world).map(o => discoveryViewpoint(surface, state.discovery!.policy, o));
    const seen = (segment: PalisadeSegment, complete: boolean, open: boolean) => {
        if (!knownFootprint(view, palisadeReservation(segment), true)) return false;
        const ground = surface.surfaceHeightAt(segment.center.x, segment.center.z);
        return sightTargets(segment, complete, open, ground).every(({ point, height, body }) =>
            observers.some(eye => {
                if (Math.hypot(point.x - eye.x, point.z - eye.z) > eye.radius) return false;
                const to = facingSurface(eye, { x: point.x, z: point.z, y: ground + height }, body);
                return !context.blocksSight?.(eye, to) && traceTerrainSightline(world, eye, to).visible;
            }));
    };
    return registry.projects
        .filter(p => p.status !== 'cancelled')
        .flatMap(p =>
            palisadeSegments(p.line)
                .filter(s => seen(s, p.status === 'complete', p.gateOpen))
                .map(s => ({
                    id: opaqueId(JSON.stringify([view.worldId, registry.clanId, p.id, s.index])),
                    ownerId: registry.clanId,
                    start: { ...s.a },
                    heading: p.line.heading,
                    module: s.kind,
                    complete: p.status === 'complete',
                    ...(s.kind === 'gate' && p.status === 'complete' ? { gateOpen: p.gateOpen } : {}),
                }))
        );
}
