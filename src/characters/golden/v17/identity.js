/**
 * FjordSide Character Study — deterministic identity inputs.
 *
 * seededRandom and identitySample below are verbatim JavaScript translations
 * (TypeScript annotations removed only) of:
 * sidesliders1983/Pillagers/src/characters/seededRandom.ts
 * commit 450ce25bb75148cafbbca908aff497149a3e2eb8.
 * https://github.com/sidesliders1983/Pillagers/blob/450ce25bb75148cafbbca908aff497149a3e2eb8/src/characters/seededRandom.ts
 *
 * The study's DNA constructor and authored name pool are NEW study code.
 * They preserve CharacterDNA v1's data shape; they do not claim to reproduce
 * the production generator, its naming rules, inheritance or save format.
 */

// Named streams keep identity samples stable when adding fields or changing age/traits.
export function seededRandom(seed, stream = 'identity') {
    let state = seed >>> 0;
    for (let i = 0; i < stream.length; i++) state = Math.imul(state ^ stream.charCodeAt(i), 16777619) >>> 0;
    return () => {
        state = (state + 0x6D2B79F5) | 0;
        let value = Math.imul(state ^ state >>> 15, state | 1);
        value ^= value + Math.imul(value ^ value >>> 7, value | 61);
        return ((value ^ value >>> 14) >>> 0) / 4294967296;
    };
}
export function identitySample(seed, field) { return seededRandom(seed, field)(); }

export const sample = identitySample;

const TRAITS = ['physicality', 'agility', 'intelligence', 'cunning', 'temperament'];
const HERITAGES = ['scandinavian', 'angloSaxon', 'gaelic', 'finnic', 'sami', 'baltic'];
const NAMES = {
    male: ['Bjørn', 'Einar', 'Leif', 'Arne', 'Sten', 'Torsten', 'Ivar', 'Rune', 'Olav', 'Sven', 'Halvar', 'Erik'],
    female: ['Astrid', 'Sigrid', 'Freya', 'Ingrid', 'Liv', 'Runa', 'Solveig', 'Tora', 'Yrsa', 'Hilda', 'Alva', 'Kari'],
};
const NAME_SOURCE = 'authored-study-pool';
const rounded = value => Math.round(value * 10000) / 10000;

function requireSeed(seed) {
    if (!Number.isInteger(seed) || seed < 0 || seed > 4294967295) {
        throw new Error('Seed must be an unsigned 32-bit integer.');
    }
}

function requireAge(age) {
    if (!Number.isFinite(age) || age < 0 || age > 100) {
        throw new Error('Age must be between 0 and 100.');
    }
}

function requireSex(sex) {
    if (sex !== 'male' && sex !== 'female') {
        throw new Error('Sex must be male or female.');
    }
}

/**
 * A fresh, deterministic study identity with a production-compatible DNA shape.
 * Art proportions, garments and personality presentation belong to the separate
 * study appearance profile; changing those must not replace this person's seed.
 */
export function makeStudyIdentity(seed, sex = 'male', age = 32) {
    requireSeed(seed);
    requireSex(sex);
    requireAge(age);
    const rawHeritage = HERITAGES.map(key =>
        (key === 'scandinavian' ? 3 : 0.1) + sample(seed, `study.heritage.${key}`) * 0.5);
    const heritageTotal = rawHeritage.reduce((sum, value) => sum + value, 0);
    const names = NAMES[sex];
    return {
        dna: {
            schemaVersion: 1,
            seed,
            sex,
            age,
            traits: Object.fromEntries(TRAITS.map(key => [key, rounded(sample(seed, `study.trait.${key}`))])),
            heritage: Object.fromEntries(HERITAGES.map((key, index) => [key, rawHeritage[index] / heritageTotal])),
            naming: { culture: 'scandinavian', seed },
            morphology: {
                masculinity: rounded(sex === 'male'
                    ? 0.51 + sample(seed, 'study.morphology.masculinity') * 0.49
                    : sample(seed, 'study.morphology.masculinity') * 0.49),
                height: rounded(1.16 + sample(seed, 'study.morphology.height') * 0.44),
            },
        },
        name: names[Math.floor(sample(seed, `study.name.${sex}`) * names.length)],
        namingSource: NAME_SOURCE,
    };
}

