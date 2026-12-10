import { BufferGeometry, Color, Float32BufferAttribute, Uint16BufferAttribute, Vector3 } from 'three';

// Each cut is expressed in body rings and fractions of the wearer's leg length.
// Colours use shared vertices within a piece, including the underside of shoes.
export const WARDROBE = Object.freeze({
  field: { label:'Field tunic', sleeves:6, trousers:6, boots:6, hem:.40, cut:'tunic',
    colours:['#827053','#685943','#665645','#473b32','#b4a07c','#8b734f'] },
  fisher: { label:'Fisher', sleeves:6, trousers:6, boots:6, hem:.52, cut:'tunic',
    colours:['#414e56','#37454a','#a39879','#615344','#68767a','#aa9673'] },
  'farm-breeches': { label:'Farmer · breeches', sleeves:3, trousers:3, boots:4, hem:.21, cut:'tunic',
    colours:['#c1ae85','#a18e66','#786042','#564235','#d8caa5','#8b704b'] },
  'farm-skirt': { label:'Farmer · skirt', sleeves:5, trousers:2, boots:6, hem:1.82, cut:'skirt',
    colours:['#c7b898','#a99c7e','#865746','#594538','#b58b61','#8f755b'] },
  hunter: { label:'Hunter', sleeves:5, trousers:6, boots:4, hem:.62, cut:'wrap',
    colours:['#526148','#414e3e','#665d46','#584736','#89896d','#987951'] },
  smith: { label:'Smith', sleeves:3, trousers:6, boots:5, hem:.82, cut:'apron',
    colours:['#58605b','#49534e','#554e42','#473b32','#966a49','#aa8860'] },
  child: { label:'Child’s tunic', sleeves:3, trousers:3, boots:6, hem:.34, cut:'tunic',
    colours:['#a57652','#87684d','#736651','#705747','#c6a579','#917752'] },
});

export function wardrobeForResident({age,sex,occupation,fieldDuty=false}={}) {
  if(fieldDuty && age>=16) return 'field';
  if(age<18) return 'child';
  if(occupation==='farmer') return sex==='female'?'farm-skirt':'farm-breeches';
  return ['fisher','smith','hunter'].includes(occupation)?occupation:'field';
}

const v=(x=0,y=0,z=0)=>new Vector3(x,y,z);
const mix=(a,b,t)=>a+(b-a)*t;
const coord=p=>[p.x,p.y,p.z].map(n=>Math.round(n*1e6)).join('/');

class IndexedCloth {
  constructor() {
    this.vertices=new Map();this.palette=new Map();this.position=[];this.color=[];this.joints=[];this.weights=[];this.index=[];
  }
  vertex({p,j,w},colour){
    const key=[coord(p),j.join('/'),w.map(n=>Math.round(n*1e5)).join('/'),colour].join('|');
    const known=this.vertices.get(key);
    if(known!==undefined)return known;
    const i=this.position.length/3;
    this.vertices.set(key,i);this.position.push(p.x,p.y,p.z);this.joints.push(...j);this.weights.push(...w);
    if(!this.palette.has(colour))this.palette.set(colour,new Color(colour).toArray());
    this.color.push(...this.palette.get(colour));return i;
  }
  triangle(a,b,c,colour){
    const ia=this.vertex(a,colour),ib=this.vertex(b,colour),ic=this.vertex(c,colour);
    if(ia!==ib&&ib!==ic&&ic!==ia)this.index.push(ia,ib,ic);
  }
  quad(a,b,c,d,colour){this.triangle(a,b,c,colour);this.triangle(a,c,d,colour);}
  grid(rows,colour,reverse=false){
    for(let i=0;i<rows.length-1;i++)for(let k=0;k<rows[i].length-1;k++){
      const a=rows[i][k],b=rows[i][k+1],c=rows[i+1][k+1],d=rows[i+1][k];
      const dye=typeof colour==='function'?colour(i,k):colour;
      if(reverse)this.quad(a,d,c,b,dye);else this.quad(a,b,c,d,dye);
    }
  }
  finish(){
    const g=new BufferGeometry();
    g.setAttribute('position',new Float32BufferAttribute(this.position,3));g.setAttribute('color',new Float32BufferAttribute(this.color,3));
    g.setAttribute('skinIndex',new Uint16BufferAttribute(this.joints,4));g.setAttribute('skinWeight',new Float32BufferAttribute(this.weights,4));
    g.setIndex(this.index);g.computeVertexNormals();g.computeBoundingBox();g.computeBoundingSphere();return g;
  }
}

