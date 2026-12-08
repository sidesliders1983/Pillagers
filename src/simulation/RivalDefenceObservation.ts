import { rivalDefencePolicy } from './RivalDefencePolicy';
import type { SimulationEvent, SimulationState } from './SimulationCore';
import type { Point2 } from '../world-generation/WorldBlueprint';

export type ThreatTier = 'calm' | 'watchful' | 'alarm';
export interface EvidenceRef {
    clanId: string;
    eventId: string;
}
export interface DefenceMemory {
    id: string;
    seenAt: number;
    alertedAt: number | null;
    hostileAt: number | null;
    encounterAt: number | null;
    sector: number;
    approach?: Point2;
    point: Point2;
    evidence: EvidenceRef;
    hostileEvidence?: EvidenceRef;
    alertedEvidence?: EvidenceRef;
    encounterEvidence?: EvidenceRef;
}

export const defenceTick = (s: SimulationState) => s.time.winter * s.ticksPerWinter + s.time.tick;
export function approachSector(origin: Point2, p: Point2) {
    return (Math.round(Math.atan2(p.z - origin.z, p.x - origin.x) / (Math.PI / 4)) + 8) % 8;
}
export function eventFor(root: SimulationState, ref: EvidenceRef) {
    if (!ref || typeof ref.eventId !== 'string' || typeof ref.clanId !== 'string') return undefined;
    const clan = ref.clanId === root.clan.id ? root : root.world?.targetClans[ref.clanId];
    const event = clan?.events[Number(ref.eventId.slice(6)) - 1];
    return event?.id === ref.eventId ? event : undefined;
}

export function observeDefenceSituation(
    root: SimulationState,
    clan: SimulationState,
    memory: DefenceMemory[],
    since: number,
    rootEventOffset: number,
    clanEventOffset: number,
    policy = rivalDefencePolicy
) {
    const territory = root.world!.territory!,
        now = defenceTick(root),
        center = clan.residentPresence!.site.center;
    const find = (id: string, point: Point2, tick: number, evidence: EvidenceRef) => {
        let entry = memory.find(m => m.id === id);
        if (!entry) {
            entry = {
                id,
                seenAt: tick,
                alertedAt: null,
                hostileAt: null,
                encounterAt: null,
                sector: -1,
                point: { ...point },
                evidence,
            };
            memory.push(entry);
        }
        if (tick >= entry.seenAt) {
            entry.seenAt = tick;
            entry.point = { ...point };
            if (Math.hypot(point.x - center.x, point.z - center.z) >= 2) {
                entry.approach = { ...point };
                entry.sector = approachSector(center, point);
            }
        }
        return entry;
    };
    for (const incident of Object.values(territory.incidents)) {
        const observation = incident.observation;
        if (incident.defendingClanId !== clan.clan.id || observation.tick < since) continue;
        const ref = { clanId: root.clan.id, eventId: incident.sourceEventIds.at(-1)! };
        if (incident.phase === 'Closed') {
            if (incident.closedAt === now) {
                const prior = memory.find(m => m.id === incident.id);
                if (prior || observation.tick === now) {
                    const entry = find(incident.id, observation.intruderPosition, observation.tick, ref);
                    entry.evidence = ref;
                    const previousId = incident.sourceEventIds.at(-2);
                    if (previousId) {
                        const previous = { clanId: root.clan.id, eventId: previousId };
                        const phase = eventFor(root, previous)?.details?.phase;
                        if (phase === 'Hostile') {
                            entry.hostileAt = observation.tick;
                            entry.hostileEvidence = previous;
                        }
                        if (phase === 'Alerted') {
                            entry.alertedAt = observation.tick;
                            entry.alertedEvidence = previous;
                        }
                    }
                }
            }
            continue;
        }
        if (observation.tick !== now) continue;
        const entry = find(incident.id, observation.intruderPosition, observation.tick, ref);
        entry.evidence = ref;
        if (incident.phase === 'Hostile') {
            entry.hostileAt = observation.tick;
            entry.hostileEvidence = ref;
        }
        if (incident.phase === 'Alerted') {
            entry.alertedAt = observation.tick;
            entry.alertedEvidence = ref;
        }
    }
    const encounter = (event: SimulationEvent, owner: string) => {
        const details = event.details,
            id = details?.encounterId;
        if (typeof id !== 'string') return;
        const record = root.world?.encounters?.records[id];
        if (!record || record.defendingClanId !== clan.clan.id) return;
        const ownLoss = owner === clan.clan.id && event.type === 'PersonaDied' && !!event.personaId;
        const witnessed = owner === root.clan.id && event.type === 'EncounterCommitted' && record.defenderIds.length > 0;
        const exchange =
            owner === root.clan.id &&
            event.type === 'EncounterExchange' &&
            record.exchanges.at(-1)?.actions.some(a => a.actorClanId === clan.clan.id || a.targetClanId === clan.clan.id);
        if (!ownLoss && !witnessed && !exchange) return;
        const ref = { clanId: owner, eventId: event.id };
        const entry = find(record.incidentId ?? id, record.position, now, ref);
        entry.encounterAt = now;
        entry.encounterEvidence = ref;
    };
    for (let i = rootEventOffset; i < root.events.length; i++) encounter(root.events[i], root.clan.id);
    for (let i = clanEventOffset; i < clan.events.length; i++) encounter(clan.events[i], clan.clan.id);
    const fresh = Object.values(territory.incidents).filter(
        i =>
            i.defendingClanId === clan.clan.id &&
            i.phase !== 'Closed' &&
            i.lastSeenAt >= since &&
            now - i.lastSeenAt <= territory.policy.lostContactTicks
    );
    const liveIds = new Set(fresh.map(i => i.id));
    if (memory.length > policy.memoryLimit) {
        const priority = (m: DefenceMemory) =>
            (liveIds.has(m.id) ? 4 : 0) +
            (now - Math.max(m.hostileAt ?? -Infinity, m.encounterAt ?? -Infinity) <= policy.watchTicks ? 2 : 0) +
            (now - (m.alertedAt ?? -Infinity) <= policy.alertTicks ? 1 : 0);
        memory.sort((a, b) => priority(b) - priority(a) || b.seenAt - a.seenAt || a.id.localeCompare(b.id));
        memory.length = policy.memoryLimit;
    }
    let tier: ThreatTier = 'calm';
    if (
        fresh.some(i => i.phase === 'Hostile') ||
        memory.some(m => now - Math.max(m.hostileAt ?? -Infinity, m.encounterAt ?? -Infinity) <= policy.alarmTicks)
    )
        tier = 'alarm';
    else if (
        fresh.length ||
        memory.some(
            m =>
                now - (m.alertedAt ?? -Infinity) <= policy.alertTicks ||
                now - Math.max(m.hostileAt ?? -Infinity, m.encounterAt ?? -Infinity) <= policy.watchTicks
        )
    )
        tier = 'watchful';
    return {
        tier,
        hostile: fresh
            .filter(i => i.phase === 'Hostile')
            .map(i => ({
                position: i.observation.intruderPosition,
                tick: i.lastSeenAt,
                sector: memory.find(m => m.id === i.id)?.sector ?? -1,
            })),
    };
}
