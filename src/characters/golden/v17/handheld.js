import * as THREE from 'three';
import catalogue from './game-source/handheld-meshes.json' with {type:'json'};
import { SurfaceBuilder } from './geometry.js';
import { fitHand, palmGrip } from './bodyFitSurface.js';
import { paletteTexture } from './paletteTexture.js';

const v=()=>new THREE.Vector3();
const entries=catalogue.items;
const sideFor=part=>part.socket==='socket_hand_L'?'L':'R';
export const HANDHELD=Object.freeze(Object.fromEntries(Object.entries(entries).map(([id,item])=>
  [id,{label:item.label,scope:item.scope,side:sideFor(item.parts[0]),ages:item.supportedAges}])));
export function allowsHandheld(id,age,side){
  const item=HANDHELD[id];
  return Boolean(item && Number.isFinite(age) && (item.side===side || item.scope==='lab-v04') &&
    (!item.ages || age>=item.ages.min && age<=item.ages.max));
}

const assets=new WeakMap();
function acquire(part){
  let asset=assets.get(part);
  if(!asset){
    const geometry=new THREE.BufferGeometry(),positions=part.positions.map((n,i)=>n-part.grip[i%3]);
    geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
    if(part.uvs)geometry.setAttribute('uv',new THREE.Float32BufferAttribute(part.uvs,2));
    if(part.colors && !part.atlas){
      const color=new THREE.Color(),rgb=[];
      for(let i=0;i<part.colors.length;i+=3){
        color.setRGB(part.colors[i]/255,part.colors[i+1]/255,part.colors[i+2]/255,THREE.SRGBColorSpace).toArray(rgb,rgb.length);
      }
      geometry.setAttribute('color',new THREE.Float32BufferAttribute(rgb,3));
    }
    geometry.setIndex(part.indices);
    if(part.normals)geometry.setAttribute('normal',new THREE.Float32BufferAttribute(part.normals,3));
    else geometry.computeVertexNormals();
    geometry.computeBoundingBox();geometry.computeBoundingSphere();
    const pbr=part.pbrAtlas?paletteTexture(part.pbrAtlas,THREE.NoColorSpace):null;
    const material=new THREE.MeshStandardMaterial({name:part.material?.name??part.name,
      map:part.atlas?paletteTexture(part.atlas):null,metalnessMap:pbr,roughnessMap:pbr,
      metalness:part.material?.metalness??0,roughness:part.material?.roughness??.92,
      vertexColors:Boolean(geometry.attributes.color),side:part.material?.doubleSided===false?THREE.FrontSide:THREE.DoubleSide});
    asset={geometry,material,count:0};assets.set(part,asset);
  }
  asset.count++;
  return asset;
}
function release(part){
  const asset=assets.get(part);
  if(--asset.count===0){asset.geometry.dispose();asset.material.map?.dispose();asset.material.roughnessMap?.dispose();asset.material.dispose();assets.delete(part);}
}

function basis(axis,outward){
  const z=outward.clone().projectOnPlane(axis).normalize();
  return new THREE.Matrix4().makeBasis(axis,v().crossVectors(z,axis),z);
}
function geometryForGrip(open,active,a,templates,flipped,posture){
  const g=new THREE.BufferGeometry();
  for(const [name,attr] of Object.entries(open.attributes))g.setAttribute(name,['position','normal'].includes(name)?attr.clone():attr);
  g.setIndex(open.index);g.userData=open.userData;
  const xyz=g.attributes.position,normals=g.attributes.normal;
  for(const [side,{frame}] of Object.entries(active)){
    const t=templates[side],b=new SurfaceBuilder();
    fitHand(b,a,side,t.rim,t.wristSkin,t.handSkin,'#ffffff',frame);
    if(b.positions.length!==3*(t.end-t.start))throw new Error('The gripping hand lost its shared topology.');
    const first=v(),second=v(),third=v(),normal=v();
    for(let i=t.start;i<t.end;i+=3){
      const j=3*(i-t.start),reverse=flipped.has(i/3);
      posture(first.fromArray(b.positions,j));posture(second.fromArray(b.positions,j+(reverse?6:3)));
      posture(third.fromArray(b.positions,j+(reverse?3:6)));
      THREE.Triangle.getNormal(first,second,third,normal);
      [first,second,third].forEach((p,k)=>{xyz.setXYZ(i+k,p.x,p.y,p.z);normals.setXYZ(i+k,normal.x,normal.y,normal.z);});
    }
  }
  g.computeBoundingSphere();g.computeBoundingBox();return g;
}