// Keep the original skin and sew the new patterns to the exact collar, shoulder,
// wrist and ankle rings. This table is prepared only if a wardrobe is requested.
export function wardrobeSurface(geometry,fit) {
  const pos=geometry.attributes.position, joints=geometry.attributes.skinIndex,weights=geometry.attributes.skinWeight;
  const points=[], unique=new Map();
  for(let i=0;i<pos.count;i++){
    const p=v().fromBufferAttribute(pos,i),key=coord(p);
    let point=unique.get(key);
    if(!point){
      point={p,key,n:v(),j:[0,1,2,3].map(k=>joints.getComponent(i,k)),w:[0,1,2,3].map(k=>weights.getComponent(i,k))};
      unique.set(key,point);
    }
    points.push(point);
  }
  for(let i=0;i<points.length;i+=3){
    const [a,b,c]=points.slice(i,i+3);
    const n=v().subVectors(b.p,a.p).cross(v().subVectors(c.p,a.p));
    for(const q of [a,b,c])q.n.add(n);
  }
  for(const q of unique.values())q.n.normalize();
  return {geometry,fit,points};
}

function blendPoint(a,b,t){
  if(t<=0)return a;
  if(t>=1)return b;
  const weights=new Map();
  for(const [q,part] of [[a,1-t],[b,t]])for(let k=0;k<4;k++)if(q.w[k]){
    weights.set(q.j[k],(weights.get(q.j[k])??0)+part*q.w[k]);
  }
  const influences=[...weights.entries()].filter(entry=>entry[1]>1e-8);
  const pairs=influences.sort((a,b)=>b[1]-a[1]).slice(0,4).sort((a,b)=>a[0]-b[0]);
  const sum=pairs.reduce((total,entry)=>total+entry[1],0);
  while(pairs.length<4)pairs.push([0,0]);
  return {p:a.p.clone().lerp(b.p,t),j:pairs.map(q=>q[0]),w:pairs.map(q=>q[1]/sum)};
}

// Piece boundaries cut the triangles of the shirt itself. The bib, belt and
// baldric therefore keep a single visible surface even across a bent torso.
function splitPanel(poly,plane){
  const inside=[],outside=[];
  for(let i=0;i<poly.length;i++){
    const a=poly[i],b=poly[(i+1)%poly.length],da=plane(a.p),db=plane(b.p);
    (da>=0?inside:outside).push(a);
    if((da<0)!==(db<0)){
      const hit=blendPoint(a,b,da/(da-db));
      inside.push(hit);outside.push(hit);
    }
  }
  return [inside,outside];
}

function panelCuts(look,a){
  const u=a.fitUnit,waist=a.waist-.016*u,wide=look===WARDROBE.child?.011*u:.017*u;
  const top=a.chest+.28*(a.shoulder-a.chest);
  const front=p=>p.z-.26*a.chestDepth;
  const cuts=[{colour:look.colours[5],planes:[p=>p.y-waist+wide,p=>waist+wide-p.y]}];
  if(look.cut==='skirt')cuts.push({colour:look.colours[2],planes:[p=>waist-wide-p.y]});
  if(look.cut==='apron'||look.cut==='skirt'){
    const half=p=>a.chestHalf*mix(.60,.36,Math.max(0,Math.min(1,(p.y-waist)/(top-waist))));
    cuts.splice(1,0,{colour:look.colours[4],planes:[front,p=>top-p.y,p=>half(p)-p.x,p=>half(p)+p.x]});
    for(const sign of [-1,1]){
      // Two straight edges keep a narrow shoulder strap on the same triangles as the bib.
      const centre=p=>a.chestHalf*(.29+.17*(p.y-top)/(u-top));
      cuts.push({colour:look.colours[4],planes:[front,p=>p.y-top,p=>.058*a.chestHalf+sign*p.x-centre(p),p=>.058*a.chestHalf-sign*p.x+centre(p)]});
    }
  }
  if(look.cut==='wrap'){
    const middle=p=>a.chestHalf*mix(-.58,.65,(p.y-waist)/(top-waist));
    cuts.push({colour:look.colours[5],planes:[front,p=>p.y-waist,p=>top-p.y,p=>.074*a.chestHalf+p.x-middle(p),p=>.074*a.chestHalf-p.x+middle(p)]});
  }
  if(look===WARDROBE.fisher){
    const height=.090*u,bottom=u-height;
    const half=p=>(p.y-bottom)*.24;
    cuts.push({colour:look.colours[1],planes:[front,p=>p.y-bottom,p=>half(p)-p.x,p=>half(p)+p.x]});
  }
  return cuts;
}

