/**
 * Authored recipes for one adult and childhood head construction. Presentation is a label, not
 * a geometry branch: every appearance axis can be edited on every recipe.
 * This study is deterministic, but is deliberately not a game-DNA adapter yet.
 */
export const HEAD_STUDY_DEFAULT_ID = 'woman-broad';
export const HEAD_STUDY_GENERATOR_VERSION = 'fjordside-head-family-v1';

const axis = (key, label) => Object.freeze({ key, label, min: -1, max: 1, step: .01 });
export const HEAD_SHAPE_CONTROLS = Object.freeze([
  axis('faceWidth', 'Gezichtsbreedte'),
  axis('faceLength', 'Gezichtslengte'),
  axis('jawWidth', 'Kaakbreedte'),
  axis('chinProjection', 'Kin naar voren'),
  axis('noseWidth', 'Neusbreedte'),
  axis('noseProjection', 'Neus naar voren'),
  axis('cheekFullness', 'Volheid van de wangen'),
  axis('mouthWidth', 'Mondbreedte'),
  axis('lipFullness', 'Lipvolume'),
  axis('browWeight', 'Wenkbrauwmassa'),
  Object.freeze({ key: 'age', label: 'Leeftijdsvorm', min: 0, max: 1, step: .01 }),
  Object.freeze({ key: 'hairVolume', label: 'Haarvolume', min: .75, max: 1.35, step: .01 }),
]);

const neutral = Object.freeze({
  faceWidth: 0, faceLength: 0, jawWidth: 0, chinProjection: 0,
  noseWidth: 0, noseProjection: 0, cheekFullness: 0, mouthWidth: 0,
  lipFullness: 0, browWeight: 0, age: 0, hairVolume: 1,
});

function descriptor(data) {
  return Object.freeze({
    ...data,
    parameters: Object.freeze({ ...neutral, ...data.parameters }),
    palette: Object.freeze(data.palette),
  });
}

