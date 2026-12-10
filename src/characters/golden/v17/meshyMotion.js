import { Quaternion, Vector3 } from 'three';
import bank from './game-source/meshy-motion.json' with { type: 'json' };

export const DEFAULT_MESHY_IDLE='Idle_11';
export const MESHY_CLIPS=bank.clips.map(({name,duration,once,source})=>({name,duration,once,source}));
const catalog=new Map(bank.clips.map(clip=>[clip.name,clip]));
const decoded=new Map();
export const isMeshyClip=name=>catalog.has(name);
const boneNames=bank.bones.map(b=>b.name);

function unpack(text,Type){
  const bytes=Uint8Array.from(atob(text),c=>c.charCodeAt(0));
  return new Type(bytes.buffer);
}
function getClip(name){
  if(!decoded.has(name)){
    const c=catalog.get(name);
    if(!c) throw new RangeError('Unknown Meshy Human clip: '+name);
    const trajectory=unpack(c.trajectory,Float32Array);
    let floor=Infinity;
    for(let i=3;i<trajectory.length;i+=4) floor=Math.min(floor,trajectory[i]);
    decoded.set(name,{duration:c.duration,once:c.once,times:unpack(c.times,Float32Array),trajectory,
      rotations:unpack(c.rotations,Int16Array),floor});
  }
  return decoded.get(name);
}
export const motionKeyTimes=name=>getClip(name).times;
export const motionBoneNames=Object.freeze(boneNames);

function readRotation(values,offset,out){
  return out.set(values[offset],values[offset+1],values[offset+2],values[offset+3]).normalize();
}

// A support point is expressed in its joint's neutral local space. The soles
// are rigidly skinned. For a floor pose also include the body and bare skull.
function supportPoints(body,head,skeleton){
  const result=boneNames.map(()=>[]),seen=new Set(),g=body.geometry.attributes;
  const row=skeleton.bones.map(b=>boneNames.indexOf(b.name));
  for(let i=0;i<g.position.count;i++){
    const p=new Vector3().fromBufferAttribute(g.position,i),key=p.toArray().join('/');
    if(seen.has(key)) continue;
    seen.add(key);
    let slot=0;
    for(let k=1;k<4;k++) if(g.skinWeight.getComponent(i,k)>g.skinWeight.getComponent(i,slot)) slot=k;
    const joint=g.skinIndex.getComponent(i,slot);
    if(row[joint]>=0) result[row[joint]].push(p.applyMatrix4(skeleton.boneInverses[joint]));
  }
  const skull=head.study.meshes.head.geometry.userData.topology.vertices;
  head.study.root.updateMatrix();
  for(const p of skull) result[boneNames.indexOf('Head')].push(new Vector3(...p).applyMatrix4(head.study.root.matrix));
  return result;
}

export function createMeshyPlayer(rig,body,head){
  const bones=boneNames.map(name=>rig.map[name]);
  const parents=bones.map(b=>bones.indexOf(b.parent));
  const rest=bones.map(b=>b.position.clone()),hipHeight=rest[0].y;
  const worlds=bones.map(()=>new Quaternion()),origins=bones.map(()=>new Vector3());
  const align=bank.bones.map(({direction},i)=>{
    if(!direction) return new Quaternion();
    const child=bones.find(b=>b.parent===bones[i]);
    const axis=child?child.position.clone().normalize():new Vector3(0,-1,0);
    return new Quaternion().setFromUnitVectors(axis,new Vector3(...direction));
  });
  const supports=supportPoints(body,head,rig.skeleton);
  const feet=['Foot_L','Foot_R'].map(n=>boneNames.indexOf(n)),all=bones.map((_,i)=>i);
  const rotation=new Quaternion(),vertical=new Vector3(),up=new Vector3(0,1,0);
  let clip,previous,lo=0;
  return function pose(time,name){
    if(previous!==name){clip=getClip(name);previous=name;lo=0;}
    const t=Math.max(0,clip.once?Math.min(time,clip.duration):(time<=clip.duration?time:time%clip.duration));
    // Reuse the current key interval until playback or a scrub leaves it.
    if(t<clip.times[lo] || (lo+1<clip.times.length && clip.times[lo+1]<=t)){
      let left=0,right=clip.times.length;
      while(left+1<right){const mid=(left+right)>>1;if(clip.times[mid]<=t)left=mid;else right=mid;}
      lo=left;
    }
    const hi=Math.min(lo+1,clip.times.length-1);
    const f=hi===lo?0:(t-clip.times[lo])/(clip.times[hi]-clip.times[lo]);
    const at=k=>clip.trajectory[4*lo+k]+f*(clip.trajectory[4*hi+k]-clip.trajectory[4*lo+k]);
    const pelvis=bones[0].position;
    pelvis.copy(rest[0]);
    pelvis.x+=(at(0)-clip.trajectory[0])*hipHeight;
    pelvis.y+=at(1)*hipHeight;
    pelvis.z+=(at(2)-clip.trajectory[2])*hipHeight;
    for(let i=0;i<bones.length;i++){
      const q=worlds[i],parent=parents[i],bone=bones[i];
      readRotation(clip.rotations,(lo*bones.length+i)*4,q);
      readRotation(clip.rotations,(hi*bones.length+i)*4,rotation);
      q.slerp(rotation,f).multiply(align[i]);
      if(parent<0){bone.quaternion.copy(q);origins[i].copy(pelvis);}
      else{
        // Source world rotations already include omitted clavicles and spine joints.
        bone.quaternion.copy(worlds[parent]).invert().multiply(q);
        origins[i].copy(rest[i]).applyQuaternion(worlds[parent]).add(origins[parent]);
      }
    }
    const floorPose=name==='Fall_Dead_from_Abdominal_Injury' || name==='Pull_Radish';
    let lowest=Infinity;
    for(const i of floorPose?all:feet){
      vertical.copy(up).applyQuaternion(rotation.copy(worlds[i]).invert());
      for(const p of supports[i]) lowest=Math.min(lowest,origins[i].y+p.dot(vertical));
    }
    const airborne=name==='Running' || name==='Heavy_Hammer_Swing';
    const clearance=airborne?Math.max(0,at(3)-clip.floor-.015)*hipHeight:0;
    pelvis.y+=clearance-lowest;
  };
}
