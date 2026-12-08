import { fortificationContext, inspectPalisadePlacement } from '../simulation/Fortifications';
import { palisadeKit, palisadePoint, type PalisadeLine } from '../fortifications/PalisadeKit';
import { assertLivestockWorld } from '../simulation/LivestockPresence';
import { assertMiningWorld } from '../simulation/Mining';
import type { TradeConfig } from '../simulation/VisitingMerchants';
import { gatheringOffer, inspectCulture } from '../simulation/CulturalEvents';
import type { CultureConfig, CulturalOccasion } from '../simulation/CulturalEvents';
import type { ContextualSupportConfig } from '../simulation/ContextualSupport';
import { wildlifeAttentionAdapter } from '../lore/WildlifeAttention';
import { territoryAttentionAdapter } from '../lore/TerritoryAttention';
import type { PresenceSite } from '../simulation/ResidentPresence';
import { initializeTerritorialAwareness } from '../simulation/SimulationCore';
import { assertTerritorialWorld } from '../simulation/TerritorialAwareness';
import { AttentionHistoryIndex } from '../lore/AttentionHistory';
import { WildlifeHistoryIndex } from '../lore/WildlifeHistory';
import { initializeWildlifeSightings, assertWildlifeWorld } from '../simulation/WildlifeSightings';
import { assertSpatialWorld, exploreOffer, startExpeditionOffer, expeditionModeActive, type PhysicalExpeditionContext } from '../simulation/SpatialExpeditions';
import { islandMissionOffer, type IslandTarget } from '../simulation/IslandMissions';
import { boardLongshipOffer, disembarkLongshipOffer, longshipFoodOffer } from '../simulation/LongshipTransport';
import type { Cargo, MissionType } from '../simulation/WorldExpeditions';
import type { WorldBlueprint } from '../world-generation/WorldBlueprint';
import { birthdayCalendarMode } from '../simulation/BirthdayCalendar';
import { freezeReadView } from './ReadView';
import { FamilyTreeIndex } from '../lore/FamilyTree';
import { PersonalHistoryIndex } from '../lore/PersonalHistory';
import { ClanBook } from '../lore/ClanBook';
import { createCampaign, applyCommand, serializeState, reconstructState, initializePhysicalMining, initializePhysicalDiscovery, initializeIslandClans } from '../simulation/SimulationCore';
import type { BirthdayCalendarMode, CampaignLivestockRules, FoundingPhase, SimulationCommand, SimulationState } from '../simulation/SimulationCore';
/** Browser pacing is transient; only explicit commands change canonical state. */
export class GameplaySession {
    private state: SimulationState;
    private physicalWorld?: PhysicalExpeditionContext;
    private physicalExclusions?: () => PhysicalExpeditionContext['exclusions'];
    private physicalShips?: () => PhysicalExpeditionContext['longshipOrigins'];
    private physicalResidents?: () => PresenceSite[];
    private physicalLivestock?: () => PhysicalExpeditionContext['livestockPositionsByClan'];
    private palisadePaths?: PhysicalExpeditionContext['palisadePaths'];
    bindPhysicalWorld(world: PhysicalExpeditionContext['world'], worldId: string,
        exclusions?: () => PhysicalExpeditionContext['exclusions'],
        ships?: () => PhysicalExpeditionContext['longshipOrigins'],
        residents?: () => PresenceSite[],
        livestock?: () => PhysicalExpeditionContext['livestockPositionsByClan'],
        palisadePaths?: PhysicalExpeditionContext['palisadePaths']): void {
        const fullWorld = world as WorldBlueprint;
        const context = { world, worldId, ...(fullWorld.config && fullWorld.coast && fullWorld.biomes && fullWorld.placementPlan ? { wildlifeWorld: fullWorld } : {}) };
        assertMiningWorld(this.state, world, worldId);
        assertSpatialWorld(this.state, context);
        assertWildlifeWorld(this.state, context);
        assertTerritorialWorld(this.state, context);
        assertLivestockWorld(this.state, context);
        this.palisadePaths = palisadePaths;
        if (this.state.fortifications && this.state.fortifications.worldId !== worldId) throw new Error('The saved fortifications belong to another island.');
        this.physicalWorld = context;
        this.physicalExclusions = exclusions;
        this.physicalShips = ships;
        this.physicalResidents = residents;
        this.physicalLivestock = livestock;
    }
    private physicalContext(adoptingLivestock = false) {
        return this.physicalWorld && { ...this.physicalWorld, palisadePaths: this.palisadePaths, exclusions: this.physicalExclusions?.(),
            longshipOrigins: this.physicalShips?.(),
            livestockPositionsByClan: adoptingLivestock || this.state.world?.territory
                ? this.physicalLivestock?.() : undefined };
    }
    private accessContext() {
        return fortificationContext(this.state, this.physicalContext());
    }
    palisadeOffer(line: PalisadeLine, worker: string) {
        const context = this.accessContext();
        if (!context) throw new Error('The physical settlement is still loading.');
        return inspectPalisadePlacement(this.state, this.state, line, worker, context);
    }
    suggestPalisade(line: PalisadeLine, worker: string): PalisadeLine {
        const c = this.accessContext(), site = this.state.residentPresence?.site;
        if (!c || !site) throw new Error('The physical settlement is still loading.');
        const nav = c.world.navigation, span = line.modules.reduce((n, k) => n + palisadeKit.span[k], 0);
        // Keep the doorway over a navigation vertex when suggesting a site.
        for (const radius of [16, 24, 32, 48, 64]) for (let bearing = 0; bearing < 8; bearing++) {
            const middle = palisadePoint(site.center, bearing * Math.PI / 4, radius);
            const grid = { x: nav.bounds.minX + Math.round((middle.x - nav.bounds.minX) / nav.spacing) * nav.spacing,
                z: nav.bounds.minZ + Math.round((middle.z - nav.bounds.minZ) / nav.spacing) * nav.spacing };
            const candidate = { ...line, start: palisadePoint(grid, line.heading * Math.PI / 4, -span / 2) };
            try { inspectPalisadePlacement(this.state, this.state, candidate, worker, c); return candidate; }
            catch { /* The adjacent bearing may have a clear footprint. */ }
        }
        throw new Error('No clear site found nearby. Choose the first post on the ground or rotate the line.');
    }
    initializeTerritory(): void {
        const context = this.physicalContext(true);
        const next = initializeTerritorialAwareness(this.state, context && {
            ...context, ...(!this.state.world?.territory ? { presenceSites: this.physicalResidents?.() } : {}),
        });
        this.state = next;
        this.invalidateRead();
    }
    boardLongshipOffer(groupId: string, shipId: string, origins?: Record<string, { x: number; z: number }>) {
        return boardLongshipOffer(this.state, groupId, shipId, this.accessContext(), origins);
    }
    disembarkLongshipOffer(groupId: string) {
        return disembarkLongshipOffer(this.state, groupId, this.accessContext());
    }
    longshipFoodOffer(groupId: string) {
        return longshipFoodOffer(this.state, groupId, this.accessContext());
    }
    startExpeditionOffer(groupId: string, testFoodPerMember?: number) {
        return startExpeditionOffer(this.state, groupId, this.accessContext(), testFoodPerMember);
    }
    islandMissionOffer(groupId: string, target: IslandTarget, type: MissionType,
        priorities: Cargo[] = [], origins?: Record<string, { x: number; z: number }>) {
        return islandMissionOffer(this.state, groupId, target, type, priorities, this.accessContext(), origins);
    }
    gatheringOffer(occasion: CulturalOccasion = 'storytelling_music', sourceEventId?: string) {
        return gatheringOffer(this.state, occasion, sourceEventId);
    }
    inspectCulture() { return inspectCulture(this.state); }
    get expeditionMode() { return expeditionModeActive(this.state); }
    get effectiveMinutesPerWinter() {
        return this.expeditionMode ? 10 * this.state.ticksPerWinter / 1000 : this.minutesPerWinter;
    }
    exploreOffer(groupId: string, target: { x: number; z: number }, origins?: Record<string, { x: number; z: number }>) {
        return exploreOffer(this.state, groupId, target, this.accessContext(), origins);
    }
    private canonicalRevision = 0;
    private readState?: Readonly<SimulationState>;
    private serializedState?: string;
    get revision(): number { return this.canonicalRevision; }
    /** One deeply frozen, isolated UI copy per committed revision. snapshot() still returns owned copies. */
    readSnapshot(): Readonly<SimulationState> {
        return this.readState ??= freezeReadView(this.snapshot());
    }
    private invalidateRead(): void {
        this.canonicalRevision++;
        this.readState = undefined;
        this.serializedState = undefined;
    }
    private attentionIndex = new AttentionHistoryIndex([wildlifeAttentionAdapter, territoryAttentionAdapter]);
    attentionHistory() {
        this.attentionIndex.append(this.state.events);
        return this.attentionIndex;
    }
    private familyIndex = new FamilyTreeIndex();
    familyTree() {
        return this.familyIndex.read(this.state);
    }
    private wildlifeIndex = new WildlifeHistoryIndex();
    wildlifeHistory() {
        this.wildlifeIndex.append(this.state.events, this.state.clan.id);
        return this.wildlifeIndex;
    }
    private personalIndex = new PersonalHistoryIndex();
    private personalBookKey = '';
    private historyGeneration = 0;
    get personalHistoryEpoch(): number {
        return this.historyGeneration;
    }
    personalHistory(personaId: string, limit = 10, offset = 0) {
        if (!this.state.personas[personaId] && !this.state.personaArchive?.[personaId])
            return {personaId, records:[], totalRecords:0, partialAttribution:false};
        this.personalIndex.append(this.state.events);
        if (this.personalBookKey !== this.book.publicationKey) {
            this.personalIndex.publish(this.book.snapshot().chapters);
            this.personalBookKey = this.book.publicationKey;
        }
        return this.personalIndex.read(personaId, limit, offset);
    }
    personalHistoryReference(personaId: string, eventId: string,
        chapterIndex: number, paragraphIndex: number | null): boolean {
        this.personalHistory(personaId);
        return this.personalIndex.hasReference(personaId, eventId, chapterIndex, paragraphIndex);
    }
    book: ClanBook;
    private fractionalTicks = 0;
    trend = { food: 0, materials: 0 };
    running = false;
    minutesPerWinter = 3;
    constructor(seed = 32, narrativeSeed?: number, socialEnabled = true, foundingPhase?: FoundingPhase,
        calendarMode?: BirthdayCalendarMode, livestock?: CampaignLivestockRules,
        culture?: Partial<CultureConfig>, contextualSupport?: Partial<ContextualSupportConfig>, trade?: Partial<TradeConfig>) {
        this.state = createCampaign(seed, {}, {}, {}, {}, { enabled: socialEnabled }, {},
            foundingPhase, calendarMode, livestock, culture, contextualSupport, trade);
        this.book = new ClanBook(this.state, true, narrativeSeed);
    }
    initializeWildlife(): void {
        const world = this.physicalWorld?.wildlifeWorld;
        if (!world || !this.physicalWorld) throw new Error('Wildlife requires a physical island.');
        this.state = initializeWildlifeSightings(this.state, world, this.physicalWorld.worldId);
        this.invalidateRead();
    }
    initializeMining(world: WorldBlueprint, worldId: string): void {
        this.state = initializePhysicalMining(this.state, world, worldId);
        this.bindPhysicalWorld(world, worldId, this.physicalExclusions, this.physicalShips,
            this.physicalResidents, this.physicalLivestock);
        this.invalidateRead();
    }
    initializeDiscovery(world: WorldBlueprint, worldId: string): void {
        this.state = initializePhysicalDiscovery(this.state, world, worldId);
        this.bindPhysicalWorld(world, worldId);
        this.invalidateRead();
    }
    initializeIslandClans(world: WorldBlueprint, worldId: string): void {
        const next = initializeIslandClans(this.state, world, worldId);
        assertSpatialWorld(next, { world, worldId });
        this.state = next;
        this.bindPhysicalWorld(world, worldId);
        if (this.physicalWorld?.wildlifeWorld) this.initializeWildlife();
        else this.invalidateRead();
    }
    snapshot(): SimulationState {
        return structuredClone(this.state);
    }
    setRunning(running: boolean): void {
        this.running = running;
    }
    setMinutesPerWinter(minutes: number): void {
        if (![1, 3, 5].includes(minutes))
            throw new Error('Choose 1, 3 or 5 minutes per Winter');
        this.minutesPerWinter = minutes;
    }
    command(command: SimulationCommand): void {
        let next: SimulationState;
        let book = this.book;
        const ticks = command.type === 'AdvanceWinter' ? this.state.ticksPerWinter :
            command.type === 'AdvanceTicks' ? command.ticks : 0;
        const untilChapter = (book.nextWinter - this.state.time.winter) * this.state.ticksPerWinter - this.state.time.tick;
        if (Number.isSafeInteger(ticks) && Number.isSafeInteger(this.state.time.tick + ticks) &&
            Number.isSafeInteger(this.state.time.winter + Math.floor((this.state.time.tick + ticks) / this.state.ticksPerWinter)) &&
            ticks >= untilChapter && untilChapter > 0) {
            next = this.state;
            book = this.book.fork(this.state);
            let remaining = ticks;
            while (remaining > 0) {
                const until = (book.nextWinter - next.time.winter) * next.ticksPerWinter - next.time.tick;
                const step = Math.min(remaining, until);
                next = applyCommand(next, { type: 'AdvanceTicks', ticks: step }, this.physicalContext());
                remaining -= step;
                if (step === until) book.closeCheckpoint(next);
            }
        } else next = applyCommand(this.state, command, this.physicalContext());
        this.trend = { food: next.stocks.food - this.state.stocks.food, materials: next.stocks.materials - this.state.stocks.materials };
        this.state = next;
        this.book = book;
        this.invalidateRead();
    }
    /** UI task transaction: existing zero-time management rules, committed only after all succeed. */
    commandBatch(commands: readonly SimulationCommand[]): void {
        const allowed = new Set([
            'BuildHouse', 'AssignOccupation', 'SpecializeBuilding', 'AssignCattle', 'AssignMiner', 'RecallMiner', 'BuildMine',
            'AssignLivestock', 'UpgradeBuilding', 'SetSmitheryTarget', 'SponsorGathering', 'BarterWithMerchant',
            'UpgradeCommunityHearth', 'CommissionPalisade', 'CancelPalisade', 'SetPalisadeGate', 'AssignPalisadeCarpenter'
        ]);
        if (commands.length > 64 || commands.some(command => !allowed.has(command.type))) {
            throw new Error('This task contains unsupported management commands.');
        }
        if (!commands.length) return;
        let next = this.state;
        for (const command of commands) next = applyCommand(next, command, this.physicalContext());
        this.trend = { food: next.stocks.food - this.state.stocks.food,
            materials: next.stocks.materials - this.state.stocks.materials };
        this.state = next;
        this.invalidateRead();
    }
    pacing() {
        return { running: this.running, minutesPerWinter: this.minutesPerWinter,
            fractionalTicks: this.fractionalTicks };
    }
    restorePacing(pace: ReturnType<GameplaySession['pacing']>) {
        if (typeof pace.running !== 'boolean' || ![1, 3, 5].includes(pace.minutesPerWinter) ||
            !Number.isFinite(pace.fractionalTicks) || pace.fractionalTicks < 0 || pace.fractionalTicks >= 1)
            throw new Error('Invalid campaign pacing.');
        this.minutesPerWinter = pace.minutesPerWinter;
        this.fractionalTicks = pace.fractionalTicks;
        this.running = pace.running;
    }
    saveJSON(): string {
        return this.serializedState ??= serializeState(this.state);
    }
    loadJSON(serialized: string): void {
        const state = reconstructState(serialized);
        if (!state.mechanics)
            throw new Error('This save has no gameplay mechanics');
        this.replace(state, false);
    }
    newCampaign(seed: number, weatherEnabled = true, socialEnabled = true,
        foundingPhase = this.state.foundingPhase,
        calendarMode: BirthdayCalendarMode | undefined = birthdayCalendarMode(this.state),
        livestock?: CampaignLivestockRules, culture?: Partial<CultureConfig>,
        contextualSupport?: Partial<ContextualSupportConfig>, trade?: Partial<TradeConfig>): void {
        this.replace(createCampaign(seed, {}, {}, { enabled: weatherEnabled }, {},
            { enabled: socialEnabled }, {}, foundingPhase, calendarMode, livestock, culture,
            contextualSupport, trade));
    }
    /** Prepare a replay without taking ownership of the current campaign or its read state. */
    restartProposal(): GameplaySession {
        const proposal = new GameplaySession();
        proposal.loadJSON(this.saveJSON());
        proposal.restartCampaign(true);
        const replay = proposal.readSnapshot();
        const founders = this.state.landing?.founderIds;
        const identity = (person: SimulationState['personas'][string]) => JSON.stringify({
            id: person.id, name: person.name, dna: person.dna, birthWinter: person.birthWinter,
            birthTick: person.birthTick, parentIds: person.parentIds, originClanId: person.originClanId,
        });
        const partners = (state: Readonly<SimulationState>) => state.events
            .filter(event => event.type === 'FoundingPartnershipPresent')
            .map(event => JSON.stringify([...(event.details?.participants as string[] ?? [])].sort())).sort();
        if (!founders || founders.some(id => {
            const original = this.state.personas[id] ?? this.state.personaArchive?.[id];
            return !original || !replay.personas[id] || identity(original) !== identity(replay.personas[id]);
        }) || JSON.stringify(partners(this.state)) !== JSON.stringify(partners(replay))) {
            throw new Error('This save cannot faithfully recreate its original founders. Continue or start a new scenario.');
        }
        return proposal;
    }
    restartCampaign(sameFounders = false, drawSeed: () => number = () => crypto.getRandomValues(new Uint32Array(1))[0], weatherEnabled = this.state.weather?.config.enabled ?? false, socialEnabled = this.state.social?.config.enabled ?? false, foundingPhase = this.state.foundingPhase): void {
        let seed = sameFounders ? this.state.seed : drawSeed();
        if (!sameFounders && seed === this.state.seed)
            seed = (seed + 1) >>> 0;
        const targetLandingConfigs = Object.fromEntries(Object.entries(this.state.world?.targetClans ?? {})
            .filter(([, target]) => target.landing)
            .map(([id, target]) => [id, target.landing!.config]));
        const livestock = {
            player: this.state.landing?.livestock,
            targetClans: Object.fromEntries(Object.entries(this.state.world?.targetClans ?? {})
                .filter(([, target]) => target.landing?.livestock)
                .map(([id, target]) => [id, target.landing!.livestock!])),
        };
        // Miner belongs to a physical-world extension, which is rebound after founding.
        const mechanics = this.state.mechanics ? structuredClone(this.state.mechanics.config) : undefined;
        if (mechanics) delete mechanics.occupations.miner;
        let restarted = createCampaign(seed, this.state.landing?.config, mechanics,
            { ...this.state.weather?.config, enabled: weatherEnabled }, this.state.world?.config,
            { ...this.state.social?.config, enabled: socialEnabled }, targetLandingConfigs,
            foundingPhase, birthdayCalendarMode(this.state), livestock, this.state.culture?.config,
            this.state.contextualSupport?.config ?? { enabled: false }, { enabled: !!this.state.trade });
        if (this.state.weather?.productionTiming === 'winter-quarter-v1')
            restarted = applyCommand(restarted, { type: 'UseSeasonalWeatherProduction' });
        this.replace(restarted);
    }
    private replace(state: SimulationState, fresh = true): void {
        this.physicalWorld = undefined;
        this.physicalExclusions = undefined;
        this.physicalLivestock = undefined;
        this.attentionIndex = new AttentionHistoryIndex([wildlifeAttentionAdapter, territoryAttentionAdapter]);
        this.familyIndex = new FamilyTreeIndex();
        this.personalIndex = new PersonalHistoryIndex();
        this.wildlifeIndex = new WildlifeHistoryIndex();
        this.personalBookKey = '';
        this.historyGeneration++;
        this.state = state;
        this.invalidateRead();
        this.book = new ClanBook(state, fresh);
        this.running = false;
        this.fractionalTicks = 0;
        this.trend = { food: 0, materials: 0 };
    }
    elapse(milliseconds: number): void {
        if (!Number.isFinite(milliseconds) || milliseconds < 0)
            throw new Error('Invalid active elapsed time');
        if (!this.running)
            return;
        let remaining = milliseconds;
        // Cross the final expedition tick at its own pace, then spend remaining active time normally.
        // The normal user preference and fractional canonical tick are never replaced by mode state.
        while (remaining > 1e-9) {
            const tickMilliseconds = this.effectiveMinutesPerWinter * 60000 / this.state.ticksPerWinter;
            if (!this.expeditionMode) {
                const ticks = this.fractionalTicks + remaining / tickMilliseconds;
                const whole = Math.floor(ticks + 1e-9);
                if (whole) this.command({ type: 'AdvanceTicks', ticks: whole });
                this.fractionalTicks = Math.max(0, ticks - whole);
                break;
            }
            const untilTick = (1 - this.fractionalTicks) * tickMilliseconds;
            if (remaining + 1e-9 < untilTick) {
                this.fractionalTicks += remaining / tickMilliseconds;
                break;
            }
            remaining = Math.max(0, remaining - untilTick);
            this.command({ type: 'AdvanceTicks', ticks: 1 });
            this.fractionalTicks = 0;
        }
    }
}
