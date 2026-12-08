import { fortificationSite, physicalRival } from './FortificationSite';
import { residentMovementConfig } from '../systems/SocialEncounters';
import { palisadeIntersection, compatibleJoin, axisAlignedPlot, overlapsPalisade, palisadeBodies, palisadeKit, palisadePoint, palisadeReservation, palisadeSegments, passageIntersects, validPalisadeLine, type PalisadeFootprint, type PalisadeLine, type PalisadeModule } from '../fortifications/PalisadeKit';
import { planRoute, propagateRouteBudget, RouteBudgetDeferred } from '../world-generation/LandRoutes';
import { createBlueprintSurface } from '../world-generation/TerrainQueries';
import type { Point2 } from '../world-generation/WorldBlueprint';
import type { SimulationState } from './SimulationCore';
import { carpenterJob, inspectWork } from './Mechanics';
import { presenceAtGathering, residentAtHome, setPresenceRoute } from './ResidentPresence';
import { spatialMemberPosition, type PhysicalExpeditionContext } from './SpatialExpeditions';

export const palisadePolicy = {
    materials: { wall: 2, half: 1, gate: 3 }, work: { wall: 80000, half: 40000, gate: 120000 },
    reach: 80, workRadius: 1.5, retryTicks: 25,
};
export interface PalisadeProject {
    id: string; line: PalisadeLine; workerId: string; worksite: Point2; progress: number;
    cost: number; work: number; startedAt: number; finishedAt: number | null;
    status: 'building' | 'complete' | 'cancelled'; gateOpen: boolean; consumed: number; refunded: number;
}
export interface FortificationState {
    version: 1; clanId: string; worldId: string; revision: number; accessRevision: number;
    policy: typeof palisadePolicy; projects: PalisadeProject[];
}
export type FortificationCommand =
    { type: 'CommissionPalisade'; line: PalisadeLine; workerId: string; projectId: string; worldId: string } |
    { type: 'CancelPalisade'; projectId: string } | { type: 'AssignPalisadeCarpenter'; projectId: string; workerId: string } |
    { type: 'SetPalisadeGate'; projectId: string; segmentId: string; open: boolean };
