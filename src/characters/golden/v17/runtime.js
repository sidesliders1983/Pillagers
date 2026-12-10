// Vendored from FjordSide Character Study, review/v17-handhelds, commit
// 3ce7172458b18bd76e3b2a6a274a0a6d783cd94e. The game passes measured body
// blends, its own seed, palette, grooming and orbital spacing. syncAttachments
// refreshes the same surfaces after an external joint pose. Unspecified inputs
// retain the authored study behavior. Three.js 0.187.0 is shared with the game.
export { createCharacter } from './characters.js';
export { bodyReference } from './bodyFitDesign.js';
export { profileForStudyHead } from './labHeadProfiles.js';
export { resolveHeadStudyParameters } from './headStudyVariants.js';
export { DEFAULT_MESHY_IDLE, MESHY_CLIPS } from './meshyMotion.js';
