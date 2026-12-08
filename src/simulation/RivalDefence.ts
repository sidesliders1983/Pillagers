import { palisadeBodies, palisadeSegments, passageIntersects, type PalisadeLine } from '../fortifications/PalisadeKit';
import { planRoute, propagateRouteBudget, RouteBudgetDeferred } from '../world-generation/LandRoutes';
import { assignClanOccupation, availableOccupationIds } from './Mechanics';
import { farmyards, reconcileFarmyards } from './Farmyards';
import { eligibleTerritorialObserver, territorialDuty } from './ResidentPresence';
import {
    fortificationContext,
    issueFortification,
    nextPalisadeId,
    palisadeSegmentId,
    palisadeQuote,
    workerReason,
    type FortificationCommand,
    type PalisadeProject,
} from './Fortifications';
import { physicalRival } from './FortificationSite';
import { canLendWorker, defenceReserves, defenceWorkers, type WorkerChoice } from './RivalDefenceEconomy';
import {
    approachSector,
    defenceTick,
    eventFor,
    observeDefenceSituation,
    type DefenceMemory,
    type ThreatTier,
} from './RivalDefenceObservation';
import { searchDefenceLine } from './RivalDefenceTerrain';
import type { SimulationEvent, SimulationState, Occupation } from './SimulationCore';
import type { PhysicalExpeditionContext } from './SpatialExpeditions';

import { rivalDefencePolicy, type DefenceTickWork } from './RivalDefencePolicy';
const reasons = [
    'review-pending',
    'food-reserve',
    'upkeep-priority',
    'materials-reserve',
    'no-worker',
    'worksite-unsafe',
    'no-useful-placement',
    'route-budget-deferred',
    'waiting-worker',
    'gate-occupied',
    'access-required',
    'target-reached',
    'building',
] as const;
type Reason = (typeof reasons)[number];
interface Lease {
    worker: string;
    previous: Occupation | null;
    entry: number;
    since: number;
    until: number;
    eventId: string;
}
export interface RivalDefenceState {
    version: 1;
    clanId: string;
    worldId: string;
    siteId: string;
    adoptedAt: number;
    policy: typeof rivalDefencePolicy;
    nextReview: number;
    retryGate: number;
    lastGateThreat: number | null;
    cursor: number;
    backoffUntil: number;
    windowStart: number;
    gross: number;
    tier: ThreatTier;
    memory: DefenceMemory[];
    reason: Reason;
    activeId: string | null;
    lastLabour: number;
    lease: Lease | null;
    workerBackoff: Record<string, number>;
}
export function inspectRivalDefence(root: SimulationState) {
    const saved = physicalRival(root)?.rivalDefence;
    return saved ? structuredClone(saved) : undefined;
}
function controller(root: SimulationState, clan: SimulationState) {
    if (clan.rivalDefence) return clan.rivalDefence;
    const link = root.world!.island!,
        now = defenceTick(root),
        policy = structuredClone(rivalDefencePolicy);
    const phase = [...clan.clan.id].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % policy.reviewTicks, 0);
    const saved: RivalDefenceState = {
        version: 1,
        clanId: clan.clan.id,
        worldId: link.worldId,
        siteId: link.siteId,
        adoptedAt: now,
        policy,
        nextReview: now + ((phase - (now % policy.reviewTicks) + policy.reviewTicks) % policy.reviewTicks),
        retryGate: now,
        lastGateThreat: null,
        cursor: 0,
        backoffUntil: now,
        windowStart: now,
        gross: 0,
        tier: 'calm',
        memory: [],
        reason: 'review-pending',
        activeId: null,
        lastLabour: now,
        lease: null,
        workerBackoff: {},
    };
    clan.rivalDefence = saved;
    clan.events.push({
        id: 'event-' + (clan.events.length + 1),
        time: { ...clan.time },
        type: 'RivalDefenceAdopted',
        details: { worldId: link.worldId, siteId: link.siteId, policy: structuredClone(policy) },
    });
    return saved;
}
function ownedJob(clan: SimulationState) {
    return clan.fortifications?.projects.find(p => p.status === 'building');
}
function leaseIsCurrent(clan: SimulationState, lease: Lease) {
    const person = clan.personas[lease.worker],
        history = person?.occupationHistory;
    return (
        !!person &&
        person.deathWinter === null &&
        person.occupation === 'boatbuilder' &&
        !clan.mechanics!.people[person.id].occupationLocked &&
        history.length === lease.entry + 1 &&
        history[lease.entry].endedAt === null &&
        history[lease.entry].startedAt.winter * clan.ticksPerWinter + history[lease.entry].startedAt.tick === lease.since
    );
}
function release(clan: SimulationState, s: RivalDefenceState, now: number) {
    const lease = s.lease;
    if (!lease) return;
    if (leaseIsCurrent(clan, lease)) {
        if (!eligibleTerritorialObserver(clan, lease.worker) || territorialDuty(clan, lease.worker)) return;
        const farms = farmyards(clan).map(f => f.id);
        assignClanOccupation(clan, lease.worker, lease.previous, false);
        reconcileFarmyards(clan, farms);
    }
    s.workerBackoff[lease.worker] = now + s.policy.sweepCooldown;
    s.lease = null;
}

