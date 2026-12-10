import * as THREE from 'three';
import { paletteTexture } from './paletteTexture.js';
import catalogue from './game-source/armor-meshes.json' with { type:'json' };
import donor from './game-source/armor-donor.json' with { type:'json' };

export const ARMOR = Object.freeze({leather:'Leather body armor',iron:'Iron body armor'});

export function allowsArmor(id,age){
  const range=catalogue.items[id]?.supportedAges;
  return Boolean(range && age>=range.min && age<=range.max);
}

const {lerp,clamp,smoothstep}=THREE.MathUtils;
const v=()=>new THREE.Vector3();

function interval(rows,y){
  let hi=1;
  while(hi<rows.length-1 && rows[hi][0]<y)hi++;
  const lo=hi-1,t=clamp((y-rows[lo][0])/(rows[hi][0]-rows[lo][0]),0,1);
  return {lo:rows[lo],hi:rows[hi],t};
}
function at(rows,y){
  const {lo,hi,t}=interval(rows,y);
  return lo.slice(1).map((n,i)=>lerp(n,hi[i+1],t));
}

// Close the two arm sockets on the fitting cage only. A ray through an open
// armhole must meet the side of the chest, even when the arm swings forwards.
export function armorSurface(rings,skins,body,regions){
  const sections=[],shell=[],shoulders=[];
  const vertices=rings.map((ring,i)=>ring.map(p=>({p,skin:skins[i],n:v()})));
  for(const [row,ring] of rings.entries()){
    const ys=ring.map(p=>p.y), xs=ring.map(p=>p.x), zs=ring.map(p=>p.z);
    const back=Math.min(...zs),front=Math.max(...zs);
    sections.push([ys.reduce((a,b)=>a+b)/ys.length,(Math.max(...xs)-Math.min(...xs))/2,back,front]);
    if(!row)continue;
    for(let i=0;i<ring.length;i++){
      const n=(i+1)%ring.length, a=vertices[row-1][i],b=vertices[row-1][n],c=vertices[row][n],d=vertices[row][i];
      if((row-1+i)%2)shell.push([a,b,d],[b,c,d]);
      else shell.push([a,b,c],[a,c,d]);
    }
  }
  for(const face of shell){
    const n=THREE.Triangle.getNormal(...face.map(q=>q.p),v());
    if(n.dot(v().copy(face[0].p).sub(new THREE.Vector3(0,face[0].p.y,0)))<0)n.negate();
    for(const q of face)q.n.add(n);
  }
  for(const row of vertices)for(const q of row)q.n.normalize();
  for(const row of [0,rings.length-1]){
    for(let i=1;i<rings[row].length-1;i++)shell.push([vertices[row][0],vertices[row][i],vertices[row][i+1]]);
  }
  const attrs=body.attributes;
  for(const name of ['armL','armR']){
    for(const first of regions[name][0])if(first>=0){
      for(const face of [first,first+1])shoulders.push([0,1,2].map(k=>{
        const i=3*face+k;
        return {p:v().fromBufferAttribute(attrs.position,i),n:v().fromBufferAttribute(attrs.normal,i),
          skin:{indices:[0,1,2,3].map(j=>attrs.skinIndex.getComponent(i,j)),weights:[0,1,2,3].map(j=>attrs.skinWeight.getComponent(i,j))}};
      }));
    }
  }
  const ray=new THREE.Ray(),hit=v();
  function support(origin,direction,onShoulder){
    ray.set(origin,direction);
    let distance=-1,triangle,point;
    function project(faces){
      for(const face of faces){
        if(!ray.intersectTriangle(face[0].p,face[1].p,face[2].p,false,hit))continue;
        const d=hit.distanceTo(origin);
        if(d>distance){distance=d;triangle=face;point=hit.clone();}
      }
    }
    project(shell);
    if(onShoulder)project(shoulders);
    if(!triangle)throw new Error('Armor fitting ray missed the torso.');
    const [a,b,c]=triangle.map(q=>q.p);
    const bary=THREE.Triangle.getBarycoord(point,a,b,c,v()).toArray();
    const normal=v(),weights=new Map();
    for(let k=0;k<3;k++){
      const q=triangle[k],s=q.skin;
      normal.addScaledVector(q.n,bary[k]);
      s.indices.forEach((joint,j)=>{if(s.weights[j]>0)weights.set(joint,(weights.get(joint)??0)+s.weights[j]*bary[k]);});
    }
    normal.normalize();if(normal.dot(direction)<0)normal.negate();
    const pairs=[...weights].filter(([,w])=>w>1e-8).sort((a,b)=>b[1]-a[1]).slice(0,4);
    const total=pairs.reduce((sum,p)=>sum+p[1],0);
    while(pairs.length<4)pairs.push([0,0]);
    return {point,normal,joints:pairs.map(p=>p[0]),weights:pairs.map(p=>p[1]/total)};
  }
  return {sections,support,faces:shell.map(face=>face.map(q=>q.p))};
}

