export const residentMovementConfig = {
    radius: .48, speed: .65, conversationDistance: 1.35, settledConversationDistance: 1.8, conversationSeconds: 5,
    cooldownSeconds: 3, separationDistance: 1.8, predictionSeconds: 1.5,
    turnSpeed: 4, walkAlignment: .85,
};

export interface EncounterActor {
    key: string;
    x: number;
    z: number;
    radius: number;
    velocity: { x: number; z: number };
    enabled: boolean;
    busy: boolean;
    stationary?: boolean;
}
export type EncounterState = 'none' | 'talking' | 'listening' | 'resume';
export type InteractionKind = 'resident' | 'cattleHuman' | 'parentCheck' | 'childPlay' |
    'partnerGreeting' | 'neighborChat' | 'hearthPause' | 'acknowledgment';
export type Meeting = { kind: InteractionKind; seconds: number; releaseDistance?: number; priority?: number;
    onReserved?: () => void };
type Status = { kind: InteractionKind | null; state: EncounterState; partnerKey: string | null;
    cooldownUntil: number; endsAt?: number; cancellationReason?: string };
type Pair = { a: string; b: string; endsAt: number; releaseDistance: number };

/** Shared Fjordside predictive pairing. It reserves actors; each view still owns navigation. */
export class SocialEncounters {
    private time = 0;
    private states = new Map<string, Status>();
    private pairs: Pair[] = [];
    private released = new Map<string, Pair & { until: number }>();
    constructor(private config = { ...residentMovementConfig }) {}
    private key(a: string, b: string) { return JSON.stringify([a, b].sort()); }
    private status(key: string) {
        let state = this.states.get(key);
        if (!state) {
            state = { kind: null, state: 'none', partnerKey: null, cooldownUntil: 0 };
            this.states.set(key, state);
        }
        return state;
    }
    inspect(key: string) {
        const state = this.status(key);
        return { ...state, cooldown: Math.max(0, state.cooldownUntil - this.time),
            remaining: state.endsAt === undefined ? 0 : Math.max(0, state.endsAt - this.time) };
    }
    activePairs() { return this.pairs.map(pair => ({ ...pair })); }
    blocked(a: string, b: string) { return this.released.size > 0 && this.released.has(this.key(a, b)); }
    eligible(actor: EncounterActor) {
        const state = this.status(actor.key);
        return !actor.busy && actor.enabled && state.state === 'none' &&
            this.time >= state.cooldownUntil && (actor.stationary || Math.hypot(actor.velocity.x, actor.velocity.z) > 0);
    }
    /** Shared closest-approach prediction; waypoint turns are not head-on encounters. */
    approaching(a: EncounterActor, b: EncounterActor) {
        const dx = b.x - a.x, dz = b.z - a.z;
        const vx = b.velocity.x - a.velocity.x, vz = b.velocity.z - a.velocity.z;
        const velocitySquared = vx * vx + vz * vz;
        if (velocitySquared === 0 || dx * vx + dz * vz >= 0) return false;
        const prediction = Math.min(this.config.predictionSeconds,
            Math.max(0, -(dx * vx + dz * vz) / velocitySquared));
        return Math.hypot(dx + vx * prediction, dz + vz * prediction) <= a.radius + b.radius + .1;
    }
    available(key: string) {
        const state = this.status(key);
        return state.state === 'none' && this.time >= state.cooldownUntil;
    }
    reserve(a: string, b: string, seconds: number, kind: InteractionKind,
        releaseDistance = this.config.separationDistance) {
        if (!Number.isFinite(seconds) || seconds <= 0) throw new Error('Invalid interaction duration');
        if (a === b || !this.states.has(a) || !this.states.has(b) ||
            !this.available(a) || !this.available(b) || this.blocked(a, b)) return false;
        const endsAt = this.time + seconds;
        Object.assign(this.status(a), { kind, state: 'talking', partnerKey: b, endsAt, cancellationReason: undefined });
        Object.assign(this.status(b), { kind, state: 'listening', partnerKey: a, endsAt, cancellationReason: undefined });
        this.pairs.push({ a, b, endsAt, releaseDistance });
        return true;
    }
    private finish(pair: Pair, cancellationReason?: string) {
        for (const key of [pair.a, pair.b]) {
            const state = this.status(key);
            state.kind = null;
            state.state = 'resume';
            state.partnerKey = null;
            state.endsAt = undefined;
            state.cancellationReason = cancellationReason;
            state.cooldownUntil = this.time + this.config.cooldownSeconds;
        }
        this.released.set(this.key(pair.a, pair.b), {
            ...pair, until: this.time + this.config.cooldownSeconds,
        });
    }
    cancel(key: string, reason: string) {
        const index = this.pairs.findIndex(pair => pair.a === key || pair.b === key);
        if (index >= 0) this.finish(this.pairs.splice(index, 1)[0], reason);
    }
    remove(key: string) {
        this.cancel(key, 'actor-removed');
        for (const [id, pair] of this.released)
            if (pair.a === key || pair.b === key) this.released.delete(id);
        this.states.delete(key);
    }
    advance(seconds: number, actors: readonly EncounterActor[],
        canMeet: (a: EncounterActor, b: EncounterActor) => boolean = () => true,
        settledMeeting?: { reach: number; choose: (a: EncounterActor, b: EncounterActor, distance: number) => Meeting | null }) {
        if (!Number.isFinite(seconds) || seconds < 0) throw new Error('Invalid encounter timestep');
        if (seconds === 0) return;
        const active = new Map(actors.map(actor => [actor.key, actor]));
        for (const key of this.states.keys()) if (!active.has(key)) this.remove(key);
        this.time += seconds;
        for (const [key, pair] of this.released) {
            const a = active.get(pair.a), b = active.get(pair.b);
            if (!a || !b || this.time >= pair.until &&
                Math.hypot(a.x - b.x, a.z - b.z) > pair.releaseDistance)
                this.released.delete(key);
        }
        for (const actor of actors) {
            const state = this.status(actor.key);
            if (state.state === 'resume' && this.time >= state.cooldownUntil) state.state = 'none';
        }
        for (const pair of this.pairs)
            if (this.time + 1e-8 >= pair.endsAt) this.finish(pair);
        this.pairs = this.pairs.filter(pair => this.time + 1e-8 < pair.endsAt);
        for (let i = 0; i < actors.length; i++) {
            const a = actors[i];
            if (!this.eligible(a)) continue;
            const reach = a.stationary ? settledMeeting?.reach ?? this.config.settledConversationDistance :
                this.config.conversationDistance;
            let selected: { partner: EncounterActor; meeting: Meeting } | undefined;
            for (let j = i + 1; j < actors.length; j++) {
                const b = actors[j];
                if (Boolean(a.stationary) !== Boolean(b.stationary)) continue;
                const dx = b.x - a.x, dz = b.z - a.z;
                if (Math.abs(dx) > reach || Math.abs(dz) > reach) continue;
                const distance = Math.hypot(dx, dz);
                if (distance > reach || distance < a.radius + b.radius) continue;
                if (!this.eligible(b) || this.blocked(a.key, b.key)) continue;
                if (!a.stationary && !this.approaching(a, b)) continue;
                const custom = a.stationary && settledMeeting;
                const meeting: Meeting | null = custom ? custom.choose(a, b, distance) :
                    { kind: 'resident', seconds: this.config.conversationSeconds };
                if (!meeting || selected && (meeting.priority ?? 0) <= (selected.meeting.priority ?? 0) ||
                    !canMeet(a, b)) continue;
                selected = { partner: b, meeting };
                if (!custom || (meeting.priority ?? 0) === 2) break;
            }
            if (!selected) continue;
            const { partner, meeting } = selected;
            if (this.reserve(a.key, partner.key, meeting.seconds, meeting.kind, meeting.releaseDistance))
                meeting.onReserved?.();
        }
    }
}

/** The original turn-rate limit, used by both navigation owners. */
export function turnToward(current: number, target: number, seconds: number, speed: number) {
    const difference = Math.atan2(Math.sin(target - current), Math.cos(target - current));
    return current + Math.max(-speed * seconds, Math.min(speed * seconds, difference));
}