function isRecord(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** Validate the fields this study produces without importing the game runtime. */
function validatedIdentity(value) {
    if (!isRecord(value) || !isRecord(value.dna)) throw new Error('Study identity must include DNA.');
    if (Object.keys(value).some(key => !['dna', 'name', 'namingSource'].includes(key))) {
        throw new Error('Unknown study identity field.');
    }
    const dna = value.dna;
    if (Object.keys(dna).some(key => !['schemaVersion', 'seed', 'sex', 'age', 'traits', 'heritage', 'naming', 'morphology'].includes(key))) {
        throw new Error('Unknown study DNA field.');
    }
    if (dna.schemaVersion !== 1) throw new Error('The study requires CharacterDNA version 1.');
    requireSeed(dna.seed);
    requireSex(dna.sex);
    requireAge(dna.age);
    if (!isRecord(dna.traits) || Object.keys(dna.traits).length !== TRAITS.length ||
        TRAITS.some(key => !Number.isFinite(dna.traits[key]) || dna.traits[key] < 0 || dna.traits[key] > 1)) {
        throw new Error('All five DNA traits must be between 0 and 1.');
    }
    if (!isRecord(dna.heritage) || Object.keys(dna.heritage).length !== HERITAGES.length ||
        HERITAGES.some(key => !Number.isFinite(dna.heritage[key]) || dna.heritage[key] < 0) ||
        Math.abs(HERITAGES.reduce((sum, key) => sum + dna.heritage[key], 0) - 1) > 1e-9) {
        throw new Error('Heritage must be a normalized six-part mixture.');
    }
    const morphology = dna.morphology;
    if (!isRecord(morphology) || Object.keys(morphology).length !== 2 ||
        !Number.isFinite(morphology.height) || morphology.height < 1.16 || morphology.height > 1.60 ||
        !Number.isFinite(morphology.masculinity) || morphology.masculinity < 0 || morphology.masculinity > 1 ||
        morphology.masculinity === 0.5 || (morphology.masculinity < 0.5 ? 'female' : 'male') !== dna.sex) {
        throw new Error('Morphology must fit the current DNA height and sex ranges.');
    }
    if (!isRecord(dna.naming) || Object.keys(dna.naming).length !== 2 || dna.naming.culture !== 'scandinavian') {
        throw new Error('The study uses its authored Scandinavian name pool.');
    }
    requireSeed(dna.naming.seed);
    if (typeof value.name !== 'string' || value.name.trim().length === 0 || value.name.length > 80 ||
        value.namingSource !== NAME_SOURCE) {
        throw new Error('The study identity needs a name and its authored-pool source.');
    }
    return {
        dna: {
            schemaVersion: 1, seed: dna.seed, sex: dna.sex, age: dna.age,
            traits: Object.fromEntries(TRAITS.map(key => [key, dna.traits[key]])),
            heritage: Object.fromEntries(HERITAGES.map(key => [key, dna.heritage[key]])),
            naming: { culture: dna.naming.culture, seed: dna.naming.seed },
            morphology: { masculinity: morphology.masculinity, height: morphology.height },
        },
        name: value.name,
        namingSource: NAME_SOURCE,
    };
}

export function serializeStudyIdentity(identity) {
    return JSON.stringify(validatedIdentity(identity), null, 2);
}

export function deserializeStudyIdentity(json) {
    let value;
    try { value = JSON.parse(json); }
    catch { throw new Error('Study identity must be valid JSON.'); }
    return validatedIdentity(value);
}
