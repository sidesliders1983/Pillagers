import { makeStudyIdentity, sample } from './identity.js';

/** One measured parameter vocabulary for authored examples and generated people. */
export const GENERATOR_VERSION = 'fjordside-parametric-v2';
export const GENE_DEFINITIONS = Object.freeze([
  { id: 'stature', label: 'Stature', min: 0, max: 1, step: .01 },
  { id: 'bulk', label: 'Body mass', min: 0, max: 1, step: .01 },
  { id: 'legRatio', label: 'Leg length', min: 0, max: 1, step: .01 },
  { id: 'shoulders', label: 'Shoulder breadth', min: 0, max: 1, step: .01 },
  { id: 'belly', label: 'Belly shape', min: 0, max: 1, step: .01 },
  { id: 'headShape', label: 'Head shape', min: 0, max: 1, step: .01 },
  { id: 'stoop', label: 'Posture', min: 0, max: 1, step: .01 },
  { id: 'beardLength', label: 'Beard length', min: 0, max: 1, step: .01 },
].map(definition => Object.freeze(definition)));

const clamp = (value, min = 0, max = 1) => Math.max(min, Math.min(max, value));
const lerp = (a, b, t) => a + (b - a) * t;
const unit = (value, min, max) => clamp((value - min) / (max - min));
const GENE_IDS = GENE_DEFINITIONS.map(({ id }) => id);
const LENGTH_Y = ['hip', 'waist', 'chest', 'shoulder', 'neck', 'headBottom', 'headTop', 'knee', 'bootTop', 'elbowY', 'wristY'];
const LENGTH_XZ = ['shoulderHalf', 'chestHalf', 'waistHalf', 'hipHalf', 'bellyHalf', 'bellyDepth', 'chestDepth', 'waistDepth', 'hipDepth',
  'headHalf', 'headDepth', 'thigh', 'calf', 'ankle', 'arm', 'forearm', 'wrist', 'hand', 'legSpread', 'footWidth', 'footLength', 'elbowOut', 'wristOut', 'forwardLean'];
const CATEGORICAL_STYLE = new Set(['equipment', 'braid', 'beardRing', 'hood']);
const FOOT_JOINT_Y = .10;

/**
 * One neutral construction template, authored independently of the three named
 * examples. All seeded bodies start here. No preset ID selects a body builder.
 * Anatomy is measured in the existing study's sculpting units; the separate DNA
 * height remains within the game's current 1.16–1.60 m contract.
 */
const NEUTRAL = {
  id: 'generated', name: 'Resident', epithet: 'A new resident', description: 'Generated from one shared anatomical model.',
  seed: 1983, sex: 'male', age: 32,
  colors: { skin: '#bd8b70', skinLight: '#d9ac8a', hair: '#654136', hairLight: '#8a5c43', cloth: '#7a7064', clothDark: '#4b4d48',
    trouser: '#50463f', leather: '#493b34', trim: '#c19c65', fur: '#d8c8a9', metal: '#a5a49d', accent: '#a45945' },
  anatomy: {
    height: 2.30, hip: .98, waist: 1.26, chest: 1.57, shoulder: 1.66, neck: 1.82, headBottom: 1.82, headTop: 2.28,
    shoulderHalf: .40, chestHalf: .32, waistHalf: .27, hipHalf: .29, bellyHalf: .29, bellyDepth: .21,
    chestDepth: .215, waistDepth: .205, hipDepth: .20, headHalf: .20, headDepth: .185, jaw: .81, nose: 1, brow: 1,
    thigh: .145, calf: .105, ankle: .080, arm: .118, forearm: .093, wrist: .065, hand: .092,
    legSpread: .205, knee: .53, bootTop: .27, footWidth: .13, footLength: .29,
    elbowOut: .095, wristOut: .10, elbowY: 1.29, wristY: .97,
    stoop: .04, forwardLean: .006, headTilt: -.03, stance: .025, gait: .93,
  },
  style: { beard: .38, beardWidth: 1.05, beardSplit: 0, beardRing: false, braid: false, hairLength: .20,
    hairVolume: 1, mantle: .30, hood: 0, sleeves: .75, tunic: .57, equipment: 'axe', cape: .24 },
};

