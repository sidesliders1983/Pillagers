import { load } from './load-source.mjs';
export const core = load('../src/simulation/SimulationCore.ts');
const { assignClanOccupation } = load('../src/simulation/Mechanics.ts');
export const advance = (s, n, c) => core.applyCommand(s, { type: 'AdvanceTicks', ticks: n }, c);
export const rivalOf = s => s.world.targetClans[s.world.island.clanId];
export function defenceFixture({ barriers = true, food = 350, materials = 30, carpenter = true, harbor = { x: 8, z: 28 } } = {}) {
    const bounds = { minX: 0, maxX: 192, minZ: 0, maxZ: 192 },
        cols = 97;
    const grid = { bounds, spacing: 2, columns: cols, rows: cols };
    const cells = Array(cols ** 2).fill(true),
        heights = Array(cols ** 2).fill(0);
    if (barriers)
        for (const x of [84, 108])
            for (let z = 62; z <= 130; z += 2) {
                if (z === 96) continue;
                cells[(z / 2) * cols + x / 2] = false;
                if (Math.abs(z - 96) >= 6) heights[(z / 2) * cols + x / 2] = 4;
            }
    const world = {
        waterLevel: -2,
        terrain: { ...grid, heights },
        navigation: { ...grid, cells },
        settlement: { center: { x: 26, z: 28 }, harbor, accessPaths: [] },
        rivalSite: {
            version: 1,
            candidateId: 'rival-pocket-1',
            center: { x: 96, z: 96 },
            bounds: { minX: 70, maxX: 122, minZ: 70, maxZ: 122 },
            foundations: [],
            buildableArea: 2704,
        },
    };
    const worldId = 'rival-defence-fixture';
    let state = core.initializeIslandClans(
        core.createCampaign(
            32,
            { initialFood: food, initialMaterials: materials },
            {
                mortalityBands: [{ minAge: 0, chanceBps: 0 }],
                fertilityChanceBps: 0,
                partnershipChanceBps: 0,
                careerReviewWinters: 0,
            },
            { enabled: false }
        ),
        world,
        worldId
    );
    const rival = rivalOf(state);
    const context = {
        world,
        worldId,
        presenceSites: [state, rival].map((s, i) => {
            const center = i ? world.rivalSite.center : world.settlement.center;
            return {
                clanId: s.clan.id,
                center,
                bounds: i ? world.rivalSite.bounds : { minX: 8, maxX: 52, minZ: 8, maxZ: 56 },
                homes: Object.fromEntries(
                    Object.keys(s.personas)
                        .sort()
                        .map((id, j) => [id, { x: center.x + 2 * (j % 4) - 4, z: center.z + 2 * Math.floor(j / 4) }])
                ),
            };
        }),
    };
    state = core.initializeTerritorialAwareness(state, context, { ambientRadius: 0 });
    const owner = rivalOf(state);
    const workerId = Object.keys(owner.personas).find(id => !owner.residentPresence.residents[id].placement);
    if (carpenter) assignClanOccupation(owner, workerId, 'boatbuilder', false);
    return { state, context, workerId };
}
