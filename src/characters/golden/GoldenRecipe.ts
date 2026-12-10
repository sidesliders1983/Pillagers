import { Color } from 'three';
import type { CharacterDNA } from '../CharacterDNA';
import type { CharacterPresentation } from '../CharacterPresentation';
import { founderFacialIdentity, type FacialShapeV1 } from '../FacialIdentity';
import { generatePhenotype } from '../generatePhenotype';
import { identitySample } from '../seededRandom';
import { universalHumanProfile, type HumanProfile } from '../UniversalHumanProfile';
import type { GoldenAppearance, GoldenBeard, GoldenFigure, GoldenHair, GoldenHeadId } from './GoldenFigure';
import { bodyReference, createCharacter, profileForStudyHead, resolveHeadStudyParameters } from './v17/runtime.js';

export type { GoldenArmor, GoldenFigure, GoldenHandheld, GoldenHat, GoldenJoint, GoldenOutfit, GoldenPartStats, GoldenSide } from './GoldenFigure';
export { DEFAULT_MESHY_IDLE as goldenIdleClip, MESHY_CLIPS as goldenMotionClips } from './v17/runtime.js';

const clamp = (n: number, min = 0, max = 1) => Math.min(max, Math.max(min, n));
function transition(t: number) { const u = clamp(t); return u * u * (3 - 2 * u); }
type ReferenceWeight = readonly [GoldenHeadId, number];

/** Weights interpolate the measured reference surfaces. Every result goes through
 * the same v17 vertex generator and clothing/armor fit. Age is the game clock's
 * projected age, including ages between the three reviewed childhood examples. */
function referenceWeights(dna: CharacterDNA, broad: number): ReferenceWeight[] {
    const age = dna.age;
    if (age <= 4) return [['child-young', 1]];
    if (age < 12) {
        const first = age < 8, t = (age - (first ? 4 : 8)) / 4;
        return [[first ? 'child-young' : 'child-middle', 1 - t], [first ? 'child-middle' : 'child-older', t]];
    }
    const adult = clamp((age - 12) / 6), elder = transition((age - 45) / 36), male = dna.sex === 'male';
    const weights: ReferenceWeight[] = [
        ['child-older', 1 - adult],
        [male ? 'man-angular' : 'woman-long', adult * (1 - elder) * (1 - broad)],
        [male ? 'man-broad' : 'woman-broad', adult * (1 - elder) * broad],
        [male ? 'man-older' : 'woman-older', adult * elder],
    ];
    return weights.filter(([, weight]) => weight > 0);
}
function blendReferences(weights: ReferenceWeight[], fields: (id: GoldenHeadId) => Record<string, number>) {
    const result: Record<string, number> = {};
    for (const [id, weight] of weights) {
        for (const [name, value] of Object.entries(fields(id))) result[name] = (result[name] ?? 0) + weight * value;
    }
    return result;
}

const nativeHair: Record<string, GoldenHair> = {
    'hair/manual-fitted-short': 'short-sweep', 'hair/manual-fitted-short2': 'side-part',
    'hair/manual-long-braided': 'side-braid', 'hair/manual-long-2': 'tied-back',
    'hair/manual-female-knotted-braid': 'side-braid', 'hair/manual-female-mid-hair-knotted': 'low-bun',
    'hair/manual-female-mid-wavy-long': 'gathered',
};
const nativeBeard: Record<string, GoldenBeard> = {
    'beard/manual-fitted-normal': 'short', 'beard/manual-fitted-pointed': 'goatee',
    'beard/manual-fitted-braid': 'pointed', 'beard/manual-fitted-double': 'full',
};
const hairByStyle: Record<HumanProfile['appearance']['hairStyle'], GoldenHair> = {
    short: 'short-sweep', medium: 'side-part', long: 'gathered', tied: 'tied-back', bun: 'low-bun', braid: 'side-braid',
};
const beardByStyle: Record<HumanProfile['appearance']['beardStyle'], GoldenBeard> = {
    none: 'none', stubble: 'short', short: 'short', medium: 'goatee', long: 'full', 'split-braid': 'full', braid: 'pointed',
};
function appearanceFor(dna: CharacterDNA, profile: HumanProfile, presentation?: CharacterPresentation): GoldenAppearance {
    let hairStyle = nativeHair[presentation?.hair ?? ''] ?? hairByStyle[profile.appearance.hairStyle];
    if (dna.age < 18 && hairStyle === 'short-sweep') hairStyle = 'tousled-crop';
    if (dna.age > 56 && hairStyle === 'short-sweep' && identitySample(dna.seed, 'golden.receding') < (dna.age - 56) / 36) hairStyle = 'receding';
    const bald = dna.age < 3 || presentation?.hair === 'none';
    const beardless = dna.age < 18 || dna.sex !== 'male' || presentation?.beard === 'none';
    const beardStyle = beardless ? 'none' : nativeBeard[presentation?.beard ?? ''] ?? beardByStyle[profile.appearance.beardStyle];
    const hair = presentation?.hairColor ?? profile.appearance.color;
    const brow = '#' + new Color(hair).multiplyScalar(.78).getHexString();
    return { hairStyle: bald ? 'none' : hairStyle, beardStyle, palette: { skin: generatePhenotype(dna).skinTone, hair, brow } };
}

