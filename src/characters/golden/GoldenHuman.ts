import { Group, Object3D, Quaternion, Vector3, type Bone } from 'three';
import { parseCharacterDNA, type CharacterDNA } from '../CharacterDNA';
import { parseCharacterPresentation, type CharacterPresentation } from '../CharacterPresentation';
import { founderFacialIdentity, parseFacialShape, type FacialShapeV1 } from '../FacialIdentity';
import { meshyAnimationClips, type MeshyAnimation } from '../MeshyHuman';
import { nativeEncounterPhase, type NativeEncounterPoseRequest } from '../NativeEncounterPose';
import { universalHumanProfile, type HumanProfile } from '../UniversalHumanProfile';
import { humanCulturalAnimations } from '../HumanCulturalAnimations';
import { buildGoldenFigure, goldenIdleClip, goldenMotionClips } from './GoldenRecipe';
import type { GoldenFigure, GoldenSide } from './GoldenFigure';
import type { GoldenRigView } from './GoldenRigView';
import { goldenLoadout, dressGoldenFigure, type GoldenLoadout } from './GoldenWardrobe';

const sourceClips = new Map(goldenMotionClips.map(clip=>[clip.name,clip]));
const goldenClips = {...meshyAnimationClips,Idle:goldenIdleClip} as const;
const groomingKey = (p: CharacterPresentation) => JSON.stringify([p.hair,p.beard,p.hairColor]);
const chosen = (id: string) => id !== 'none' && id !== 'auto' ? id : null;
type Blend = {time:number; pose:{bone:Bone; rotation:Quaternion; position:Vector3}[]};

/** A stable world entity owns a single v17 body. Saves contain the game's DNA
 * and inventory. Geometry, pose clocks and attachment objects are disposable. */
export class GoldenHuman {
    readonly root = new Group();
    readonly clips = goldenMotionClips;
    figure: GoldenFigure;
    dna: CharacterDNA;
    private profile: HumanProfile;
    private face: FacialShapeV1;
    private shapeKey: string;
    private selected: CharacterPresentation;
    private loadout?: GoldenLoadout;
    private readonly modules = new Map<string,Object3D>();
    private toolsVisible = true;
    private disposed = false;
    private shapeRevision = 0;
    private clipName: string = goldenClips.Idle;
    private semantic = 'Idle';
    private clock = 0;
    private playback: number | null = null;
    private blend?: Blend;
    equipRevision = 0;
    lastFitRetained = false;