const clock = (s: SimulationState) => s.time.winter * s.ticksPerWinter + s.time.tick;
const distance = (a: Point2, b: Point2) => Math.hypot(a.x - b.x, a.z - b.z);
const point = (p: Point2) => !!p && Number.isFinite(p.x) && Number.isFinite(p.z);
export const palisadeSegmentId = (id: string, index: number) => id + '/segment-' + (index + 1);
export const nextPalisadeId = (s: SimulationState) => s.clan.id + '/palisade-' + ((s.fortifications?.projects.length ?? 0) + 1);
function sameLine(a: PalisadeLine, b: PalisadeLine) {
    return validPalisadeLine(a) && a.start.x === b.start.x && a.start.z === b.start.z && a.heading === b.heading &&
        a.modules.length === b.modules.length && a.modules.every((k, i) => k === b.modules[i]);
}
export function palisadeQuote(line: PalisadeLine, policy = palisadePolicy) {
    if (!validPalisadeLine(line)) throw new Error('Choose a valid modular wall line with at most one gate.');
    const cost = line.modules.reduce((total, kind) => total + policy.materials[kind], 0);
    const work = line.modules.reduce((total, kind) => total + policy.work[kind], 0);
    if (!Number.isSafeInteger(cost * work)) throw new Error('Invalid fortification cost or work rate.');
    return { cost, work };
}
function settlements(root: SimulationState) {
    const rival = root.world?.island && root.world.targetClans[root.world.island.clanId];
    return rival ? [root, rival] : [root];
}
export function workerReason(s: SimulationState, id: string, own?: PalisadeProject) {
    if (!Object.hasOwn(s.personas, id) || s.personas[id].occupation !== 'boatbuilder') return 'Assign an available Carpenter.';
    const busy = carpenterJob(s, id);
    if (busy && busy !== own) return 'This Carpenter already has a fortification job.';
    const actor = s.residentPresence?.residents[id];
    if (!actor || presenceAtGathering(s, id)) return 'The Carpenter is unavailable at the settlement.';
    const reason = inspectWork(s, id, true).reason;
    return reason ? 'Carpenter unavailable: ' + reason.replaceAll('-', ' ') + '.' : '';
}
interface BlockIndex { revision: number; boxes: PalisadeFootprint[] }
const indices = new WeakMap<FortificationState, BlockIndex>();
// Command batches own freshly cloned state. Reuse geometry across those clones and
// distinguish divergent saves that happen to have equal revision numbers.
const recentLayouts = new Map<string, PalisadeFootprint[]>();
function bodies(registry: FortificationState) {
    const cached = indices.get(registry);
    if (cached?.revision === registry.accessRevision) return cached.boxes;
    const complete = registry.projects.filter(p => p.status === 'complete');
    const key = JSON.stringify(complete.map(p => [p.line.start.x, p.line.start.z, p.line.heading, p.line.modules, p.gateOpen]));
    let boxes = recentLayouts.get(key);
    if (!boxes) {
        boxes = complete.flatMap(p => palisadeSegments(p.line).flatMap(s => palisadeBodies(s, p.gateOpen)));
        if (recentLayouts.size >= 8) recentLayouts.delete(recentLayouts.keys().next().value!);
        recentLayouts.set(key, boxes);
    }
    indices.set(registry, { revision: registry.accessRevision, boxes });
    return boxes;
}
interface SightSolid { box: PalisadeFootprint; bottom: number; top: number }
const sightLayouts = new WeakMap<FortificationState, { revision: number; world: PhysicalExpeditionContext['world']; solids: SightSolid[] }>();
function sightSolids(registry: FortificationState, world: PhysicalExpeditionContext['world']) {
    const cached = sightLayouts.get(registry);
    if (cached?.revision === registry.accessRevision && cached.world === world) return cached.solids;
    const ground = createBlueprintSurface(world), solids: SightSolid[] = [];
    for (const project of registry.projects) {
        if (project.status !== 'complete') continue;
        for (const segment of palisadeSegments(project.line)) {
            const y = ground.surfaceHeightAt(segment.center.x,segment.center.z);
            const add = (box: PalisadeFootprint, low: number, high: number, base = y) =>
                solids.push({ box, bottom: base + low, top: base + high });
            const shapes = palisadeBodies(segment,project.gateOpen);
            for (const end of [segment.a, segment.b]) add({ ...end, angle: segment.angle,
                halfWidth: palisadeKit.postWidth/2, halfDepth: palisadeKit.postWidth/2 },
                -palisadeKit.groundEmbed, palisadeKit.height, ground.surfaceHeightAt(end.x,end.z));
            if (segment.kind !== 'gate') {
                add(shapes[0], -palisadeKit.groundEmbed, palisadeKit.height - .02);
            } else {
                for (const leaf of shapes.slice(2)) add(leaf, .05, 1.90);
                add({ ...segment.center, angle: segment.angle, halfWidth: segment.span/2, halfDepth: .13 },
                    palisadeKit.height - .25, palisadeKit.height - .01);
            }
        }
    }
    sightLayouts.set(registry,{revision:registry.accessRevision,world,solids});
    return solids;
}
interface CollisionBinding {
    local?: FortificationState; rival?: FortificationState; localRevision: number; rivalRevision: number; result: PhysicalExpeditionContext;
}
const collisionBindings = new WeakMap<PhysicalExpeditionContext,CollisionBinding>();
const unwrapped = new WeakMap<PhysicalExpeditionContext, PhysicalExpeditionContext>();

