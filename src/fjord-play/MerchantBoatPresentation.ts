import type { MerchantVisit } from '../simulation/VisitingMerchants';
import type { MerchantBoatBerth } from './MerchantBerth';

export type MerchantBoatPhase = 'arriving' | 'moored' | 'departing';
export type MerchantBoatVisit = Pick<MerchantVisit, 'id' | 'profile' | 'arrivalTick' | 'departureTick'>;
export interface MerchantBoatFrame {
    visitId: string;
    profile: MerchantVisit['profile'];
    phase: MerchantBoatPhase;
    position: { x: number; y: number; z: number };
    rotation: number;
    selectable: boolean;
}

const arrivalSeconds = 13;
const departureSeconds = 6;

/** A transient view of one canonical visit. It never writes to the campaign or its clock. */
export class MerchantBoatPresentation {
    private context?: string;
    private lastTick = -Infinity;
    private berthKey = '';
    private berth?: MerchantBoatBerth;
    private visit?: MerchantBoatVisit;
    private phase: MerchantBoatPhase = 'moored';
    private progress = 0;
    private arrivalProgress = 1;

    sync(visit: MerchantBoatVisit | null, context: string, berth: MerchantBoatBerth | null,
        canonicalTick: number): void {
        const berthKey = JSON.stringify(berth);
        const restored = this.context !== context || canonicalTick < this.lastTick ||
            this.berthKey !== berthKey;
        this.context = context;
        this.lastTick = canonicalTick;
        this.berthKey = berthKey;
        this.berth = berth ? structuredClone(berth) : undefined;
        const active = visit && canonicalTick >= visit.arrivalTick && canonicalTick < visit.departureTick
            ? visit : null;
        if (restored) {
            this.visit = active ? { ...active } : undefined;
            this.phase = 'moored';
            this.progress = 0;
            this.arrivalProgress = 1;
            return;
        }
        if (active) {
            if (this.visit?.id === active.id && this.phase !== 'departing') return;
            this.visit = { ...active };
            this.phase = 'arriving';
            this.progress = 0;
            this.arrivalProgress = 0;
        } else if (this.visit && this.phase !== 'departing') {
            // An early departure backs away from the actual rendered arrival position.
            this.arrivalProgress = this.phase === 'arriving' ? this.arrivalProgress : 1;
            this.phase = 'departing';
            this.progress = 0;
        }
    }

    advance(seconds: number, running: boolean): void {
        if (!running || !this.visit || !this.berth || !Number.isFinite(seconds) || seconds <= 0) return;
        if (this.phase === 'arriving') {
            this.progress = Math.min(1, this.progress + seconds / arrivalSeconds);
            // Smooth docking, with continuous frame movement rather than canonical tick jumps.
            this.arrivalProgress = this.progress * this.progress * (3 - 2 * this.progress);
            if (this.progress === 1) this.phase = 'moored';
        } else if (this.phase === 'departing') {
            this.progress = Math.min(1, this.progress + seconds / departureSeconds);
            if (this.progress === 1) this.visit = undefined;
        }
    }

    inspect(): MerchantBoatFrame | null {
        if (!this.visit || !this.berth) return null;
        const { position, offshore, rotation } = this.berth;
        const departure = this.progress * this.progress * (3 - 2 * this.progress);
        const fraction = this.phase === 'departing'
            ? this.arrivalProgress * (1 - departure) : this.arrivalProgress;
        return {
            visitId: this.visit.id, profile: this.visit.profile, phase: this.phase,
            position: {
                x: offshore.x + (position.x - offshore.x) * fraction,
                y: position.y,
                z: offshore.z + (position.z - offshore.z) * fraction,
            },
            rotation,
            selectable: this.phase !== 'departing',
        };
    }

    reset(): void {
        this.context = undefined;
        this.lastTick = -Infinity;
        this.berthKey = '';
        this.berth = undefined;
        this.visit = undefined;
    }
}
