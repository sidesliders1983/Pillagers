import { discoveryAt, type DiscoveryView } from '../simulation/ClanDiscovery';
import { presentationProfiles } from '../config/PresentationQuality';
import { campaignIslandPlan } from '../fjord-play/CampaignIsland';
import { Box3, Camera, Group, InstancedMesh, Matrix4, Mesh, Vector3 } from 'three';
import type { DirectionalAtmosphere } from './DirectionalAtmosphere';
import { unifiedSunlight } from '../config/UnifiedSunlight';
import type { AssetManager } from '../core/AssetManager';
import type { WorldLighting } from '../core/WorldLighting';
import type { WorldBlueprint } from '../world-generation/WorldBlueprint';
import { parseWorld, serializeWorld } from '../world-generation/WorldSave';
import { World } from './World';
import { surfaceHeightAt } from './Terrain';
import { walkable, randomWalkablePosition, MovementTerrain } from '../systems/MovementSystem';
import { createBlueprintSurface, createBlueprintTerrainAsync, disposeBlueprintTerrain, updateBlueprintWear, updateBlueprintWearAsync } from './BlueprintTerrain';
import { loadWorldGroundMaterials } from './WorldGroundMaterials';
import { loadPineModels } from './PineModels';
import { createNatureFromPlan } from './KayKitNature';
import { createVillageNatureResolver } from './VillageNatureModels';
import { NatureWind } from './NatureWind';
import { FjordsideWater } from './FjordsideWater';
import { BoatFloat } from './BoatFloat';
import { placeSettlement } from './PlaceSettlement';
import { blueprintMovement } from './BlueprintMovement';
import { planCampaignDock, planWorldAttachments, planReferenceTent, attachmentClearance, initialTentFootprint, WorldAttachment } from './WorldAttachments';
import { hearth } from './SettlementLayout';
import { tentBuildingPlot, clearBuildingPlotNature, BuildingPlot } from './BuildingPlot';

export interface WorldSelection {
    atmosphere?: DirectionalAtmosphere;
    atmosphereWater?: boolean;
    nativeTerrainPlanes?: boolean;
    groundStyle?: 'iceland-v1';
    discovery?: DiscoveryView;
    preparation?: <T>(stage: string, operation: () => T | Promise<T>) => Promise<T>;
    /** Presentation-only initial wear, sampled once immediately before terrain construction. */
    initialGroundWeights?: () => readonly number[];
    mode: 'reference' | 'generated';
    settlement?: 'prototype' | 'canonical';
    blueprint?: WorldBlueprint;
    quality: 'standard' | 'low';
    anisotropy?: number;
    attachments?: WorldAttachment[];
    attachmentVersion?: 'authored-props-v1' | 'authored-props-v2' | 'authored-props-v3' | 'authored-props-v4';
}

/** Separate geography save: Simulation Core resources, expeditions and residents are untouched. */
export function parseFjordsideSave(text: string): WorldSelection {
    if (text.length > 8_000_000) throw new Error('World file exceeds the 8MB limit.');
    const saved = JSON.parse(text);
    // Existing Environment Lab blueprints remain importable without regeneration.
    if ('blueprint' in saved && !('mode' in saved)) {
        return { mode: 'generated',blueprint: parseWorld(text),quality: 'standard' };
    }
    if (saved.fjordsideVersion !== 1 || !['reference','generated'].includes(saved.mode) ||
        !['standard','low'].includes(saved.quality)) throw new Error('Invalid Fjordside world save.');
    const blueprint = saved.mode === 'generated' ?
        parseWorld(JSON.stringify({ schemaVersion: 1,blueprint: saved.blueprint })) : undefined;
    const version = saved.attachmentVersion;
    if (version !== undefined && !['authored-props-v1','authored-props-v2','authored-props-v3','authored-props-v4'].includes(version))
        throw new Error('Invalid production attachment version.');
    if (blueprint) {
        const expected = version === 'authored-props-v1' ? 20 : 21;
        if (!version || !Array.isArray(saved.attachments) || saved.attachments.length !== expected)
            throw new Error('Invalid production attachment save.');
    } else if (saved.attachments !== undefined) {
        const expected = version === 'authored-props-v1' ? 0 : 1;
        if (!version || !Array.isArray(saved.attachments) || saved.attachments.length !== expected)
            throw new Error('Invalid reference attachment save.');
    }
    return { mode: saved.mode,quality: saved.quality,blueprint,
        attachments: saved.attachments,attachmentVersion: version };
}

