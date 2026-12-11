import { characterSync, type CharacterPreparationObserver } from '../CharacterPreparation';
import type { CharacterDNA } from '../CharacterDNA';
import type { CharacterPresentation } from '../CharacterPresentation';
import type { FacialShapeV1 } from '../FacialIdentity';
import type { HumanProfile } from '../UniversalHumanProfile';
import type { GoldenHuman } from './GoldenHuman';

/** Leave the model and motion bank out of the landing menu. The browser shares
 * the imported asset catalogue while every resident owns its own rig. */
export class GoldenHumanFactory {
    async create(dna:CharacterDNA, profile?:HumanProfile, presentation?:Partial<CharacterPresentation>, face?:FacialShapeV1,
        observe?:CharacterPreparationObserver, view: 'studio' | 'world' = 'studio') {
        const { GoldenHuman } = await import('./GoldenHuman');
        return characterSync(observe,'body-face-construction',()=>new GoldenHuman(dna,profile,face,presentation,view));
    }
    createWorld(dna:CharacterDNA, profile?:HumanProfile, face?:FacialShapeV1, observe?:CharacterPreparationObserver, presentation?:CharacterPresentation) {
        return this.create(dna,profile,presentation,face,observe,'world');
    }
    async equip(actor:GoldenHuman, presentation:CharacterPresentation, observe?:CharacterPreparationObserver) {
        characterSync(observe,'clothing-hair-beard-fitting',()=>actor.applyPresentation(presentation));
    }
}