/** Build directly from the resident's recorded appearance. This consumes no
 * simulation randomness and never writes to the DNA, family or saved wardrobe.
 * The rig is uniformly normalized to adult world height. The projected entity
 * transform owns juvenile world scale, just as it does for other residents. */
export function buildGoldenFigure(dna: CharacterDNA, profile: HumanProfile = universalHumanProfile(dna),
    face: FacialShapeV1 = founderFacialIdentity(dna.seed), presentation?: CharacterPresentation): GoldenFigure {
    const axes = face.axes;
    const headWeights = referenceWeights(dna, clamp(.5 + .35 * axes.faceWidth - .22 * axes.faceLength + .16 * axes.jawWidth));
    const [id] = headWeights.reduce((best, row) => row[1] > best[1] ? row : best);
    const parameters = blendReferences(headWeights, variant => resolveHeadStudyParameters({ id: variant, seed: dna.seed }).parameters);
    // All seven inherited axes act on real surface vertices. The approved
    // blockout is the neutral shape, keeping each response within its envelope.
    for (const [key, strength] of [
        ['faceWidth', .32], ['faceLength', .30], ['jawWidth', .32], ['chinProjection', .15],
        ['noseWidth', .34], ['noseProjection', .29],
    ] as const) parameters[key] = clamp(parameters[key] + strength * axes[key], -1, 1);
    parameters.eyeSpacing = axes.eyeSpacing;
    parameters.hairVolume = clamp(parameters.hairVolume * profile.appearanceFit.hair, .75, 1.35);
    const body = profileForStudyHead({ id, seed: dna.seed, bodySeed: dna.seed, parameters,
        ...(dna.age < 18 ? { ageYears: clamp(Math.floor(dna.age), 3, 17) } : {}),
        residentAppearance: appearanceFor(dna, profile, presentation) });

    const w = profile.weights, mass = w.Overweight - w.Underweight;
    const broad = clamp(.5 + .75 * (identitySample(dna.seed, 'golden.frame') - .5) + .43 * mass
        + .28 * (w.Powerful - w.Slight) + .15 * (w.Short - w.Tall));
    const fit = blendReferences(referenceWeights(dna, broad), variant => bodyReference(variant).fit);
    fit.waistDepth *= 1 + .13 * mass; fit.waistHalf *= 1 + .08 * mass;
    fit.shoulderHalf *= 1 + .055 * (w.Masculine - w.Feminine); fit.hipHalf *= 1 - .038 * (w.Masculine - w.Feminine);
    fit.hip *= 1 + .065 * w.LegRatio; fit.knee *= 1 + .065 * w.LegRatio;
    body.anatomy.bodyFitMeasurements = fit;
    // Measure mature stature in bare crown-to-chin lengths. Taller frames
    // carry slightly more head lengths than shorter frames.
    body.anatomy.adultHeightInHeads = 7.5 + .25 * (w.Tall - w.Short);
    body.anatomy.stoop = .025 + .14 * w.Age; body.anatomy.forwardLean = .008 + .026 * w.Age;
    body.age = dna.age; body.sex = dna.sex; body.id = `resident-${dna.seed}`; body.name = 'Resident';
    body.identity = { name: body.name }; body.style.equipment = 'none';

    const figure = createCharacter(body);
    figure.root.scale.multiplyScalar(profile.height / figure.height);
    figure.height = profile.height;
    figure.setOutfit('body');
    figure.update(0, 'fit');
    return figure;
}
