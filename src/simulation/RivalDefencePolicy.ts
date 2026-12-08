import type { NavigationBudget } from '../world-generation/LandRoutes';

export const rivalDefencePolicy = {
    version: 1,
    reviewTicks: 25,
    gateTicks: 5,
    retryTicks: 25,
    sweepCooldown: 100,
    reopenTicks: 100,
    windowTicks: 1000,
    cancelAfter: 1000,
    routeLimit: 16384,
    candidateLimit: 24,
    attempts: 2,
    forecastLimit: 4,
    minimumGainSpacings: 2,
    threatenedApproachWeight: 3,
    alarmTicks: 500,
    watchTicks: 2000,
    alertTicks: 250,
    memoryLimit: 16,
    forecastTicks: 1000,
    targets: { calm: 4, watchful: 8, alarm: 16 },
    caps: { calm: 3, watchful: 5, alarm: 7 },
};

/** Ephemeral counters for a single physical tick. They never enter a save or affect the clock. */
export interface DefenceTickWork extends NavigationBudget {
    candidates: number;
    attempts: number;
    forecasts: number;
}