// Find the rear triangle of the outermost worn layer in bind space. Keep the
// barycentric address so a loaded quiver can follow the same patch in motion.
function backSurface(geometries,x,y){
  let hit=null;
  for(const geometry of geometries){
    const p=geometry.attributes.position,idx=geometry.index?.array;
    for(let k=0;k<(idx?.length??p.count);k+=3){
      const a=idx?idx[k]:k,b=idx?idx[k+1]:k+1,c=idx?idx[k+2]:k+2;
      const ax=p.getX(a),ay=p.getY(a),bx=p.getX(b)-ax,by=p.getY(b)-ay,cx=p.getX(c)-ax,cy=p.getY(c)-ay;
      const det=bx*cy-cx*by;if(Math.abs(det)<1e-10)continue;
      const u=((x-ax)*cy-(y-ay)*cx)/det,w=(bx*(y-ay)-by*(x-ax))/det;
      if(u<0 || w<0 || u+w>1)continue;
      const z=(1-u-w)*p.getZ(a)+u*p.getZ(b)+w*p.getZ(c);
      if(!hit || z<hit.z)hit={geometry,z,index:[a,b,c],bary:[1-u-w,u,w]};
    }
  }
  return hit;
}
function contactWeights(hit,skeleton){
  const {position,skinWeight,skinIndex}=hit.geometry.attributes,influences=new Map();
  hit.index.forEach((index,j)=>{
    for(let k=0;k<4;k++){
      const weight=skinWeight.getComponent(index,k)*hit.bary[j];if(weight<=0)continue;
      const bone=skinIndex.getComponent(index,k);
      const sample=influences.get(bone)??{bone:skeleton.bones[bone],weight:0,local:v()};
      sample.weight+=weight;
      sample.local.addScaledVector(v().fromBufferAttribute(position,index).applyMatrix4(skeleton.boneInverses[bone]),weight);
      influences.set(bone,sample);
    }
  });
  for(const sample of influences.values())sample.local.divideScalar(sample.weight);
  return [...influences.values()];
}
// A rigid quiver can slide sideways over the fabric as the spine bends. Run a
// final depth check at its posed vertices against just the local patch of back.
// Skin each distinct supporting vertex once, even at duplicated fabric seams.
function backClearance(mesh,a,layers,rig){
  const vertices=new Map(),triangles=[];
  for(const g of layers){
    const p=g.attributes.position,idx=g.index?.array,verticesByIndex=new Map();
    function vertex(i){
      if(verticesByIndex.has(i))return verticesByIndex.get(i);
      const skin=contactWeights({geometry:g,index:[i],bary:[1]},rig.skeleton);
      const key=[p.getX(i),p.getY(i),p.getZ(i),...skin.flatMap(s=>[s.bone.name,s.weight])].join('/');
      if(!vertices.has(key))vertices.set(key,{skin,posed:v()});
      const value=vertices.get(key).posed;verticesByIndex.set(i,value);return value;
    }
    for(let i=0;i<(idx?.length??p.count);i+=3){
      const corners=idx?[idx[i],idx[i+1],idx[i+2]]:[i,i+1,i+2];
      if(corners.every(n=>p.getZ(n)>.025) || corners.every(n=>p.getX(n)<-a.shoulderHalf*1.2) ||
        corners.every(n=>p.getX(n)>.12) || corners.every(n=>p.getY(n)<a.hip-.12) || corners.every(n=>p.getY(n)>a.neck+.04))continue;
      triangles.push(corners.map(vertex));
    }
  }
  const unique=new Map(),p=mesh.geometry.attributes.position,index=mesh.geometry.index.array;
  function addProbe(pt){if(pt.z>=0)unique.set(pt.toArray().join('/'),{local:pt,posed:v()});}
  for(let i=0;i<p.count;i++)addProbe(v().fromBufferAttribute(p,i));
  // Long quiver facets span several small armor plates. Also probe the middle
  // and edges of those facets so the plate relief under them is represented.
  for(let i=0;i<index.length;i+=3){
    const [a,b,c]=[index[i],index[i+1],index[i+2]].map(n=>v().fromBufferAttribute(p,n));
    if(Math.max(a.z,b.z,c.z)<0 || Math.max(a.distanceToSquared(b),b.distanceToSquared(c),c.distanceToSquared(a))<.0025)continue;
    addProbe(a.clone().add(b).add(c).divideScalar(3));
    for(const [u,w] of [[a,b],[b,c],[c,a]])addProbe(u.clone().lerp(w,.5));
  }
  const margin=layers.some(g=>g.userData.armor)?.006:.002;
  const shell=[...unique.values()],delta=v();
  return inverseChest=>{
    for(const vert of vertices.values()){
      vert.posed.setScalar(0);
      for(const s of vert.skin)vert.posed.addScaledVector(delta.copy(s.local).applyMatrix4(s.bone.matrixWorld),s.weight);
      vert.posed.applyMatrix4(inverseChest);
    }
    for(const pt of shell)pt.posed.copy(pt.local).applyQuaternion(mesh.quaternion).add(mesh.position);
    let clearance=Infinity;
    for(const [a,b,c] of triangles){
      const bx=b.x-a.x,by=b.y-a.y,cx=c.x-a.x,cy=c.y-a.y,det=bx*cy-cx*by;
      if(Math.abs(det)<1e-10)continue;
      const xmin=Math.min(a.x,b.x,c.x),xmax=Math.max(a.x,b.x,c.x),ymin=Math.min(a.y,b.y,c.y),ymax=Math.max(a.y,b.y,c.y);
      for(const {posed:p} of shell){
        if(p.x<xmin || p.x>xmax || p.y<ymin || p.y>ymax)continue;
        const x=p.x-a.x,y=p.y-a.y,u=(x*cy-y*cx)/det,w=(bx*y-by*x)/det;
        if(u>=0 && w>=0 && u+w<=1)clearance=Math.min(clearance,a.z+(b.z-a.z)*u+(c.z-a.z)*w-p.z);
      }
    }
    return Math.min(0,clearance-margin);
  };
}

