import * as THREE from 'three';
import catalogue from './game-source/headwear-meshes.json' with { type: 'json' };

// Coordinates are in the native item's fitting frame. The band is the bearing
// part of the crown, above hanging brims and the ends of the helmet straps.
export const HEADWEAR = {
  farmer: { label:'Farmer’s felt cap', band:-.023, bearing:[.086,.082], rise:.62 },
  fisher: { label:'Fisher’s brimmed hat', band:.004, bearing:[.087,.086], rise:.34 },
  hunter: { label:'Hunter’s fur cap', band:-.005, bearing:[.084,.081], rise:.25 },
  smith: { label:'Smith’s leather cap', band:-.012, bearing:[.080,.077], rise:.13 },
  'leather-helmet': { label:'Leather helmet', band:.002, bearing:[.075,.090], rise:.19 },
  'iron-helmet': { label:'Iron-banded helmet', band:.018, bearing:[.094,.095], rise:.29 },
};

export function allowsHeadwear(id,age) {
  const limits=catalogue.items[id]?.supportedAges;
  return Boolean(limits && age>=limits.min && age<=limits.max);
}

export function headwearForOutfit(outfit) {
  if(outfit==='farm-breeches' || outfit==='farm-skirt') return 'farmer';
  return ['fisher','hunter','smith'].includes(outfit)?outfit:'none';
}

const directions=48, turn=Math.PI*2;
const {lerp,clamp,smoothstep}=THREE.MathUtils;
const angles=Array.from({length:directions},(_,i)=>[Math.cos(i*turn/directions),Math.sin(i*turn/directions)]);

