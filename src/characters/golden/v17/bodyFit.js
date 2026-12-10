import * as THREE from 'three';
import { BODY_FIT_VERSION } from './bodyFitDesign.js';
import { HEAD_STUDY_DEFAULT_ID } from './headStudyVariants.js';

const v = () => new THREE.Vector3();
const signOf = region => region === 'torso' || region.endsWith('R') ? 1 : -1;

// Torso and paired limbs have oppositely parameterized rims. Orient the
// welded surface once so that bind normals, exports and clearances point out.
export function orientBodySurface(geometry,frontTriangle) {
  const pos=geometry.attributes.position, edges=new Map(), adjacent=Array.from({length:pos.count/3},()=>[]);
  const keys=Array.from({length:pos.count},(_,i)=>[pos.getX(i),pos.getY(i),pos.getZ(i)].map(n=>Math.round(n*1e6)).join('/'));
  for(let i=0;i<pos.count;i+=3) for(let j=0;j<3;j++){
    const a=keys[i+j],b=keys[i+(j+1)%3],forward=a<b,key=forward?a+'|'+b:b+'|'+a,prior=edges.get(key);
    if(prior) {
      adjacent[i/3].push([prior.face,forward===prior.forward]);
      adjacent[prior.face].push([i/3,forward===prior.forward]);
    }else edges.set(key,{face:i/3,forward});
  }
  const flip=[],stack=[frontTriangle];
  flip[frontTriangle]=false;
  while(stack.length){
    const face=stack.pop();
    for(const [other,same] of adjacent[face]) if(flip[other]===undefined){
      flip[other]=flip[face]!==same;stack.push(other);
    }
  }
  for(let face=0;face<flip.length;face++) if(flip[face]){
    for(const key of ['position','color','skinIndex','skinWeight']){
      const {array,itemSize}=geometry.attributes[key],start=(face*3+1)*itemSize;
      for(let j=start;j<start+itemSize;j++) [array[j],array[j+itemSize]]=[array[j+itemSize],array[j]];
    }
  }
  geometry.computeVertexNormals();
  // Keep the large planes readable while softening their transitions like the
  // portraits. Preserve the hard sole where it meets the ground.
  const normal=geometry.attributes.normal,sums=new Map(),faceNormal=v(),average=v();
  for(let i=0;i<pos.count;i++){
    faceNormal.fromBufferAttribute(normal,i);
    if(faceNormal.y<-.96 && pos.getY(i)<.001) continue;
    if(!sums.has(keys[i])) sums.set(keys[i],v());
    sums.get(keys[i]).add(faceNormal);
  }
  for(let i=0;i<pos.count;i++){
    faceNormal.fromBufferAttribute(normal,i);
    if(sums.has(keys[i]) && !(faceNormal.y<-.96 && pos.getY(i)<.001)){
      average.copy(sums.get(keys[i])).normalize();faceNormal.lerp(average,.84).normalize();
      normal.setXYZ(i,faceNormal.x,faceNormal.y,faceNormal.z);
    }
  }
  return flip;
}

// u runs around a section and v runs towards the next section. Use the same
// diagonal as SurfaceBuilder.loft, so the address names one real skin triangle.
function surfaceAddress(regions,flips,region,row,sector,u=.5,t=.5) {
  const first=regions[region]?.[row]?.[sector];
  if (!Number.isInteger(first) || first<0 || ![u,t].every(n=>Number.isFinite(n)&&n>=0&&n<=1)) {
    throw new RangeError('Outside the body fitting surface');
  }
  let second,weights;
  if ((row+sector)%2) {
    second=u+t>1; weights=second?[1-t,u+t-1,1-u]:[1-u-t,u,t];
  } else {
    second=t>u; weights=second?[1-t,u,t-u]:[1-u,u-t,t];
  }
  const triangle=first+Number(second), reversed=flips[triangle];
  if(reversed) [weights[1],weights[2]]=[weights[2],weights[1]];
  const tangentEdge=second?(reversed?[1,2]:[2,1]):(reversed?[0,2]:[0,1]);
  return {triangle,weights,tangentEdge,tangentSign:signOf(region)*(region==='torso'?1:-1)};
}

