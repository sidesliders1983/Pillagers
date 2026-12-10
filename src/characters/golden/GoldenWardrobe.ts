import type { CharacterPresentation } from '../CharacterPresentation';
import type { GoldenArmor, GoldenFigure, GoldenHandheld, GoldenHat, GoldenOutfit, GoldenSide } from './GoldenFigure';

// IDs on the left are saved inventory / presentation IDs. The values select
// the same lightweight patterns and measured grips as Character Lab v17.
const workItems = ['farmer','fisher','hunter','smith'] as const;
const personalItems = ['wooden-spear','iron-spear','wooden-shield','leather-shield','iron-shield'] as const;
const hats = ['leather-helmet','iron-helmet'] as const;
export type GoldenLoadout = { outfit: GoldenOutfit; hat: GoldenHat; armor: GoldenArmor; R: GoldenHandheld; L: GoldenHandheld };
export function goldenLoadout(age: number, sex: string, p: CharacterPresentation): GoldenLoadout {
    const work = workItems.find(id => p.equipment === 'equipment/occupation-'+id);
    const workHat = workItems.find(id => p.headwear === 'headwear/occupation-'+id);
    const armor = (['leather','iron'] as const).find(id => p.bodyArmor === 'garment/native-'+id+'-body-armor');
    const helmet = hats.find(id => p.headwear === 'headwear/native-'+id);
    let outfit: GoldenOutfit = 'field';
    if (age < 16 || (age < 18 && (p.outfit === 'none' || p.outfit === 'auto'))) outfit = 'child';
    else if (work === 'farmer' || p.trousers === 'garment/meshy-long-skirt-005' || p.trousers === 'garment/meshy-short-trousers-006') outfit = sex === 'female' ? 'farm-skirt' : 'farm-breeches';
    else if (work) outfit = work;
    else if (p.top === 'garment/meshy-fisherman-tunic-009') outfit = 'fisher';
    const result: GoldenLoadout = {outfit, hat: workHat ?? helmet ?? 'none', armor: armor ?? 'none', R:'none', L:'none'};
    for (const id of [p.equipment, ...(p.equipmentItems ?? [])]) {
        const item = personalItems.find(value => id === 'equipment/native-'+value);
        if (item) result[item.endsWith('shield')?'L':'R'] = item;
    }
    if (work) result[work === 'hunter'?'L':'R'] = work;
    return result;
}

export function dressGoldenFigure(figure: GoldenFigure, next: GoldenLoadout, previous?: GoldenLoadout) {
    if (previous?.outfit !== next.outfit) figure.setFitLayers({clothes:true,wardrobe:next.outfit});
    if (previous?.hat !== next.hat) figure.setHeadwear(next.hat);
    if (previous?.armor !== next.armor) figure.setArmor(next.armor);
    for (const side of ['R','L'] as GoldenSide[]) if (previous?.[side] !== next[side]) figure.setHandheld(next[side],side);
}