function requireSeed(seed) {
  if (!Number.isInteger(seed) || seed < 0 || seed > 4294967295) throw new Error('Seed must be an unsigned 32-bit integer.');
}

function requireProfile(profile) {
  if (!profile || !profile.anatomy || !profile.style || !profile.colors) throw new Error('A complete study appearance profile is required.');
  const a = profile.anatomy;
  const required = ['height', 'hip', 'waist', 'chest', 'shoulder', 'headBottom', 'headTop', 'shoulderHalf', 'waistHalf', 'headHalf', 'bellyDepth', 'stoop'];
  if (required.some(key => !Number.isFinite(a[key])) || a.height <= 0 || a.waistHalf <= 0 || a.headHalf <= 0 || a.bellyDepth <= 0 ||
      !(a.hip > FOOT_JOINT_Y && a.headBottom > a.hip && a.headTop > a.headBottom)) {
    throw new Error('The appearance profile has invalid anatomical measurements.');
  }
}

/** Measure controls from actual geometry inputs, rather than looking up a preset. */
export function genomeFromProfile(profile) {
  requireProfile(profile);
  const a = profile.anatomy, normalize = 2.30 / a.height;
  return {
    stature: unit(a.height, 1.90, 2.60),
    bulk: unit(a.waistHalf * normalize, .15, .44),
    legRatio: unit(a.hip / a.height, .34, .50),
    shoulders: unit(a.shoulderHalf * normalize, .24, .62),
    belly: unit(a.bellyDepth * normalize, .10, .40),
    headShape: unit(a.headHalf * normalize, .16, .25),
    stoop: unit(a.stoop, -.06, .46),
    beardLength: unit((profile.style.beard ?? 0) * normalize, 0, 1.25),
  };
}

function normalizeGenes(genes, fallback) {
  if (!genes || typeof genes !== 'object' || Array.isArray(genes)) throw new Error('Character parameters must be an object.');
  if (Object.keys(genes).some(key => !GENE_IDS.includes(key))) throw new Error('Unknown character parameter.');
  return Object.fromEntries(GENE_IDS.map(key => {
    const value = genes[key] ?? fallback[key];
    if (!Number.isFinite(value)) throw new Error(`Character parameter ${key} must be finite.`);
    return [key, clamp(value)];
  }));
}

function ensureIdentity(profile, seed, changedSeed = false) {
  const sex = profile.sex ?? profile.dna?.sex ?? 'male', age = profile.age ?? profile.dna?.age ?? 32;
  const identity = !changedSeed && profile.identity?.dna?.seed === seed
    ? structuredClone(profile.identity) : makeStudyIdentity(seed, sex, age);
  if (!changedSeed && profile.name) identity.name = profile.name;
  profile.seed = seed;
  profile.sex = sex;
  profile.age = age;
  profile.identity = identity;
  profile.dna = structuredClone(identity.dna);
  profile.name = identity.name;
  profile.isStudyProfile = true;
  profile.rigSignature = 'fjordside-character-study-v1';
  profile.variation = { face: sample(seed, 'study.face-mark'), hair: sample(seed, 'study.hair-shape') };
  return profile;
}

function recordGenerator(profile, extra = {}) {
  profile.genome = genomeFromProfile(profile);
  profile.generator = {
    version: GENERATOR_VERSION,
    source: 'shared-anatomical-generator',
    seed: profile.seed,
    genes: { ...profile.genome },
    bodyAndClothingShareAnatomy: true,
    rigPolicy: 'Same 18-joint hierarchy; bind positions follow anatomy.',
    ...extra,
  };
  return profile;
}