export function fortificationContext(root: SimulationState, input?: PhysicalExpeditionContext,
    gateOverride?: { projectId: string; open: boolean }): PhysicalExpeditionContext | undefined {
    if (!input) return;
    const context = unwrapped.get(input) ?? input;
    const local = root.fortifications, rival = physicalRival(root)?.fortifications;
    const localRevision = local?.accessRevision ?? 0, rivalRevision = rival?.accessRevision ?? 0;
    if (!localRevision && !rivalRevision) return context;
    const cached = collisionBindings.get(context);
    if (!gateOverride && cached && cached.local === local && cached.rival === rival &&
        cached.localRevision === localRevision && cached.rivalRevision === rivalRevision) return cached.result;
    const registries = [local,rival].filter((r): r is FortificationState => !!r?.accessRevision);
    const boxes = registries.flatMap(reg => gateOverride && reg.projects.some(p => p.id === gateOverride.projectId)
        ? reg.projects.filter(p => p.status === 'complete').flatMap(p => palisadeSegments(p.line).flatMap(s =>
            palisadeBodies(s, p.id === gateOverride.projectId ? gateOverride.open : p.gateOpen))) : bodies(reg));
    const result: PhysicalExpeditionContext = { ...context,
        blocksPassage: (a, b, clearance) => !!context.blocksPassage?.(a, b, clearance) ||
            boxes.some(box => passageIntersects(box, a, b, clearance)),
        blocksSight: (a, b) => !!context.blocksSight?.(a,b) || registries.some(reg => sightSolids(reg,context.world).some(solid => {
            if (Math.max(a.y,b.y) < solid.bottom || Math.min(a.y,b.y) > solid.top) return false;
            const crossing = palisadeIntersection(solid.box,a,b);
            if (!crossing) return false;
            const first = a.y + (b.y-a.y)*crossing[0], last = a.y + (b.y-a.y)*crossing[1];
            return Math.max(first,last) >= solid.bottom && Math.min(first,last) <= solid.top;
        })) };
    if (!gateOverride) collisionBindings.set(context,{ local, rival, localRevision, rivalRevision, result });
    unwrapped.set(result, context);
    return result;
}
function positions(root: SimulationState): Point2[] {
    const result: Point2[] = [];
    for (const state of settlements(root)) {
        for (const [id, actor] of Object.entries(state.residentPresence?.residents ?? {}))
            if (residentAtHome(state, id) && !actor.placement) result.push(actor.position);
        for (const actor of Object.values(state.livestockPresence?.animals ?? {})) result.push(actor.position);
        if (state.custody) for (const list of [state.custody.people, state.custody.livestock])
            for (const actor of Object.values(list)) result.push(actor.position);
    }
    for (const m of Object.values(root.world?.spatial?.missions ?? {}))
        if (!['Returned', 'Lost'].includes(m.status) && m.transport?.phase !== 'embarked')
            for (const id of m.memberIds) if (root.personas[id]?.deathWinter === null) result.push(spatialMemberPosition(m, id));
    return result;
}
function occupied(boxes: PalisadeFootprint[], actors: Point2[]) {
    return actors.some(p => boxes.some(box => passageIntersects(box, p, p, residentMovementConfig.radius)));
}
function connected(c: PhysicalExpeditionContext, from: Point2, to: Point2) {
    try {
        const route = planRoute(c, to, from, true, { strictExclusions: true, strictNavigation: true });
        return !c.blocksPassage?.(route.target, to, palisadeKit.agentClearance);
    } catch (error) { propagateRouteBudget(error); return false; }
}
/** One proven exit is sufficient. Give each bearing a short search before spending the rest on a single difficult route. */
function hasSettlementExit(c: PhysicalExpeditionContext, center: Point2, destinations: readonly Point2[]) {
    const budget = c.navigationBudget;
    if (!budget) return destinations.some(p => connected(c,center,p));
    let pending = [...destinations];
    for (const share of [256,1024,budget.limit]) {
        const deferred: Point2[] = [];
        for (const p of pending) {
            const remaining = budget.limit-budget.expanded;
            if (remaining <= 0) throw new RouteBudgetDeferred();
            const slice = { limit: Math.min(remaining,share), expanded: 0 };
            try {
                if (connected({ ...c,navigationBudget:slice },center,p)) return true;
            } catch (e) {
                if (!(e instanceof RouteBudgetDeferred)) throw e;
                deferred.push(p);
            } finally { budget.expanded += slice.expanded; }
        }
        pending = deferred;
        if (!pending.length) return false;
    }
    throw new RouteBudgetDeferred();
}
function preservesAccess(root: SimulationState, state: SimulationState, c: PhysicalExpeditionContext, extra: PalisadeFootprint[], worksite?: Point2, prospective?: PhysicalExpeditionContext) {
    const after = prospective ?? { ...c, blocksPassage: (a: Point2, b: Point2, r: number) => !!c.blocksPassage?.(a, b, r) || extra.some(box => passageIntersects(box, a, b, r)) };
    const site = fortificationSite(root, state, c);
    const local = Object.entries(state.residentPresence!.residents).filter(([id, actor]) => residentAtHome(state, id) && !actor.placement);
    const points = [site.center, ...(worksite ? [worksite] : []), ...local.map(([, a]) => a.position), ...site.homeAndWorkAnchors];
    const anchors = [site.center];
    const harbor = site.shoreApproach;
    if (harbor) {
        // The berth may be water. Use the nearest accessible land approach on the settlement side.
        const dx = site.center.x - harbor.x, dz = site.center.z - harbor.z, length = Math.hypot(dx, dz) || 1;
        for (let offset = 0; offset <= 24; offset += c.world.navigation.spacing) {
            const shore = { x: harbor.x + dx / length * offset, z: harbor.z + dz / length * offset };
            if (connected(c, site.center, shore)) { anchors.push(shore); break; }
        }
    }
    const seen = new Set<string>();
    for (const p of points) {
        const key = p.x + ',' + p.z;
        if (seen.has(key)) continue;
        seen.add(key);
        for (const anchor of anchors) if (!connected(after, p, anchor) && connected(c, p, anchor))
            throw new Error('This line would cut off a resident, worksite or shore route.');
    }
    // A ring around all homes can preserve home-to-home access while cutting off the island.
    const reach = (state.fortifications?.policy ?? palisadePolicy).reach + c.world.navigation.spacing;
    const departures = Array.from({ length: 8 }, (_, i) => palisadePoint(site.center, i * Math.PI / 4, reach));
    if (!hasSettlementExit(after, site.center, departures) && hasSettlementExit(c, site.center, departures))
        throw new Error('This line would close the last route out of the settlement.');
}
function worksiteFor(state: SimulationState, c: PhysicalExpeditionContext, line: PalisadeLine, worker: string) {
    const actor = state.residentPresence!.residents[worker];
    const segments = palisadeSegments(line), mid = segments[Math.floor(segments.length / 2)];
    for (const side of [3, -3, 5, -5]) {
        const p = palisadePoint(mid.center, mid.angle, 0, side);
        try {
            const route = planRoute(c, p, actor.position, true, { strictExclusions: true, strictNavigation: true, allowTargetAdjustment: false });
            if (!segments.some(s => passageIntersects(palisadeReservation(s), route.target, route.target, .55))) return route.target;
        } catch (error) { propagateRouteBudget(error); }
    }
    throw new Error('The Carpenter cannot reach a worksite beside this line.');
}
export function inspectPalisadePlacement(root: SimulationState, state: SimulationState, line: PalisadeLine, worker: string, c: PhysicalExpeditionContext) {
    const policy = state.fortifications?.policy ?? palisadePolicy, quote = palisadeQuote(line, policy);
    const issue = workerReason(state, worker); if (issue) throw new Error(issue);
    if (state.stocks.materials < quote.cost) throw new Error('This project needs ' + quote.cost + ' Materials.');
    const surface = createBlueprintSurface(c.world), nav = c.world.navigation;
    const segments = palisadeSegments(line), actors = positions(root), site = state.residentPresence!.site;
    const old = settlements(root).flatMap(s => s.fortifications?.projects.filter(p => p.status !== 'cancelled').flatMap(p => palisadeSegments(p.line)) ?? []);
    const paths = settlements(root).filter(clan => clan.residentPresence).flatMap(clan => fortificationSite(root, clan, c).protectedPaths);
    for (const segment of segments) {
        const r = palisadeReservation(segment);
        if ([segment.a, segment.b].some(p => distance(p, site.center) > policy.reach)) throw new Error('Choose ground near this settlement.');
        let low = Infinity, high = -Infinity;
        for (let x = -r.halfWidth; x <= r.halfWidth + .5; x += .5) for (const z of [-r.halfDepth, 0, r.halfDepth]) {
            const p = palisadePoint(r, r.angle, Math.min(x, r.halfWidth), z);
            const col = Math.round((p.x - nav.bounds.minX) / nav.spacing), row = Math.round((p.z - nav.bounds.minZ) / nav.spacing);
            const h = surface.surfaceHeightAt(p.x, p.z);
            if (col < 0 || row < 0 || col >= nav.columns || row >= nav.rows || !nav.cells[row * nav.columns + col] || h <= c.world.waterLevel + .35)
                throw new Error('The footprint needs dry, walkable ground.');
            low = Math.min(low, h); high = Math.max(high, h);
        }
        if (high - low > palisadeKit.maximumRise) throw new Error('This section is too steep for its ground supports.');
        if (c.exclusions?.some(b => overlapsPalisade(r, axisAlignedPlot(b), .4))) throw new Error('A building plot, hearth or reserved site occupies this footprint.');
        if (c.world.settlement.harbor && passageIntersects(r, c.world.settlement.harbor, c.world.settlement.harbor, 3) || paths.some(path => path.some((p, i) => i > 0 && passageIntersects(r, path[i - 1], p, .6))))
            throw new Error('Keep the settlement path and harbour approach clear.');
        if (old.some(other => overlapsPalisade(r, palisadeReservation(other)) && !compatibleJoin(segment, other))) throw new Error('An existing or reserved fortification occupies this footprint.');
        if (occupied([r], actors)) throw new Error('A resident or animal occupies the proposed footprint.');
    }
    const worksite = worksiteFor(state, c, line, worker);
    preservesAccess(root, state, c, segments.flatMap(s => palisadeBodies(s, true)), worksite);
    if (state.clan.id !== root.clan.id && segments.some(s => s.kind === 'gate'))
        preservesAccess(root, state, c, segments.flatMap(s => palisadeBodies(s, false)), worksite);
    return { ...quote, worksite };
}
function leaveWorksite(state: SimulationState, p: PalisadeProject, c: PhysicalExpeditionContext) {
    const actor = state.residentPresence?.residents[p.workerId];
    if (actor && residentAtHome(state, p.workerId) && !actor.placement && !actor.incidentId && !presenceAtGathering(state, p.workerId) &&
        distance(actor.route.at(-1)!, p.worksite) < .1 && setPresenceRoute(actor, actor.home, c)) actor.mode = 'return';
}
function record(state: SimulationState, type: string, p: PalisadeProject) {
    state.events.push({ id: 'event-' + (state.events.length + 1), time: { ...state.time }, type,
        details: { projectId: p.id, workerId: p.workerId, cost: p.cost, consumed: p.consumed, refunded: p.refunded,
            ...(type === 'PalisadeCommissioned' ? { line: structuredClone(p.line), worksite: { ...p.worksite } } : {}) } });
}
export function issueFortification(root: SimulationState, state: SimulationState, cmd: FortificationCommand, c?: PhysicalExpeditionContext) {
    if (!c || !state.residentPresence || state.residentPresence.worldId !== c.worldId) throw new Error('Fortifications need a settlement on this physical island.');
    if (cmd.type === 'CommissionPalisade') {
        if (cmd.worldId !== c.worldId || cmd.projectId !== nextPalisadeId(state)) throw new Error('This project changed. Review the current plan.');
        const quote = inspectPalisadePlacement(root, state, cmd.line, cmd.workerId, c);
        const registry = state.fortifications ??= { version: 1, clanId: state.clan.id, worldId: c.worldId, revision: 0, accessRevision: 0,
            policy: structuredClone(palisadePolicy), projects: [] };
        const p: PalisadeProject = { id: cmd.projectId, line: structuredClone(cmd.line), workerId: cmd.workerId, ...quote,
            progress: 0, startedAt: clock(state), finishedAt: null, status: 'building', gateOpen: true, consumed: 0, refunded: 0 };
        if (!setPresenceRoute(state.residentPresence.residents[p.workerId], p.worksite, c)) throw new Error('The Carpenter cannot reach the confirmed worksite.');
        state.residentPresence.residents[p.workerId].mode = 'local';
        state.stocks.materials -= p.cost; registry.projects.push(p); registry.revision++; record(state, 'PalisadeCommissioned', p); return;
    }
    const registry = state.fortifications, p = registry?.projects.find(item => item.id === cmd.projectId);
    if (!registry || !p) throw new Error('Unknown fortification project.');
    if (cmd.type === 'SetPalisadeGate') {
        const gate = palisadeSegments(p.line).find(s => s.kind === 'gate');
        if (p.status !== 'complete' || !gate || palisadeSegmentId(p.id, gate.index) !== cmd.segmentId || typeof cmd.open !== 'boolean') throw new Error('Choose a completed gate.');
        if (p.gateOpen === cmd.open) return;
        if (occupied([palisadeReservation(gate)], positions(root))) throw new Error('The doorway or leaf swing is occupied.');
        preservesAccess(root, state, c, [], undefined, fortificationContext(root, c, { projectId: p.id, open: cmd.open }));
        p.gateOpen = cmd.open; registry.accessRevision++; registry.revision++; record(state, cmd.open ? 'PalisadeGateOpened' : 'PalisadeGateClosed', p); return;
    }
    if (p.status !== 'building') throw new Error('This construction job has already ended.');
    if (cmd.type === 'AssignPalisadeCarpenter') {
        if (cmd.workerId === p.workerId) return;
        const reason = workerReason(state, cmd.workerId, p); if (reason) throw new Error(reason);
        if (!setPresenceRoute(state.residentPresence.residents[cmd.workerId], p.worksite, c)) throw new Error('This Carpenter cannot reach the worksite.');
        leaveWorksite(state, p, c);
        state.residentPresence.residents[cmd.workerId].mode = 'local';
        p.workerId = cmd.workerId; registry.revision++; record(state, 'PalisadeCarpenterAssigned', p); return;
    }
    leaveWorksite(state, p, c);
    p.consumed = Math.ceil(p.cost * p.progress / p.work); p.refunded = p.cost - p.consumed;
    state.stocks.materials += p.refunded; p.status = 'cancelled'; p.finishedAt = clock(state);
    registry.revision++; record(state, 'PalisadeCancelled', p);
}
export function stepFortifications(root: SimulationState, state: SimulationState, c: PhysicalExpeditionContext) {
    const registry = state.fortifications; if (!registry) return;
    for (const p of registry.projects) {
        if (p.status !== 'building' || workerReason(state, p.workerId, p)) continue;
        const actor = state.residentPresence!.residents[p.workerId];
        if (distance(actor.position, p.worksite) > registry.policy.workRadius || c.blocksPassage?.(actor.position, p.worksite, .4)) {
            if (clock(state) % registry.policy.retryTicks === 0 && (actor.travelled >= actor.distance || distance(actor.route.at(-1)!, p.worksite) > .1))
                setPresenceRoute(actor, p.worksite, c);
            continue;
        }
        const complete = p.progress === p.work;
        p.progress = Math.min(p.work, p.progress + inspectWork(state, p.workerId, true).productivityBps);
        if (p.progress < p.work || complete && clock(state) % registry.policy.retryTicks !== 0) continue;
        const segments = palisadeSegments(p.line);
        if (occupied(segments.map(palisadeReservation), positions(root))) continue;
        const extra = segments.flatMap(s => palisadeBodies(s, true));
        try {
            preservesAccess(root, state, c, extra);
            leaveWorksite(state, p, { ...c, blocksPassage: (a, b, r) =>
                !!c.blocksPassage?.(a, b, r) || extra.some(box => passageIntersects(box, a, b, r)) });
        } catch (error) { if (error instanceof RouteBudgetDeferred) throw error; continue; }
        p.status = 'complete'; p.consumed = p.cost; p.finishedAt = clock(state); registry.revision++; registry.accessRevision++;
        record(state, 'PalisadeCompleted', p);
        c = fortificationContext(root,c)!;
    }
}
export function validateFortifications(s: SimulationState) {
    const reg = s.fortifications; if (reg === undefined) return;
    const fail = (): never => { throw new Error('Invalid saved fortification project or receipt.'); };
    const nat = (n: number) => Number.isSafeInteger(n) && n >= 0;
    if (!reg || reg.version !== 1 || reg.clanId !== s.clan.id || !reg.worldId || reg.worldId !== s.residentPresence?.worldId ||
        !nat(reg.revision) || !nat(reg.accessRevision) || reg.accessRevision > reg.revision || !Array.isArray(reg.projects) || !reg.policy) fail();
    for (const [name,val] of Object.entries(palisadePolicy)) {
        const saved = reg.policy[name as keyof typeof palisadePolicy];
        if (typeof val === 'object') { for (const kind of Object.keys(val) as PalisadeModule[]) if (typeof saved !== 'object' || !saved || !nat(saved[kind]) || saved[kind] <= 0 || saved[kind] > 100000000) fail(); }
        else if (typeof saved !== 'number' || !Number.isFinite(saved) || saved <= 0 || saved > 10000) fail();
    }
    const history = new Map<string, typeof s.events>();
    for (const event of s.events) {
        if (!event.type.startsWith('Palisade')) continue;
        const id = event.details?.projectId;
        if (typeof id !== 'string') fail();
        const entries = history.get(String(id)) ?? [];
        entries.push(event); history.set(String(id), entries);
    }
    if (history.size !== reg.projects.length) fail();
    let changes = 0, accessChanges = 0;
    const busy = new Set<string>();
    reg.projects.forEach((p, i) => {
        if (!p || p.id !== s.clan.id + '/palisade-' + (i + 1) || !validPalisadeLine(p.line) || !point(p.worksite) || !p.workerId ||
            !Object.hasOwn(s.personas, p.workerId) && !Object.hasOwn(s.personaArchive ?? {}, p.workerId) || typeof p.gateOpen !== 'boolean' ||
            !nat(p.startedAt) || p.startedAt > clock(s) || !nat(p.progress) || !nat(p.consumed) || !nat(p.refunded)) fail();
        const q = palisadeQuote(p.line, reg.policy);
        if (q.cost !== p.cost || q.work !== p.work || p.progress > p.work) fail();
        const entries = history.get(p.id) ?? [], first = entries[0];
        const at = (e: typeof first) => e.time.winter * s.ticksPerWinter + e.time.tick;
        if (first?.type !== 'PalisadeCommissioned' || at(first) !== p.startedAt ||
            !sameLine(first.details?.line as PalisadeLine, p.line) ||
            !point(first.details?.worksite as Point2) || distance(first.details!.worksite as Point2, p.worksite) !== 0) fail();
        let phase = 'building', open = true, worker = first.details!.workerId;
        for (const [index, e] of entries.entries()) {
            changes++;
            const details = e.details!;
            if (details.cost !== p.cost) fail();
            if (index && e.type === 'PalisadeCarpenterAssigned' && phase === 'building') worker = details.workerId;
            else if (index && (e.type === 'PalisadeCompleted' || e.type === 'PalisadeCancelled') && phase === 'building') {
                phase = e.type === 'PalisadeCompleted' ? 'complete' : 'cancelled';
                if (at(e) !== p.finishedAt) fail();
                if (phase === 'complete') accessChanges++;
            } else if (index && phase === 'complete' && p.line.modules.includes('gate') &&
                e.type === (open ? 'PalisadeGateClosed' : 'PalisadeGateOpened')) {
                open = !open; accessChanges++;
            } else if (index) fail();
            if (details.workerId !== worker || details.consumed !== (phase === 'building' ? 0 : p.consumed) ||
                details.refunded !== (phase === 'building' ? 0 : p.refunded)) fail();
        }
        if (phase !== p.status || open !== p.gateOpen || worker !== p.workerId) fail();
        if (p.status === 'building') {
            if (p.finishedAt !== null || p.consumed || p.refunded || !p.gateOpen || busy.has(p.workerId)) fail();
            busy.add(p.workerId);
        } else {
            if (p.finishedAt === null || !nat(p.finishedAt) || p.finishedAt < p.startedAt || p.finishedAt > clock(s) || p.consumed + p.refunded !== p.cost) fail();
            if (p.status === 'complete') { if (p.progress !== p.work || p.refunded !== 0) fail(); }
            else if (p.status !== 'cancelled' || !p.gateOpen || p.consumed !== Math.ceil(p.cost * p.progress / p.work)) fail();
        }
    });
    if (changes !== reg.revision || accessChanges !== reg.accessRevision) fail();
}