/** Production factory: consumes stored geography and never calls the generator. */
export async function createWorld(assets: AssetManager, selection: WorldSelection) {
    const prepare = selection.preparation ?? (async <T>(_stage: string, operation: () => T | Promise<T>) => operation());
    const island = selection.blueprint && campaignIslandPlan(selection.blueprint);
    const blueprint = selection.mode === 'generated' ?
        island ? selection.blueprint : parseWorld(serializeWorld(selection.blueprint!)) : undefined;
    if (selection.mode === 'generated' && !blueprint?.validation.accepted)
        throw new Error('Only a validated WorldBlueprint can be activated in Fjordside.');
    const attachmentVersion = selection.attachmentVersion === 'authored-props-v1' ?
        'authored-props-v1' : 'authored-props-v4';
    const canonical = selection.settlement === 'canonical';
    const includeTent = !canonical && attachmentVersion !== 'authored-props-v1';
    const root = new Group();
    const attachments: WorldAttachment[] = [];
    let tentPlot: (BuildingPlot & ReturnType<typeof clearBuildingPlotNature>) | null = null;
    const validateAttachments = (plans: readonly WorldAttachment[][]) => {
        if (!selection.attachments) return;
        const saved = JSON.stringify(selection.attachments);
        if (!plans.some(expected => JSON.stringify(expected) === saved))
            throw new Error('Saved production attachments no longer match the locked source contract.');
    };
    let classic: World | undefined;
    let grounds: Awaited<ReturnType<typeof loadWorldGroundMaterials>> | undefined;
    let pines: Awaited<ReturnType<typeof loadPineModels>> | undefined;
    let water: FjordsideWater | undefined;
    let wind: NatureWind | undefined;
    let nature: Group | undefined;
    let resolveNature: ReturnType<typeof createVillageNatureResolver> | undefined;
    let discovery = selection.discovery;
    const clearedPlots = new Map<string, BuildingPlot>();
    const knownPlan = () => blueprint!.placementPlan.filter(p =>
        !discovery || discoveryAt(discovery, p.x, p.z) !== 'unknown');
    let floatingBoat: BoatFloat | undefined;
    let terrain: Mesh | undefined;
    let movement: MovementTerrain;
    let motion = { water: true, wind: true };
    let quality = selection.quality;
    let waterTime = 0,windTime = 0;
    const dispose = () => {
        water?.dispose();
        wind?.dispose();
        if (!classic) root.traverse(node => { if (node instanceof InstancedMesh) node.dispose(); });
        if (blueprint && terrain) disposeBlueprintTerrain(terrain);
        grounds?.dispose();
        pines?.dispose();
        classic?.dispose();
        root.removeFromParent();
        root.clear();
    };
    try {
        if (blueprint) {
            await prepare('nature-assets-fetch-decode', () => assets.loadNature());
            try { grounds = await prepare('ground-textures-fetch-decode', () => loadWorldGroundMaterials(selection.quality, selection.anisotropy, 256,
                island ? 'zoned' : 'baseline', island ? 'cool-grey' : 'source', selection.groundStyle)); }
            catch (error) {
                if (!canonical) throw error;
                assets.diagnostics.push('Ground maps unavailable; native terrain material fallback.');
            }
            const surface = createBlueprintSurface(blueprint);
            terrain = await prepare('terrain-mesh-and-masks', () => createBlueprintTerrainAsync(blueprint,grounds?.materials,'none',
                selection.initialGroundWeights?.() ?? (canonical ? blueprint.terrain.heights.map(() => 0) : undefined), island ? 'zoned' : 'baseline',
                false, undefined, selection.nativeTerrainPlanes));
            if (blueprint.config.conifers === 'ez-tree') {
                try { pines = await prepare('pine-assets-fetch-decode', () => loadPineModels(assets, selection.quality)); }
                catch (error) { if (!canonical) throw error;
                    assets.diagnostics.push('EZ-Tree unavailable; existing KayKit conifer fallback.'); }
            }
            resolveNature = island && island.recipe.version !== 'island-pool-v1'
                ? createVillageNatureResolver(assets, pines?.resolve) : pines?.resolve;
            nature = await prepare('nature-instance-assembly', () => createNatureFromPlan(assets,knownPlan(),
                blueprint.config.seed,resolveNature, !!island && island.recipe.version !== 'island-pool-v1'));
            root.add(nature); // Own instance buffers even if a required plot cannot be placed.
            try { attachments.push(...(island ? planCampaignDock(assets, blueprint) :
                planWorldAttachments(assets,blueprint,includeTent))); }
            catch (error) {
                if (!canonical || island) throw error;
                assets.diagnostics.push('Source attachment fit unavailable; only the coastal mooring placeholder remains. '+String(error));
                const harbor=blueprint.settlement.harbor!;
                const shore=blueprint.coast.map(s=>({x:(s.a.x+s.b.x)/2,z:(s.a.z+s.b.z)/2})).sort((a,b)=>
                    Math.hypot(a.x-harbor.x,a.z-harbor.z)-Math.hypot(b.x-harbor.x,b.z-harbor.z))[0];
                const direction=new Vector3(shore.x-harbor.x,0,shore.z-harbor.z).normalize();
                attachments.push({id:'boat',key:'boat',x:shore.x+direction.x*6,z:shore.z+direction.z*6,
                    y:blueprint.waterLevel+.15,rotation:Math.atan2(direction.x,direction.z),
                    scale:1,halfWidth:.75,halfDepth:2,support:'marine'});
            }
            const mooring = attachments.find(item => item.key === 'boat')!;
            water = new FjordsideWater(blueprint.waterLevel, mooring, selection.quality, selection.atmosphere,
                selection.atmosphereWater);
            if (selection.atmosphere) {
                const bounds = blueprint.terrain.bounds, pad = unifiedSunlight.coastalReceiverPadding;
                water.mesh.userData.shadowReceiverBounds = new Box3(
                    new Vector3(bounds.minX - mooring.x - pad, -.2, bounds.minZ - mooring.z - pad),
                    new Vector3(bounds.maxX - mooring.x + pad, .2, bounds.maxZ - mooring.z + pad));
            }
            if (selection.attachmentVersion === 'authored-props-v2') {
                validateAttachments([planWorldAttachments(assets,blueprint,true,initialTentFootprint,false)]);
            } else if (selection.attachmentVersion === 'authored-props-v3') {
                const previous = planWorldAttachments(assets,blueprint,true,initialTentFootprint,false);
                const compact = attachments.find(item => item.key === 'tent')!;
                validateAttachments([planWorldAttachments(assets,blueprint,true,undefined,false),
                    previous.map(item => item.key === 'tent' ? { ...item,
                        halfWidth: compact.halfWidth,halfDepth: compact.halfDepth } : item)]);
            } else validateAttachments([attachments]);
            if (includeTent) {
                const tent = attachments.find(item => item.key === 'tent')!;
                const plot = tentBuildingPlot(assets,tent.x,tent.z);
                tentPlot = { ...plot,...clearBuildingPlotNature(nature,plot) };
            }
            wind = new NatureWind(nature,!!pines);
            root.add(terrain,nature,water.mesh);
            if (!canonical) root.add(placeSettlement(assets,blueprint.settlement.buildings,surface.surfaceHeightAt));
            for (const item of attachments) {
                if (canonical && item.key !== 'jetty' && item.key !== 'cliff') continue;
                if (selection.discovery && discoveryAt(selection.discovery, item.x, item.z) === 'unknown') continue;
                const model = assets.get(item.key);
                model.name = item.id;
                model.position.set(item.x,item.y,item.z);
                model.rotation.y = item.rotation;
                model.scale.setScalar(item.scale);
                root.add(model);
            }
            movement = await prepare('movement-surface', () => blueprintMovement(blueprint));
        } else {
            classic = new World(assets, selection.quality);
            terrain = classic.terrain;
            root.add(classic.root);
            movement = { heightAt: surfaceHeightAt,walkable,randomPosition: randomWalkablePosition };
            if (includeTent) {
                const tent = planReferenceTent(assets,classic);
                attachments.push(tent);
                if (selection.attachmentVersion === 'authored-props-v2' ||
                    selection.attachmentVersion === 'authored-props-v3') {
                    const previous = { ...tent,x: 9,z: 17,y: surfaceHeightAt(9,17) };
                    validateAttachments([[selection.attachmentVersion === 'authored-props-v2' ?
                        { ...previous,...initialTentFootprint } : previous]]);
                } else validateAttachments([attachments]);
                const plot = tentBuildingPlot(assets,tent.x,tent.z);
                tentPlot = { ...plot,...clearBuildingPlotNature(classic.root.getObjectByName('Scenery')!,plot) };
                const model = assets.get('tent');
                model.position.set(tent.x,tent.y,tent.z);
                model.rotation.y = tent.rotation;
                root.add(model);
            } else validateAttachments([attachments]);
        }
        const base = movement;
        const safe = (x: number,z: number) => base.walkable(x,z) && attachments.every(p =>
            attachmentClearance(x,z,p) >= .65);
        movement = { ...base,walkable: safe,randomPosition(random) {
            for (let attempt = 0; attempt < 500; attempt++) {
                const point = base.randomPosition(random);
                if (safe(point.x,point.z)) return point;
            }
            throw new Error('No safe production resident position.');
        } };
        if (!canonical) {
            floatingBoat = new BoatFloat(root.getObjectByName('boat')!);
            floatingBoat.update((water ?? classic!.water).surface, 0);
        }
        root.name = blueprint ? 'Integrated generated Fjordside' : 'Reference Fjordside';
        const fire = attachments.find(p => p.key === 'hearth') ??
            { ...hearth,y: surfaceHeightAt(hearth.x,hearth.z) };
        const center = blueprint?.settlement.center ?? { x: 0,z: 0 };
        const treeSources = new Map((blueprint?.placementPlan ?? [])
            .filter(p => /conifer|deciduous/.test(p.assetId))
            .map(p => [p.assetId + '@' + p.x + ',' + p.z, p]));
        return {
            root,terrain,movement,blueprint,attachments,
            waterHeightAt(x: number, z: number) {
                return (water ?? classic!.water).surface.getHeightAt(x, z) ?? blueprint?.waterLevel ?? 0;
            },
            setDiscovery(view: DiscoveryView) {
                if (!blueprint || !nature || view.worldId !== discovery?.worldId)
                    throw new Error('Scenery discovery belongs to a different world.');
                if (view.explored === discovery.explored) { discovery = view; return false; }
                discovery = view;
                const next = createNatureFromPlan(assets, knownPlan(), blueprint.config.seed, resolveNature,
                    !!island && island.recipe.version !== 'island-pool-v1');
                for (const plot of clearedPlots.values()) clearBuildingPlotNature(next, plot);
                wind?.dispose();
                nature.traverse(node => { if (node instanceof InstancedMesh) node.dispose(); });
                nature.removeFromParent();
                nature = next;
                root.add(next);
                wind = new NatureWind(next, !!pines);
                return true;
            },
            setGroundWeights(weights: readonly number[]) {
                if (canonical && terrain) updateBlueprintWear(terrain,weights);
            },
            async prepareGroundWeights(weights: readonly number[]) {
                if (canonical && terrain) await updateBlueprintWearAsync(terrain, weights);
            },
            standingTrees() {
                const trees = new Map<string, { key: string; x: number; z: number; clearance: number }>();
                root.traverse(node => {
                    if (!(node instanceof InstancedMesh) || !/conifer|deciduous/.test(node.name)) return;
                    for (const point of (node.userData.sourceAnchors ?? []).slice(0, node.count)) {
                        const source = treeSources.get(node.name + '@' + point.x + ',' + point.z) ??
                            blueprint?.placementPlan.find(p => p.assetId === node.name &&
                            Math.hypot(p.x - point.x, p.z - point.z) < .001);
                        if (!source) continue;
                        const key = source.assetId + '@' + source.x + ',' + source.z;
                        trees.set(key, { key, x: source.x, z: source.z, clearance: source.clearance });
                    }
                });
                return [...trees.values()];
            },
            standingTreeBounds(trees: readonly { key: string; x: number; z: number }[]) {
                const bounds = new Map<string, Box3>();
                if (!nature || !trees.length) return bounds;
                nature.updateWorldMatrix(true, true);
                const instance = new Matrix4(), worldMatrix = new Matrix4(), box = new Box3();
                for (const mesh of nature.children) {
                    if (!(mesh instanceof InstancedMesh) || !mesh.count || !mesh.name.includes('conifer')) continue;
                    const anchors = mesh.userData.sourceAnchors as readonly { x: number; z: number }[];
                    for (const tree of trees) {
                        if (!tree.key.startsWith(mesh.name + '@')) continue;
                        const index = anchors.findIndex(p => Math.hypot(p.x - tree.x, p.z - tree.z) < .001);
                        if (index < 0 || index >= mesh.count) continue;
                        if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
                        mesh.getMatrixAt(index, instance);
                        worldMatrix.multiplyMatrices(mesh.matrixWorld, instance);
                        box.copy(mesh.geometry.boundingBox!).applyMatrix4(worldMatrix);
                        const total = bounds.get(tree.key) ?? new Box3();
                        bounds.set(tree.key, total.union(box));
                    }
                }
                return bounds;
            },
            clearPlot: (plot: BuildingPlot) => {
                clearedPlots.set([plot.x, plot.z, plot.halfWidth, plot.halfDepth].join(','), { ...plot });
                return clearBuildingPlotNature(root, plot);
            },
            hearth: new Vector3(fire.x,fire.y,fire.z),
            center: new Vector3(center.x,movement.heightAt(center.x,center.z),center.z+16),
            get quality() { return quality; },
            setQuality(value: 'standard' | 'low') {
                quality = value;
                if (water) water.setQuality(value);
                else classic!.water.surface.setQuality(presentationProfiles[value].waterQuality);
                floatingBoat?.update((water ?? classic!.water).surface,waterTime);
            },
            setMotion(value: typeof motion) { motion = { ...value }; },
            update(time: number,lighting?: WorldLighting,camera?: Camera) {
                if (motion.water) waterTime = time;
                if (motion.wind) windTime = time;
                classic?.update(waterTime,lighting,camera);
                water?.update(waterTime,lighting,camera);
                wind?.update(windTime);
                floatingBoat?.update((water ?? classic!.water).surface,waterTime);
            },
            exportSave() {
                return JSON.stringify({ fjordsideVersion: 1,mode: selection.mode,
                    quality,blueprint,
                    attachmentVersion,attachments });
            },
            describe() {
                return { mode: selection.mode,seed: blueprint?.config.seed ?? 1983,
                    generatorVersion: blueprint?.config.generatorVersion, terrainShading: terrain?.userData.terrainShading ?? null, groundBlending: island ? 'zoned' : 'baseline',
                    island: island?.recipe, campaignPlots: island?.plots.length, quality,buildings: canonical ? 0 : blueprint ? 6 : 7,
                    populationSource: 'existing-fjordside',groundTier: grounds?.tier ?? 'reference',source: blueprint?.config.conifers ?? 'reference',
                    site: { x: center.x,z: center.z },attachments: attachments.length,
                    tent: attachments.find(item => item.key === 'tent') ?? null,tentPlot,attachmentVersion,
                    validation: blueprint?.validation ?? null,motion,water: { ...(water ?? classic!.water).describe(), boat: floatingBoat?.describe() ?? null } };
            },
            dispose,
        };
    } catch (error) {
        dispose();
        throw error;
    }
}