    constructor(input: CharacterDNA, profile?: HumanProfile, face?: FacialShapeV1, presentation?: Partial<CharacterPresentation>,
        private view: 'studio' | 'world' = 'studio') {
        this.dna=parseCharacterDNA(input);
        this.profile=profile??universalHumanProfile(this.dna);
        this.face=parseFacialShape(face??founderFacialIdentity(this.dna.seed));
        this.selected=parseCharacterPresentation(presentation);
        this.shapeKey=JSON.stringify([this.dna,this.profile,this.face]);
        this.figure=this.buildFigure(this.dna,this.profile,this.face,this.selected);
        this.root.add(this.figure.root);
        this.root.userData.bodySource='fjordside-golden-bodyfit-v17';
        this.applyPresentation(this.selected);
        this.root.userData.universalHumanProfile=this.profile;
        this.root.userData.facialIdentity=this.face;
        this.root.userData.character={seed:this.dna.seed,height:this.profile.height,state:this.semantic};
        this.pose();
    }
    get isDisposed(){return this.disposed;}
    get duration(){return sourceClips.get(this.clipName)!.duration;}
    get boundsShapeSignature(){return `${this.shapeRevision}/${this.equipRevision}/${Number(this.toolsVisible)}`;}
    get animationState(){return {animation:this.semantic,time:this.clock};}
    sourceAnimation(state: MeshyAnimation) { return goldenClips[state]; }
    sampleGait(time: number, sourceClip: string) { this.figure.sampleMotionRig(time, sourceClip); }
    restoreGaitPose() { this.pose(); }
    get rigView():GoldenRigView {
        const f=this.figure, scalp=f.studyHead.study.meshes.head;
        return {joints:f.joints,scalp,headSocket:f.joints.Head,modules:this.modules,
            syncAttachments:()=>f.syncAttachments(),
            hand:(side: GoldenSide)=>{
                const target=new Vector3();if(f.handGripPosition(side,target))return target;
                const wrist=side==='L'?f.joints.Hand_L:f.joints.Hand_R;
                return wrist.localToWorld(target.set(0,-.52*f.anatomy.handLength,0));
            },
            headFrame:()=>{
                scalp.updateWorldMatrix(true,false);
                const landmarks=scalp.geometry.userData.landmarks;
                const chin=scalp.localToWorld(new Vector3().fromArray(landmarks.chinBase[0]));
                const brow=scalp.localToWorld(new Vector3().fromArray(landmarks.brow[0]));
                const q=scalp.getWorldQuaternion(new Quaternion());
                return {target:chin.lerp(brow,.66),across:new Vector3(1,0,0).applyQuaternion(q),
                    up:new Vector3(0,1,0).applyQuaternion(q),forward:new Vector3(0,0,1).applyQuaternion(q)};
            }};
    }
    applyDNA(input:CharacterDNA,profile?:HumanProfile,options:{face?:FacialShapeV1}={}) {
        const dna=parseCharacterDNA(input), visual=profile??universalHumanProfile(dna);
        const face=parseFacialShape(options.face??founderFacialIdentity(dna.seed));
        const key=JSON.stringify([dna,visual,face]);this.lastFitRetained=key===this.shapeKey;
        if(this.lastFitRetained)return true;
        this.replaceFigure(dna,visual,face,this.selected);
        this.shapeKey=key;return false;
    }
    private buildFigure(dna:CharacterDNA,profile:HumanProfile,face:FacialShapeV1,p:CharacterPresentation){
        const figure=buildGoldenFigure(dna,profile,face,p);
        if(this.view==='world'){
            // Match the fitted neck. The world shadow map cannot resolve small
            // facial features consistently, but the head still casts onto the scene.
            for(const mesh of figure.studyHead.parts)mesh.receiveShadow=false;
        }
        return figure;
    }
    private replaceFigure(dna:CharacterDNA,profile:HumanProfile,face:FacialShapeV1,p:CharacterPresentation){
        const next=this.buildFigure(dna,profile,face,p);
        const outfit=goldenLoadout(dna.age,dna.sex,p);
        try{dressGoldenFigure(next,outfit);}catch(error){next.dispose();throw error;}
        const old=this.figure;
        this.blend=undefined;this.figure=next;this.root.add(next.root);old.root.removeFromParent();old.dispose();
        this.dna=dna;this.profile=profile;this.face=face;this.loadout=outfit;this.shapeRevision++;
        this.root.userData.universalHumanProfile=profile;this.root.userData.facialIdentity=face;
        this.root.userData.character={seed:dna.seed,height:profile.height,state:this.semantic};
        this.recordPresentation(p);this.pose();
    }
    applyPresentation(p:CharacterPresentation){
        if(this.disposed)return;
        if(this.loadout && JSON.stringify(this.selected)===JSON.stringify(p))return;
        if(groomingKey(p)!==groomingKey(this.selected)){
            this.replaceFigure(this.dna,this.profile,this.face,p);return;
        }
        const next=goldenLoadout(this.dna.age,this.dna.sex,p);
        dressGoldenFigure(this.figure,next,this.loadout);this.loadout=next;
        this.recordPresentation(p);this.pose();
    }
    private recordPresentation(p:CharacterPresentation){
        const f=this.figure;
        this.selected=p;this.equipRevision++;this.modules.clear();
        if(f.headwearMesh && chosen(p.headwear))this.modules.set(p.headwear,f.headwearMesh);
        if(f.armor && p.bodyArmor)this.modules.set(p.bodyArmor,f.meshes.armor);
        if(chosen(p.hair))this.modules.set(p.hair,f.studyHead.study.meshes.hair);
        if(chosen(p.beard))this.modules.set(p.beard,f.studyHead.study.meshes.facialHair);
        for(const mesh of f.handheldMeshes){
            const id=mesh.userData.gameModule as string;
            if(!this.modules.has(id)){this.modules.set(id,mesh);mesh.name=id;}
        }
        this.setOccupationToolsVisible(this.toolsVisible);
        this.root.userData.presentation=p;
        this.root.userData.goldenOutfit=f.wardrobe?.id;
        this.root.userData.selectedAssets={hair:chosen(p.hair),beard:chosen(p.beard),headwear:f.headwear?chosen(p.headwear):null,
            outfit:chosen(p.outfit),shoes:chosen(p.shoes),trousers:chosen(p.trousers),top:chosen(p.top),
            equipment:this.modules.has(p.equipment)?p.equipment:(p.equipmentItems??[]).find(id=>this.modules.has(id))??null,
            ...(f.armor?{bodyArmor:p.bodyArmor}:{}),...(p.equipmentItems?.length?{equipmentItems:[p.equipment,...p.equipmentItems].filter(id=>this.modules.has(id))}:{})};
    }
    setOccupationToolsVisible(visible:boolean){
        this.toolsVisible=visible;
        for(const m of this.figure.handheldMeshes)if(m.userData.gameModule?.startsWith('equipment/occupation-'))m.visible=visible;
    }
    private pose(){
        this.figure.update(this.clock,this.clipName);
        this.root.userData.clip=this.clipName;
        if(this.root.userData.character)this.root.userData.character.state=this.semantic;
        if(this.blend){
            const weight=Math.min(1,this.blend.time/.15);
            for(const p of this.blend.pose){p.bone.quaternion.slerp(p.rotation,1-weight);p.bone.position.lerp(p.position,1-weight);}
            this.figure.syncAttachments();if(weight>=1)this.blend=undefined;
        }
    }
    private startClip(name:string,semantic:string,blend:boolean){
        if(!sourceClips.has(name))throw new Error('Unknown Golden Bodyfit clip: '+name);
        this.semantic=semantic;
        if(name!==this.clipName){
            this.blend=blend?{time:0,pose:this.figure.skeleton.bones.map(bone=>({bone,rotation:bone.quaternion.clone(),position:bone.position.clone()}))}:undefined;
            this.clipName=name;this.clock=0;
        }
        delete this.root.userData.encounterPose;
    }
    setAnimation(state:MeshyAnimation){this.startClip(goldenClips[state],state,true);}
    setPlaybackRate(rate:number|null){
        if(rate!==null && (!Number.isFinite(rate)||rate<=0))throw new Error('Invalid character playback rate');
        this.playback=rate;
    }
    sampleAnimation(animation:string,time:number){
        const name=goldenClips[animation as MeshyAnimation]??animation;
        const semantic=Object.entries(goldenClips).find(([,clip])=>clip===name)?.[0]??animation;
        this.startClip(name,semantic,false);this.blend=undefined;this.clock=Math.max(0,Math.min(time,this.duration));this.pose();
    }
    hasPresentationClip(name:string){return humanCulturalAnimations.clips.some(c=>c===name) && sourceClips.has(name);}
    playPresentationClip(name:string){
        if(this.disposed || this.semantic==='Death' || !this.hasPresentationClip(name))return false;
        this.startClip(name,'Idle',true);return true;
    }
    stopPresentationClip(){if(!this.hasPresentationClip(this.clipName))return false;this.setAnimation('Idle');return true;}
    update(delta:number){
        if(this.disposed)return;
        delete this.root.userData.encounterPose;
        const elapsed=Math.max(0,delta);if(this.blend)this.blend.time+=elapsed;
        this.clock+=elapsed*(this.playback??this.profile.motion.cadence);
        if(this.clock>=this.duration){
            if(this.hasPresentationClip(this.clipName))this.setAnimation('Idle');
            else if(sourceClips.get(this.clipName)!.once)this.clock=this.duration;
            else this.clock%=this.duration;
        }
        this.pose();
    }
    sampleEncounterPose(request:NativeEncounterPoseRequest){
        if(this.disposed)return false;
        const phase=nativeEncounterPhase(request);
        const action=request.action==='death'?'Death':['strike','spear'].includes(request.action)?'Attack':'Idle';
        const progress=request.action==='spear'?.08*Math.sin(phase*Math.PI):phase;
        this.sampleAnimation(action,progress*sourceClips.get(goldenClips[action])!.duration);
        const joints=this.figure.joints;
        joints.Hips.position.x=0;joints.Hips.position.z=0;
        if(request.action==='brace')joints.Chest.rotateX(-.16*Math.sin(Math.PI*phase));
        if(request.action==='withdraw')joints.Chest.rotateX(-.10);
        if(request.action==='shield' && request.hasShield)joints.UpperArm_L.rotateX(-.42*Math.sin(Math.PI*phase));
        this.figure.syncAttachments();this.root.userData.encounterPose={...request,phase};return true;
    }
    dispose(){if(this.disposed)return;this.disposed=true;this.modules.clear();this.blend=undefined;this.figure.dispose();this.root.clear();}
}
