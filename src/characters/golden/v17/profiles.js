import { makeStudyIdentity, sample } from './identity.js';

export const CHARACTER_PRESETS = [
  {
    id: 'bjorn', name: 'Bjørn', epithet: 'The Hearthkeeper', description: 'Broad shoulders. A short stride. An unmistakable red beard.',
    seed: 1983, sex: 'male', age: 39,
    colors: { skin: '#bd7f5d', skinLight: '#d89d77', hair: '#a53e30', hairLight: '#cc6540', cloth: '#7e4945', clothDark: '#533b42', trouser: '#4b4142', leather: '#493b37', trim: '#c49a5e', fur: '#ded0b3', metal: '#a6a19a', accent: '#a54338' },
    anatomy: { height: 2.16, hip: .83, waist: 1.10, chest: 1.40, shoulder: 1.48, neck: 1.65, headBottom: 1.65, headTop: 2.14,
      shoulderHalf: .54, chestHalf: .44, waistHalf: .38, hipHalf: .36, bellyHalf: .455, bellyDepth: .335, chestDepth: .26, waistDepth: .29, hipDepth: .24,
      headHalf: .225, headDepth: .205, jaw: .87, nose: 1.18, brow: 1.13,
      thigh: .18, calf: .13, ankle: .105, arm: .165, forearm: .126, wrist: .084, hand: .117,
      legSpread: .245, knee: .44, bootTop: .28, footWidth: .17, footLength: .32,
      elbowOut: .13, wristOut: .13, elbowY: 1.13, wristY: .84,
      stoop: .025, forwardLean: 0, headTilt: -.025, stance: .025, gait: .86 },
    style: { beard: .58, beardWidth: 1.50, beardSplit: .27, beardRing: true, braid: false, hairLength: .12, hairVolume: 1.1, mantle: 1, hood: 0, sleeves: .65, tunic: .48, equipment: 'axe', cape: .30 }
  },
  {
    id: 'astrid', name: 'Astrid', epithet: 'The Wayfinder', description: 'A tall, narrow frame. An easy stance. One long dark braid.',
    seed: 4807, sex: 'female', age: 28,
    colors: { skin: '#dca38b', skinLight: '#ebbaa0', hair: '#503442', hairLight: '#765060', cloth: '#9b4e54', clothDark: '#633c48', trouser: '#6f414e', leather: '#503940', trim: '#d6a86e', fur: '#cbbb9d', metal: '#a9aaa4', accent: '#b55c50' },
    anatomy: { height: 2.38, hip: 1.07, waist: 1.40, chest: 1.68, shoulder: 1.76, neck: 1.91, headBottom: 1.91, headTop: 2.36,
      shoulderHalf: .30, chestHalf: .255, waistHalf: .175, hipHalf: .285, bellyHalf: .185, bellyDepth: .123, chestDepth: .17, waistDepth: .115, hipDepth: .195,
      headHalf: .177, headDepth: .165, jaw: .71, nose: .83, brow: .74,
      thigh: .135, calf: .092, ankle: .068, arm: .087, forearm: .071, wrist: .051, hand: .077,
      legSpread: .175, knee: .60, bootTop: .24, footWidth: .105, footLength: .265,
      elbowOut: .075, wristOut: .075, elbowY: 1.38, wristY: 1.02,
      stoop: -.035, forwardLean: -.012, headTilt: .015, stance: .075, gait: 1.04 },
    style: { beard: 0, beardWidth: 0, beardSplit: 0, beardRing: false, braid: true, hairLength: .61, hairVolume: .85, mantle: 0, hood: 0, sleeves: .40, tunic: .60, equipment: 'sword', cape: 0 }
  },
  {
    id: 'einar', name: 'Einar', epithet: 'The Storykeeper', description: 'A lean, weathered face. A stooped back. A long ivory beard.',
    seed: 7109, sex: 'male', age: 74,
    colors: { skin: '#b68d77', skinLight: '#d3ac91', hair: '#d9cdb0', hairLight: '#f0dfb8', cloth: '#737863', clothDark: '#414c49', trouser: '#4a4941', leather: '#4b4239', trim: '#b38b58', fur: '#d0c3a9', metal: '#9c9b8d', accent: '#955947' },
    anatomy: { height: 2.30, hip: 1.02, waist: 1.25, chest: 1.58, shoulder: 1.65, neck: 1.80, headBottom: 1.80, headTop: 2.28,
      shoulderHalf: .335, chestHalf: .265, waistHalf: .205, hipHalf: .235, bellyHalf: .213, bellyDepth: .15, chestDepth: .155, waistDepth: .15, hipDepth: .16,
      headHalf: .182, headDepth: .175, jaw: .70, nose: 1.35, brow: 1.0,
      thigh: .114, calf: .084, ankle: .067, arm: .09, forearm: .073, wrist: .053, hand: .083,
      legSpread: .17, knee: .55, bootTop: .29, footWidth: .105, footLength: .29,
      elbowOut: .04, wristOut: .08, elbowY: 1.28, wristY: .95,
      stoop: .40, forwardLean: .15, headTilt: -.23, stance: -.015, gait: .72 },
    style: { beard: 1.18, beardWidth: .85, beardSplit: 0, beardRing: false, braid: false, hairLength: .23, hairVolume: .95, mantle: .30, hood: 1, sleeves: 1, tunic: .71, equipment: 'staff', cape: .75 }
  }
];

export function varyProfile(input, seed = input.seed) {
  const preset = typeof input === 'string' ? CHARACTER_PRESETS.find(p => p.id === input) : input;
  if (!preset) throw new Error('Unknown character profile.');
  const profile = structuredClone(preset);
  profile.seed = seed >>> 0;
  const identity = makeStudyIdentity(profile.seed, preset.sex, preset.age);
  profile.dna = identity.dna;
  profile.identity = identity;
  profile.rigSignature = 'fjordside-character-study-v1';
  profile.isStudyProfile = true;
  const delta = field => sample(profile.seed, `study.${field}`) - sample(preset.seed, `study.${field}`);
  const a = profile.anatomy;
  const height = 1 + delta('height') * .13;
  for (const key of ['height', 'hip', 'waist', 'chest', 'shoulder', 'neck', 'headBottom', 'headTop', 'knee', 'bootTop', 'elbowY', 'wristY']) a[key] *= height;
  for (const key of ['shoulderHalf', 'chestHalf', 'waistHalf', 'hipHalf', 'bellyHalf', 'bellyDepth', 'thigh', 'arm', 'forearm']) a[key] *= 1 + delta('build') * .18;
  a.headHalf *= 1 + delta('face-width') * .20;
  a.jaw *= 1 + delta('jaw') * .23;
  a.nose *= 1 + delta('nose') * .25;
  a.brow *= 1 + delta('brow') * .16;
  profile.style.hairVolume *= 1 + delta('hair') * .22;
  profile.style.beard *= 1 + delta('beard') * .16;
  a.stoop += delta('posture') * .04;
  profile.variation = { face: sample(profile.seed, 'study.face-mark'), hair: sample(profile.seed, 'study.hair-shape') };
  if (profile.seed !== preset.seed) profile.name = identity.name;
  return profile;
}