// Intersect actual triangle edges with a horizontal plane in the wearing frame.
// The closed skull and the outer shell can both be measured along the same ray.
function section(points,faces,y) {
  const lines=[];
  for(const [a,b,c] of faces) {
    const tri=[points[a],points[b],points[c]], hit=[];
    for(let i=0;i<3;i++){
      const p=tri[i],q=tri[(i+1)%3];
      if((p.y>y)===(q.y>y))continue;
      const t=(y-p.y)/(q.y-p.y);
      hit.push([lerp(p.x,q.x,t),lerp(p.z,q.z,t)]);
    }
    if(hit.length===2)lines.push(hit);
  }
  return lines;
}
function radius(lines,cx,cz,dx,dz) {
  let far=0;
  for(const [[ax,az],[bx,bz]] of lines) {
    const ex=bx-ax,ez=bz-az,det=dx*ez-dz*ex;
    if(Math.abs(det)<1e-10)continue;
    const x=ax-cx,z=az-cz,t=(x*ez-z*ex)/det,u=(x*dz-z*dx)/det;
    if(u>=-1e-7 && u<=1+1e-7 && t>far)far=t;
  }
  return far;
}
function range(values) {return [Math.min(...values),Math.max(...values)];}
function sampleRing(row,angle) {
  const f=((angle/turn+1)%1)*directions,i=Math.floor(f);
  return lerp(row[i],row[(i+1)%directions],f-i);
}
function measureGrid(points,faces,ys,cx,cz) {
  return ys.map(y=>{
    const cut=section(points,faces,y);
    return angles.map(([dx,dz])=>radius(cut,cx,cz,dx,dz));
  });
}
function sampleGrid(rows,ys,y,angle) {
  const f=clamp((y-ys[0])/(ys.at(-1)-ys[0])*(ys.length-1),0,ys.length-1);
  const i=Math.floor(f);
  return lerp(sampleRing(rows[i],angle),sampleRing(rows[Math.min(i+1,rows.length-1)],angle),f-i);
}
function fittedGeometry(study,id) {
  const source=catalogue.items[id],cut=HEADWEAR[id];
  const rotation=new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().fromArray(source.frame));
  const inverse=rotation.clone().invert();
  const top=study.meshes.head.geometry.userData.topology;
  const skull=top.vertices.map(p=>new THREE.Vector3(...p).applyQuaternion(inverse));
  const crown=Math.max(...skull.map(p=>p.y));
  // The actual brow geometry includes the additional height of bushy brows.
  let brow=-Infinity;
  study.meshes.brows.traverse(mesh=>{
    if(!mesh.isMesh)return;
    const pos=mesh.geometry.attributes.position,p=new THREE.Vector3();
    for(let i=0;i<pos.count;i++)brow=Math.max(brow,p.fromBufferAttribute(pos,i).applyQuaternion(inverse).y);
  });
  if(!Number.isFinite(brow)){
    const landmarks=study.meshes.head.geometry.userData.landmarks.brow;
    brow=Math.max(...landmarks.map(p=>new THREE.Vector3(...p).applyQuaternion(inverse).y));
  }
  const band=lerp(brow,crown,.20);
  const bandPoints=section(skull,top.triangles,band).flat();
  const [left,right]=range(bandPoints.map(p=>p[0])),[back,front]=range(bandPoints.map(p=>p[1]));
  const cx=(left+right)/2,cz=(front+back)/2,width=(right-left)/2,depth=(front-back)/2;
  const yValues=source.positions.filter((_,i)=>i%3===1);
  const sx=width*1.043/cut.bearing[0],sz=depth*1.043/cut.bearing[1];
  const sy=(crown-band+cut.rise*width)/(Math.max(...yValues)-cut.band);
  const points=[],faces=[];
  for(let i=0;i<source.positions.length;i+=3) {
    const [x,y,z]=source.positions.slice(i,i+3);
    points.push(new THREE.Vector3(cx+x*sx,band+(y-cut.band)*sy,cz+z*sz));
  }
  for(let i=0;i<source.indices.length;i+=3)faces.push(source.indices.slice(i,i+3));
  const low=band-.50*width,ys=Array.from({length:33},(_,i)=>lerp(low,crown-.001*width,i/32));
  const skin=measureGrid(skull,top.triangles,ys,cx,cz);
  const shell=measureGrid(points,faces,ys,cx,cz);
  // Follow each cross section where the original shell cuts inside the wearer.
  // Leave the native brim, folds, crown and hardware outside that envelope.
  const factors=shell.map((row,h)=>row.map((r,j)=>{
    if(r<width*.18 || ys[h]<band-.16*width || skin[h][j]<width*.07)return 1;
    return clamp((skin[h][j]+width*.052)/r,1,1.65);
  }));
  const eased=factors.map((row,h)=>row.map((s,j)=>{
    let amount=s;
    for(let k=-1;k<=1;k++)for(let d=-1;d<=1;d++) {
      const near=factors[clamp(h+k,0,factors.length-1)][(j+d+directions)%directions];
      amount=Math.max(amount,lerp(s,near,.70));
    }
    return amount;
  }));
  for(const p of points){
    const dx=p.x-cx,dz=p.z-cz,a=Math.atan2(dz,dx);
    let scale=sampleGrid(eased,ys,p.y,a);
    if(p.y<band-.14*width)scale=lerp(1,scale,smoothstep(p.y,band-.32*width,band-.14*width));
    if(p.y>crown)scale=lerp(scale,1,smoothstep(p.y,crown,crown+width*.12));
    p.x=cx+dx*scale;p.z=cz+dz*scale;
  }
  // A sparse triangle can cut across the scalp between two safe vertices.
  // Re-measure the deformed triangles and open the affected meridians together.
  for(let pass=0;pass<2;pass++){
    const fitted=measureGrid(points,faces,ys,cx,cz);
    const gain=angles.map((_,j)=>{
      let scale=1;
      for(let h=0;h<ys.length;h++){
        const r=fitted[h][j],body=skin[h][j];
        if(ys[h]<band-.12*width || r<.75*body || r<width*.20)continue;
        scale=Math.max(scale,(body+.045*width)/r);
      }
      return Math.min(1.14,scale);
    });
    if(Math.max(...gain)<1.001)break;
    const spread=gain.map((s,j)=>Math.max(s,...[-2,-1,1,2].map(d=>lerp(s,gain[(j+d+directions)%directions],1-.08*Math.abs(d)))));
    for(const p of points){
      const dx=p.x-cx,dz=p.z-cz,a=Math.atan2(dz,dx),scale=sampleRing(spread,a);
      p.x=cx+dx*scale;p.z=cz+dz*scale;
    }
  }
  // At the rolled edge a triangle can bridge a longer arc than the crown.
  // Reserve space only on the part of the band within reach of the forehead.
  for(const p of points){
    const dx=p.x-cx,dz=p.z-cz,r=Math.hypot(dx,dz);
    if(r<width*.45)continue;
    const bearing=1-smoothstep(Math.abs(p.y-band),width*.08,width*.39);
    if(!bearing)continue;
    const scalp=sampleGrid(skin,ys,p.y,Math.atan2(dz,dx));
    const contact=1-smoothstep(r-scalp,width*.065,width*.19);
    const scale=1+width*.045*bearing*contact/r;
    p.x=cx+dx*scale;p.z=cz+dz*scale;
  }
  const edge=angles.map((_,j)=>{
    const first=shell.findIndex((r,i)=>r[j]>.78*skin[i][j] && r[j]>width*.44);
    return first===-1?band:clamp(ys[first],low,band+width*.18);
  });
  const geometry=new THREE.BufferGeometry(),colour=new THREE.Color();
  const colours=[];
  for(let i=0;i<source.colors.length;i+=3){
    colour.setRGB(source.colors[i]/255,source.colors[i+1]/255,source.colors[i+2]/255,THREE.SRGBColorSpace);
    colours.push(colour.r,colour.g,colour.b);
  }
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(points.flatMap(p=>p.applyQuaternion(rotation).toArray()),3));
  geometry.setAttribute('color',new THREE.Float32BufferAttribute(colours,3));
  geometry.setIndex(source.indices);geometry.computeVertexNormals();geometry.computeBoundingBox();geometry.computeBoundingSphere();
  function tuck(p){
    p.applyQuaternion(inverse);
    const dx=p.x-cx,dz=p.z-cz,r=Math.hypot(dx,dz),a=Math.atan2(dz,dx),rim=sampleRing(edge,a);
    const blend=smoothstep(p.y,rim-.25*width,rim+.015*width);
    if(blend>0 && r>1e-7){
      const y=Math.min(p.y,crown-.07*width);
      const scalp=sampleGrid(skin,ys,y,a);
      const padding=width*lerp(.020,-.085,smoothstep(y,rim,rim+.10*width));
      const limit=Math.max(0,scalp+padding);
      const factor=lerp(1,Math.min(1,limit/r),blend);
      p.x=cx+dx*factor;p.z=cz+dz*factor;p.y=lerp(p.y,y,blend);
    }
    return p.applyQuaternion(rotation);
  }
  return {geometry,tuck};
}