function fitQuiver(mesh,a,rig,layers){
  const x=-.55*a.shoulderHalf,y=THREE.MathUtils.lerp(a.chest,a.shoulder,.08),p=mesh.geometry.attributes.position;
  const pads=new Map(),bottom=a.hip-.02,top=a.shoulder;
  for(let i=0;i<p.count;i++){
    const local=v().fromBufferAttribute(p,i),px=x+local.x,py=y+local.y;
    if(Math.abs(px)>.91*a.shoulderHalf || py<bottom || py>top)continue;
    const surface=backSurface(layers,px,py);if(!surface)continue;
    // Sample the forward-facing wall of the quiver in narrow patches. The
    // two most distant supporting heights establish pitch, the rest set depth.
    const stripe=Math.floor((py-bottom)/(top-bottom)*9),column=Math.floor((local.x+.18)/.04);
    const key=stripe+'/'+column,depth=surface.z-local.z;
    if(!pads.has(key) || depth<pads.get(key).depth)pads.set(key,{local,surface,depth,stripe});
  }
  const contacts=[...pads.values()].map(({local,surface,stripe})=>({local,stripe,skin:contactWeights(surface,rig.skeleton),posed:v()}));
  if(contacts.length<2)throw new Error('Insufficient shoulder and waist contact for quiver');
  const belts=[...new Set(contacts.map(c=>c.stripe))].sort((a,b)=>a-b);
  const low=contacts.filter(c=>c.stripe===belts[0]),high=contacts.filter(c=>c.stripe===belts.at(-1));
  function mean(items,key,out){out.setScalar(0);for(const s of items)out.add(s[key]);return out.divideScalar(items.length);}
  const localLow=mean(low,'local',v()),localHigh=mean(high,'local',v());
  const axis=localHigh.clone().sub(localLow).normalize(),mid=localLow.clone().lerp(localHigh,.5);
  const pLow=v(),pHigh=v(),delta=v(),point=v(),inverse=new THREE.Matrix4();
  const checkDepth=backClearance(mesh,a,layers,rig);
  return ()=>{
    inverse.copy(rig.map.Chest.matrixWorld).invert();
    for(const c of contacts){
      c.posed.setScalar(0);
      for(const s of c.skin)c.posed.addScaledVector(point.copy(s.local).applyMatrix4(s.bone.matrixWorld),s.weight);
      c.posed.applyMatrix4(inverse);
    }
    mean(low,'posed',pLow);mean(high,'posed',pHigh);
    mesh.quaternion.setFromUnitVectors(axis,delta.subVectors(pHigh,pLow).normalize());
    mesh.position.copy(pLow).lerp(pHigh,.5).sub(point.copy(mid).applyQuaternion(mesh.quaternion));
    let clearance=Infinity;
    for(const c of contacts){
      point.copy(c.local).applyQuaternion(mesh.quaternion).add(mesh.position);
      clearance=Math.min(clearance,c.posed.z-point.z);
    }
    mesh.position.z+=clearance-.004;mesh.position.z+=checkDepth(inverse);mesh.updateMatrixWorld(true);
  };
}

