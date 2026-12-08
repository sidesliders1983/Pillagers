import type { SimulationState } from './SimulationCore';
import type { PhysicalExpeditionContext } from './SpatialExpeditions';
import type { Point2 } from '../world-generation/WorldBlueprint';

export interface FortificationSiteContext {
    clanId: string;
    worldId: string;
    siteId: string;
    center: Point2;
    protectedPaths: readonly (readonly Point2[])[];
    homeAndWorkAnchors: Point2[];
    shoreApproach?: Point2;
}

export function physicalRival(root: SimulationState) {
    const link = root.world?.island;
    return link ? root.world!.targetClans[link.clanId] : undefined;
}

export function fortificationSite(
    root: SimulationState,
    owner: SimulationState,
    context: PhysicalExpeditionContext
): FortificationSiteContext {
    const local = owner.clan.id === root.clan.id,
        presence = owner.residentPresence;
    if (!presence || presence.worldId !== context.worldId || (!local && root.world?.island?.clanId !== owner.clan.id))
        throw new Error('Fortifications need their owning physical settlement.');
    const paths = context.palisadePaths?.(owner) ?? presence.site.protectedPaths ?? [];
    const protectedPaths = local ? [...(context.world.settlement.accessPaths ?? []), ...paths] : paths;
    const anchors = [
        ...Object.values(presence.residents).map(actor => actor.home),
        ...(owner.fortifications?.projects.filter(p => p.status === 'building').map(p => p.worksite) ?? []),
    ];
    return {
        clanId: owner.clan.id,
        worldId: context.worldId,
        siteId: local ? owner.clan.id : root.world!.island!.siteId,
        center: presence.site.center,
        protectedPaths,
        homeAndWorkAnchors: anchors,
        shoreApproach: local ? (context.world.settlement.harbor ?? undefined) : undefined,
    };
}