/**
 * Edit any existing profile through the same measured anatomical rules.
 * Unchanged controls leave the existing artwork exactly unchanged. Changed
 * controls target absolute, normalized measurements and update coupled anatomy:
 * a leg edit relocates knee/hip/torso; a stature edit scales the same whole body;
 * both body and clothing subsequently read the resulting shared sections.
 */
export function profileFromGenome(baseProfile, genes, { seed = baseProfile?.seed ?? 1983 } = {}) {
  requireProfile(baseProfile);
  requireSeed(seed);
  const original = genomeFromProfile(baseProfile), target = normalizeGenes(genes, original);
  const changed = key => Math.abs(target[key] - original[key]) > 1e-10;
  const profile = structuredClone(baseProfile), a = profile.anatomy, style = profile.style;

  if (changed('stature')) {
    const height = lerp(1.90, 2.60, target.stature), horizontalScale = height / a.height;
    // The existing feet and foot joints keep their common floor/contact height.
    const verticalScale = (height - FOOT_JOINT_Y) / (a.height - FOOT_JOINT_Y);
    for (const key of LENGTH_Y) if (Number.isFinite(a[key])) a[key] = FOOT_JOINT_Y + (a[key] - FOOT_JOINT_Y) * verticalScale;
    for (const key of LENGTH_XZ) if (Number.isFinite(a[key])) a[key] *= horizontalScale;
    style.beard *= horizontalScale;
    style.hairLength *= horizontalScale;
    a.height = height;
  }

  if (changed('legRatio')) {
    const oldHip = a.hip, hip = a.height * lerp(.34, .50, target.legRatio), top = a.headBottom;
    const legScale = (hip - FOOT_JOINT_Y) / (oldHip - FOOT_JOINT_Y);
    const torsoScale = (top - hip) / (top - oldHip);
    const reposition = y => y === top ? top : y <= oldHip
      ? FOOT_JOINT_Y + (y - FOOT_JOINT_Y) * legScale
      : hip + (y - oldHip) * torsoScale;
    for (const key of ['waist', 'chest', 'shoulder', 'neck', 'elbowY', 'wristY']) a[key] = reposition(a[key]);
    a.knee = reposition(a.knee);
    a.bootTop = Math.min(a.knee - .045, reposition(a.bootTop));
    a.hip = hip;
  }

  if (changed('bulk')) {
    const width = lerp(.15, .44, target.bulk) * a.height / 2.30, ratio = width / a.waistHalf;
    a.waistHalf = width;
    for (const key of ['chestHalf', 'hipHalf', 'bellyHalf']) a[key] *= ratio ** .62;
    for (const key of ['chestDepth', 'waistDepth', 'hipDepth', 'bellyDepth']) a[key] *= ratio ** .70;
    for (const key of ['thigh', 'calf', 'ankle', 'arm', 'forearm', 'wrist', 'hand', 'footWidth']) a[key] *= ratio ** .48;
    a.legSpread *= ratio ** .36;
  }

  if (changed('shoulders')) {
    a.shoulderHalf = lerp(.24, .62, target.shoulders) * a.height / 2.30;
    // A very narrow shoulder choice also narrows the upper torso enough to
    // retain a usable upper-arm attachment. The waist remains independently set.
    a.chestHalf = Math.min(a.chestHalf, a.shoulderHalf * .94);
  }

  if (changed('belly')) {
    const depth = lerp(.10, .40, target.belly) * a.height / 2.30, ratio = depth / a.bellyDepth;
    a.bellyDepth = depth;
    a.bellyHalf = Math.max(a.waistHalf * .82, a.bellyHalf * ratio ** .37);
    a.waistDepth *= ratio ** .24;
  }

  if (changed('headShape')) {
    const width = lerp(.16, .25, target.headShape) * a.height / 2.30, ratio = width / a.headHalf;
    a.headHalf = width;
    a.headDepth *= ratio ** .48;
    a.jaw = clamp(a.jaw * ratio ** .35, .58, 1.20);
    a.nose = clamp(a.nose / ratio ** .18, .65, 1.50);
  }

  if (changed('stoop')) {
    const stoop = lerp(-.06, .46, target.stoop), difference = stoop - a.stoop;
    a.stoop = stoop;
    a.forwardLean = (a.forwardLean ?? 0) + difference * .40;
    a.headTilt -= difference * .48;
  }

  if (changed('beardLength')) {
    style.beard = target.beardLength * 1.25 * a.height / 2.30;
    if (style.beard > 0 && !(style.beardWidth > 0)) style.beardWidth = 1.0;
  }

  // Only edits that widen or reshape the torso can require a new arm/leg
  // clearance. An untouched profile is an exact geometry-input round trip.
  if (changed('bulk') || changed('shoulders') || changed('belly')) {
    a.legSpread = Math.max(a.legSpread, a.thigh + .018);
    const armEnvelope = Math.max(a.bellyHalf, a.waistHalf, a.hipHalf);
    a.elbowOut = Math.max(a.elbowOut, armEnvelope + a.forearm + .025 - a.shoulderHalf);
    a.wristOut = Math.max(a.wristOut, Math.max(a.waistHalf, a.hipHalf) + a.hand + .035 - a.shoulderHalf);
  }

  ensureIdentity(profile, seed, seed !== baseProfile.seed);
  return recordGenerator(profile, { origin: 'parameter-controls', changedParameters: GENE_IDS.filter(changed) });
}