// Garments reuse the exact bind vertices and bone weights. Smooth the clearance
// direction across seams, including the shoulder opening and the split pelvis.
function fitGarment(body,coverage,unit,{clearance=.0045,colours={shirt:'#73837d',shorts:'#636e68'}}={},sewNeckline=false) {
  const src=body.geometry, pos=src.attributes.position, corners=pos.count;
  if(!Number.isFinite(clearance) || clearance<0) throw new RangeError('A garment clearance must be finite and nonnegative');
  for(const ranges of Object.values(coverage)) for(const [start,end] of ranges){
    if(!Number.isInteger(start) || !Number.isInteger(end) || start%3 || end%3 || start<0 || start>=end || end>corners)
      throw new RangeError('Garment coverage must contain complete body triangles');
  }
  const point=v(),edge=v(),next=v(),normal=v();
  const keys=Array.from({length:corners},(_,i)=>[pos.getX(i),pos.getY(i),pos.getZ(i)].map(n=>Math.round(n*1e6)).join('/'));
  const sums=new Map();
  for(let i=0;i<corners;i+=3) {
    point.fromBufferAttribute(pos,i);edge.fromBufferAttribute(pos,i+1).sub(point);next.fromBufferAttribute(pos,i+2).sub(point);
    normal.crossVectors(edge,next);
    for(let k=i;k<i+3;k++) {
      if(!sums.has(keys[k])) sums.set(keys[k],v());
      sums.get(keys[k]).add(normal);
    }
  }
  for(const n of sums.values()) n.normalize();
  const xyz=[], normals=[],indices=[],weights=[],colors=[],source=[],covered=new Set();
  const palette=Object.fromEntries(Object.keys(coverage).map(piece=>[piece,new THREE.Color(colours[piece]??'#858b7b')]));
  for(const [piece,ranges] of Object.entries(coverage)) for(const [start,end] of ranges) for(let i=start;i<end;i++) {
    if(covered.has(i)) throw new RangeError('Overlapping garment coverage');
    point.fromBufferAttribute(pos,i);
    // At the open neckline the shirt and neck share their moving edge. The
    // shoulder fabric regains its usual clearance over the next torso band.
    const sewn=sewNeckline && piece==='shirt' && Math.abs(point.y-unit)<1e-6;
    if(!sewn) point.addScaledVector(sums.get(keys[i]),clearance*unit);
    point.y=Math.max(src.boundingBox.min.y,point.y);
    xyz.push(point.x,point.y,point.z); const color=palette[piece]; colors.push(color.r,color.g,color.b);
    normal.fromBufferAttribute(src.attributes.normal,i);normals.push(normal.x,normal.y,normal.z);
    for(let j=0;j<4;j++) {indices.push(src.attributes.skinIndex.getComponent(i,j));weights.push(src.attributes.skinWeight.getComponent(i,j));}
    source.push(i);covered.add(i);
  }
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(xyz,3));
  geometry.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  geometry.setAttribute('skinIndex',new THREE.Uint16BufferAttribute(indices,4));
  geometry.setAttribute('skinWeight',new THREE.Float32BufferAttribute(weights,4));
  geometry.setAttribute('normal',new THREE.Float32BufferAttribute(normals,3));geometry.computeBoundingSphere();
  geometry.userData.bodyVertexIndices=source;
  const uncovered=src.clone();
  uncovered.setIndex(Array.from({length:corners},(_,i)=>i).filter(i=>!covered.has(i)));
  return {geometry,uncovered};
}

// A narrow woven edge at each open seam uses the same vertices and weights.
export function shirtHemTexture(geometry,fit) {
  const {regions,reversedTriangles}=fit,flipped=new Set(reversedTriangles),edge=new Map();
  for(const [region,row,top] of [['torso',0,false],['torso',6,true],['armL',1,true],['armR',1,true],['legL',1,true],['legR',1,true]]){
    for(const first of regions[region][row]) if(first>=0) for(let face=first;face<=first+1;face++){
      const t=face===first?[0,0,1]:[0,1,1];
      if(flipped.has(face)) [t[1],t[2]]=[t[2],t[1]];
      t.forEach((v,j)=>edge.set(face*3+j,top?1-v:v));
    }
  }
  const uv=geometry.userData.bodyVertexIndices.flatMap(i=>[.5,edge.get(i)??.5]);
  geometry.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  const pixels=new Uint8Array(64*4).fill(255);
  for(let y=0;y<9;y++){
    const light=[230,233,235,239,243,221,226,247,253][y];
    pixels.set([light,light,light,255],y*4);
  }
  const map=new THREE.DataTexture(pixels,1,64);
  map.minFilter=map.magFilter=THREE.LinearFilter;map.needsUpdate=true;
  return map;
}