// The wooden and iron plates have a virtual forearm anchor. A low-poly inner
// loop makes their closed-hand mounting visible. The leather shield keeps its own.
function shieldLoop(frame,plate,side){
  const shaft=frame.across.clone().negate(),outer=frame.front.clone();
  const ray=new THREE.Raycaster(),length=.065,gripRadius=frame.radius;
  // Intersect the actual reduced back surface to seat both ends. Work in a
  // temporary wrist-local frame independent of the current animation time.
  const probe=new THREE.Mesh(plate.geometry);probe.material.side=THREE.DoubleSide;probe.position.copy(plate.position);probe.quaternion.copy(plate.quaternion);probe.updateMatrixWorld();
  const rod=(distance)=>frame.center.clone().addScaledVector(shaft,distance);
  const points=[rod(-length),rod(length)],ends=points.map(p=>{
    ray.set(p,outer);const hit=ray.intersectObject(probe,false)[0];
    return p.clone().addScaledVector(outer,(hit?.distance??.075)+.002);
  });
  probe.material.dispose();
  // A single continuous bent leather strip, broad under the palm, flatter
  // where it joins the shield. The back is visible in the grip inspection.
  const path=[ends[0],points[0].clone().addScaledVector(outer,.018),points[0],points[1],points[1].clone().addScaledVector(outer,.018),ends[1]];
  const xyz=[],index=[],rings=6;
  for(let i=0;i<path.length;i++){
    const tangent=path[Math.min(i+1,path.length-1)].clone().sub(path[Math.max(0,i-1)]).normalize();
    const sideways=frame.down.clone(),normal=v().crossVectors(tangent,sideways).normalize();
    for(let j=0;j<rings;j++){
      const theta=2*Math.PI*j/rings;
      path[i].clone().addScaledVector(sideways,gripRadius*Math.cos(theta)).addScaledVector(normal,gripRadius*.78*Math.sin(theta)).toArray(xyz,xyz.length);
      if(i){const a=(i-1)*rings+j,b=(i-1)*rings+(j+1)%rings;index.push(a,b,a+rings,b,b+rings,a+rings);}
    }
  }
  const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(xyz,3));g.setIndex(index);g.computeVertexNormals();
  const m=new THREE.MeshStandardMaterial({color:'#664733',roughness:1,side:THREE.DoubleSide});
  const mesh=new THREE.Mesh(g,m);mesh.name='Inner shield grip';mesh.userData.part='inner-grip';mesh.userData.socket='socket_hand_'+side;
  return mesh;
}