/** A speculative worker, route, stock, and receipts belong to the same unpublished clan copy. */
function transact(
    root: SimulationState,
    clan: SimulationState,
    base: PhysicalExpeditionContext,
    cmd: FortificationCommand,
    worker?: WorkerChoice
) {
    const proposal = structuredClone(clan),
        link = root.world!.island!;
    const tentative = {
        ...root,
        world: { ...root.world!, targetClans: { ...root.world!.targetClans, [link.clanId]: proposal } },
    };
    const farms = farmyards(proposal).map(f => f.id);
    let lease: Lease | undefined;
    if (worker && worker.previous !== 'boatbuilder') {
        assignClanOccupation(proposal, worker.id, 'boatbuilder', false);
        lease = {
            worker: worker.id,
            previous: worker.previous,
            entry: proposal.personas[worker.id].occupationHistory.length - 1,
            since: defenceTick(proposal),
            until: defenceTick(proposal) + proposal.rivalDefence!.policy.windowTicks,
            eventId: proposal.events.at(-1)!.id,
        };
        // Changing the last farmer in a house can append its own, separate farmyard receipt.
        reconcileFarmyards(proposal, farms);
    }
    issueFortification(tentative, proposal, cmd, fortificationContext(tentative, base));
    proposal.rivalDefence = clan.rivalDefence;
    root.world!.targetClans[link.clanId] = proposal;
    if (lease) proposal.rivalDefence!.lease = lease;
    return proposal;
}

function returnNeedsGate(clan: SimulationState, project: PalisadeProject, c: PhysicalExpeditionContext) {
    const gate = palisadeSegments(project.line).find(s => s.kind === 'gate')!,
        closed = palisadeBodies(gate, false);
    const after = {
        ...c,
        blocksPassage: (a: typeof gate.a, b: typeof gate.a, r: number) =>
            !!c.blocksPassage?.(a, b, r) || closed.some(box => passageIntersects(box, a, b, r)),
    };
    for (const [id, actor] of Object.entries(clan.residentPresence!.residents)) {
        if (actor.travelled >= actor.distance || !(actor.mode === 'return' || ownedJob(clan)?.workerId === id)) continue;
        let length = 0;
        const blocked = actor.route.some((p, i) => {
            if (!i) return false;
            const start = actor.route[i - 1],
                previous = length;
            length += Math.hypot(p.x - start.x, p.z - start.z);
            return (
                length > actor.travelled &&
                closed.some(box => passageIntersects(box, previous < actor.travelled ? actor.position : start, p, 0.48))
            );
        });
        if (blocked) {
            try {
                planRoute(after, actor.route.at(-1)!, actor.position, true, {
                    strictExclusions: true,
                    strictNavigation: true,
                    allowTargetAdjustment: false,
                });
            } catch (e) {
                propagateRouteBudget(e);
                return true;
            }
        }
    }
    return false;
}
function gateIntent(
    root: SimulationState,
    clan: SimulationState,
    saved: RivalDefenceState,
    base: PhysicalExpeditionContext,
    hostile: ReturnType<typeof observeDefenceSituation>['hostile'],
    now: number
) {
    const p = clan.fortifications?.projects.find(p => p.status === 'complete' && p.line.modules.includes('gate'));
    if (!p) return;
    const gate = palisadeSegments(p.line).find(s => s.kind === 'gate')!,
        center = clan.residentPresence!.site.center;
    const sector = approachSector(center, gate.center),
        radius = root.world!.territory!.policy.sightRadius;
    const relevant = hostile.filter(
        e =>
            e.sector === sector &&
            Math.hypot(e.position.x - gate.center.x, e.position.z - gate.center.z) <= radius &&
            (e.position.x - gate.center.x) * -Math.sin(gate.angle) + (e.position.z - gate.center.z) * Math.cos(gate.angle) >=
                0
    );
    if (relevant.length) saved.lastGateThreat = Math.max(...relevant.map(e => e.tick));
    if (now < saved.retryGate || (now - saved.adoptedAt) % saved.policy.gateTicks) return;
    let open = p.gateOpen;
    if (relevant.length) open = false;
    else if (now - (saved.lastGateThreat ?? -Infinity) >= saved.policy.reopenTicks) open = true;
    if (open && p.gateOpen) return;
    const c = fortificationContext(root, base)!;
    try {
        if (returnNeedsGate(clan, p, c)) {
            open = true;
            saved.reason = 'access-required';
            saved.retryGate = now + saved.policy.retryTicks;
        }
        if (open === p.gateOpen) return;
        issueFortification(
            root,
            clan,
            { type: 'SetPalisadeGate', projectId: p.id, segmentId: palisadeSegmentId(p.id, gate.index), open },
            c
        );
    } catch (e) {
        saved.retryGate = now + saved.policy.retryTicks;
        saved.reason =
            e instanceof RouteBudgetDeferred
                ? 'route-budget-deferred'
                : String(e).includes('occupied')
                  ? 'gate-occupied'
                  : 'access-required';
    }
}

