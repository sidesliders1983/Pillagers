const layers = ['light', 'palette', 'fog', 'dressing', 'water'] as const;
type AtmosphereLayer = typeof layers[number];
type StudyLook = 'auto' | 'golden' | 'blue' | 'day';
const materialFamilies = ['terrain', 'canopy', 'stone', 'timber'] as const;
export type StudyMaterialFamily = typeof materialFamilies[number];
export interface FjordMaterialStudy {
    readonly nativeTerrain: boolean;
    readonly families: ReadonlySet<StudyMaterialFamily>;
}

export interface FjordAtmosphereStudy {
    readonly look: StudyLook;
    readonly layers: ReadonlySet<AtmosphereLayer>;
}

/** Ordinary play follows the calendar. Explicit comparison URLs retain their original meaning. */
function usesApprovedStyle(query: URLSearchParams) {
    return !query.has('atmosphereStudy') && !query.has('atmosphereLayers') &&
        !query.has('lighting') && !query.has('sunlight');
}

export function fjordAtmosphereStudy(query: URLSearchParams): FjordAtmosphereStudy | undefined {
    const look = query.get('atmosphereStudy') ?? (usesApprovedStyle(query) ? 'auto' : null);
    if (look !== 'auto' && look !== 'golden' && look !== 'blue' && look !== 'day') return;
    const raw = query.get('atmosphereLayers');
    const selected = raw === null ? layers : raw.split(',');
    return { look, layers: new Set(layers.filter(layer => selected.includes(layer))) };
}

export function fjordMaterialStudy(query: URLSearchParams): FjordMaterialStudy | undefined {
    const selection = query.get('atmosphereMaterials') ?? (usesApprovedStyle(query) ? 'planes' : null);
    if (selection === 'native') return { nativeTerrain: true, families: new Set() };
    const families = materialFamilies.filter(family => selection === 'planes' || selection === family);
    if (families.length) return { nativeTerrain: false, families: new Set(families) };
}

/** Match both sides of each still to the same existing solar sample, independent of snow/season. */
export function studySolarProgress(study: FjordAtmosphereStudy | undefined, progress: number) {
    switch (study?.look) {
        case 'golden': return Math.acos(.4) / (Math.PI * 2);   // +10° elevation
        case 'blue': return Math.acos(.92) / (Math.PI * 2);   // −3° elevation
        case 'day': return .5;                             // +45° elevation
        default: return progress;
    }
}

export const fjordStudyPalette = {
    grass: 0xe9edcc,
    foliage: 0xd7e3bb,
    soil: 0xf2d5a9,
    stone: 0xe1eaf2,
    timber: 0xf4ddc4,
    roof: 0xeccbbb,
    snow: 0xe1edf3,
    dressing: 0xb9c395,
} as const;

export const fjordStudyLooks = {
    golden: {
        sun: 0xffb76f, sky: 0xa2b4c3, fill: 0xafc8e5, ground: 0xa39a85,
        bearingOffset: -97,
        sunMix: .8, sunGain: 1.52, fillGain: 1.34, exposure: 1.18,
        mist: 0xb4b8b2, mistMix: .30, fogNear: .53, fogFar: .83,
        deepWater: 0x153d51, shallowWater: 0x407d76,
    },
    blue: {
        sun: 0xb2c9f0, sky: 0x547894, fill: 0xadc9ef, ground: 0x7d8eaa,
        sunMix: .55, sunGain: .87, fillGain: 1.49, exposure: 1.19,
        mist: 0x637c92, mistMix: .42, fogNear: .43, fogFar: .72,
        deepWater: 0x142d45, shallowWater: 0x2d687e,
    },
} as const;
