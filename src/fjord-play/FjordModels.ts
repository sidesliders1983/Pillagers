import type { NativeEncounterPoseRequest } from '../characters/NativeEncounterPose';
import { meshyAnimationClips } from '../characters/MeshyHuman';
import { GoldenHumanFactory } from '../characters/golden/GoldenHumanFactory';
import type { GoldenHuman } from '../characters/golden/GoldenHuman';
import type { CulturalMotion, CulturalMotionRequest } from '../characters/CulturalMotion';
import type { CulturalAnimationName } from '../characters/HumanCulturalAnimations';
import { universalHumanProfile } from '../characters/UniversalHumanProfile';
import { livestockPresentation } from '../characters/LivestockPresentation';
import { prepareFaunaLighting } from '../characters/FaunaLighting';
import { LivestockDeath } from './LivestockDeath';
import { humanPreviewGroundSpeed } from '../character-lab/HumanPreviewPace';
import { AnimationMixer, LoopOnce, LoopRepeat, Box3, BoxGeometry, CapsuleGeometry, Group, Mesh, MeshStandardMaterial, Object3D, Vector3 } from 'three';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { AssetManager } from '../core/AssetManager';
import { sizeModelTextures } from '../core/ModelTextureSize';
import type { PresentationQuality } from '../config/PresentationQuality';
import { longshipModel, terrainAssetPath } from '../config/TerrainAssets';
import { placeSettlement } from '../world/PlaceSettlement';
import type { FjordEntity } from './FjordProjection';
import type { PortraitRequest } from '../characters/CharacterPortraits';
import { parseFacialShape } from '../characters/FacialIdentity';
import {FjordWardrobe, fjordWardrobePresentation} from './FjordWardrobe';
import { measureBuildEnvelope } from '../construction/BuildEnvelope';
import { characterSync, type CharacterPreparationObserver } from '../characters/CharacterPreparation';
/** Reuse verified Fjordside DNA bodies and source livestock clips, with independent instance ownership. */
export class FjordModels {
    readonly diagnostics: string[] = [];
    private wardrobe: FjordWardrobe<GoldenHuman>;
    private actors = new Map<Object3D, { human?: GoldenHuman; mixer?: AnimationMixer;
        clips?: import('three').AnimationClip[]; action?: import('three').AnimationAction;
        fingerprint?: string; paceSignature?: string; resumeGrazeTime?: number; embarked?: boolean;
        materialRevision?: number;
        culturalEvent?: string;
        pace: number; groundSpeed: number; runPace?: number; runGroundSpeed?: number; state: string }>();
    async reconcile(model: Object3D, entity: FjordEntity) {
        const actor = this.actors.get(model);
        if (!actor?.human || !entity.dna) return;
        const observe = this.preparation && Object.assign((sample: Parameters<CharacterPreparationObserver>[0]) =>
            this.preparation!({ ...sample, subject: entity.id }), { enabled: this.preparation.enabled });
        const fingerprint = JSON.stringify([entity.dna, entity.visualProfile, entity.facialIdentity]);
        if (actor.fingerprint !== fingerprint) {
            model.scale.setScalar(1);
            const profile = entity.visualProfile ?? universalHumanProfile({ ...entity.dna, age: Math.min(100, entity.dna.age) });
            characterSync(observe, 'body-face-reconciliation', () =>
                actor.human!.applyDNA({ ...entity.dna!, age: Math.min(100, entity.dna!.age) }, profile,
                    { face: entity.facialIdentity }));
            actor.fingerprint = fingerprint;
            model.scale.setScalar(entity.transform!.scale);
            const paceSignature = JSON.stringify([model.scale.toArray(), profile.motion]);
            if (!actor.human.lastFitRetained || actor.paceSignature !== paceSignature) {
                const position = model.position.clone(), rotation = model.quaternion.clone();
                model.position.set(0, 0, 0); model.quaternion.identity();
                try {
                    actor.groundSpeed = characterSync(observe, 'walking-pace-preparation', () =>
                        humanPreviewGroundSpeed(actor.human!, 'Walk'));
                    actor.runGroundSpeed = characterSync(observe, 'running-pace-preparation', () =>
                        humanPreviewGroundSpeed(actor.human!, 'Run'));
                }
                finally { model.position.copy(position); model.quaternion.copy(rotation); }
                actor.paceSignature = paceSignature;
            }
            if (!actor.human.clips.some(c => c.name === 'Walking'))
                this.diagnostics.push(entity.id + ': missing Walking source clip; stable Idle pose fallback.');
            actor.human.setAnimation('Idle');
            const gaitCadence = profile.motion.cadence * actor.human.figure.studyHead.gaitCadenceScale;
            actor.pace = actor.groundSpeed * gaitCadence;
            actor.runPace = (actor.runGroundSpeed ?? 0) * gaitCadence;
            actor.state = 'Idle';
        }
        await this.wardrobe.reconcile(actor.human, entity, observe);
        if (this.decorateMaterials && actor.materialRevision !== actor.human.equipRevision) {
            this.decorateMaterials(model);
            actor.materialRevision = actor.human.equipRevision;
        }
        model.userData.appearance = model.userData.universalHumanProfile;
        model.userData.pace = actor.pace;
        model.userData.runPace = actor.runPace ?? 0;
    }
    boundsShape(model: Object3D) { return this.actors.get(model)?.human?.boundsShapeSignature; }
    /** Borrow only a completed instance matching the requested identity/wardrobe. */
    residentForPortrait(model: Object3D, input: PortraitRequest) {
        const actor = this.actors.get(model);
        if (actor?.fingerprint !== JSON.stringify([input.dna, input.profile, parseFacialShape(input.face)]) ||
            JSON.stringify(actor.human?.root.userData.presentation) !== JSON.stringify(input.presentation)) return;
        return actor.human;
    }
    pace(model: Object3D, gait: 'Walk' | 'Run' = 'Walk') {
        const actor = this.actors.get(model);
        return gait === 'Run' ? actor?.runPace ?? 0 : actor?.pace ?? 0;
    }
    /** Hide only carried occupation tools; keep the same actor, clothing and source resources. */
    setOccupationToolsVisible(model: Object3D, visible: boolean) {
        const human = this.actors.get(model)?.human;
        if (human) this.wardrobe.setToolsVisible(human, visible);
    }
    activityClips(model: Object3D) {
        const actor = this.actors.get(model);
        const available: { Graze?: number; Rest?: number; HumanInteraction?: number } = {};
        if (!actor?.mixer) return available;
        for (const name of ['Graze', 'Rest', 'HumanInteraction'] as const) {
            const clip = actor.clips?.find(clip => clip.name === name);
            if (clip) available[name] = clip.duration;
            else if (name !== 'Rest') {
                const message = model.name + ': missing ' + name + ' source clip; activity unavailable.';
                if (!this.diagnostics.includes(message)) this.diagnostics.push(message);
            }
        }
        return available;
    }
    occupationClips(model: Object3D) {
        const actor = this.actors.get(model);
        const result: { Farm?: number; Attack?: number; Doze?: number } = {};
        if (!actor?.human) return result;
        const cadence = model.userData.universalHumanProfile?.motion.cadence ?? 1;
        for (const state of ['Farm', 'Attack', 'Doze'] as const) {
            const clip = actor.human.clips.find(clip => clip.name === meshyAnimationClips[state]);
            if (clip) result[state] = clip.duration / cadence;
        }
        if (!result.Doze) {
            const message = 'Fisher Doze off source binding unavailable; bounded shore visits use Idle.';
            if (!this.diagnostics.includes(message)) this.diagnostics.push(message);
        }
        return result;
    }
    socialEnabled(model: Object3D) {
        const human = this.actors.get(model)?.human;
        const available = Boolean(human && (['Talk', 'Listen'] as const).every(state =>
            human.clips.some(clip => clip.name === (human.sourceAnimation?.(state) ?? meshyAnimationClips[state]))));
        if (human && !available) {
            const message = model.name + ': missing Talk/Listen source clips; social encounters disabled.';
            if (!this.diagnostics.includes(message)) this.diagnostics.push(message);
        }
        return available;
    }
    /** Occupants are recognizable posed characters, without an independent animation clock. */
    setEmbarked(model: Object3D, embarked: boolean) {
        const actor = this.actors.get(model);
        if (!actor?.human) return;
        if (embarked || actor.embarked) {
            // Sampling stops previous blended actions as well as choosing a standing pose.
            actor.human.sampleAnimation('Idle', 0);
            actor.state = 'Idle';
        }
        actor.embarked = embarked;
    }
    async playCulture(model: Object3D, bank: CulturalMotion, clip: CulturalAnimationName,
        request: CulturalMotionRequest) {
        const actor = this.actors.get(model);
        if (!actor?.human || actor.embarked) return false;
        actor.culturalEvent = request.eventId;
        const played = await bank.play(actor.human, clip, request);
        if (this.actors.get(model) !== actor || actor.culturalEvent !== request.eventId) {
            if (played && !actor.culturalEvent) actor.human.stopPresentationClip();
            return false;
        }
        if (!played) actor.culturalEvent = undefined;
        return played;
    }
    weddingResident(model: Object3D): GoldenHuman | undefined {
        const actor = this.actors.get(model);
        return actor?.human && !actor.embarked && !actor.human.isDisposed ? actor.human : undefined;
    }
    stopCulture() {
        for (const actor of this.actors.values()) {
            if (!actor.culturalEvent) continue;
            actor.culturalEvent = undefined;
            actor.human?.stopPresentationClip();
        }
    }
    /** Recorded combat uses its canonical presentation sample rather than a render-owned clock. */
    animateEncounter(model: Object3D, request: NativeEncounterPoseRequest): boolean {
        const actor = this.actors.get(model);
        if (!actor?.human || actor.embarked) return false;
        if (actor.culturalEvent) {
            actor.culturalEvent = undefined;
            actor.human.stopPresentationClip();
        }
        if (!actor.human.sampleEncounterPose(request)) return false;
        actor.state = request.action;
        const previous = model.userData.motion;
        model.userData.motion = { state: request.action, speed: 0,
            sourceClip: actor.human.root.userData.clip,
            clip: actor.human.animationState.animation, clipTime: actor.human.animationState.time,
            duration: actor.human.duration, presentationTick: request.tick, eventKey: request.key,
            generation: previous?.eventKey === request.key ? previous.generation : (previous?.generation ?? 0) + 1,
            loop: 0 };
        return true;
    }
    animate(model: Object3D, state: 'Idle' | 'Walk' | 'Run' | 'Talk' | 'Listen' | 'Graze' | 'Rest' | 'HumanInteraction' | 'Farm' | 'Attack' | 'Doze', speed: number, delta: number) {
        const actor = this.actors.get(model);
        if (!actor || actor.embarked) return;
        if (actor.human && actor.culturalEvent && state === 'Idle') {
            actor.human.setPlaybackRate(1);
            actor.human.update(delta);
        } else if (actor.human) {
            if (actor.culturalEvent) {
                actor.culturalEvent = undefined;
                actor.human.stopPresentationClip();
            }
            const humanState = state === 'Graze' || state === 'Rest' || state === 'HumanInteraction' ? 'Idle' : state;
            const sourceClip = actor.human.sourceAnimation?.(humanState) ?? meshyAnimationClips[humanState];
            if (actor.human.clips.some(c => c.name === sourceClip)) {
                actor.human.setAnimation(humanState);
                const groundSpeed = state === 'Run' ? actor.runGroundSpeed ?? 0 : actor.groundSpeed;
                actor.human.setPlaybackRate(state === 'Walk' || state === 'Run' ?
                    Math.max(.05, speed / Math.max(.01, groundSpeed)) : null);
                actor.human.update(delta);
            }
        } else if (actor.mixer) {
            const clip = actor.clips!.find(c => c.name === state);
            if (clip && actor.state !== state) {
                if (actor.state === 'Graze' && state === 'HumanInteraction' && actor.action) {
                    actor.resumeGrazeTime = actor.action.time;
                    actor.action.paused = true;
                }
                const next = actor.mixer.clipAction(clip).reset();
                next.paused = false;
                if (state === 'Graze' && actor.resumeGrazeTime !== undefined) {
                    next.time = actor.resumeGrazeTime;
                    actor.resumeGrazeTime = undefined;
                }
                const once = state === 'Graze' || state === 'Rest' || state === 'HumanInteraction';
                next.setLoop(once ? LoopOnce : LoopRepeat, once ? 1 : Infinity);
                next.clampWhenFinished = once;
                next.play();
                actor.action?.crossFadeTo(next, .15, false);
                actor.action = next; actor.state = state;
            }
            actor.mixer.timeScale = state === 'Walk' ? Math.max(.05, speed / Math.max(.01, actor.pace)) : 1;
            actor.mixer.update(delta);
        }
        const previous = model.userData.motion;
        const sourceClip = actor.human?.root.userData.clip ?? actor.action?.getClip().name ?? 'static-fallback';
        const clipTime = actor.human?.animationState.time ?? actor.action?.time ?? 0;
        const same = previous?.state === state && previous?.sourceClip === sourceClip;
        const generation = same ? previous.generation ?? 0 : (previous?.generation ?? 0) + 1;
        const loop = same ? (previous.loop ?? 0) + Number(clipTime < previous.clipTime) : 0;
        model.userData.motion = { state, speed, clipTime, sourceClip, generation, loop,
            duration: actor.human?.clips.find(clip => clip.name === sourceClip)?.duration ?? actor.action?.getClip().duration,
            clip: actor.human?.animationState.animation ?? actor.action?.getClip().name ?? 'static-fallback' };
    }
    beginDeath(model: Object3D) {
        const actor = this.actors.get(model);
        const clip = actor?.clips?.find(value => value.name === 'Death');
        if (!actor?.mixer || !clip) return undefined;
        actor.state = 'Death';
        return new LivestockDeath(model, actor.mixer, clip, actor.action);
    }
    inspectResources() {
        return { actors: this.actors.size, sourceTemplates: this.templates.size,
            culturalActors: [...this.actors.values()].filter(actor => !!actor.culturalEvent).length,
            ownedInstanceRoots: this.instanceResources.size };
    }
    release(model: Object3D) {
        const actor = this.actors.get(model);
        if (actor?.human) actor.human.dispose();
        if (actor?.mixer) { actor.mixer.stopAllAction(); actor.mixer.uncacheRoot(model); }
        this.actors.delete(model);
        model.traverse(node => {
            if (!this.instanceResources.delete(node)) return;
            this.loaded.delete(node);
            node.traverse(child => {
                if (!(child instanceof Mesh)) return;
                child.geometry.dispose();
                for (const material of Array.isArray(child.material) ? child.material : [child.material])
                    material.dispose();
            });
        });
        return Boolean(actor?.human);
    }
    private templates = new Map<string, Promise<Object3D>>();
    private loaded = new Set<Object3D>();
    private instanceResources = new Set<Object3D>();
    private motionSources = new WeakMap<Object3D, { clips: import('three').AnimationClip[]; pace: number }>();
    constructor(private assets: AssetManager, private preparation?: CharacterPreparationObserver,
        private decorateMaterials?: (root: Object3D) => void,
        private humans = new GoldenHumanFactory(), private quality: PresentationQuality = 'standard') {
        this.wardrobe = new FjordWardrobe(humans, message => {
            if (!this.diagnostics.includes(message)) this.diagnostics.push(message);
        });
    }
    async create(entity: FjordEntity): Promise<Object3D> {
        if (entity.kind === 'persona' && entity.dna) {
            let human: GoldenHuman | undefined;
            try {
                human = await this.humans.createWorld({ ...entity.dna, age: Math.min(100, entity.dna.age) },
                    entity.visualProfile, entity.facialIdentity, this.preparation && Object.assign(
                        (sample: Parameters<CharacterPreparationObserver>[0]) =>
                            this.preparation!({ ...sample, subject: entity.id }), { enabled: this.preparation.enabled }), fjordWardrobePresentation(entity));
                this.actors.set(human.root, { human, pace: 0, groundSpeed: 0, state: 'Idle' });
                await this.reconcile(human.root, entity);
                return human.root;
            } catch (error) {
                if (human) this.release(human.root);
                this.diagnostics.push(entity.id + ': DNA body unavailable; explicit static fallback — ' + String(error));
            }
        }
        if (entity.kind === 'building') {
            const model = placeSettlement(this.assets, [{ id: entity.selectionKey, key: entity.asset,
                    terrainKey: entity.terrainAsset === 'farmyardMarker' ? undefined : entity.terrainAsset, x: 0, z: 0, rotation: 0,
                    halfWidth: entity.plot!.halfWidth, halfDepth: entity.plot!.halfDepth, radius: 9 }], () => 0);
            if (entity.asset === 'longhouse') {
                const house = model.getObjectByName('longhouse')!;
                const homestead = this.assets.get('homestead');
                if (!house.userData.placeholder && !homestead.userData.placeholder) {
                    // Meshy's Longhouse is only 4m high. Match the actual 5m Homestead
                    // uniformly, preserving proportions while giving the upgrade its wider footprint.
                    const sourceHeight = new Box3().setFromObject(house).getSize(new Vector3()).y;
                    const targetHeight = new Box3().setFromObject(homestead).getSize(new Vector3()).y;
                    house.scale.multiplyScalar(targetHeight / sourceHeight);
                }
            }
            const sourcedYard = model.getObjectByName('farmHutTerrain');
            if (sourcedYard) {
                // The native parcel leaves too little clearance for four mature source bodies.
                // Use the existing reserved plot while retaining the authored fences/props and house size.
                const size = new Box3().setFromObject(sourcedYard).getSize(new Vector3());
                sourcedYard.scale.x *= Math.max(1, (Math.min(6.5, entity.plot!.halfWidth) * 2 - .02) / size.x);
                sourcedYard.scale.z *= Math.max(1, (Math.min(6.5, entity.plot!.halfDepth) * 2 - .02) / size.z);
            }
            if (entity.terrainAsset === 'farmyardMarker') {
                const yard = new Mesh(new BoxGeometry(12, .03, 12), new MeshStandardMaterial({
                    color: 0x566b38, roughness: 1, transparent: true, opacity: .25, depthWrite: false
                }));
                yard.position.y = .015;
                yard.name = 'farmyardMarker';
                yard.userData.placeholder = true;
                model.add(yard);
                // Marker resources are instance-specific; source house resources stay asset-owned.
                this.loaded.add(yard);
                this.instanceResources.add(yard);
            }
            const size = new Box3().setFromObject(model).getSize(new Vector3());
            if (size.x > entity.plot!.halfWidth * 2 || size.z > entity.plot!.halfDepth * 2) {
                this.diagnostics.push(entity.id + ': source exceeds reserved footprint; explicit house placeholder.');
                this.release(model);
                const root = new Group(), mesh = new Mesh(new BoxGeometry(4, 3, 4), new MeshStandardMaterial({ color: 0x9d8465, roughness: 1 }));
                mesh.position.y = 1.5;
                root.add(mesh);
                root.userData.placeholder = true;
                this.loaded.add(root);
                this.instanceResources.add(root);
                root.userData.buildEnvelope = measureBuildEnvelope(root, entity.asset);
                return root;
            }
            model.userData.buildEnvelope = measureBuildEnvelope(model, entity.asset);
            return model;
        }
        if (entity.kind === 'campfire') {
            const model = this.assets.get('stoneCampfire');
            model.scale.setScalar(entity.transform!.scale);
            return model;
        }
        if (entity.kind === 'household')
            return this.assets.get('tent');
        const cacheKey = entity.asset;
        let template = this.templates.get(cacheKey);
        if (!template) {
            template = this.load(entity);
            this.templates.set(cacheKey, template);
        }
        const source = await template;
        const root = clone(source);
        if (entity.kind === 'persona') root.userData.placeholder = true;
        const sourceMotion = this.motionSources.get(source);
        if (entity.kind === 'cattle' && sourceMotion) {
            const clips = sourceMotion.clips;
            const mixer = new AnimationMixer(root), idle = clips.find(c => c.name === 'Idle');
            const action = idle ? mixer.clipAction(idle).play() : undefined;
            const pace = sourceMotion.pace;
            this.actors.set(root, { mixer, clips, action, pace, groundSpeed: pace, state: 'Idle' });
            if (!clips.some(c => c.name === 'Walk') || !idle)
                this.diagnostics.push(entity.id + ': missing Idle/Walk source clip; stable static pose fallback.');
        }
        return root;
    }
    private async load(entity: FjordEntity) {
        let url: string, height: number | undefined, pace = 0;
        try {
            if (entity.kind === 'persona') return this.placeholder(entity);
            if (entity.kind === 'cattle') {
                const reference = livestockPresentation(entity.asset);
                if (!reference) throw new Error('Livestock model unavailable');
                const response = await fetch(import.meta.env.BASE_URL + reference.directory + '/manifest.json');
                if (!response.ok)
                    throw new Error('Cattle manifest unavailable');
                const manifest = await response.json();
                if (!Number.isFinite(manifest.height) || manifest.height <= 0 ||
                    typeof manifest.file !== 'string' || /[\/\\]/.test(manifest.file))
                    throw new Error('Invalid cattle source metadata');
                url = reference.directory + '/' + manifest.file;
                height = manifest.height;
                pace = manifest.walkSpeedMps ?? .28;
            }
            else
                url = terrainAssetPath(longshipModel);
            // Templates outlive decoding. Release each decoder's worker and WASM heap
            // as soon as its model is ready, including on an unsuccessful load.
            const draco = new DRACOLoader().setDecoderPath(import.meta.env.BASE_URL + 'draco/');
            const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).setDRACOLoader(draco);
            const gltf = await loader.loadAsync(import.meta.env.BASE_URL + url).finally(() => draco.dispose());
            const source = gltf.scene;
            if (entity.kind === 'cattle') {
                if (this.quality === 'low') await sizeModelTextures(source, 512);
                prepareFaunaLighting(source);
            }
            source.updateMatrixWorld(true);
            const bounds = new Box3().setFromObject(source), size = bounds.getSize(new Vector3());
            if (!Number.isFinite(size.y) || size.y <= 0)
                throw new Error('Invalid model bounds');
            const scale = height === undefined ? 1 : height / size.y;
            source.scale.multiplyScalar(scale);
            const center = bounds.getCenter(new Vector3());
            source.position.set(-center.x * scale, -bounds.min.y * scale, -center.z * scale);
            const root = new Group();
            root.add(source);
            this.motionSources.set(root, { clips: gltf.animations, pace });
            root.traverse(node => { if (node instanceof Mesh) {
                node.castShadow = true;
                node.receiveShadow = true;
            } });
            this.loaded.add(root);
            return root;
        }
        catch (error) {
            this.diagnostics.push(entity.asset + ': explicit metric placeholder — ' + String(error));
            return this.placeholder(entity);
        }
    }
    private placeholder(entity: FjordEntity) {
        const root = new Group();
        const person = entity.kind === 'persona';
        const dimensions: [number, number, number] = entity.kind === 'longship' ? [1.5, .5, 4] :
            entity.asset === 'baby' ? [.4, .6, .9] : [.6, 1.1, 1.6];
        const geometry = person ? new CapsuleGeometry(.2, 1.4, 3, 6) : new BoxGeometry(...dimensions);
        const mesh = new Mesh(geometry, new MeshStandardMaterial({ color: person ? 0xc6ad86 : 0x887461, roughness: 1 }));
        mesh.position.y = person ? .9 : dimensions[1] / 2;
        root.add(mesh);
        root.userData.placeholder = true;
        this.loaded.add(root);
        return root;
    }
    dispose() {
        for (const model of this.actors.keys()) this.release(model);
        const geometries = new Set<import('three').BufferGeometry>();
        const materials = new Set<import('three').Material>();
        const textures = new Set<import('three').Texture>();
        for (const root of this.loaded)
            root.traverse(node => {
                if (!(node instanceof Mesh))
                    return;
                geometries.add(node.geometry);
                for (const material of Array.isArray(node.material) ? node.material : [node.material]) {
                    materials.add(material);
                    for (const value of Object.values(material))
                        if (value && typeof value === 'object' && 'isTexture' in value)
                            textures.add(value as import('three').Texture);
                }
            });
        for (const resource of [...geometries, ...materials, ...textures])
            resource.dispose();
        this.templates.clear();
        this.loaded.clear();
        this.instanceResources.clear();
    }
}