// Only torso-supported cloth can lie beneath the vest. A forearm crossing
// the chest in a gesture must remain in front of it.
function clothTorso(geometry){
  if(!geometry)return [];
  const {position,skinIndex,skinWeight}=geometry.attributes,faces=[];
  const point=Array.from({length:position.count},(_,i)=>v().fromBufferAttribute(position,i));
  const indices=geometry.index?.array;
  for(let i=0;i<(indices?.length??position.count);i+=3){
    const tri=[0,1,2].map(j=>indices?indices[i+j]:i+j);
    if(tri.some(k=>{
      let armsOrLegs=0;
      for(let j=0;j<4;j++)if(skinIndex.getComponent(k,j)>4)armsOrLegs+=skinWeight.getComponent(k,j);
      return armsOrLegs>.48;
    }))continue;
    faces.push(tri.map(k=>point[k]));
  }
  return faces;
}
function cutAt(faces,y){
  const segments=[];
  for(let f=0;f<faces.length;f++){
    const face=faces[f],cut=[];
    for(let i=0;i<3;i++){
      const a=face[i],b=face[(i+1)%3];
      if((a.y>y)===(b.y>y))continue;
      const t=(y-a.y)/(b.y-a.y);cut.push([lerp(a.x,b.x,t),lerp(a.z,b.z,t)]);
    }
    if(cut.length===2)segments.push([cut[0],cut[1],f]);
  }
  return segments;
}
function farthest(segments,cz,dx,dz){
  let r=0,face=-1;
  for(const [[ax,az],[bx,bz],k] of segments){
    const ex=bx-ax,ez=bz-az,det=dx*ez-dz*ex;
    if(Math.abs(det)<1e-10)continue;
    const z=az-cz,t=(ax*ez-z*ex)/det,u=(ax*dz-z*dx)/det;
    if(u>=-1e-7 && u<=1+1e-7 && t>r){r=t;face=k;}
  }
  return {r,face};
}

// Test the actual triangles after projecting their corners. A long side
// panel can chord across the curved waist or the top of a flared tunic.
function clearPanels(points,indices,surface,cloth,a){
  const N=64,H=34,turn=2*Math.PI,faces=[];
  for(let i=0;i<indices.length;i+=3)faces.push([points[indices[i]],points[indices[i+1]],points[indices[i+2]]]);
  const lining=surface.faces.concat(clothTorso(cloth));
  const lo=a.hip+.004*a.fitUnit,hi=a.shoulder+.02*a.fitUnit,span=hi-lo;
  const rows=Array.from({length:H},(_,h)=>{
    const y=lerp(lo,hi,h/(H-1)),[,back,front]=at(surface.sections,y);
    return {y,cz:(back+front)/2};
  });
  const dir=Array.from({length:N},(_,j)=>[Math.cos(j*turn/N),Math.sin(j*turn/N)]);
  const body=rows.map(({y,cz})=>{
    const cut=cutAt(lining,y);return dir.map(([dx,dz])=>farthest(cut,cz,dx,dz).r);
  });
  function coord(p){
    const level=clamp((p.y-lo)/span,0,1)*(H-1),[,back,front]=at(surface.sections,p.y);
    const dz=p.z-(back+front)/2,angle=(Math.atan2(dz,p.x)+turn)%turn;
    return {level,sector:angle/turn*N,dz};
  }
  for(let pass=0;pass<3;pass++){
    const field=Array.from({length:H},()=>new Float32Array(N));
    let largest=0;
    function mark(level,sector,amount){
      const h=clamp(Math.round(level),0,H-1),j=(Math.round(sector)+N)%N;
      field[h][j]=Math.max(field[h][j],amount);largest=Math.max(largest,amount);
    }
    rows.forEach(({y,cz},h)=>{
      if(y>lerp(a.chest,a.shoulder,.57))return;
      const cut=cutAt(faces,y);
      dir.forEach(([dx,dz],j)=>{
        const inner=body[h][j],{r,face}=farthest(cut,cz,dx,dz);
        if(!inner || face<0 || r<.72*inner)return;
        const rearHip=cloth?smoothstep(-dz,.45,.86)*(1-smoothstep(y,a.waist,lerp(a.waist,a.chest,.7))):0;
        const slack=a.fitUnit*(.0035+.005*Math.pow(Math.abs(dx),3)+.0075*rearHip);
        const needed=Math.min(.018*a.fitUnit,1.15*(inner+slack-r));
        if(needed<.0005*a.fitUnit)return;
        mark(h,j,needed);
        for(const p of faces[face]){
          const {level,sector}=coord(p);mark(level,sector,needed);
        }
      });
    });
    if(!largest)break;
    const smooth=field.map((row,h)=>row.map((start,j)=>{
      let value=start;
      for(let dh=-3;dh<=3;dh++)for(let dj=-3;dj<=3;dj++){
        const w=Math.max(0,1-Math.hypot(dh*.25,dj*.25));
        value=Math.max(value,field[clamp(h+dh,0,H-1)][(j+dj+N)%N]*w);
      }
      return value;
    }));
    for(const p of points){
      const {level,sector,dz}=coord(p),h=Math.floor(level),j=Math.floor(sector)%N;
      const read=row=>lerp(row[j],row[(j+1)%N],sector-Math.floor(sector));
      const d=lerp(read(smooth[h]),read(smooth[Math.min(h+1,H-1)]),level-h);
      const r=Math.hypot(p.x,dz);if(r===0)continue;
      p.x+=d*p.x/r;p.z+=d*dz/r;
    }
  }
}