// The donor stabilizes a carrying arm during locomotion. Solve the same chain
// on each wearer's limb lengths in Chest space. Retain the timing and part of
// the wrist travel of the source clip, with clearance outside the hip and head.
function carryArm(a,rig,side,frame,id){
  const upper=rig.map['UpperArm_'+side],fore=rig.map['Forearm_'+side],hand=rig.map['Hand_'+side];
  const sign=side==='L'?1:-1,arm=fore.position.length(),lower=hand.position.length(),reach=arm+lower;
  const originalUpper=upper.quaternion.clone(),originalFore=originalUpper.clone().multiply(fore.quaternion);
  const upperLink=fore.position.clone().applyQuaternion(originalUpper);
  const foreLink=hand.position.clone().applyQuaternion(originalFore);
  const shoulder=upper.position,raw=upperLink.clone().add(foreLink);
  const limit=THREE.MathUtils.clamp;
  const longShaft=id.includes('spear') || id==='fisher',shield=id.includes('shield');
  const lateral=Math.max(Math.abs(shoulder.x),a.hipHalf*1.14)+(longShaft?.96:shield?.73:id==='v04-sword'?.62:.51)*a.handLength+limit(sign*raw.x,-.14,.20)*.20;
  const aim=v().set(sign*lateral-shoulder.x,
    -.78*reach+limit(raw.y+.78*reach,-.2,.30)*.36,
    .31*reach+limit(raw.z,-.26,.46)*.49);
  const distance=limit(aim.length(),Math.abs(arm-lower)+.002,reach-.003),direction=aim.normalize();
  const along=(arm*arm-lower*lower+distance*distance)/(2*distance);
  const bend=v().set(sign*(shield?-1.15:.43),0,-1).projectOnPlane(direction).normalize();
  const elbow=direction.clone().multiplyScalar(along).addScaledVector(bend,Math.sqrt(Math.max(0,arm*arm-along*along)));
  const lowerAim=direction.clone().multiplyScalar(distance).sub(elbow);
  const align=(from,to,q)=>new THREE.Quaternion().setFromUnitVectors(from.normalize(),to.normalize()).multiply(q);
  const foreWorld=align(foreLink,lowerAim,originalFore);
  upper.quaternion.copy(align(upperLink,elbow,originalUpper));
  fore.quaternion.copy(upper.quaternion).invert().multiply(foreWorld);
  const shaft=frame.axis;
  const pitch=id.includes('spear')?.72:.58;
  const carried=v().set(sign*(longShaft?-.072:.035),pitch+limit(raw.y+.78*reach,-.22,.3)*.10,.78+limit(raw.z,-.25,.4)*.16).normalize();
  const orient=new THREE.Quaternion().setFromUnitVectors(shaft,carried);
  hand.quaternion.copy(foreWorld).invert().multiply(orient);
}