export const HEAD_STUDY_VARIANTS = Object.freeze([
  descriptor({
    id: 'woman-broad', title: 'Breed & compact', presentation: 'Vrouw',
    description: 'De oorspronkelijke vormstudie: volle wangen, een brede kaak en een korte, stompe neus.',
    seed: 20481, parameters: {},
    palette: { skin: '#eba36f', hair: '#b65329', brow: '#a74c27' },
    hairStyle: 'side-braid', beardStyle: 'none',
  }),
  descriptor({
    id: 'woman-long', title: 'Lang & slank', presentation: 'Vrouw',
    description: 'Een langer gezicht, smallere kaak, langere neus en duidelijke, volle lippen.',
    seed: 30482,
    parameters: {
      faceWidth: -.68, faceLength: .68, jawWidth: -.50, chinProjection: .13,
      noseWidth: -.30, noseProjection: .48, cheekFullness: -.30,
      mouthWidth: -.12, lipFullness: .22, browWeight: -.25, age: .12, hairVolume: 1.04,
    },
    palette: { skin: '#d99c78', hair: '#533a35', brow: '#49312f' },
    hairStyle: 'low-bun', beardStyle: 'none',
  }),
  descriptor({
    id: 'woman-older', title: 'Ouder & markant', presentation: 'Vrouw',
    description: 'Minder volle wangen, heldere kaakvlakken en een sterkere neus- en kinlijn.',
    seed: 40583,
    parameters: {
      faceWidth: -.08, faceLength: .24, jawWidth: .16, chinProjection: .25,
      noseWidth: .08, noseProjection: .36, cheekFullness: -.45,
      mouthWidth: -.10, lipFullness: -.30, browWeight: .10, age: .78, hairVolume: .94,
    },
    palette: { skin: '#c6916e', hair: '#c5c0ae', brow: '#8a8072' },
    hairStyle: 'gathered', beardStyle: 'none',
  }),
  descriptor({
    id: 'man-broad', title: 'Breed & krachtig', presentation: 'Man',
    description: 'Een brede schedel en kaak, zware wenkbrauwen en een uitgesproken, stompe neus.',
    seed: 51684,
    parameters: {
      faceWidth: .55, faceLength: -.16, jawWidth: .72, chinProjection: .48,
      noseWidth: .44, noseProjection: .34, cheekFullness: .16,
      mouthWidth: .22, lipFullness: -.18, browWeight: .62, age: .28, hairVolume: .94,
    },
    palette: { skin: '#d69a70', hair: '#7c422b', brow: '#683720' },
    hairStyle: 'short-sweep', beardStyle: 'short',
  }),
  descriptor({
    id: 'man-angular', title: 'Smal & hoekig', presentation: 'Man',
    description: 'Een lang, smal gezicht met hoge wangvlakken, een smallere neus en een duidelijke kin.',
    seed: 62785,
    parameters: {
      faceWidth: -.54, faceLength: .56, jawWidth: -.31, chinProjection: .45,
      noseWidth: -.34, noseProjection: .64, cheekFullness: -.58,
      mouthWidth: -.14, lipFullness: -.28, browWeight: .28, age: .18, hairVolume: 1.02,
    },
    palette: { skin: '#bd8866', hair: '#3e3332', brow: '#352b2b' },
    hairStyle: 'tied-back', beardStyle: 'goatee',
  }),
  descriptor({
    id: 'man-older', title: 'Ouder & doorleefd', presentation: 'Man',
    description: 'Een langer ondergezicht, terugliggende wangen en een sterke neus- en kinlijn.',
    seed: 73886,
    parameters: {
      faceWidth: .08, faceLength: .52, jawWidth: .30, chinProjection: .50,
      noseWidth: .14, noseProjection: .61, cheekFullness: -.56,
      mouthWidth: .12, lipFullness: -.30, browWeight: .56, age: .86, hairVolume: .92,
    },
    palette: { skin: '#c39475', hair: '#c6bfad', brow: '#898070' },
    hairStyle: 'receding', beardStyle: 'full',
  }),
  descriptor({
    id:'child-young', title:'Ronde wangen', presentation:'Kind', ageYears:4,
    description:'Een hoog, rond voorhoofd, korte wangen en een kleine wipneus onder een losse koperkleurige lok.',
    seed:84987, parameters:{faceWidth:.20,faceLength:-.12,jawWidth:-.09,chinProjection:.02,
      noseWidth:-.17,noseProjection:-.12,cheekFullness:.64,mouthWidth:-.23,lipFullness:.06,
      browWeight:-.46,age:0,hairVolume:.90},
    palette:{skin:'#edaa79',hair:'#b66838',brow:'#9f613d'},hairStyle:'tousled-crop',beardStyle:'none',
  }),
  descriptor({
    id:'child-middle', title:'Zachte kaaklijn', presentation:'Kind', ageYears:8,
    description:'Volle wangen, een open voorhoofd en een kleine kastanjebruine knot in de nek.',
    seed:95188, parameters:{faceWidth:.02,faceLength:.04,jawWidth:-.18,chinProjection:.09,
      noseWidth:-.18,noseProjection:.02,cheekFullness:.34,mouthWidth:-.13,lipFullness:.08,
      browWeight:-.32,age:0,hairVolume:.90},
    palette:{skin:'#e3a276',hair:'#8e4a2d',brow:'#794427'},hairStyle:'low-bun',beardStyle:'none',
  }),
  descriptor({
    id:'child-older', title:'Fijne trekken', presentation:'Kind', ageYears:12,
    description:'Een langer middengezicht met een slanke neusbrug, een kleine kin en donker opzij gekamd haar.',
    seed:106289, parameters:{faceWidth:-.25,faceLength:.22,jawWidth:-.27,chinProjection:.18,
      noseWidth:-.22,noseProjection:.20,cheekFullness:.06,mouthWidth:-.04,lipFullness:.02,
      browWeight:-.16,age:0,hairVolume:.94},
    palette:{skin:'#df9d72',hair:'#613b2b',brow:'#643b2a'},hairStyle:'side-part',beardStyle:'none',
  }),
]);

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

/** A named, deterministic sample; adding another control cannot shuffle others. */
function sample(seed, name) {
  let hash = (seed ^ 2166136261) >>> 0;
  for (let i = 0; i < name.length; i++) hash = Math.imul(hash ^ name.charCodeAt(i), 16777619) >>> 0;
  hash ^= hash >>> 16;
  hash = Math.imul(hash, 0x7feb352d);
  hash ^= hash >>> 15;
  hash = Math.imul(hash, 0x846ca68b);
  return ((hash ^ (hash >>> 16)) >>> 0) / 4294967296;
}

