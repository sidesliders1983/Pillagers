import type { Bounds2, Point2 } from '../world-generation/WorldBlueprint';
import type { ViewPoint } from '../world-generation/SettlementVisibility';

/** Metres in the game world. Local X runs from connector A to B, +Z faces outside. */
export const palisadeKit = {
    span: { wall: 4, half: 2, gate: 4 }, height: 2.4, thickness: .4, postWidth: .4,
    gateClearWidth: 3.6, leafThickness: .14, groundEmbed: .18, maximumRise: .30,
    agentClearance: .4, maximumModules: 8,
} as const;
export type PalisadeModule = keyof typeof palisadeKit.span;
export interface PalisadeLine { start: Point2; heading: number; modules: PalisadeModule[] }
export interface PalisadeFootprint { x: number; z: number; angle: number; halfWidth: number; halfDepth: number }
export interface PalisadeSightSolid { box: PalisadeFootprint; bottom: number; top: number }
export interface PalisadeSegment { index: number; kind: PalisadeModule; a: Point2; b: Point2; center: Point2; angle: number; span: number }

export function validPalisadeLine(line: PalisadeLine) {
    return !!line && !!line.start && Number.isFinite(line.start.x) && Number.isFinite(line.start.z) &&
        Number.isSafeInteger(line.heading) && line.heading >= 0 && line.heading < 8 &&
        Array.isArray(line.modules) && line.modules.length > 0 && line.modules.length <= palisadeKit.maximumModules &&
        line.modules.every(kind => Object.hasOwn(palisadeKit.span, kind)) && line.modules.filter(kind => kind === 'gate').length <= 1;
}
export function palisadePoint(origin: Point2, angle: number, x: number, z = 0): Point2 {
    const c = Math.cos(angle), s = Math.sin(angle);
    return { x: origin.x + c * x - s * z, z: origin.z + s * x + c * z };
}
export function palisadeSegments(line: PalisadeLine): PalisadeSegment[] {
    const angle = line.heading * Math.PI / 4;
    let distance = 0;
    return line.modules.map((kind, index) => {
        const span = palisadeKit.span[kind], a = palisadePoint(line.start, angle, distance);
        const center = palisadePoint(line.start, angle, distance + span / 2);
        distance += span;
        return { index, kind, a, b: palisadePoint(line.start, angle, distance), center, angle, span };
    });
}
export function palisadeBodies(segment: PalisadeSegment, open: boolean): PalisadeFootprint[] {
    const { angle, center, span } = segment, post = palisadeKit.postWidth / 2;
    if (segment.kind !== 'gate') return [{ ...center, angle, halfWidth: span / 2 + post, halfDepth: palisadeKit.thickness / 2 }];
    const half = palisadeKit.gateClearWidth / 2, depth = palisadeKit.leafThickness / 2;
    const posts = [segment.a, segment.b].map(p => ({ ...p, angle, halfWidth: post, halfDepth: post }));
    if (!open) return [...posts, { ...center, angle, halfWidth: half, halfDepth: depth }];
    return [...posts, ...[-1, 1].map(side => ({ ...palisadePoint(center, angle, side * half, -half / 2),
        angle, halfWidth: depth, halfDepth: half / 2 }))];
}
/** The opaque panel or moving leaves. Posts and the overhead lintel are separate solids. */
export function palisadePanels(segment: PalisadeSegment, open: boolean, groundY: number): PalisadeSightSolid[] {
    const bodies = palisadeBodies(segment, open);
    if (segment.kind === 'gate') return bodies.slice(2).map(box => ({ box, bottom: groundY + .05, top: groundY + 1.90 }));
    return [{ box: bodies[0], bottom: groundY - palisadeKit.groundEmbed, top: groundY + palisadeKit.height - .02 }];
}