// Residents wearing the same vest share its atlas and material. Only their
// geometry and skin bindings depend on the wearer.
const materials=new Map();
function wearMaterial(src){
  let entry=materials.get(src);
  if(!entry){
    const map=paletteTexture(src.atlas);
    entry={material:new THREE.MeshStandardMaterial({map,roughness:.88,side:THREE.DoubleSide}),wearers:0};
    materials.set(src,entry);
  }
  entry.wearers++;
  return entry.material;
}
function releaseMaterial(src){
  const entry=materials.get(src);
  if(--entry.wearers===0){
    entry.material.map.dispose();entry.material.dispose();materials.delete(src);
  }
}

// On the closed back panel, carry the lining with its original outer triangle.
// Independently projecting both layers can put an inside triangle on the outside
// when a long low-poly panel bends around a different torso.
const backBindings=new WeakMap();
function fitBackLining(src,points,joints,weights,unit){
  let lining=backBindings.get(src);
  if(!lining){
    lining=[];
    const native=Array.from({length:src.vertices},(_,i)=>v().fromArray(src.positions,3*i));
    const back=[];
    for(let i=0;i<src.indices.length;i+=3){
      const face=src.indices.slice(i,i+3);
      if(face.every(k=>native[k].z<-.025))back.push(face);
    }
    const ray=new THREE.Ray(v(),new THREE.Vector3(0,0,1)),hit=v();
    for(const [i,p] of native.entries()){
      if(p.z>=-.05)continue;
      ray.origin.set(p.x,p.y,-.35);
      let outer=null,z=p.z;
      for(const face of back){
        const [a,b,c]=face;
        if(ray.intersectTriangle(native[a],native[b],native[c],false,hit) && hit.z<z){
          outer=face;z=hit.z;
        }
      }
      const depth=p.z-z;
      if(!outer || depth<.001 || depth>.045)continue;
      hit.set(p.x,p.y,z);
      const bary=THREE.Triangle.getBarycoord(hit,...outer.map(k=>native[k]),v()).toArray();
      lining.push({i,outer,bary,depth});
    }
    backBindings.set(src,lining);
  }
  const updates=lining.map(({i,outer,bary,depth})=>{
    const point=v(),influence=new Map();
    outer.forEach((k,j)=>{
      point.addScaledVector(points[k],bary[j]);
      for(let slot=0;slot<4;slot++){
        const bone=joints[4*k+slot],w=bary[j]*weights[4*k+slot];
        if(w>0)influence.set(bone,(influence.get(bone)??0)+w);
      }
    });
    point.z+=unit*(depth+.002);
    const skin=[...influence].sort((a,b)=>b[1]-a[1]).slice(0,4);
    return {i,point,skin};
  });
  for(const {i,point,skin} of updates){
    points[i]=point;
    const total=skin.reduce((sum,p)=>sum+p[1],0);
    for(let k=0;k<4;k++){
      joints[4*i+k]=skin[k]?.[0]??0;weights[4*i+k]=(skin[k]?.[1]??0)/total;
    }
  }
}

