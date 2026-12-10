import { generateFromSeed, profileFromGenome } from './generator.js';
import { HEAD_STUDY_VARIANTS, resolveHeadStudyParameters } from './headStudyVariants.js';

const clamp = n => Math.max(0, Math.min(1, n));
const studyGrowth = (ageYears = 18) => clamp((ageYears - 3) / 15);

// FjordSide figure proportions in an upright pose. The distance from the
// crown to the neckline occupies 26% of stature at three and 20.85% at maturity.
// The same growth fraction also sets the shoulder, torso and leg proportions.
export function crownToCollarShare(ageYears) {
  return .26 + (.2085 - .26) * studyGrowth(ageYears);
}

/** Dress the head study on the lab's existing procedural body and 18-bone rig. */
export function profileForStudyHead(options = {}) {
  const head = resolveHeadStudyParameters(options);
  const preset = HEAD_STUDY_VARIANTS.find(v => v.id === head.id);
  const form = preset.parameters;
  const compact = clamp(.58 + .48 * form.faceWidth - .40 * form.faceLength + .20 * form.jawWidth);
  const child = head.ageYears !== undefined;
  const growth = studyGrowth(head.ageYears);
  const youth = 1 - growth;
  // Changing a face seed or a facial axis keeps its body as a comparison anchor.
  const bodySeed=options.bodySeed??preset.seed;
  const body = profileFromGenome(generateFromSeed(bodySeed), {
    stature: child ? .48 : .76 - .40 * compact,
    shoulders: child ? .26 + .18 * growth : .27 + .65 * compact,
    bulk: child ? .29 + .06 * youth : .20 + .56 * compact,
    belly: child ? .27 + .13 * youth : .18 + .44 * compact,
    legRatio: child ? .25 + .40 * growth : .68 - .36 * compact,
    stoop: child ? .12 : .12 + .45 * form.age,
    beardLength: 0,
  }, { seed: bodySeed });
  const a = body.anatomy;
  if (child) {
    // The youngest has a longer skull relative to its trunk and shorter legs.
    // Keep sewing and foot dimensions in rig units. Scale the assembled rig once.
    const extra = a.height * .052 * youth;
    a.neck -= extra; a.headBottom -= extra; a.shoulder -= extra * .84;
    a.chest -= extra * .68; a.elbowY -= extra * .55; a.wristY -= extra * .32;
    body.style.sleeves = .62; body.style.tunic = .43; body.style.equipment = 'none';
    body.style.cape = body.style.mantle = 0;
  }
  body.style.hood = 0;
  body.style.beard = 0; body.style.braid = false;
  body.rigScale = child ? .55 + .45 * growth : 1;
  body.studyHead = head;
  body.id = head.id;
  body.identity = { name: head.title };
  body.name = head.title;
  body.epithet = child ? `${head.ageYears} years · V9` : (head.presentation === 'Vrouw' ? 'Woman · V9' : 'Man · V9');
  body.description = head.description;
  body.age = child ? head.ageYears : Math.round(25 + 58 * form.age);
  if (!child) body.sex = head.presentation === 'Vrouw' ? 'female' : 'male';
  else delete body.sex;
  delete body.dna;
  return body;
}