function fabricFace(builder,tri,base,cuts){
  let pending=[tri];
  function draw(poly,colour){for(let i=1;i<poly.length-1;i++)builder.triangle(poly[0],poly[i],poly[i+1],colour);}
  for(const {planes,colour} of cuts){
    const remaining=[];
    for(const poly of pending){
      if(planes.some(plane=>poly.every(q=>plane(q.p)<0))){remaining.push(poly);continue;}
      let inside=poly;
      for(const plane of planes){
        const [part,outside]=splitPanel(inside,plane);
        if(outside.length>=3)remaining.push(outside);
        inside=part;
        if(!inside.length)break;
      }
      draw(inside,colour);
    }
    pending=remaining;
  }
  for(const poly of pending)draw(poly,base);
}

function cutSurface(source,look,a) {
  const faces=new Map(),edges=new Map(),outer=new Map();
  const {fit,points}=source,[cloth,shadow,trousers,boot,accent]=look.colours;
  const cuts=panelCuts(look,a);
  const base=(face,colour,ease,region)=>faces.set(face,{colour,ease,region});
  const rows=(key,choose)=>{
    fit.regions[key].forEach((row,r)=>row.forEach((face,k)=>{
      if(face<0)return;
      const style=choose(r,k);
      if(style){base(face,...style,key);base(face+1,...style,key);}
    }));
  };
  rows('torso',r=>[r>=5&&look.cut==='wrap'?shadow:cloth,.008]);
  const [from,to]=fit.clothingVertexRanges.shorts[0];
  for(let i=from;i<to;i+=3)base(i/3,trousers,.009,'pelvis');
  for(const side of ['L','R']){
    rows('arm'+side,r=>r<look.sleeves&&[r===look.sleeves-1?accent:cloth,r===look.sleeves-1?.010:.012]);
    rows('leg'+side,r=>{
      if(r>=look.boots)return [boot,r===look.boots?.014:.011];
      if(r>=look.trousers)return null;
      const ease=look===WARDROBE.fisher && r<4?.028:.012;
      return [trousers,ease];
    });
    const key='foot'+side;
    rows(key,r=>[r===2?'#453a32':boot,.007]);
    const sole=Math.max(...fit.regions[key].at(-1))+2;
    for(let i=sole;i<sole+6;i++)base(i,'#453a32',.007);
  }
  const ease=new Map();
  // A single offset at every seam keeps neighbouring pieces coincident.
  for(const [face,style] of faces){
    for(const p of points.slice(face*3,face*3+3))ease.set(p,Math.max(ease.get(p)??0,style.ease));
  }
  for(const [point,padding] of ease){
    const p=point.p.clone(),n=point.n;
    if(Math.abs(p.y-fit.unit)>1e-5) p.addScaledVector(n,padding*fit.unit);
    p.y=Math.max(source.geometry.boundingBox.min.y,p.y);
    outer.set(point,{...point,p});
  }
  const builder=new IndexedCloth();
  // Inside a closed skirt/tunic keep fabric only from just above its walking
  // vent down. An open-front work apron still has trousers on both sides.
  const liningTop=Math.max(.10*fit.unit,a.hip-look.hem*(a.hip-a.knee))+.035*fit.unit;
  for(const [face,{colour,region}] of faces){
    const t=points.slice(3*face,3*face+3);
    const surface=t.map(p=>outer.get(p));
    if(region==='torso')fabricFace(builder,surface,colour,cuts);
    else if(look.cut!=='apron' && (region==='pelvis'||region==='legL'||region==='legR')){
      const [visible]=splitPanel(surface,p=>liningTop-p.y);
      for(let i=1;i<visible.length-1;i++)builder.triangle(visible[0],visible[i],visible[i+1],colour);
    }else builder.triangle(...surface,colour);
    for(let i=0;i<3;i++){
      const a=t[i],b=t[(i+1)%3],key=a.key<b.key?a.key+'|'+b.key:b.key+'|'+a.key;
      if(edges.has(key))edges.delete(key);else edges.set(key,{a,b,colour});
    }
  }
  for(const {a,b,colour} of edges.values()){
    const oa=outer.get(a),ob=outer.get(b);
    if(a.p.distanceToSquared(oa.p)+b.p.distanceToSquared(ob.p)>1e-12)builder.quad(ob,oa,a,b,colour);
  }
  return {builder,faces,outer};
}

const meanY=row=>row.reduce((sum,q)=>sum+q.p.y,0)/row.length;