export function createBodyFit(body,root,regions,unit,clothing) {
  const flips=orientBodySurface(body.geometry,regions.torso[2][9]);
  const bind=(region,row,sector,u,t)=>surfaceAddress(regions,flips,region,row,sector,u,t);
  const sockets={
    chest:bind('torso',4,9,.48,.32), leftCollar:bind('torso',5,0,.24,.63),
    rightCollar:bind('torso',5,8,.78,.63), back:bind('torso',4,4,.5,.5),
    belt:bind('torso',1,9,.5,.78), leftHip:bind('torso',0,2,.22,.52), rightHip:bind('torso',0,7,.78,.52),
    leftWrist:bind('armL',5,1,.6,.78),rightWrist:bind('armR',5,1,.6,.78),
    leftShin:bind('legL',4,7,.5,.62),rightShin:bind('legR',4,7,.5,.62),
  };
  body.userData.bodyFit={version:BODY_FIT_VERSION,template:HEAD_STUDY_DEFAULT_ID,unit:'sole-to-neckline',unitLength:unit,
    triangleOrder:'non-indexed bind-position triples',regions,sockets,clothingVertexRanges:clothing,
    reversedTriangles:flips.flatMap((f,i)=>f?[i]:[])};
  const a=v(),b=v(),c=v(),x=v(),y=v(),n=v(),p=v();
  const triangle=[a,b,c];
  const attachments=new Set();
  function sample(address,out,clearance=0,frame=null) {
    const i=address.triangle*3, w=address.weights;
    body.getVertexPosition(i,a);body.getVertexPosition(i+1,b);body.getVertexPosition(i+2,c);
    out.copy(a).multiplyScalar(w[0]).addScaledVector(b,w[1]).addScaledVector(c,w[2]);
    x.subVectors(b,a);y.subVectors(c,a);
    n.crossVectors(x,y).normalize();
    out.addScaledVector(n,clearance*unit);
    if(frame){
      x.subVectors(triangle[address.tangentEdge[1]],triangle[address.tangentEdge[0]]).normalize().multiplyScalar(address.tangentSign);
      y.crossVectors(n,x).normalize();x.crossVectors(y,n).normalize();
      frame.makeBasis(x,y,n).setPosition(out);
    }
    return out;
  }
  function frameAt(address,out=new THREE.Matrix4(),clearance=0) {
    sample(address,p,clearance,out);
    return out;
  }
  function attach(object,name,clearance=0) {
    const address=typeof name==='string'?sockets[name]:name;
    if(!address) throw new RangeError('Unknown body socket');
    const holder=new THREE.Group();holder.name=typeof name==='string'?name:'Surface attachment';
    holder.matrixAutoUpdate=false;holder.add(object);root.add(holder);
    const item={object,holder,address,clearance};attachments.add(item);
    frameAt(address,holder.matrix,clearance);holder.updateMatrixWorld(true);
    return ()=>{attachments.delete(item);holder.remove(object);holder.removeFromParent();};
  }
  return {version:BODY_FIT_VERSION,unit,regions,sockets,clothingVertexRanges:clothing,bind,sample,frameAt,attach,
    makeGarment:(coverage=clothing,options)=>fitGarment(body,coverage,unit,options,coverage===clothing),
    update(){
      for(const {object,holder,address,clearance} of attachments) if(object.visible) {
        frameAt(address,holder.matrix,clearance);holder.updateMatrixWorld(true);
      }
    }};
}

export function cloakPin(unit) {
  const points=[],colors=[];
  const bronze=new THREE.Color('#b78244'),inset=new THREE.Color('#395b59');
  const radius=.027*unit;
  function vertex(r,t,z){return [r*radius*Math.cos(t),r*radius*Math.sin(t),z*radius];}
  function face(p,q,r,color){points.push(...p,...q,...r);for(let i=0;i<3;i++)colors.push(color.r,color.g,color.b);}
  for(let i=0;i<12;i++){
    const a=i*Math.PI/6,b=(i+1)*Math.PI/6;
    face(vertex(1,a,0),vertex(1,b,0),vertex(.78,b,.15),bronze);
    face(vertex(1,a,0),vertex(.78,b,.15),vertex(.78,a,.15),bronze);
    face(vertex(.78,a,.15),vertex(.78,b,.15),vertex(0,0,.31),inset);
  }
  face(vertex(.82,.6,.24),vertex(.72,3.8,.22),vertex(.78,4,.28),bronze);
  const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(points,3));
  g.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));g.computeVertexNormals();return g;
}

// Each tapered strand follows three points on the actual forearm, including
// their distinct skin weights on either side of the elbow.
export function forearmHair(fit,colour,seed) {
  const anchors=[],colors=[];
  const tint=new THREE.Color(colour).lerp(new THREE.Color('#aa8063'),.45);
  for(const side of ['L','R']) for(const row of [3,4]) for(const sector of [0,1,6,7]) for(let i=0;i<5;i++){
    const noise=Math.sin(seed*.03+i*31+sector*7+row)*.045;
    const u=.13+.16*i+noise,t=.14+.25*((i+sector)%3)+noise;
    for(const [du,dt] of [[0,0],[.035,.007],[.095,.20]]){
      anchors.push(fit.bind('arm'+side,row,sector,u+du,t+dt));colors.push(tint.r,tint.g,tint.b);
    }
  }
  const geometry=new THREE.BufferGeometry(),pos=new THREE.Float32BufferAttribute(new Float32Array(anchors.length*3),3);
  pos.setUsage(THREE.DynamicDrawUsage);geometry.setAttribute('position',pos);
  geometry.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  const p=v();
  function update(){
    anchors.forEach((address,i)=>{fit.sample(address,p,.0012);pos.setXYZ(i,p.x,p.y,p.z);});
    pos.needsUpdate=true;geometry.computeVertexNormals();geometry.computeBoundingSphere();
  }
  return {geometry,update};
}