export function handheldMount(a,age,rig,templates,body,posture){
  const selected={R:null,L:null},active={},flipped=new Set(body.userData.bodyFit.reversedTriangles);
  let view='color',override,open=null,gripped=null,shapeKey='',backKey=[],updateBack=null;
  function detach(side){
    const worn=active[side];if(!worn)return;
    worn.meshes.forEach(mesh=>{mesh.removeFromParent();if(mesh.userData.part==='inner-grip'){mesh.geometry.dispose();worn.materials.get(mesh).dispose();}});
    worn.item.parts.forEach(release);if(worn.id==='hunter')updateBack=null;delete active[side];
  }
  function attach(id,side){
    const item=entries[id],sign=side==='L'?1:-1,primary=item.parts[0];
    const shield=primary.mount?.kind==='forearm-backed-shield',modeled=primary.mount?.modeledGrip;
    const target=new THREE.Vector3(sign*.09,.48,.87).normalize();
    const frame=palmGrip(a,side,primary.gripRadius??.016,shield?target.clone().negate():target);
    frame.axis=target;
    const meshes=[],materials=new Map();
    for(const part of item.parts){
      const asset=acquire(part),mesh=new THREE.Mesh(asset.geometry,asset.material);
      const back=part.socket==='socket_back',socket=back?part.socket:'socket_hand_'+side;
      const parent=back?rig.map.Chest:rig.map['Hand_'+side];
      if(!back){
        const nativeAxis=v().fromArray(modeled?.axis??part.axis).normalize();
        if(shield || id==='hunter' || id==='farmer' || id==='fisher'){
          const src=basis(nativeAxis,v().fromArray(part.sourceFront));
          // Keep the fisher's grip and shaft direction while rolling its hanging line below the tip.
          const outward=shield || id==='fisher';
          mesh.quaternion.setFromRotationMatrix(basis(target,frame.front.clone().multiplyScalar(outward?1:-1)).multiply(src.invert()));
        }else mesh.quaternion.setFromUnitVectors(nativeAxis,target);
        mesh.position.copy(frame.center);
        const grip=primary.actualGrip;
        if(grip)mesh.position.sub(v().fromArray(grip).sub(v().fromArray(part.grip)).applyQuaternion(mesh.quaternion));
      }
      mesh.name=part.name;mesh.userData.part=part.role;mesh.userData.socket=socket;
      parent.add(mesh);meshes.push(mesh);materials.set(mesh,asset.material);
    }
    if(shield && !modeled){
      const plate=meshes[0],outer=frame.front.clone();
      // Bring the rear of the plate back from the donor's virtual carry plane
      // to the depth of this wearer's forearm, retaining the native silhouette.
      const nativeBack=primary.mount.rearDepth;
      plate.position.addScaledVector(outer,a.forearm+frame.radius+.018-nativeBack);
      const loop=shieldLoop(frame,plate,side);rig.map['Hand_'+side].add(loop);meshes.push(loop);materials.set(loop,loop.material);
    }
    for(const mesh of meshes){mesh.castShadow=true;mesh.userData.handheldId=id;mesh.userData.gameModule=item.gameId;
      mesh.userData.bodyFitAttachment=true;if(view!=='color')mesh.material=override;}
    const stats={id,gameId:item.gameId,scope:item.scope,hand:side,vertices:meshes.reduce((n,m)=>n+m.geometry.attributes.position.count,0),
      triangles:meshes.reduce((n,m)=>n+m.geometry.index.count/3,0)};
    active[side]={id,item,frame,stats,meshes,materials};backKey=[];
  }
  function setChoice(id,side){
    if(id==='none'){
      if(side)selected[side]=null;else{selected.R=null;selected.L=null;}return;
    }
    const item=HANDHELD[id];if(!item)throw new RangeError('Unknown handheld item');
    side??=item.side;
    if(!['R','L'].includes(side) || (side!==item.side&&item.scope!=='lab-v04'))throw new RangeError('Wrong hand for '+item.label);
    const other=side==='R'?'L':'R';
    if(!allowsHandheld(id,age,side)){selected[side]=null;return;}
    if(selected[other]===id || item.scope==='occupation' && HANDHELD[selected[other]]?.scope==='occupation')selected[other]=null;
    selected[side]=id;
  }
  return {
    choose(id,side){const r=selected.R,l=selected.L;setChoice(id,side);return r!==selected.R || l!==selected.L;},
    pose(mode){
      // Narrative gestures retain their authored arm motion. Normal review,
      // idle and locomotion use the dedicated one-handed carry pose.
      if(!['fit','inspect','idle','walk','Walking','Running','Unsteady_Walk'].includes(mode) && !mode.startsWith('Idle_'))return;
      for(const [side,worn] of Object.entries(active)){
        if(worn.meshes.some(mesh=>mesh.visible))carryArm(a,rig,side,worn.frame,worn.id);
      }
    },
    updateBack(){updateBack?.();},
    gripPosition(side,out){return active[side]?rig.map['Hand_'+side].localToWorld(out.copy(active[side].frame.center)):null;},
    present(enabled,geometry,layers){
      for(const side of ['R','L']){
        const id=enabled?selected[side]:null;
        if((active[side]?.id??null)===id)continue;
        detach(side);if(id)attach(id,side);
      }
      const key=[active.R?.id,active.L?.id].join('/');
      if(geometry!==open || key!==shapeKey){
        gripped?.dispose();gripped=key==='/'?null:geometryForGrip(geometry,active,a,templates,flipped,posture);
        open=geometry;shapeKey=key;
      }
      const quiver=active.L?.meshes.find(m=>m.userData.socket==='socket_back');
      if(quiver && (layers.length!==backKey.length || layers.some((g,i)=>g!==backKey[i]))){
        updateBack=fitQuiver(quiver,a,rig,layers);updateBack();backKey=layers;
      }
      return gripped??geometry;
    },
    get meshes(){return Object.values(active).flatMap(w=>w.meshes);},
    get stats(){return {right:active.R?.stats??null,left:active.L?.stats??null};},
    surface(mode,material){view=mode;override=material;for(const w of Object.values(active))for(const m of w.meshes)m.material=mode==='color'?w.materials.get(m):material;},
    dispose(){detach('R');detach('L');gripped?.dispose();gripped=null;}
  };
}