export function stepRivalDefence(
    root: SimulationState,
    base: PhysicalExpeditionContext,
    budget: DefenceTickWork,
    rootEventOffset: number,
    clanEventOffset: number,
    labourChanged: boolean,
    completionDeferred: boolean
) {
    const clan = physicalRival(root),
        island = root.world?.island;
    if (
        !clan?.residentPresence ||
        !island ||
        !clan.mechanics ||
        !root.world?.territory ||
        !root.discovery ||
        !root.discovery.clans[clan.clan.id] ||
        clan.residentPresence.worldId !== base.worldId
    )
        return;
    const now = defenceTick(root),
        s = controller(root, clan),
        policy = s.policy;
    const c = { ...base, navigationBudget: budget };
    const observed = observeDefenceSituation(root, clan, s.memory, s.adoptedAt, rootEventOffset, clanEventOffset, policy);
    s.tier = observed.tier;
    if (now - s.windowStart >= policy.windowTicks) {
        s.windowStart += Math.floor((now - s.windowStart) / policy.windowTicks) * policy.windowTicks;
        s.gross = 0;
    }
    const job = ownedJob(clan);
    if (labourChanged) s.lastLabour = now;
    if (job?.id !== s.activeId) {
        s.activeId = job?.id ?? null;
        if (job) s.lastLabour = now;
    }
    if (s.lease && (!leaseIsCurrent(clan, s.lease) || (job && job.workerId !== s.lease.worker))) release(clan, s, now);
    if (completionDeferred) s.reason = 'route-budget-deferred';
    gateIntent(root, clan, s, c, observed.hostile, now);
    if (now < s.nextReview) return;
    s.nextReview = now + policy.reviewTicks;
    for (const [id, until] of Object.entries(s.workerBackoff)) if (now >= until) delete s.workerBackoff[id];
    const reserves = defenceReserves(clan),
        allowance = Math.max(
            0,
            Math.min(policy.caps[s.tier] - s.gross, Math.floor((clan.stocks.materials - reserves.floor) / 2))
        );
    const stop: Reason | null = reserves.debt
        ? 'upkeep-priority'
        : clan.stocks.food < Math.ceil(1.25 * reserves.need)
          ? 'food-reserve'
          : allowance < 1
            ? 'materials-reserve'
            : null;
    try {
        if (job) {
            if (
                s.lease &&
                s.lease.worker === job.workerId &&
                leaseIsCurrent(clan, s.lease) &&
                (now >= s.lease.until ||
                    stop === 'food-reserve' ||
                    stop === 'upkeep-priority' ||
                    !canLendWorker(clan, s.lease.worker, 0, reserves, budget)) &&
                eligibleTerritorialObserver(clan, s.lease.worker) &&
                !territorialDuty(clan, s.lease.worker)
            ) {
                release(clan, s, now);
                s.reason = 'waiting-worker';
                return;
            }
            // Full paid work can be waiting solely for clearance or a budgeted completion proof.
            const labourStalled = job.progress < job.work && now - s.lastLabour >= policy.cancelAfter;
            if (!labourStalled && !workerReason(clan, job.workerId, job)) {
                if (!completionDeferred) s.reason = 'building';
                return;
            }
            s.reason = 'waiting-worker';
            const replacement = defenceWorkers(clan, s.workerBackoff, now, 0, job.id, budget).find(
                w => w.id !== job.workerId && ((!s.lease && !stop) || w.previous === 'boatbuilder')
            );
            if (replacement) {
                transact(
                    root,
                    clan,
                    c,
                    { type: 'AssignPalisadeCarpenter', projectId: job.id, workerId: replacement.id },
                    replacement
                );
            } else if (now - s.lastLabour >= policy.cancelAfter) {
                const next = transact(root, clan, c, { type: 'CancelPalisade', projectId: job.id });
                s.activeId = null;
                s.backoffUntil = now + policy.sweepCooldown;
                release(next, s, now);
            }
            return;
        }
        const extent =
            clan.fortifications?.projects.reduce((n, p) => n + (p.status === 'cancelled' ? 0 : p.line.modules.length), 0) ??
            0;
        if (stop || extent >= policy.targets[s.tier]) {
            s.reason = stop ?? 'target-reached';
            release(clan, s, now);
            return;
        }
        if (s.lease && (now >= s.lease.until || !canLendWorker(clan, s.lease.worker, 1, reserves, budget))) {
            release(clan, s, now);
            return;
        }
        if (now < s.backoffUntil) return;
        const candidates = defenceWorkers(clan, s.workerBackoff, now, 1, undefined, budget);
        const worker = candidates.find(w => !s.lease || w.id === s.lease.worker || w.previous === 'boatbuilder');
        if (!worker) {
            s.reason = 'no-worker';
            return;
        }
        const latest = s.memory
            .filter(m => m.hostileAt !== null || m.encounterAt !== null)
            .sort(
                (a, b) =>
                    Math.max(b.hostileAt ?? 0, b.encounterAt ?? 0) - Math.max(a.hostileAt ?? 0, a.encounterAt ?? 0) ||
                    a.id.localeCompare(b.id)
            )[0];
        const outcome = searchDefenceLine(
            root,
            clan,
            fortificationContext(root, c)!,
            s,
            Math.min(allowance, worker.maxSpend),
            s.tier === 'calm' ? -1 : (latest?.sector ?? -1),
            observed.hostile,
            policy.candidateLimit,
            policy.attempts,
            (line: PalisadeLine) => {
                const id = nextPalisadeId(clan);
                try {
                    transact(
                        root,
                        clan,
                        c,
                        { type: 'CommissionPalisade', line, workerId: worker.id, projectId: id, worldId: base.worldId },
                        worker
                    );
                } catch (e) {
                    propagateRouteBudget(e);
                    return false;
                }
                s.gross += palisadeQuote(line, clan.fortifications?.policy).cost;
                s.activeId = id;
                s.lastLabour = now;
                s.cursor = 0;
                s.reason = 'building';
                return true;
            },
            clan.residentPresence.residents[worker.id].position,
            budget
        );
        if (!outcome.built) {
            s.reason = outcome.unsafe ? 'worksite-unsafe' : 'no-useful-placement';
            if (outcome.wrapped) {
                s.backoffUntil = now + policy.sweepCooldown;
                release(clan, s, now);
            }
        }
    } catch (e) {
        if (!(e instanceof RouteBudgetDeferred)) throw e;
        s.reason = 'route-budget-deferred';
        if (s.cursor === 0) s.backoffUntil = now + policy.sweepCooldown;
    }
}

