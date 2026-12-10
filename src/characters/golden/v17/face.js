import { sample } from './identity.js';

const clamp = (value, min = 0, max = 1) => Math.max(min, Math.min(max, value));
const unit = (value, min, max) => clamp((value - min) / (max - min));
const lerp = (a, b, t) => a + (b - a) * t;
export const FACE_AXIS_IDS = Object.freeze(['faceWidth', 'faceLength', 'jawWidth', 'chinProjection', 'noseWidth', 'noseProjection', 'eyeSpacing']);

export function resolveFaceAxes(anatomy) {
  return Object.fromEntries(FACE_AXIS_IDS.map(key =>
    [key, Number.isFinite(anatomy.face?.axes?.[key]) ? clamp(anatomy.face.axes[key], -1, 1) : 0]));
}

/** Shared by the face, ears, hair, beard and hood so inherited axes stay fitted. */
export function faceEnvelope(anatomy) {
  const axes = resolveFaceAxes(anatomy);
  const middle = (anatomy.headTop + anatomy.headBottom) * .5;
  const halfHeight = (anatomy.headTop - anatomy.headBottom) * .5 * (1 + axes.faceLength * .12);
  return {
    headHalf: anatomy.headHalf * (1 + axes.faceWidth * .15),
    headDepth: anatomy.headDepth,
    headBottom: middle - halfHeight,
    headTop: middle + halfHeight,
  };
}

/**
 * Art-space facial controls, all 0..1. These describe geometry, not personality.
 * Production traits may be translated into them by an explicit adapter; the
 * renderer itself never infers intelligence, temperament or ancestry from a face.
 */
export function resolveFaceParameters(anatomy, profile = {}) {
  const seed = profile.seed ?? 0;
  const defaults = {
    brow: clamp(unit(anatomy.brow ?? 1, .65, 1.4) + (sample(seed, 'study.face.brow') - .5) * .18),
    cheek: .24 + sample(seed, 'study.face.cheek') * .60,
    jaw: unit(anatomy.jaw ?? .81, .58, 1.2),
    nose: unit(anatomy.nose ?? 1, .65, 1.5),
    mouth: .20 + sample(seed, 'study.face.mouth') * .66,
    age: unit(profile.age ?? 32, 18, 82),
  };
  return Object.fromEntries(Object.entries(defaults).map(([key, fallback]) =>
    [key, Number.isFinite(anatomy.face?.[key]) ? clamp(anatomy.face[key]) : fallback]));
}

/**
 * One continuous facial surface. The brow has an actual overhang and the broad
 * orbital plane sits behind it; there are no separate eye objects or eye decals.
 * Deliberately unequal facets define a brow, cheek, nose, lips and broad chin.
 */