export function buildArmor(id,surface,a,underlay,cloth){
  const src=catalogue.items[id],g=new THREE.BufferGeometry();
  const levels=[[.92,a.hip+.02*(a.waist-a.hip)],[1.065,a.waist],[1.218,a.chest],
    [1.32,lerp(a.chest,a.shoulder,.55)],[1.442,a.shoulder+a.fitUnit*.010]];
  const points=[],joints=[],weights=[];
  const pad=a.fitUnit*({bare:.0055,base:.0095,wardrobe:.0135}[underlay]);
  const unit=a.fitUnit/1.39;
  for(let i=0;i<src.vertices;i++){
    const x=src.positions[3*i], h=src.positions[3*i+1], z=src.positions[3*i+2];
    const y=at(levels,h)[0],pivotH=Math.min(h,1.218),pivotY=at(levels,pivotH)[0];
    const [nativeW,nBack,nFront]=at(donor.sections,h);
    const [torsoW,back,front]=at(surface.sections,y);
    const centre=(back+front)/2,nCentre=(nBack+nFront)/2;
    const shoulder=smoothstep(h,1.218,1.325);
    const sx=lerp(torsoW/nativeW,a.shoulderHalf/.184,shoulder);
    const sz=lerp((front-back)/(nFront-nBack),a.chestDepth/.145,shoulder);
    const [,baseBack,baseFront]=at(surface.sections,pivotY);
    const origin=new THREE.Vector3(0,pivotY,(baseBack+baseFront)/2);
    const direction=new THREE.Vector3(x*sx,y,centre+(z-nCentre)*sz).sub(origin).normalize();
    const strap=smoothstep(h,1.30,1.37);
    const contact=surface.support(origin,direction,strap>.1 && Math.abs(x)>.55*nativeW);
    const raw=donor.offsets[id][i]-src.clearanceMetres;
    // The projected depth retains panel relief. The native allowance for
    // clothing is replaced by the thickness of the lab's current underlayer.
    const relief=raw<.003?.003*Math.exp(Math.max(-6,raw/.003-1)):.003+.054*Math.tanh((raw-.003)/.054);
    const shape=lerp(.60,1,smoothstep(h,.96,1.06))*(1-.65*strap);
    const p=contact.point.addScaledVector(contact.normal,pad).addScaledVector(direction,unit*shape*relief);
    // Ease at the rear armhole gives the sleeve room at full backswing.
    // It tapers to zero before the shoulder strap and waist.
    if(cloth){
      const side=smoothstep(Math.abs(x)/nativeW,.76,.98);
      const height=smoothstep(h,1.115,1.22)*(1-smoothstep(h,1.26,1.345));
      const rear=1-smoothstep(Math.abs(z-nCentre+.035),.05,.125);
      const ease=side*height*rear;
      p.x+=Math.sign(x)*a.fitUnit*.008*ease;
      p.z-=a.fitUnit*.005*ease;
      p.y+=a.fitUnit*.008*ease;
      // Allow the back of the sleeve to open over the shoulder blade when the
      // arm reaches forwards. Leave the top bearing surface seated.
      const blade=smoothstep(Math.abs(x)/nativeW,.40,.74)
        *smoothstep((nCentre-z)/(nFront-nBack),.08,.32)
        *smoothstep(h,1.08,1.17)*(1-smoothstep(h,1.37,1.425));
      p.x+=Math.sign(x)*a.fitUnit*.007*blade;
      p.z-=a.fitUnit*.009*blade;
      // The sleeve root shares a small part of the upper arm's movement.
      const arm=x>0?6:9;
      let slot=contact.joints.indexOf(arm);
      if(slot<0)slot=contact.weights.indexOf(0);
      if(slot>=0){
        const w=.08*ease;
        contact.weights=contact.weights.map(n=>n*(1-w));
        contact.joints[slot]=arm;contact.weights[slot]+=w;
      }
    }
    points.push(p);joints.push(...contact.joints);weights.push(...contact.weights);
  }
  clearPanels(points,src.indices,surface,cloth,a);
  fitBackLining(src,points,joints,weights,unit);
  // A plate is a rigid piece fitted to this wearer. The surrounding leather
  // keeps the torso and shoulder weights sampled above.
  for(const plate of Object.values(src.rigidPlates??{}))for(const i of plate){
    joints.splice(i*4,4,3,0,0,0);weights.splice(i*4,4,1,0,0,0);
  }
  g.setAttribute('position',new THREE.Float32BufferAttribute(points.flatMap(p=>p.toArray()),3));
  g.setAttribute('skinIndex',new THREE.Uint16BufferAttribute(joints,4));
  g.setAttribute('skinWeight',new THREE.Float32BufferAttribute(weights,4));
  g.setAttribute('uv',new THREE.Float32BufferAttribute(src.uvs,2));
  g.setIndex(src.indices);g.computeVertexNormals();g.computeBoundingBox();g.computeBoundingSphere();
  const material=wearMaterial(src);
  const stats={id,gameId:src.gameId,vertices:g.attributes.position.count,triangles:g.index.count/3};
  g.userData.armor=stats;
  return {geometry:g,material,stats,underlay,cloth,dispose(){g.dispose();releaseMaterial(src);}};
}