export function validateRivalDefence(clan: SimulationState, root: SimulationState | undefined, receipt?: SimulationEvent) {
    const s = clan.rivalDefence;
    if (!s && !receipt) return;
    const fail = (): never => {
        throw new Error('Invalid saved rival defence controller or evidence.');
    };
    if (
        !s ||
        !receipt ||
        !clan.mechanics ||
        !clan.residentPresence ||
        !clan.entityPrefix ||
        (root && (!root.world?.island || physicalRival(root) !== clan))
    )
        return fail();
    const now = defenceTick(clan),
        link = root?.world?.island,
        policy = s.policy;
    const nat = (v: number) => Number.isSafeInteger(v) && v >= 0;
    const tick = (v: number) => nat(v) && v >= s.adoptedAt && v <= now;
    if (
        s.version !== 1 ||
        s.clanId !== clan.clan.id ||
        (link && (s.worldId !== link.worldId || s.siteId !== link.siteId)) ||
        s.worldId !== clan.residentPresence.worldId ||
        !nat(s.adoptedAt) ||
        s.adoptedAt < (link?.foundedAt ?? clan.residentPresence.adoptedAt) ||
        s.adoptedAt > now ||
        receipt.time.winter * clan.ticksPerWinter + receipt.time.tick !== s.adoptedAt ||
        receipt.details?.worldId !== s.worldId ||
        receipt.details.siteId !== s.siteId ||
        !policy ||
        !policy.targets ||
        !policy.caps ||
        policy.version !== 1
    )
        fail();
    const adopted = receipt.details!.policy as typeof policy;
    if (!adopted || !adopted.targets || !adopted.caps) fail();
    for (const [k, v] of Object.entries(rivalDefencePolicy)) {
        const key = k as keyof typeof policy;
        if (
            typeof v === 'number' &&
            (!nat(policy[key] as number) ||
                (policy[key] as number) < 1 ||
                (policy[key] as number) > v ||
                adopted[key] !== policy[key])
        )
            fail();
    }
    for (const t of ['calm', 'watchful', 'alarm'] as const)
        for (const field of ['targets', 'caps'] as const)
            if (
                !nat(policy[field][t]) ||
                policy[field][t] > rivalDefencePolicy[field][t] ||
                adopted[field][t] !== policy[field][t]
            )
                fail();
    if (
        !Object.hasOwn(policy.targets, s.tier) ||
        !reasons.includes(s.reason) ||
        !tick(s.windowStart) ||
        (s.windowStart - s.adoptedAt) % policy.windowTicks ||
        now - s.windowStart >= policy.windowTicks ||
        !nat(s.gross) ||
        s.gross > Math.max(...Object.values(policy.caps)) ||
        !tick(s.lastLabour) ||
        !nat(s.cursor) ||
        s.cursor > 5000 ||
        !nat(s.nextReview) ||
        s.nextReview < now ||
        s.nextReview > now + policy.reviewTicks ||
        !nat(s.retryGate) ||
        s.retryGate > now + policy.retryTicks ||
        !nat(s.backoffUntil) ||
        s.backoffUntil > now + policy.sweepCooldown ||
        (s.lastGateThreat !== null && !tick(s.lastGateThreat)) ||
        !s.workerBackoff ||
        typeof s.workerBackoff !== 'object' ||
        Array.isArray(s.workerBackoff) ||
        !Array.isArray(s.memory) ||
        s.memory.length > policy.memoryLimit ||
        new Set(s.memory.map(m => m.id)).size !== s.memory.length
    )
        fail();
    const jobs = clan.fortifications?.projects ?? [],
        active = jobs.filter(p => p.status === 'building');
    if (
        s.activeId !== (active[0]?.id ?? null) ||
        active.filter(p => p.startedAt >= s.adoptedAt).length > 1 ||
        jobs.filter(p => p.startedAt >= s.windowStart).reduce((n, p) => n + p.cost, 0) !== s.gross
    )
        fail();
    for (const [id, until] of Object.entries(s.workerBackoff))
        if ((!clan.personas[id] && !clan.personaArchive?.[id]) || !nat(until) || until > now + policy.sweepCooldown) fail();
    if (s.lease) {
        const l = s.lease,
            person = clan.personas[l.worker] ?? clan.personaArchive?.[l.worker];
        const e = eventFor(root ?? clan, { clanId: clan.clan.id, eventId: l.eventId });
        if (
            !person ||
            !nat(l.entry) ||
            !tick(l.since) ||
            !nat(l.until) ||
            l.until < l.since ||
            l.until > l.since + policy.windowTicks ||
            (l.previous !== null && !availableOccupationIds(clan).includes(l.previous)) ||
            l.previous === 'boatbuilder' ||
            e?.type !== 'OccupationAssigned' ||
            e.personaId !== l.worker ||
            e.details?.occupation !== 'boatbuilder' ||
            e.details?.autonomous !== true ||
            e.time.winter * clan.ticksPerWinter + e.time.tick !== l.since ||
            person.occupationHistory[l.entry]?.occupation !== 'boatbuilder' ||
            person.occupationHistory[l.entry].startedAt.winter * clan.ticksPerWinter +
                person.occupationHistory[l.entry].startedAt.tick !==
                l.since
        )
            fail();
    }
    for (const m of s.memory) {
        if (
            !m ||
            typeof m.id !== 'string' ||
            !tick(m.seenAt) ||
            !m.point ||
            !Number.isFinite(m.point.x) ||
            !Number.isFinite(m.point.z) ||
            !Number.isSafeInteger(m.sector) ||
            m.sector < -1 ||
            m.sector > 7 ||
            (m.approach
                ? !Number.isFinite(m.approach.x) ||
                  !Number.isFinite(m.approach.z) ||
                  m.sector !== approachSector(clan.residentPresence.site.center, m.approach)
                : m.sector !== -1) ||
            [m.hostileAt, m.alertedAt, m.encounterAt].some(t => t !== null && (!tick(t) || t > m.seenAt))
        )
            fail();
        // A detached clan is also a supported read model. Cross-clan receipts are verified by its world root.
        if (!root?.world) continue;
        for (const [at, ref, phase] of [
            [m.hostileAt, m.hostileEvidence, 'Hostile'],
            [m.alertedAt, m.alertedEvidence, 'Alerted'],
        ] as const) {
            if (at === null) {
                if (ref) fail();
                continue;
            }
            const e = ref && ref.clanId === root.clan.id ? eventFor(root, ref) : undefined;
            if (
                !e ||
                !e.type.startsWith('TerritoryIncident') ||
                e.details?.defendingClanId !== clan.clan.id ||
                e.details.incidentId !== m.id ||
                e.details.phase !== phase ||
                e.time.winter * clan.ticksPerWinter + e.time.tick > at
            )
                fail();
        }
        if ((m.encounterAt !== null) !== !!m.encounterEvidence) fail();
        if (m.encounterEvidence) {
            const e = eventFor(root, m.encounterEvidence);
            if (!e || e.time.winter * clan.ticksPerWinter + e.time.tick !== m.encounterAt) fail();
        }
        const incident = root.world.territory?.incidents[m.id];
        const e = eventFor(root, m.evidence);
        const archived = e?.details?.observation as { tick: number; intruderPosition: typeof m.point } | undefined;
        const contact = m.encounterEvidence && eventFor(root, m.encounterEvidence);
        const location = contact && root.world.encounters?.records[String(contact.details?.encounterId)]?.position;
        const matches = (p?: typeof m.point) => p?.x === m.point.x && p.z === m.point.z;
        if (
            !(
                incident &&
                incident.defendingClanId === clan.clan.id &&
                incident.lastSeenAt === m.seenAt &&
                matches(incident.observation.intruderPosition)
            ) &&
            !(archived && archived.tick === m.seenAt && matches(archived.intruderPosition)) &&
            !(m.encounterAt === m.seenAt && matches(location))
        )
            fail();
        for (const ref of [m.evidence, ...(m.encounterEvidence ? [m.encounterEvidence] : [])]) {
            if (!ref || typeof ref.eventId !== 'string' || ![clan.clan.id, root.clan.id].includes(ref.clanId)) fail();
            const e = eventFor(root, ref);
            const record = root.world.encounters?.records[String(e?.details?.encounterId)];
            if (
                !e ||
                (!(
                    ref.clanId === root.clan.id &&
                    e.type.startsWith('TerritoryIncident') &&
                    e.details?.incidentId === m.id &&
                    e.details.defendingClanId === clan.clan.id
                ) &&
                    !(
                        record &&
                        record.defendingClanId === clan.clan.id &&
                        (record.incidentId ?? record.id) === m.id &&
                        ((ref.clanId === root.clan.id &&
                            ['EncounterCommitted', 'EncounterExchange'].includes(e.type) &&
                            record.defenderIds.length > 0) ||
                            (ref.clanId === clan.clan.id && e.type === 'PersonaDied'))
                    ))
            )
                fail();
        }
    }
}