/** Entry fraction of a 3D ray into this timber, clipped against its footprint and its height. */
export function palisadeSightEntry(solid: PalisadeSightSolid, from: ViewPoint, to: ViewPoint) {
    if (Math.max(from.y, to.y) < solid.bottom || Math.min(from.y, to.y) > solid.top) return undefined;
    const interval = palisadeIntersection(solid.box, from, to);
    if (!interval || from.y === to.y) return interval?.[0];
    const dy = to.y - from.y, a = (solid.bottom - from.y) / dy, b = (solid.top - from.y) / dy;
    const enter = Math.max(interval[0], Math.min(a, b)), leave = Math.min(interval[1], Math.max(a, b));
    return enter <= leave ? enter : undefined;
}
/** The entire inward sweep is reserved before building and checked on either gate transition. */
export function palisadeReservation(segment: PalisadeSegment): PalisadeFootprint {
    const halfDepth = palisadeKit.thickness / 2, swing = segment.kind === 'gate' ? palisadeKit.gateClearWidth / 2 : 0;
    return { ...palisadePoint(segment.center, segment.angle, 0, -swing / 2), angle: segment.angle,
        halfWidth: segment.span / 2 + palisadeKit.postWidth / 2, halfDepth: halfDepth + swing / 2 };
}
export function passageIntersects(box: PalisadeFootprint, from: Point2, to: Point2, clearance = 0) {
    return !!palisadeIntersection(box, from, to, clearance);
}
export function palisadeIntersection(box: PalisadeFootprint, from: Point2, to: Point2, clearance = 0): [number, number] | undefined {
    const c = Math.cos(box.angle), s = Math.sin(box.angle);
    const ox = from.x - box.x, oz = from.z - box.z, dx = to.x - from.x, dz = to.z - from.z;
    let enter = 0, leave = 1;
    for (let axis = 0; axis < 2; axis++) {
        const origin = axis === 0 ? c * ox + s * oz : -s * ox + c * oz;
        const delta = axis === 0 ? c * dx + s * dz : -s * dx + c * dz;
        const radius = (axis === 0 ? box.halfWidth : box.halfDepth) + clearance;
        if (Math.abs(delta) < 1e-10) { if (Math.abs(origin) > radius) return undefined; continue; }
        const a = (-radius - origin) / delta, b = (radius - origin) / delta;
        enter = Math.max(enter, Math.min(a, b)); leave = Math.min(leave, Math.max(a, b));
        if (enter > leave) return undefined;
    }
    return [enter, leave];
}
export function overlapsPalisade(first: PalisadeFootprint, second: PalisadeFootprint, margin = 0) {
    const dx = second.x - first.x, dz = second.z - first.z;
    for (const axis of [first.angle, first.angle + Math.PI / 2, second.angle, second.angle + Math.PI / 2]) {
        const radius = (r: PalisadeFootprint) => r.halfWidth * Math.abs(Math.cos(r.angle - axis)) + r.halfDepth * Math.abs(Math.sin(r.angle - axis));
        if (Math.abs(dx * Math.cos(axis) + dz * Math.sin(axis)) > radius(first) + radius(second) + margin) return false;
    }
    return true;
}
export function axisAlignedPlot(box: Bounds2): PalisadeFootprint {
    return { x: (box.minX + box.maxX) / 2, z: (box.minZ + box.maxZ) / 2, angle: 0,
        halfWidth: (box.maxX - box.minX) / 2, halfDepth: (box.maxZ - box.minZ) / 2 };
}

export function compatibleJoin(a: PalisadeSegment, b: PalisadeSegment) {
    for (const [end, other] of [[a.a, a.b], [a.b, a.a]]) {
        for (const [match, far] of [[b.a, b.b], [b.b, b.a]]) {
            if (Math.hypot(end.x - match.x, end.z - match.z) > .001) continue;
            const cosine = ((other.x - end.x) * (far.x - end.x) + (other.z - end.z) * (far.z - end.z)) / (a.span * b.span);
            // Keep at least a right angle between branches at the shared junction post.
            if (cosine > 1e-6) return false;
            const trim = (s: PalisadeSegment, towardB: boolean) => {
                const r = palisadeReservation(s), inset = palisadeKit.postWidth + .02;
                return { ...r, ...palisadePoint(r, r.angle, (towardB ? 1 : -1) * inset / 2), halfWidth: r.halfWidth - inset / 2 };
            };
            return !overlapsPalisade(trim(a, end === a.a), trim(b, match === b.a));
        }
    }
    return false;
}
