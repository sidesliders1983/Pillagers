import { knownFootprint } from '../fortifications/ObservedFootprint';
import { palisadeReservation, palisadeSegments, type PalisadeModule } from '../fortifications/PalisadeKit';
import type { DiscoveryView } from '../simulation/ClanDiscovery';
import type { FortificationState } from '../simulation/Fortifications';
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
export function observedPalisades(view: DiscoveryView, registry?: FortificationState): ObservedPalisade[] {
    if (!registry || registry.worldId !== view.worldId) return [];
    return registry.projects
        .filter(p => p.status !== 'cancelled')
        .flatMap(p =>
            palisadeSegments(p.line)
                .filter(s => knownFootprint(view, palisadeReservation(s), true))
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
