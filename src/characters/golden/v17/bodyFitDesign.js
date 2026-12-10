import references from './bodyFitReferences.json' with { type: 'json' };

export const BODY_FIT_VERSION = 'fjordside-bodyfit-v1';
export const bodyReference = id => references[id];

// Each measurement is a fraction of the sole-to-neckline distance, taken
// from the front and profile sheets. The portrait keeps its v11 mounting.
function measuredFit(head) {
  if (head.ageYears === undefined) return references[head.id].fit;
  const first = head.ageYears <= 8;
  const from = references[first ? 'child-young' : 'child-middle'].fit;
  const to = references[first ? 'child-middle' : 'child-older'].fit;
  const t = (head.ageYears - (first ? 4 : 8)) / 4;
  return Object.fromEntries(Object.keys(from).map(key => [key, from[key] + (to[key] - from[key]) * t]));
}

export function fitBodyDimensions(a, head) {
  const f = a.bodyFitMeasurements ?? measuredFit(head), unit = a.neck - .035;
  const measured = key => f[key] * unit;
  const offset = measured('wristX') - measured('shoulderHalf');
  Object.assign(a, {
    collarHalf:measured('collarHalf'), collarDepth:measured('collarDepth'),
    fitUnit:unit, shortsBreak:f.shortsBreak, shoulder:measured('shoulder'), chest:measured('rib'), waist:measured('waist'),
    hip:measured('hip'), knee:measured('knee'), elbowY:measured('elbow'), wristY:measured('wrist'),
    shoulderHalf:measured('shoulderHalf'), chestHalf:measured('ribHalf'), waistHalf:measured('waistHalf'),
    hipHalf:measured('hipHalf'), chestDepth:measured('ribDepth'), waistDepth:measured('waistDepth'),
    hipDepth:measured('hipDepth'), bellyHalf:measured('waistHalf') * 1.025, bellyDepth:measured('waistDepth'),
    arm:measured('arm'), forearm:measured('forearm'), wrist:measured('wristRadius'),
    elbowOut:offset * .53, wristOut:offset, thigh:measured('thigh'), calf:measured('calf'), ankle:measured('ankle'),
    handLength:measured('hand'), hand:measured('hand') * .35, legSpread:measured('legSpread'),
    footWidth:measured('footHalf'), footLength:measured('footLength'), bootTop:measured('knee') * .6,
  });
  a.bellyForward = unit * (.004 + .014 * Math.max(0, (f.waistDepth / f.ribDepth - .84) / .3));
}

export function bodyFitImage(id,view) {
  const {group,slot}=references[id];
  const key=view?group+'-'+slot+'-'+view:group;
  return '/body-fit/'+key+'.webp';
}