export function sculptFace(anatomy, profile = {}) {
  const f = resolveFaceParameters(anatomy, profile);
  const axes = resolveFaceAxes(anatomy), envelope = faceEnvelope(anatomy);
  const w = envelope.headHalf, d = envelope.headDepth;
  const h = envelope.headTop - envelope.headBottom, y = envelope.headBottom;
  const point = (x, fy, z) => [x * w, y + fy * h, z * d];
  const browZ = lerp(.98, 1.17, f.brow), browY = lerp(.635, .675, f.brow);
  const socketZ = lerp(.68, .51, f.brow) - f.age * .035;
  const cheekX = lerp(.82, .96, f.cheek), cheekZ = lerp(.97, 1.14, f.cheek);
  const jawX = lerp(.57, .88, f.jaw) * (1 + axes.jawWidth * .23), chinX = lerp(.24, .45, f.jaw) * (1 + axes.jawWidth * .19);
  const noseZ = lerp(1.38, 1.76, f.nose) + axes.noseProjection * .25, noseY = lerp(.42, .355, f.nose);
  const noseWidth = lerp(.115, .205, f.nose) * (1 + axes.noseWidth * .32);
  const orbitalX = .46 * (1 + axes.eyeSpacing * .20), bridgeX = .18 * (1 + axes.eyeSpacing * .18);
  const chinZ = .87 + axes.chinProjection * .23;
  const mouthWidth = lerp(.29, .41, f.mouth), lipDepth = lerp(1.065, 1.15, f.mouth);
  const cheekHollow = lerp(.87, .70, f.age);
  const vertices = [
    point(0, .98, .36),                                  // 0 upper forehead
    point(-.70, .91, .40), point(.70, .91, .40),         // 1,2 forehead sides
    point(0, .665, 1.07),                              // 3 bridge root
    point(-.79, browY, browZ), point(.79, browY, browZ), // 4,5 brow outer
    point(-orbitalX, .535, socketZ), point(orbitalX, .535, socketZ), // 6,7 orbital plane
    point(-cheekX, .43, .73), point(cheekX, .43, .73),   // 8,9 lateral cheek
    point(-.51, .405, cheekZ), point(.51, .405, cheekZ), // 10,11 cheek apex
    point(0, noseY, noseZ),                            // 12 nose tip
    point(-noseWidth, noseY - .045, 1.055),
    point(noseWidth, noseY - .045, 1.055),              // 13,14 nose wings
    point(0, .275, lipDepth),                          // 15 upper lip bow
    point(-mouthWidth, .245, .965), point(mouthWidth, .245, .965), // 16,17 corners
    point(0, .035, chinZ),                             // 18 chin base
    point(-jawX, .16, .56), point(jawX, .16, .56),      // 19,20 jaw angle
    point(0, .228, .985),                              // 21 recessed mouth crease
    point(-.96, .72, .35), point(.96, .72, .35),        // 22,23 temple
    point(0, 1.03, -.20),                              // 24 crown
    point(0, .84, .83),                                // 25 broad frontal plane
    point(-bridgeX, .66, browZ + .035), point(bridgeX, .66, browZ + .035), // 26,27 inner brow
    point(0, .97, -.60), point(-.80, .72, -.70), point(.80, .72, -.70), // 28–30 skull
    point(-.62, .25, -.60), point(.62, .25, -.60), point(0, .52, -1),
    point(0, .02, -.28),                               // 34 skull underside
    point(0, .19, lipDepth + .045),                     // 35 lower lip
    point(-chinX, .075, chinZ), point(chinX, .075, chinZ), // 36,37 broad chin corners
    point(-.65, .285, cheekHollow), point(.65, .285, cheekHollow), // 38,39 cheek hollow
  ];
  const patches = [
    { region: 'skin', faces: [[0,1,25],[0,25,2],[1,22,4],[1,4,25],[2,25,5],[2,5,23],
      [25,4,26],[25,26,3],[25,3,27],[25,27,5]] },
    { region: 'orbital', faces: [[4,6,26],[5,27,7],[6,10,26],[7,27,11]] },
    { region: 'skin', faces: [[22,8,4],[4,8,6],[23,5,9],[5,7,9],[8,10,6],[9,7,11]] },
    { region: 'noseSide', faces: [[26,10,13],[27,14,11],[26,13,12],[27,12,14]] },
    { region: 'skin', faces: [[3,26,12],[3,12,27]] },
    { region: 'underNose', faces: [[12,13,14],[13,15,14]] },
    { region: 'cheek', faces: [[10,13,15],[11,15,14],[10,15,16],[11,17,15]] },
    { region: 'skin', faces: [[8,19,38],[8,38,10],[9,11,39],[9,39,20],
      [10,38,16],[11,17,39],[38,19,16],[39,17,20],
      [16,19,36],[17,37,20],[16,36,35],[17,35,37],[35,36,18],[35,18,37]] },
    { region: 'lowerLip', faces: [[16,35,21],[17,21,35]] },
    { region: 'upperLip', faces: [[16,21,15],[15,21,17]] },
    { region: 'skin', faces: [[0,24,1],[0,2,24],[1,24,28,29,22],[2,23,30,28,24],
      [22,29,31,8],[23,9,32,30],[8,31,19],[9,20,32],[19,31,34,36],[36,34,18],
      [20,37,34,32],[37,18,34],[29,28,33,31],[28,30,32,33],[31,33,32,34]] },
  ];
  return { parameters: f, axes, envelope, vertices, patches };
}
