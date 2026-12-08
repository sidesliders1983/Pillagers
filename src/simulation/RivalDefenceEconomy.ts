import { rivalDefencePolicy, type DefenceTickWork } from './RivalDefencePolicy';
import { foodNeed, inspectBuilding, inspectWork, carpenterJob, assignClanOccupation } from './Mechanics';
import { eligibleTerritorialObserver, presenceAtGathering, territorialDuty } from './ResidentPresence';
import type { SimulationState, Occupation } from './SimulationCore';

export function defenceReserves(clan: SimulationState) {
    const buildings = Object.keys(clan.buildings)
        .map(id => inspectBuilding(clan, id))
        .filter(b => b.occupied);
    const upkeep = buildings.reduce((sum, b) => sum + b.upkeep, 0);
    const unhoused = Object.values(clan.households).some(
        h =>
            h.memberIds.some(id => clan.personas[id]?.deathWinter === null) &&
            (!h.residenceId ||
                !clan.residences[h.residenceId] ||
                (clan.residences[h.residenceId].kind === 'house' &&
                    !clan.buildings[clan.residences[h.residenceId].buildingId!]))
    );
    const floor = upkeep + (unhoused ? clan.mechanics!.config.houseCost : 0) + 2;
    return { upkeep, floor, need: foodNeed(clan), debt: buildings.some(b => b.debtWinters > 0) };
}

function productive(clan: SimulationState, id: string) {
    return (
        !!clan.residentPresence?.residents[id] &&
        eligibleTerritorialObserver(clan, id) &&
        !territorialDuty(clan, id) &&
        !presenceAtGathering(clan, id) &&
        !carpenterJob(clan, id)
    );
}

/** Use existing rates on each side of an already scheduled switch expiry. No simulated future ticks or RNG. */
function productionThrough(clan: SimulationState, excluded: string, duration: number) {
    const result = { food: 0, materials: 0 },
        config = clan.mechanics!.config;
    const relative = (clan.time.winter - 800) * clan.ticksPerWinter + clan.time.tick;
    for (const [id, person] of Object.entries(clan.personas)) {
        if (id === excluded || !productive(clan, id)) continue;
        const work = inspectWork(clan, id);
        if (!work.resource || !work.productivityBps) continue;
        const expiry = clan.mechanics!.people[id].switchedUntilTick;
        const penalized = Math.max(0, Math.min(duration, expiry - relative));
        const elapsed = duration - penalized;
        let normal = work.productivityBps;
        if (penalized && elapsed) {
            const offPenalty = {
                ...clan,
                mechanics: {
                    ...clan.mechanics!,
                    people: { ...clan.mechanics!.people, [id]: { ...clan.mechanics!.people[id], switchedUntilTick: 0 } },
                },
            };
            normal = inspectWork(offPenalty, id).productivityBps;
        }
        result[work.resource] += Math.floor(
            (person.workProgress + work.unitsPerWinter * (penalized * work.productivityBps + elapsed * normal)) /
                config.workPerUnit
        );
    }
    return result;
}

function forecastMargin(
    clan: SimulationState,
    id: string,
    reserves: ReturnType<typeof defenceReserves>,
    work?: DefenceTickWork
) {
    const policy = clan.rivalDefence?.policy ?? rivalDefencePolicy;
    if (work) {
        if (work.forecasts >= policy.forecastLimit) return -1;
        work.forecasts++;
    }
    let margin = clan.stocks.materials - reserves.floor;
    const horizon = policy.forecastTicks,
        debits = [];
    for (let t = clan.ticksPerWinter - clan.time.tick; t < horizon; t += clan.ticksPerWinter) debits.push(t);
    for (const t of [...debits, horizon]) {
        const income = productionThrough(clan, id, t);
        const winters = Math.floor((clan.time.tick + t) / clan.ticksPerWinter);
        if (clan.stocks.food + income.food - winters * reserves.need < reserves.need) return -1;
        margin = Math.min(margin, clan.stocks.materials + income.materials - winters * reserves.upkeep - reserves.floor);
    }
    return margin;
}
export function canLendWorker(
    clan: SimulationState,
    id: string,
    price: number,
    reserves = defenceReserves(clan),
    work?: DefenceTickWork
) {
    return forecastMargin(clan, id, reserves, work) >= price;
}

export interface WorkerChoice {
    id: string;
    previous: Occupation | null;
    lost: number;
    skill: number;
    maxSpend: number;
}
export function defenceWorkers(
    clan: SimulationState,
    backoff: Record<string, number>,
    now: number,
    price: number,
    existingProject?: string,
    counters?: DefenceTickWork
) {
    const counts = { food: 0, materials: 0 },
        choices: WorkerChoice[] = [];
    for (const id of Object.keys(clan.personas).sort()) {
        if (!productive(clan, id)) continue;
        const work = inspectWork(clan, id);
        if (work.resource && work.productivityBps && work.unitsPerWinter) counts[work.resource]++;
    }
    for (const [id, person] of Object.entries(clan.personas)) {
        const job = carpenterJob(clan, id);
        if (
            !clan.residentPresence?.residents[id] ||
            !eligibleTerritorialObserver(clan, id) ||
            territorialDuty(clan, id) ||
            (job && job.id !== existingProject) ||
            (backoff[id] ?? 0) > now
        )
            continue;
        const previous = person.occupation,
            control = clan.mechanics!.people[id];
        if (previous !== 'boatbuilder' && control.occupationLocked) continue;
        const work = inspectWork(clan, id);
        if (work.resource && work.productivityBps && work.unitsPerWinter && counts[work.resource] <= 1) continue;
        // Only the candidate's records are writable in this prospective view.
        const candidate =
            previous === 'boatbuilder'
                ? clan
                : {
                      ...clan,
                      events: [],
                      personas: { ...clan.personas, [id]: structuredClone(person) },
                      mechanics: {
                          ...clan.mechanics!,
                          people: { ...clan.mechanics!.people, [id]: structuredClone(control) },
                      },
                  };
        if (previous !== 'boatbuilder') assignClanOccupation(candidate, id, 'boatbuilder', false);
        const skill = inspectWork(candidate, id, true).productivityBps;
        if (skill)
            choices.push({
                id,
                previous,
                skill,
                maxSpend: clan.stocks.materials,
                lost: work.resource ? work.productivityBps * work.unitsPerWinter : 0,
            });
    }
    choices.sort(
        (a, b) =>
            Number(b.previous === 'boatbuilder') - Number(a.previous === 'boatbuilder') ||
            a.lost - b.lost ||
            b.skill - a.skill ||
            a.id.localeCompare(b.id)
    );
    const reserves = defenceReserves(clan);
    const shortlist = choices.slice(0, (clan.rivalDefence?.policy ?? rivalDefencePolicy).forecastLimit);
    for (const w of shortlist) if (w.lost) w.maxSpend = forecastMargin(clan, w.id, reserves, counters);
    return shortlist.filter(w => w.maxSpend >= price);
}