/** Full-range independent named samples, without a hidden archetype selection. */
export function randomGenome(seed) {
  requireSeed(seed);
  return Object.fromEntries(GENE_IDS.map(key => [key, sample(seed, `study.genome.v2.${key}`)]));
}

function blendHex(a, b, t) {
  if (!/^#[a-f\d]{6}$/i.test(a) || !/^#[a-f\d]{6}$/i.test(b)) return t < .5 ? a : b;
  const channels = [1, 3, 5].map(offset => Math.round(lerp(parseInt(a.slice(offset, offset + 2), 16), parseInt(b.slice(offset, offset + 2), 16), t)));
  return '#' + channels.map(value => value.toString(16).padStart(2, '0')).join('');
}

const CLOTH_PALETTES = [
  ['#8e4843', '#56383d', '#b96b4a'], ['#66705b', '#3e4b46', '#a97d4c'],
  ['#82705d', '#514a43', '#ad7650'], ['#5b6874', '#364650', '#ad7655'],
  ['#8a6158', '#563c44', '#bf805c'], ['#746275', '#48404f', '#ae7964'],
];
const HAIR_PALETTES = [['#51392e', '#76523c'], ['#963d2d', '#bd623d'], ['#a47b47', '#c4a06b'], ['#c5b99d', '#e1d1b1']];

/** A new person from one neutral template and eight independently sampled axes. */
export function generateFromSeed(seed) {
  requireSeed(seed);
  const base = structuredClone(NEUTRAL), genome = randomGenome(seed);
  const sex = sample(seed, 'study.generator.sex') < .5 ? 'female' : 'male';
  const age = Math.floor(20 + sample(seed, 'study.generator.age') * 57);
  const identity = makeStudyIdentity(seed, sex, age);
  base.id = `generated-${seed}`;
  base.name = identity.name;
  base.epithet = 'A new resident';
  base.seed = seed;
  base.sex = sex;
  base.age = age;
  base.identity = identity;
  base.dna = structuredClone(identity.dna);
  const cloth = CLOTH_PALETTES[Math.floor(sample(seed, 'study.generator.cloth') * CLOTH_PALETTES.length)];
  const hair = HAIR_PALETTES[Math.floor(sample(seed, 'study.generator.hair-color') * HAIR_PALETTES.length)];
  Object.assign(base.colors, { cloth: cloth[0], clothDark: cloth[1], accent: cloth[2], hair: hair[0], hairLight: hair[1],
    skin: blendHex('#a76d50', '#e0b397', sample(seed, 'study.generator.skin')),
    skinLight: blendHex('#c18b65', '#edc7aa', sample(seed, 'study.generator.skin')) });
  Object.assign(base.style, {
    braid: sample(seed, 'study.generator.braid') > .56,
    beardRing: sample(seed, 'study.generator.beard-ring') > .68,
    beardSplit: sample(seed, 'study.generator.beard-split') > .65 ? .22 : 0,
    beardWidth: .78 + sample(seed, 'study.generator.beard-width') * .60,
    hairLength: .09 + sample(seed, 'study.generator.hair-length') * .53,
    hairVolume: .80 + sample(seed, 'study.generator.hair-volume') * .40,
    mantle: sample(seed, 'study.generator.mantle') > .48 ? .25 + sample(seed, 'study.generator.mantle-size') * .75 : 0,
    hood: sample(seed, 'study.generator.hood') > .72 ? 1 : 0,
    cape: sample(seed, 'study.generator.cape') > .42 ? .12 + sample(seed, 'study.generator.cape-size') * .65 : 0,
    sleeves: .38 + sample(seed, 'study.generator.sleeves') * .62,
    tunic: .43 + sample(seed, 'study.generator.tunic') * .25,
    equipment: ['axe', 'sword', 'staff'][Math.floor(sample(seed, 'study.generator.equipment') * 3)],
  });
  // A clean-shaven option is a named styling decision. The beard control remains
  // available for every generated person and is not constrained by DNA sex.
  if (sample(seed, 'study.generator.clean-shaven') < .28) genome.beardLength = 0;
  const result = profileFromGenome(base, genome, { seed });
  return recordGenerator(result, { origin: 'seed', template: 'shared-neutral-v1', sampledGenes: { ...genome },
    categoricalChoices: { equipment: result.style.equipment, braid: result.style.braid, beardRing: result.style.beardRing, hood: result.style.hood } });
}

/**
 * Morph shape inputs, not finished mesh instances. Every numeric anatomy field
 * follows a continuous lerp; both endpoints then use the same body/clothes
 * emitter. Identity is never numerically blended. Optional discrete style
 * choices switch at halfway and are recorded explicitly.
 */
export function blendProfiles(start, end, amount) {
  requireProfile(start);
  requireProfile(end);
  if (!Number.isFinite(amount)) throw new Error('Blend amount must be finite.');
  const t = clamp(amount);
  const profile = structuredClone(t === 1 ? end : start);
  const mixRecord = (first, last, categorical = new Set()) => Object.fromEntries([...new Set([...Object.keys(first), ...Object.keys(last)])].map(key => {
    const a = first[key], b = last[key];
    return [key, !categorical.has(key) && typeof a === 'number' && typeof b === 'number'
      ? t === 0 ? a : t === 1 ? b : lerp(a, b, t)
      : structuredClone(t < .5 ? a ?? b : b ?? a)];
  }));
  profile.anatomy = mixRecord(start.anatomy, end.anatomy);
  profile.style = mixRecord(start.style, end.style, CATEGORICAL_STYLE);
  profile.colors = Object.fromEntries(Object.keys(start.colors).map(key => [key, blendHex(start.colors[key], end.colors[key] ?? start.colors[key], t)]));
  ensureIdentity(profile, profile.seed ?? 1983);
  return recordGenerator(profile, { origin: 'continuous-profile-blend', blend: { amount: t, fromSeed: start.seed, toSeed: end.seed,
    categoricalSwitchAt: .5, categoricalStyleFields: [...CATEGORICAL_STYLE],
    styleNote: 'Accessory types switch at halfway; zero-length modules and sleeve thresholds can change garment topology.' } });
}