export function headwearMount(study,age) {
  let active=null,surface='color',override;
  const colour=new THREE.MeshStandardMaterial({vertexColors:true,flatShading:true,roughness:.92,side:THREE.DoubleSide});
  const originals=new Map();
  function remove(){
    if(!active)return;
    active.mesh.removeFromParent();active.mesh.geometry.dispose();
    for(const [mesh,geometry] of originals){mesh.geometry.dispose();mesh.geometry=geometry;}
    originals.clear();active=null;
  }
  function set(id){
    if(id!=='none' && !Object.hasOwn(HEADWEAR,id))throw new RangeError('Unknown headwear');
    if(!allowsHeadwear(id,age))id='none';
    if((active?.id??'none')===id)return;
    remove();
    if(id==='none')return;
    const {geometry,tuck}=fittedGeometry(study,id);
    for(const group of [study.meshes.hair,study.meshes.braid])group.traverse(mesh=>{
      if(!mesh.isMesh)return;
      const source=mesh.geometry,positions=source.attributes.position;
      const p=new THREE.Vector3(),before=new THREE.Vector3(),edited=[];
      let fitted;
      for(let i=0;i<positions.count;i++){
        before.fromBufferAttribute(positions,i);tuck(p.copy(before));
        if(p.distanceToSquared(before)<1e-12)continue;
        fitted??=source.clone();
        fitted.attributes.position.setXYZ(i,p.x,p.y,p.z);edited.push(i);
      }
      if(!fitted)return;
      // Preserve the portrait's authored shading on the visible braid and nape.
      fitted.computeVertexNormals();
      const changed=new Set(edited);
      for(let i=0;i<positions.count;i++)if(!changed.has(i)){
        p.fromBufferAttribute(source.attributes.normal,i);
        fitted.attributes.normal.setXYZ(i,p.x,p.y,p.z);
      }
      const topology=source.userData.topology;
      if(topology)fitted.userData={...source.userData,topology:{...topology,
        vertices:topology.vertices.map(v=>tuck(p.fromArray(v)).toArray())}};
      fitted.computeBoundingBox();fitted.computeBoundingSphere();
      originals.set(mesh,source);mesh.geometry=fitted;
    });
    const data=catalogue.items[id];
    const mesh=new THREE.Mesh(geometry,surface==='color'?colour:override);
    mesh.name=HEADWEAR[id].label;mesh.userData.labRigidHead=true;mesh.castShadow=true;
    mesh.userData.headwearId=id;mesh.userData.gameModule=data.gameId;
    study.root.add(mesh);mesh.updateWorldMatrix(true,false);
    active={id,mesh,stats:{id,gameId:data.gameId,vertices:geometry.attributes.position.count,triangles:geometry.index.count/3}};
  }
  return {
    set,get current(){return active;},
    surface(mode,material){surface=mode;override=material;if(active)active.mesh.material=mode==='color'?colour:material;},
    originalGeometry(){return originals.values();},
    dispose(){remove();colour.dispose();},
  };
}