export function resolveHeadStudyParameters(options = {}) {
  const geometryVersion = options.geometryVersion ?? 'v9';
  if (!['v7','v8','v9'].includes(geometryVersion)) throw new RangeError(`Unknown head geometry version: ${geometryVersion}`);
  const requestedId = options.variantId ?? options.id ?? HEAD_STUDY_DEFAULT_ID;
  const preset = HEAD_STUDY_VARIANTS.find(candidate => candidate.id === requestedId);
  if (!preset) throw new RangeError(`Unknown head-study variant: ${requestedId}`);
  const ageYears=options.ageYears??preset.ageYears;
  if (ageYears!==undefined) {
    if (geometryVersion!=='v9') throw new RangeError('Childhood growth is available from geometry v9.');
    if (!Number.isInteger(ageYears) || ageYears<3 || ageYears>17) throw new RangeError('Age must be a whole number from 3 to 17.');
  }
  const seedInput = options.seed ?? preset.seed;
  const requestedSeed = typeof seedInput === 'string' && /^\d+$/.test(seedInput.trim())
    ? Number(seedInput.trim()) : seedInput;
  if (!Number.isSafeInteger(requestedSeed) || requestedSeed < 0 || requestedSeed > 0xffffffff) {
    throw new RangeError('The head-study seed must be an integer from 0 to 4294967295.');
  }
  const seed = requestedSeed;
  const parameters = {};
  for (const control of HEAD_SHAPE_CONTROLS) {
    const key = control.key;
    const explicit = options.parameters?.[key];
    if (explicit !== undefined && !Number.isFinite(explicit)) {
      throw new TypeError(`The head-study parameter ${key} must be finite.`);
    }
    const amount = key === 'hairVolume' ? .12 : key === 'age' ? .10 : .30;
    // At a descriptor's own seed the delta is exactly zero: the accepted broad
    // woman is retained. A new seed changes the real shared control points.
    const delta = (sample(seed, key) - sample(preset.seed, key)) * amount;
    parameters[key] = clamp(explicit ?? preset.parameters[key] + delta, control.min, control.max);
  }
  // The world supplies its recorded appearance. Study recipes without one
  // retain the original approved descriptor, swatches and seeded controls.
  const resident=options.residentAppearance;
  if(options.parameters?.eyeSpacing!==undefined)parameters.eyeSpacing=clamp(options.parameters.eyeSpacing,-1,1);
  return {
    id: preset.id, title: preset.title, presentation: preset.presentation,
    ...(ageYears===undefined?{}:{ageYears}),
    description: preset.description, seed, parameters, palette: { ...(resident?.palette??preset.palette) },
    hairStyle: resident?.hairStyle??preset.hairStyle, beardStyle: resident?.beardStyle??preset.beardStyle,
    ...(resident?{residentAppearance:resident}:{}),
    generatorVersion: HEAD_STUDY_GENERATOR_VERSION, geometryVersion,
  };
}

/** One link can carry the actual edited head between the two studio routes. */
export function headReviewHref(path, recipe) {
  const base = resolveHeadStudyParameters({id:recipe.id, seed:recipe.seed});
  const q = new URLSearchParams({head:recipe.id, seed:String(recipe.seed)});
  if (recipe.ageYears!==undefined && recipe.ageYears!==base.ageYears) q.set('ageYears',recipe.ageYears);
  for (const {key} of HEAD_SHAPE_CONTROLS) {
    if (recipe.parameters[key]!==base.parameters[key]) q.set(key,recipe.parameters[key]);
  }
  return path+'?'+q;
}

export function headReviewFromSearch(search) {
  const q=new URLSearchParams(search);
  const preset=HEAD_STUDY_VARIANTS.find(v=>v.id===q.get('head'));
  if (!preset) return null;
  const seed=q.get('seed');
  const years=Number(q.get('ageYears'));
  const parameters={};
  for (const {key} of HEAD_SHAPE_CONTROLS) {
    const raw=q.get(key);
    if (raw?.trim() && Number.isFinite(Number(raw))) parameters[key]=Number(raw);
  }
  return resolveHeadStudyParameters({id:preset.id, parameters,
    seed: /^\d{1,10}$/.test(seed??'') && Number(seed)<=0xffffffff ? Number(seed) : preset.seed,
    ageYears:preset.ageYears!==undefined && Number.isInteger(years) && years>=3 && years<=17 ? years : preset.ageYears,
  });
}
