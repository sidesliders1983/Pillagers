import {AxesHelper, Bone, Box3, BufferGeometry, Group, Matrix4, Mesh, MeshBasicMaterial, Quaternion, SkinnedMesh, SphereGeometry, Triangle, Vector3} from 'three';
import {CoverageZone, SocketName} from './AttachmentContract';
import {BodyFitAdapter, BodySurface, bodyFitVersion, SurfaceAnchor, NativeBodyIdentity} from './BodyFitAdapter';
import {meshyHumanAssetIdentity} from './MeshyHumanAssetIdentity';
import {meshyNativeRig,meshyRigSignature} from './MeshyNativeRig';
import type {FitDebugOptions} from './CharacterFitSystem';
import type { FacialShapeV1 } from './FacialIdentity';
import type { FacialPresentation } from './NativeFacialGeometry';
const parents:Record<SocketName,string>={socket_head_top:'Head',socket_face:'Head',socket_jaw:'Head',socket_neck:'Neck',socket_back_head:'Head',socket_chest:'Spine2',socket_back:'Spine2',socket_shoulder_L:'LeftShoulder',socket_shoulder_R:'RightShoulder',socket_waist:'Hips',socket_hip_L:'Hips',socket_hip_R:'Hips',socket_hand_L:'LeftHand',socket_hand_R:'RightHand',socket_forearm_L:'LeftForeArm',socket_forearm_R:'RightForeArm'};
/** A topology fingerprint supplements the exact GLB identity, including split render corners. */
export function surfaceTopology(surface: BodySurface) {
 let hash = 2166136261;
 for (const values of [surface.positions, surface.indices])
  for (const value of values) hash = Math.imul(hash ^ Math.round(value * 1e7), 16777619);
 return (hash >>> 0).toString(16).padStart(8, '0');
}
export function nativeRegion(mesh: SkinnedMesh, vertex: number, point: Vector3): CoverageZone {
    // Some original neck vertices are weighted to an arm. Their geometric region
    // must still protect exposed neck skin from the sleeve coverage planes.
    if (point.y > 1.45 && Math.abs(point.x) < 0.16) return 'HEAD';
    if (point.y > 1.365 && point.y <= 1.45 && Math.abs(point.x) < 0.13) return 'NECK';

    const indices = mesh.geometry.getAttribute('skinIndex');
    const weights = mesh.geometry.getAttribute('skinWeight');
    let name = '';
    let largestWeight = -1;
    for (let influence = 0; influence < 4; influence++) {
        const weight = weights.getComponent(vertex, influence);
        if (weight > largestWeight) {
            largestWeight = weight;
            name = mesh.skeleton.bones[indices.getComponent(vertex, influence)].name;
        }
    }

    const side = point.x >= 0 ? 'L' : 'R';
    if (/Foot|Toe/.test(name)) return 'FEET';
    if (/Hand|ForeArm/.test(name)) return `LOWER_ARM_${side}`;
    if (/Arm|Shoulder/.test(name)) return `UPPER_ARM_${side}`;
    if (/UpLeg/.test(name)) return `UPPER_LEG_${side}`;
    if (/Leg/.test(name)) return `LOWER_LEG_${side}`;
    if (/Head|headfront/.test(name)) return 'HEAD';
    if (/Neck/.test(name)) return 'NECK';
    if (/Spine2|Spine1/.test(name)) return 'TORSO_UPPER';
    if (/Spine/.test(name)) return 'TORSO_LOWER';
    return 'PELVIS';
}
const sourceSurfaces=new WeakMap<BufferGeometry,BodySurface>();
// Keep only the six bounds per triangle. Vertex data already belongs to the source surface.
const facetBounds = new WeakMap<BodySurface, Float64Array>();
export function closestSurface(surface: BodySurface, point: Vector3, zones?: readonly CoverageZone[]): SurfaceAnchor {
 const {indices, positions, regions} = surface;
 let bounds = facetBounds.get(surface);
 if (!bounds) {
  bounds = new Float64Array(indices.length * 2);
  for (let i = 0; i < indices.length; i += 3) {
   const a = indices[i] * 3, b = indices[i + 1] * 3, c = indices[i + 2] * 3;
   for (let axis = 0; axis < 3; axis++) {
    bounds[i * 2 + axis] = Math.min(positions[a + axis], positions[b + axis], positions[c + axis]);
    bounds[i * 2 + 3 + axis] = Math.max(positions[a + axis], positions[b + axis], positions[c + axis]);
   }
  }
  facetBounds.set(surface, bounds);
 }
 const triangle = new Triangle(), hit = new Vector3(), q = new Vector3(), bary = new Vector3();
 let best = -1, distance = Infinity;
 for (let i = 0; i < indices.length; i += 3) {
  const a = indices[i], b = indices[i + 1], c = indices[i + 2];
  if (zones && !(zones.includes(regions[a]) && zones.includes(regions[b]) && zones.includes(regions[c]))) continue;
  const offset = i * 2;
  const dx = Math.max(bounds[offset] - point.x, 0, point.x - bounds[offset + 3]);
  const dy = Math.max(bounds[offset + 1] - point.y, 0, point.y - bounds[offset + 4]);
  const dz = Math.max(bounds[offset + 2] - point.z, 0, point.z - bounds[offset + 5]);
  if (dx * dx + dy * dy + dz * dz > distance) continue;
  triangle.a.fromArray(positions, a * 3);
  triangle.b.fromArray(positions, b * 3);
  triangle.c.fromArray(positions, c * 3);
  triangle.closestPointToPoint(point, q);
  const squared = q.distanceToSquared(point);
  if (squared < distance) {
   distance = squared;
   best = i / 3;
   hit.copy(q);
   triangle.getBarycoord(q, bary);
  }
 }
 if(best<0)throw new Error('No body surface in the declared semantic region');
 bary.set(Math.max(0,bary.x),Math.max(0,bary.y),Math.max(0,bary.z));bary.divideScalar(bary.x+bary.y+bary.z);
 return {triangle:best,barycentric:bary.toArray(),offset:point.clone().sub(hit).toArray()};
}
export function anchorPoint(surface:BodySurface,anchor:SurfaceAnchor){
 if(!Number.isInteger(anchor.triangle)||anchor.triangle<0||anchor.triangle>=surface.triangles||anchor.barycentric.length!==3||Math.abs(anchor.barycentric.reduce((a,b)=>a+b,0)-1)>1e-5||anchor.barycentric.some(n=>!Number.isFinite(n)||n<-.00001)||anchor.offset.some(n=>!Number.isFinite(n)))throw new Error('Invalid body triangle correspondence');
 const point=new Vector3();for(let k=0;k<3;k++)point.addScaledVector(new Vector3().fromArray(surface.positions,surface.indices[anchor.triangle*3+k]*3),anchor.barycentric[k]);return point;
}
/** Native Meshy surfaces are captured before DNA/animation; masking never edits them. */
export class MeshyBodyFitAdapter implements BodyFitAdapter {
 facialIdentity?: FacialShapeV1;
 facialPresentation?: FacialPresentation;
 readonly version=bodyFitVersion;readonly body:NativeBodyIdentity;readonly nativeSkeleton;readonly sockets=new Map<SocketName,Group>();readonly debug=new Group();
 readonly modules=new Map<string,Group>();revision=0;readonly sourceGeometry:BufferGeometry;readonly source:BodySurface;readonly encoding:Matrix4;
 private anchors=new Map<SocketName,SurfaceAnchor>();private debugOptions?:FitDebugOptions;private topology:string;
 constructor(readonly mesh:SkinnedMesh,private root:Group,readonly bodyRoot:Group,lod:number,identity?:NativeBodyIdentity){
  if (identity && (identity.id !== 'body/meshy-human' || identity.lod !== lod
      || !/^[a-f0-9]{64}$/.test(identity.sha256) || identity.rigSignature !== meshyRigSignature)) {
      throw new Error('Invalid native body source identity');
  }
  this.nativeSkeleton=mesh.skeleton;this.sourceGeometry=mesh.geometry;
  this.body=identity ? {...identity, ...(identity.provenance ? {provenance: {...identity.provenance}} : {})}
      : {id:'body/meshy-human',sha256:meshyHumanAssetIdentity[lod].sha256,lod,rigSignature:meshyRigSignature};
  root.updateMatrixWorld(true);
  if(mesh.skeleton.bones.length!==meshyNativeRig.length)throw new Error('Meshy native rig identity differs');
  mesh.skeleton.bones.forEach((bone,j)=>{const expected=meshyNativeRig[j];if(bone.name!==expected.name||bone.parent?.name!==expected.parent||bone.matrixWorld.elements.some((v,k)=>Math.abs(v-expected.matrix[k])>1e-5))throw new Error('Meshy native bind frame differs: '+bone.name);});
  // Meshopt stores the body's dequantization in inverse binds. Modules use the
  // very same skeleton by converting their metre positions back to this space.
  this.encoding=mesh.skeleton.bones[0].matrixWorld.clone().multiply(mesh.skeleton.boneInverses[0]);
  let source=sourceSurfaces.get(mesh.geometry);if(!source){
  const positions:number[]=[],regions:CoverageZone[]=[],p=mesh.geometry.getAttribute('position');
  for(let v=0;v<p.count;v++){const point=mesh.getVertexPosition(v,new Vector3());positions.push(...point.toArray());regions.push(nativeRegion(mesh,v,point));}
  const indices=Array.from(mesh.geometry.index!.array);source=Object.freeze({positions:Object.freeze(positions),indices:Object.freeze(indices),regions:Object.freeze(regions),triangles:indices.length/3});sourceSurfaces.set(mesh.geometry,source);}
  this.source=source;this.topology=surfaceTopology(this.source);
  const bounds=new Box3().setFromArray([...this.source.positions]),bonePoint=(name:string)=>mesh.skeleton.bones.find(b=>b.name==='mixamorig'+name)!.getWorldPosition(new Vector3());
  const targets:Record<SocketName,Vector3>={
   socket_head_top:new Vector3(0,bounds.max.y+.01,0),socket_face:bonePoint('Head').add(new Vector3(0,.07,.2)),socket_jaw:bonePoint('Head').add(new Vector3(0,-.04,.17)),socket_back_head:bonePoint('Head').add(new Vector3(0,.07,-.2)),socket_neck:bonePoint('Neck').add(new Vector3(0,0,.2)),
   socket_chest:bonePoint('Spine2').add(new Vector3(0,0,.3)),socket_back:bonePoint('Spine2').add(new Vector3(0,0,-.3)),socket_waist:bonePoint('Hips').add(new Vector3(0,.05,.3)),
   socket_shoulder_L:bonePoint('LeftArm').add(new Vector3(0,.06,.03)),socket_shoulder_R:bonePoint('RightArm').add(new Vector3(0,.06,.03)),
   socket_hip_L:bonePoint('LeftUpLeg').add(new Vector3(.12,0,0)),socket_hip_R:bonePoint('RightUpLeg').add(new Vector3(-.12,0,0)),
   socket_hand_L:bonePoint('LeftHand'),socket_hand_R:bonePoint('RightHand'),socket_forearm_L:bonePoint('LeftForeArm'),socket_forearm_R:bonePoint('RightForeArm')};
  for(const name of Object.keys(parents) as SocketName[]){
   const region:CoverageZone[]=name.includes('head')||name==='socket_face'||name==='socket_jaw'?['HEAD']:name==='socket_neck'?['NECK']:name.includes('hand')||name.includes('forearm')?[name.endsWith('_L')?'LOWER_ARM_L':'LOWER_ARM_R']:name.includes('shoulder')?[name.endsWith('_L')?'UPPER_ARM_L':'UPPER_ARM_R']:name==='socket_waist'||name.includes('hip')?['PELVIS','TORSO_LOWER','UPPER_LEG_L','UPPER_LEG_R']:['TORSO_UPPER'];
   const anchor=closestSurface(this.source,targets[name],region);anchor.offset=[0,0,0];this.anchors.set(name,anchor);
   const socket=new Group();socket.name=name;socket.userData.binding={parent:'mixamorig'+parents[name],mirror:name.endsWith('_L')?name.replace('_L','_R'):name.endsWith('_R')?name.replace('_R','_L'):null,anchor,body:this.body};mesh.skeleton.bones.find(b=>b.name==='mixamorig'+parents[name])!.add(socket);this.sockets.set(name,socket);
  }
  this.debug.name='MeshyFitDebug';this.debug.visible=false;root.add(this.debug);
 }
 surface(state:'source'|'posed'):BodySurface {
  if(state==='source')return this.source;this.root.updateMatrixWorld(true);this.nativeSkeleton.update();
  // Coverage can clip and reindex the rendered geometry. The public posed
  // surface always retains the original vertex and triangle correspondence.
  const renderedGeometry=this.mesh.geometry;
  const positions:number[]=[];
  try {
   this.mesh.geometry=this.sourceGeometry;
   for(let v=0;v<this.source.positions.length/3;v++)
    positions.push(...this.mesh.getVertexPosition(v,new Vector3()).toArray());
  } finally {this.mesh.geometry=renderedGeometry;}
  return {...this.source,positions};
 }
 refit(){
  this.root.updateMatrixWorld(true);
  this.nativeSkeleton.update();
  const renderedGeometry = this.mesh.geometry;
  const point = new Vector3(), corner = new Vector3(), parentRotation = new Quaternion();
  const rootRotation = this.bodyRoot.getWorldQuaternion(new Quaternion());
  try {
   // Each socket only needs the three original vertices supporting its anchor.
   this.mesh.geometry = this.sourceGeometry;
   for (const [name, socket] of this.sockets) {
    const anchor = this.anchors.get(name)!;
    point.set(0, 0, 0);
    for (let i = 0; i < 3; i++) {
     const index = this.source.indices[anchor.triangle * 3 + i];
     point.addScaledVector(this.mesh.getVertexPosition(index, corner), anchor.barycentric[i]);
    }
    socket.parent!.worldToLocal(this.mesh.localToWorld(point));
    socket.position.copy(point);
    socket.quaternion.copy(socket.parent!.getWorldQuaternion(parentRotation).invert().multiply(rootRotation));
    socket.scale.setScalar(1);
   }
  } finally { this.mesh.geometry = renderedGeometry; }
  this.revision++;this.setDebug(this.debugOptions??{sockets:false,landmarks:false,cages:false,coverage:false,bounds:false});
 }
 socketFrame(name:SocketName){const socket=this.sockets.get(name);if(!socket)throw new Error('Unknown Meshy socket');this.root.updateMatrixWorld(true);const matrix=this.root.matrixWorld.clone().invert().multiply(socket.matrixWorld),p=new Vector3(),q=new Quaternion(),s=new Vector3();matrix.decompose(p,q,s);return {position:p.toArray(),quaternion:q.toArray(),scale:s.toArray()};}
 rootForModulesUpdate(){this.root.updateMatrixWorld(true);this.nativeSkeleton.update();}
 get topologySignature(){return this.topology;}
 setDebug(options:FitDebugOptions){
  this.debugOptions={...options};this.debug.visible=Object.values(options).some(Boolean);
  this.debug.traverse(o=>{if((o as Mesh).isMesh){(o as Mesh).geometry.dispose();const m=(o as Mesh).material;for(const x of Array.isArray(m)?m:[m])x.dispose();}});this.debug.clear();
  if(options.sockets||options.landmarks)for(const socket of this.sockets.values()){const marker=new Mesh(new SphereGeometry(.009,6,4),new MeshBasicMaterial({color:0xd45137,depthTest:false}));marker.position.fromArray(this.socketFrame(socket.name as SocketName).position);marker.add(new AxesHelper(.06));this.debug.add(marker);}
  if(options.cages||options.coverage||options.bounds){const posed=this.surface('posed'),inverse=this.root.matrixWorld.clone().invert();const geometry=new BufferGeometry();geometry.setFromPoints(Array.from({length:this.source.positions.length/3},(_,v)=>new Vector3().fromArray(posed.positions,v*3).applyMatrix4(this.mesh.matrixWorld).applyMatrix4(inverse)));geometry.setIndex([...this.source.indices]);const wire=new Mesh(geometry,new MeshBasicMaterial({color:0x41766b,wireframe:true,transparent:true,opacity:.25}));this.debug.add(wire);}
 }
 moduleSnapshot:()=>object=()=>({bindings:[]});
 snapshot(){return {...this.moduleSnapshot(),version:this.version,body:this.body,revision:this.revision,coordinateFrame:{front:'+Z',up:'+Y',origin:'Meshy source bind',scale:this.bodyRoot.scale.toArray(),groundOffset:this.bodyRoot.position.toArray()},rigSignature:meshyRigSignature,topology:this.topology,sockets:Object.fromEntries([...this.sockets.keys()].map(name=>[name,{...this.socketFrame(name),...this.sockets.get(name)!.userData.binding}])),modules:[...this.modules.keys()],runtimeFit:'equip/body-change only'};}
 dispose(){this.setDebug({sockets:false,landmarks:false,cages:false,coverage:false,bounds:false});this.debug.removeFromParent();for(const socket of this.sockets.values())socket.removeFromParent();}
}