// Each half of a hanging garment is supported by the actual rings of its leg.
// Keep a cross section at every skin-weight transition, especially at the knee.
function drape(builder,source,outer,look,a){
  const {fit,points}=source,u=fit.unit;
  const isSkirt=look.cut==='skirt',isApron=look.cut==='apron';
  const thigh=a.hip-a.knee,hem=Math.max(.10*u,a.hip-look.hem*thigh);
  const hip=fit.regions.torso[0].map(face=>outer.get(points[3*face]));
  const limbRows={};
  for(const [side,sign] of [['L',1],['R',-1]]){
    const hipOrder=sign>0?[0,1,2,3,4]:[9,8,7,6,5];
    const hipRow=[blendPoint(hip[9],hip[0],.5),...hipOrder.map(i=>hip[i]),blendPoint(hip[4],hip[5],.5)];
    const section=[hipRow];
    const leg=fit.regions['leg'+side];
    for(let i=1;i<=leg.length;i++){
      const cells=i===leg.length?fit.regions['foot'+side][0]:leg[i];
      const ring=cells.map(face=>points[face*3]);
      const centre=ring.reduce((p,q)=>p.add(q.p),v()).multiplyScalar(1/ring.length);
      const t=Math.max(0,Math.min(1,(a.hip-centre.y)/(a.hip-hem)));
      const width=Math.max(Math.abs(ring[2].p.x-centre.x)+.025*u,a.hipHalf-Math.abs(centre.x)+u*(.02+(isSkirt?.06:.018)*t));
      const depth=Math.max(a.hipDepth*(1.12+.05*t),a.thigh*1.34)+u*.018;
      const row=ring.slice(0,5).map((q,k)=>{
        const offset=q.p.clone().sub(centre),angle=Math.atan2(sign*offset.x,offset.z);
        const p=q.p.clone();
        p.x=centre.x+sign*Math.sin(angle)*Math.max(width,Math.abs(offset.x)+.020*u);
        p.z=centre.z+Math.cos(angle)*Math.max(depth,Math.abs(offset.z)+.020*u);
        return {...q,p};
      });
      const edge=(q,front)=>{
        const p=q.p.clone();p.x=sign*(isSkirt?.022:.012)*u;
        p.z+=(front?1:-1)*.008*u;return {...q,p};
      };
      section.push([edge(row[0],true),...row,edge(row[4],false)]);
      if(meanY(section.at(-1))<=hem)break;
    }
    const last=section.at(-1),before=section.at(-2);
    const t=Math.max(0,Math.min(1,(meanY(before)-hem)/(meanY(before)-meanY(last))));
    const bottom=before.map((q,k)=>blendPoint(q,last[k],t));
    section[section.length-1]=before.map((q,k)=>blendPoint(q,bottom[k],.85));
    section.push(bottom);
    const rows=isApron?section.map(row=>[row[0],row[1],row[2],blendPoint(row[2],row[3],.40)]):section;
    limbRows[side]=rows;
    const [cloth,shadow,skirt,,accent,belt]=look.colours;
    builder.grid(rows,(r,k)=>{
      if(r===rows.length-2)return isApron?belt:shadow;
      if(isSkirt)return k<2?accent:skirt;
      return isApron?accent:cloth;
    },sign>0);
  }
  // A centre pleat closes the opening while the two independently weighted
  // halves separate in a stride. A short vent stays at the bottom of the hem.
  for(const front of (isApron?[true]:[true,false])){
    const section=limbRows.L.map((row,i)=>{
      const left=row[front?0:row.length-1],rightRow=limbRows.R[i],right=rightRow[front?0:rightRow.length-1];
      return [right,left];
    });
    const main=front&&(isApron||isSkirt)?look.colours[4]:isSkirt?look.colours[2]:look.colours[0];
    builder.grid(section.slice(0,-1),main,front);
  }
}

export function buildWardrobe(source,id,a) {
  const look=WARDROBE[id];
  if(!look)throw new RangeError('Unknown wardrobe cut');
  const {builder,faces,outer}=cutSurface(source,look,a);
  drape(builder,source,outer,look,a);
  const geometry=builder.finish();
  geometry.name='Wardrobe '+id;
  geometry.userData.wardrobe={id,bodyFitVersion:source.fit.version};
  const exposed=new BufferGeometry();
  for(const [name,attribute] of Object.entries(source.geometry.attributes))exposed.setAttribute(name,attribute);
  const remaining=[];
  for(let i=0;i<source.points.length;i+=3)if(!faces.has(i/3))remaining.push(i,i+1,i+2);
  exposed.setIndex(remaining);exposed.boundingBox=source.geometry.boundingBox;exposed.boundingSphere=source.geometry.boundingSphere;
  return {id,geometry,exposed,vertices:geometry.attributes.position.count,triangles:geometry.index.count/3};
}
