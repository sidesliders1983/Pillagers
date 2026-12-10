import { headSurface } from './headStudySurface.js';

/**
 * Shared procedural hair construction for the FjordSide head study.
 * Pure construction data: +Y up, +Z face, braid on anatomical right (-X).
 * Every named mass is a closed triangle shell. Locks overlap a recessed
 * support scalp, and the plait strands overlap a continuous tapered core.
 */

const COPPER = '#b65329';
const SHADOW = '#a64a25';
const CREST = '#bd572b';
const add = (a,b) => a.map((v,i)=>v+b[i]);
const sub = (a,b) => a.map((v,i)=>v-b[i]);
const scale = (a,s) => a.map(v=>v*s);
const dot = (a,b) => a.reduce((n,v,i)=>n+v*b[i],0);
const cross = (a,b) => [a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const unit = a => scale(a,1/Math.hypot(...a));
const mix = (a,b,t) => a.map((v,i)=>v+(b[i]-v)*t);

function orientShell(vertices,triangles) {
  const volume=triangles.reduce((sum,[a,b,c])=>sum+dot(vertices[a],cross(vertices[b],vertices[c]))/6,0);
  return volume<0?triangles.map(([a,b,c])=>[a,c,b]):triangles;
}

function shell(name,vertices,triangles,colour) {
  return {name,vertices,triangles:orientShell(vertices,triangles),colour};
}

/** Slightly inset foundation; the larger directional locks define its outline. */
function scalp() {
  const vertices=[],triangles=[],count=24;
  for(let row=0;row<3;row++)for(let i=0;i<count;i++) {
    const theta=i/count*Math.PI*2,s=Math.sin(theta),c=Math.cos(theta);
    if(row===0) {
      // The boundary clears the forehead, passes above the ears, then descends
      // to the nape. Asymmetry belongs to the actual volume, not face colours.
      const y=1.43+.75*c+.05*Math.max(s,0)-.03*Math.min(s,0)
        -.43*Math.pow(Math.max(-c,0),.55);
      vertices.push([s*(1.18+.04*Math.max(-s,0)),y,c*1.015-.105]);
    } else if(row===1) {
      vertices.push([s*1.19-.015,2.35+.19*c+.025*s,c*.94-.09]);
    } else {
      vertices.push([s*.75+.035,2.77+.025*c+.035*s,c*.61-.075]);
    }
  }
  for(let row=0;row<2;row++)for(let i=0;i<count;i++) {
    const a=row*count+i,b=row*count+(i+1)%count,c=(row+1)*count+(i+1)%count,d=(row+1)*count+i;
    if((i+row)%2)triangles.push([a,b,d],[b,c,d]);
    else triangles.push([a,b,c],[a,c,d]);
  }
  const crown=vertices.push([.12,2.91,-.055])-1;
  const inside=vertices.push([0,1.74,-.12])-1;
  for(let i=0;i<count;i++) {
    const next=(i+1)%count;
    triangles.push([2*count+i,2*count+next,crown],[next,i,inside]);
  }
  return shell('Recessed continuous hair foundation',vertices,triangles,SHADOW);
}

function catmull(a,b,c,d,t) {
  const t2=t*t,t3=t2*t;
  return b.map((v,i)=>.5*((2*v)+(-a[i]+c[i])*t+
    (2*a[i]-5*v+4*c[i]-d[i])*t2+(-a[i]+3*v-3*c[i]+d[i])*t3));
}

/**
 * Each node is [x,y,z, halfWidth, outerDepth, innerDepth, nx,ny,nz].
 * A broad flattened cross-section follows the directional flow. The outward
 * axis follows the scalp so a lock stays a ribbon-shaped volume, not a tube.
 */
function sweptLock(name,nodes,colour,{samples=2,sides=8}={}) {
  const sections=[];
  for(let i=0;i<nodes.length-1;i++)for(let j=0;j<samples;j++) {
    const t=j/samples;
    const position=catmull((nodes[i-1]??nodes[i]).slice(0,3),nodes[i].slice(0,3),
      nodes[i+1].slice(0,3),(nodes[i+2]??nodes[i+1]).slice(0,3),t);
    sections.push([...position,...mix(nodes[i].slice(3),nodes[i+1].slice(3),t)]);
  }
  sections.push(nodes.at(-1));
  const vertices=[],triangles=[];
  let previousWidth;
  sections.forEach((s,i)=>{
    const position=s.slice(0,3);
    const tangent=unit(sub((sections[i+1]??s).slice(0,3),(sections[i-1]??s).slice(0,3)));
    let width=unit(cross(unit(s.slice(6,9)),tangent));
    if(previousWidth&&dot(width,previousWidth)<0)width=scale(width,-1);
    const normal=unit(cross(tangent,width));
    // The width sign is made continuous; keep the outer bulge on the outside.
    const outward=dot(normal,s.slice(6,9))<0?scale(normal,-1):normal;
    previousWidth=width;
    for(let j=0;j<sides;j++) {
      const angle=j/sides*Math.PI*2,c=Math.cos(angle);
      const height=c>=0?s[4]:s[5];
      vertices.push(add(position,add(scale(width,Math.sin(angle)*s[3]),scale(outward,c*height))));
    }
  });
  for(let row=0;row<sections.length-1;row++)for(let j=0;j<sides;j++) {
    const a=row*sides+j,b=row*sides+(j+1)%sides,c=(row+1)*sides+(j+1)%sides,d=(row+1)*sides+j;
    if((j+row)%2)triangles.push([a,b,d],[b,c,d]);
    else triangles.push([a,b,c],[a,c,d]);
  }
  const first=vertices.push(sections[0].slice(0,3))-1;
  const last=vertices.push(sections.at(-1).slice(0,3))-1;
  const end=(sections.length-1)*sides;
  for(let j=0;j<sides;j++) {
    const next=(j+1)%sides;
    triangles.push([next,j,first],[end+j,end+next,last]);
  }
  return shell(name,vertices,triangles,colour);
}

function hairLocks() {
  return [
    // The lowest sweep is the prominent, thick wave over the forehead.
    sweptLock('Broad forehead sweep',[
      [.43,2.35,.86,.10,.10,.07, .15,.45,1],
      [.13,2.58,.91,.29,.21,.13, 0,.50,1],
      [-.44,2.50,.86,.35,.23,.15, -.30,.45,1],
      [-.91,2.19,.58,.34,.23,.15, -.75,.25,.80],
      [-1.12,1.79,.16,.28,.25,.14, -1,.08,.28],
      [-1.10,1.37,-.40,.17,.15,.13, -1,.04,-.30],
      [-1.04,1.16,-.64,.07,.07,.07, -.9,.05,-.5],
    ],CREST),
    sweptLock('Raised swept crown',[
      [.47,2.48,.68,.10,.12,.08, .35,.65,.90],
      [.24,2.82,.55,.29,.23,.15, .12,1,.40],
      [-.30,2.88,.27,.36,.25,.16, -.25,1,.15],
      [-.82,2.64,-.02,.36,.22,.16, -.65,.75,.05],
      [-1.11,2.19,-.37,.29,.25,.15, -1,.35,-.20],
      [-1.11,1.61,-.62,.21,.17,.13, -.95,.08,-.40],
      [-1.02,1.15,-.69,.06,.07,.06, -.9,0,-.50],
    ],COPPER),
    sweptLock('Upper rear sweep',[
      [.45,2.66,.25,.08,.10,.07, .25,1,.15],
      [.18,2.87,-.08,.27,.23,.16, 0,1,-.15],
      [-.37,2.72,-.49,.33,.23,.16, -.35,.85,-.45],
      [-.88,2.30,-.76,.32,.20,.15, -.75,.4,-.65],
      [-1.03,1.71,-.79,.24,.18,.14, -.85,.10,-.60],
      [-1.02,1.12,-.69,.07,.08,.07, -.95,0,-.4],
    ],CREST),
    sweptLock('Rear crown flow',[
      [.52,2.63,-.16,.09,.10,.07, .30,1,-.20],
      [.35,2.76,-.48,.25,.21,.15, .10,.85,-.55],
      [-.15,2.48,-.86,.31,.22,.16, -.10,.55,-1],
      [-.59,1.96,-1.00,.31,.21,.16, -.35,.20,-1],
      [-.87,1.36,-.87,.22,.17,.14, -.60,.06,-.85],
      [-1.02,1.03,-.68,.06,.07,.06, -.95,0,-.45],
    ],COPPER),
    // Short side of the part: two broad masses wrap around the opposite ear.
    sweptLock('Short temple sweep',[
      [.44,2.36,.86,.07,.09,.07, .20,.4,1],
      [.84,2.35,.63,.25,.20,.14, .70,.35,.75],
      [1.12,1.96,.21,.27,.20,.15, 1,.15,.25],
      [1.15,1.43,-.28,.25,.18,.14, 1,.03,-.30],
      [.92,.85,-.70,.25,.18,.14, .70,.05,-.75],
      [.40,.46,-.96,.25,.18,.14, .30,.05,-1],
      [-.36,.44,-.94,.25,.18,.14, -.35,.03,-1],
      [-.91,.73,-.73,.19,.16,.12, -.75,.03,-.65],
      [-1.10,1.05,-.61,.07,.08,.06, -.95,0,-.4],
    ],COPPER),
    sweptLock('Full outer side and nape sweep',[
      [.48,2.64,.45,.08,.10,.07, .50,.75,.55],
      [.86,2.53,.14,.26,.23,.15, .75,.60,.10],
      [1.12,2.16,-.30,.29,.23,.16, 1,.30,-.30],
      [1.06,1.65,-.69,.30,.22,.16, .80,.08,-.70],
      [.65,1.21,-.98,.29,.20,.15, .45,.05,-1],
      [.02,1.06,-1.07,.26,.19,.15, 0,.02,-1],
      [-.62,1.07,-.92,.20,.16,.13, -.5,.03,-.85],
      [-1.03,1.13,-.65,.06,.07,.06, -.95,0,-.4],
    ],CREST),
    sweptLock('Back part sweep',[
      [.48,2.67,.08,.08,.10,.07, .35,1,0],
      [.79,2.53,-.35,.24,.20,.15, .60,.65,-.50],
      [.84,2.15,-.77,.27,.21,.16, .55,.30,-.85],
      [.48,1.67,-1.04,.28,.20,.15, .25,.08,-1],
      [-.12,1.45,-1.07,.25,.18,.14, -.10,.03,-1],
      [-.67,1.31,-.91,.18,.16,.12, -.50,.05,-.85],
      [-1.04,1.16,-.66,.06,.07,.06, -.95,0,-.40],
    ],COPPER),
  ];
}

function braidAxis(t) {
  return [-1.22-.10*Math.sin(Math.PI*t)+.015*t,1.48-2.02*t,-.58+.49*t];
}

function braidMeshes() {
  const coreNodes=[];
  for(let i=0;i<=8;i++) {
    const t=i/8,p=braidAxis(t);
    const taper=1-.50*t;
    coreNodes.push([...p,.330*taper,.300*taper,.300*taper,0,0,1]);
  }
  const meshes=[sweptLock('Continuous plait core',coreNodes,SHADOW,{samples:1,sides:8})];
  // Three continuous strands cross at different depths. The core fills the
  // centre while the crossings provide the broad alternating diagonal lobes.
  for(let strand=0;strand<3;strand++) {
    const nodes=[];
    for(let i=0;i<=24;i++) {
      const t=i/24,theta=strand*Math.PI*2/3+t*Math.PI*2.20;
      const p=braidAxis(t),taper=1-.50*t;
      const radius=.23*taper;
      const endScale=i===0?.60:i===24?.42:1;
      const thickness=.225*taper*endScale;
      nodes.push([p[0]+Math.sin(theta)*radius,p[1],p[2]+Math.cos(theta)*radius,
        thickness,thickness*.95,thickness*.95,Math.sin(theta),0,Math.cos(theta)]);
    }
    meshes.push(sweptLock(`Interwoven plait strand ${strand+1}`,nodes,strand===1?CREST:COPPER,{samples:1,sides:8}));
  }
  meshes.push(sweptLock('Tapered plait end',[
    [-1.215,-.40,-.130,.205,.17,.17,0,0,1],
    [-1.205,-.55,-.075,.145,.12,.12,0,0,1],
    [-1.19,-.69,-.035,.025,.025,.025,0,0,1],
  ],COPPER,{samples:1,sides:8}));
  return meshes;
}

const clamp = (value,min,max) => Math.max(min,Math.min(max,value));
const smooth = (a,b,value) => {const t=clamp((value-a)/(b-a),0,1);return t*t*(3-2*t);};

// Colour preserves the authored relation between dark foundation and raised
// locks. The neutral copper recipe is bit-for-bit the original palette.
function tintColour(source,colour) {
  if(!colour||colour.toLowerCase()===COPPER)return source;
  const rgb=hex=>hex.slice(1).match(/../g).map(channel=>parseInt(channel,16));
  const target=rgb(colour),base=rgb(COPPER),tone=rgb(source);
  return '#'+target.map((v,i)=>Math.round(clamp(v*tone[i]/base[i],0,255)).toString(16).padStart(2,'0')).join('');
}

/** A gathered coil uses the same closed eight-sided swept-lock primitive. */
function gatheredCoil(style) {
  const compact=style==='gathered',centre=[compact?.08:.04,compact?.76:.84,-1.13];
  const width=compact?.53:.47,height=compact?.47:.37;
  const nodes=[];
  for(let i=0;i<=18;i++) {
    const t=i/18,angle=t*Math.PI*4.25;
    const radius=.92-.33*t;
    nodes.push([centre[0]+Math.sin(angle)*width*radius,
      centre[1]+Math.cos(angle)*height*radius,centre[2]-.16-.12*Math.sin(Math.PI*t),
      .20-.045*t,.18,.18,0,0,-1]);
  }
  return [sweptLock('Gathered continuous coil',nodes,COPPER,{samples:1,sides:8}),
    sweptLock('Gathered nape foundation',[
      [0,1.08,-1.05,.34,.25,.22,0,0,-1],
      [0,.82,-1.17,.40,.29,.26,0,0,-1],
      [0,.56,-1.11,.22,.18,.16,0,0,-1],
    ],SHADOW,{samples:2,sides:8})];
}

function tiedTail() {
  const tail=braidMeshes();
  // Reposition a shared plait from the side to a short central back tie. The
  // affine positive-determinant mapping keeps its woven topology intact.
  return tail.map(data=>({...data,name:'Rear '+data.name.toLowerCase(),
    vertices:data.vertices.map(([x,y,z])=>[(x+1.24)*.72,(y-1.48)*.62+1.22,(z+.58)*.42-1.18])}));
}

// Balding and gathered styles share a band of swept hair around the sides
// and occiput. Its frontal boundary climbs over the temples to leave the
// skin of the dome exposed. The guide widths overlap along their length.
function occipitalLocks(style) {
  const gathered=style==='gathered';
  const paths=[
    [[.03,2.64,-.25],[.33,2.64,-.34],[.60,2.49,-.55],[.76,2.20,-.77],[.65,1.75,-.91],[.36,1.18,-1.00],[.10,.85,-1.00]],
    [[.32,2.58,-.02],[.64,2.49,-.13],[.86,2.32,-.37],[1.00,2.01,-.59],[.98,1.64,-.72],[.72,1.22,-.91],[.37,.85,-1.00]],
    [[.65,2.34,.26],[.84,2.29,.17],[1.00,2.15,-.04],[1.10,1.90,-.35],[1.09,1.55,-.56],[.91,1.17,-.76],[.54,.80,-.93]],
    [[.91,1.86,.34],[1.03,1.92,.23],[1.115,1.84,.01],[1.15,1.62,-.25],[1.13,1.32,-.43],[.91,.98,-.69],[.56,.72,-.90]],
    [[1.03,1.47,.19],[1.10,1.56,.08],[1.16,1.49,-.14],[1.16,1.31,-.34],[1.03,1.07,-.57],[.84,.84,-.76],[.40,.64,-.91]],
  ];
  const pieces=[];
  for(const sign of [-1,1]) for(const [band,path] of paths.entries()) {
    const nodes=path.map(([x,y,z],i)=>{
      const t=i/(path.length-1), arch=Math.sin(Math.PI*t);
      const forward=gathered?.28*(1-t):0;
      const normal=unit([sign*x,Math.max(0,y-1.65),z]);
      return [sign*x,y+(gathered?.09:0)*(1-t),z+forward,
        (.185+.082*arch)*(i===0?.73:1),.115+.07*arch,.17,...normal];
    });
    const start=nodes[0];
    nodes.unshift([start[0]*.95,1.60+(start[1]-1.60)*.94,start[2]+.055,
      .038,.027,.045,...start.slice(6)]);
    pieces.push(sweptLock(`Occipital sweep ${sign<0?'left':'right'} ${band+1}`,nodes,band%2?CREST:COPPER));
  }
  return pieces;
}

function reshapeHair([x,y,z],style,volume) {
  // Recess the hairline beneath the swept locks and lift the crest. Its
  // asymmetry follows the existing part, avoiding a level cap across the brow.
  const front=smooth(.30,.88,z), crest=smooth(2.35,2.95,y);
  let px=x,py=y+.16*crest*(.70+.30*front),pz=z;
  if (y<2.40) {
    const boundary=front*smooth(1.65,2.18,y)*(1-smooth(2.20,2.40,y));
    py+=(.06+.10*(1-Math.abs(x)))*boundary;
    pz-=.065*boundary;
  }
  if(style==='low-bun'||style==='tied-back') {
    // Below the ears, broad flows gather towards the nape, staying rooted in
    // the head. Above it the established sculpted part and crown are retained.
    const gather=1-smooth(.60,1.72,y);
    px*=1-.32*gather;
    pz-=.12*gather;
    if(style==='tied-back')py=2.12+(py-2.12)*.90;
  } else if(style==='gathered'||style==='receding') {
    py=y; pz=z; px=x;
  } else if(style==='short-sweep') {
    // A monotone trim shortens all lower flow, not simply hiding a cap.
    if(y<1.6)py=1.6+(y-1.6)*.38;
    else py=1.6+(y-1.6)*.88;
    px*=.97;pz*=.98;
  }
  // Bounded thickness changes leave the lower attachment contour in place.
  // The full .75–1.35 control remains useful without shrinking hair inside the
  // skull or moving a braid away from its roots.
  const fullness=volume-1,upper=smooth(1.35,2.3,py);
  px*=1+fullness*.15*upper;
  pz*=1+fullness*.13*upper;
  py+=fullness*.30*smooth(1.7,2.8,py);
  return [px,py,pz];
}

// A closed shell fitted to the same chart as the skin. Shallow ridges in its
// outer surface carry the flow around the skull, including across the nape.
const shortHairline=[
  [0,2.13],[.90,2.18],[1.90,2.24],[3.00,2.25],[3.85,2.17],[4.42,2.04],
  [4.78,1.88],[5.06,1.73],[5.22,1.47],[5.48,1.53],[5.80,1.62],[6.24,1.65],
  [6.65,1.37],[7.25,1.13],[8.10,.99],[9,.94],
];

function hairlineAt(span) {
  const x=Math.abs(span);
  const i=shortHairline.findIndex(([u])=>u>=x);
  if(i<=0)return shortHairline[i===0?0:shortHairline.length-1][1];
  const [a,lo]=shortHairline[i-1],[b,hi]=shortHairline[i];
  return lo+(hi-lo)*(x-a)/(b-a);
}

// A twisted section is built around an anchor on the final scalp. The same
// closed loft gives a low chignon its broad turns and a plait its alternating lobes.
function gatheredEnd(style,pointAt,volume,colour,youth) {
  const braid=style==='side-braid';
  const anchor=pointAt(braid?-6.58:9,braid?1.26:.85);
  const w=pointAt(6,1.42)[0]/1.09, h=(pointAt(0,1.73)[1]-pointAt(0,.26)[1])/1.47;
  const depth=(pointAt(0,1.42)[2]-pointAt(9,1.42)[2])/2;
  const sides=14, steps=braid?18:10, vertices=[],triangles=[],tone=[];
  for(let row=1;row<steps;row++){
    const t=row/steps, wave=Math.sin(Math.PI*t);
    const phi=(braid?2.45:.90)*Math.PI*2*t;
    for(let i=0;i<sides;i++){
      const a=i*2*Math.PI/sides;
      const twist=.5+.5*Math.cos((braid?2:3)*a-phi);
      if(braid) {
        const taper=(1-.36*t)*wave**.40;
        const radius=w*volume*(.39+.20*twist)*taper*(.91+.09*Math.cos(5.5*Math.PI*t+.5*Math.sin(a)));
        vertices.push([anchor[0]-w*(.15+.04*Math.sin(phi)) + radius*Math.sin(a),
          anchor[1]+h*(.18-1.99*t),anchor[2]+depth*(-.11+.18*t)+radius*.97*Math.cos(a)]);
      } else {
        const size=volume*(1-.12*youth), radius=wave**.77*(.86+.22*twist);
        vertices.push([anchor[0]+w*size*.53*radius*Math.sin(a),
          anchor[1]+h*(.17-.97*t)*size,
          anchor[2]+depth*(-.11+.32*size*radius*Math.cos(a))]);
      }
      tone.push(.75+.34*twist);
    }
  }
  for(let r=0;r<steps-2;r++)for(let i=0;i<sides;i++){
    const a=r*sides+i,b=r*sides+(i+1)%sides,c=b+sides,d=a+sides;
    triangles.push([a,b,c],[a,c,d]);
  }
  for(const first of [true,false]){
    const i=first?0:(steps-2)*sides,t=first?0:1;
    const pole=vertices.push(braid?
      [anchor[0]-w*(.15+.04*Math.sin(4.9*Math.PI*t)),anchor[1]+h*(.18-1.99*t),anchor[2]+depth*(-.11+.18*t)]:
      [anchor[0],anchor[1]+h*(.17-.97*t)*volume*(1-.12*youth),anchor[2]-.11*depth])-1;
    tone.push(.96);
    for(let j=0;j<sides;j++){
      const a=i+j,b=i+(j+1)%sides;
      triangles.push(first?[b,a,pole]:[a,b,pole]);
    }
  }
  const data=shell(braid?'Rooted side plait':'Low gathered chignon',vertices,triangles,colour);
  data.rounding=vertices.map(()=>braid?.23:.39);data.tone=tone;
  return data;
}

function fittedGroom(style,volume,colour,pointAt,youth=0) {
  const braided=style==='side-braid', bun=style==='low-bun'||style==='gathered';
  const silverSweep=style==='gathered', crop=style==='tousled-crop';
  const parted=braided||bun||crop||style==='side-part';
  const receding=style==='receding', swept=style==='tied-back';
  const crestHeight=silverSweep?.21:crop?.32:braided?.23:bun?.38:.30+.07*youth;
  const width=pointAt(6,1.42)[0]/1.09, height=pointAt(0,1.73)[1]/1.73;
  const depth=(pointAt(0,1.42)[2]-pointAt(9,1.42)[2])/2;
  const cz=(pointAt(0,1.42)[2]+pointAt(9,1.42)[2])/2;
  const tip=pointAt(0,2.62);
  const normal=p=>unit([p[0]/width,(p[1]/height-1.42)*1.12,(p[2]-cz)/depth]);
  // Denser samples at the temple retain the point just in front of the ear.
  const half=[0,.45,.90,1.45,1.90,2.44,3,3.55,3.85,4.14,4.42,4.78,5.06,5.22,5.48,5.8,6.24,6.65,7,7.4,7.85,8.35,8.7,9];
  const spans=receding?Array.from({length:41},(_,i)=>5.58+i*6.84/40)
    :[...half.slice(1,-1).reverse().map(v=>-v),...half];
  const rows=parted?Array.from({length:19},(_,i)=>i/18):[0,.07,.15,.24,.34,.45,.56,.67,.77,.86,.94,1];
  const vertices=[],backs=[],triangles=[],tones=[],stride=spans.length;
  for (const t of rows) for (const u of spans) {
    const magnitude=Math.abs(u), phase=u*Math.PI/9;
    let p,thickness,ridge;
    if (receding) {
      // The temple-to-temple patch crosses the occiput. Even at full volume
      // the front and crown are the actual bare skin.
      const distance=Math.min(u-5.58,12.42-u);
      const across=smooth(0,.78,distance);
      const lower=1.50-.83*smooth(.36,1.87,distance)+.13*bellHair(distance,.46,.32);
      const upper=2.16+.26*smooth(0,.88,distance)+.10*smooth(.75,2.1,distance);
      const level=lower+(upper-lower)*t;
      p=pointAt(u+.065*Math.sin(phase)*t,level);
      ridge=.5+.5*Math.cos(((level-.8)*1.18+.41*Math.sin(phase)+.22*across)*2*Math.PI);
      p[2]-=.12*depth*across*Math.sin(Math.PI*t);
      const body=(.43+.57*Math.sin(Math.PI*t)**.65)*(.13+.87*across);
      thickness=.007+volume*body*(.20+.13*ridge);
    } else if (parted) {
      // The part opens on one side of the forehead; a broad near-side lock
      // descends towards the temple, then flows behind the visible ear.
      const front=1-smooth(3.1,5.48,magnitude);
      const near=smooth(2,-4,u);
      const lock=bellHair(u,-1.30,1.05)+.62*bellHair(u,1.37,.64);
      const forehead=silverSweep?2.55-.08*near:crop?2.22-.31*lock:
        (braided?2.20:2.35)-.24*near+.085*bellHair(u,2.1,1.15);
      const temple=.17*smooth(3.6,4.7,magnitude)*(1-smooth(5.5,6.3,magnitude));
      const nape=smooth(6.15,8.35,magnitude);
      const line=front*forehead+(1-front)*hairlineAt(magnitude-temple)-nape*(braided?.04:bun?.28:.12);
      const flow=t*(1-t)*(silverSweep?3.9:5.25)*(Math.cos(phase-.48)-.18);
      const level=line+((silverSweep?2.58:2.52)-line)*t;
      p=pointAt(u+flow,level);
      const arch=Math.sin(Math.PI*t);
      const waves=crop?2.25:silverSweep?2.30:1.80;
      const curl=.69*Math.sin(phase-.50)+.29*Math.sin(2*phase+.18);
      ridge=(.5+.5*Math.cos(2*Math.PI*(t*waves+curl+.18*Math.sin(.53*u)*arch)))**.70;
      const skirt=(.42+.58*smooth(0,.21,t))*(silverSweep?1-.69*front*(1-t):1);
      const relief=1-(silverSweep?.74:.33)*front*t;
      const mass=(crop?.13:braided?.175:.14)+.23*ridge*relief;
      thickness=.012+volume*skirt*(.058+mass*arch+.11*ridge*relief);
      const crest=volume*crestHeight;
      p=[p[0]+width*(.13*t*t-.076*near*arch),
        p[1]+height*crest*(.80+.20*front)*Math.sin(t*Math.PI/2)**1.4,
        p[2]+depth*(.052*front*arch-.10*nape*arch-.055*t)];
    } else {
      const front=1-smooth(3,6.1,magnitude);
      const wave=swept ? -.032*Math.cos(.82*u)+.014*Math.sin(.94*u)
        : .052*(1-Math.cos(1.05*u))+.078*Math.sin(.82*u+.6);
      const forehead=2.20+(swept?.12:-.035)+wave;
      const fringe=1-smooth(3.2,4.90,magnitude);
      const temple=.25*smooth(3.55,4.7,magnitude)*(1-smooth(5.5,6.32,magnitude));
      const line=fringe*forehead+(1-fringe)*hairlineAt(magnitude-temple)+(swept?-.08:0)*smooth(6.5,8,magnitude);
      const flow=t*(1-t)*Math.sin(phase-.9)*(swept?3.15:2.40);
      const level=line+(2.508-line)*t;
      p=pointAt(u+flow,level);
      ridge=.5+.5*Math.cos((t*(swept?2.16:2.43)+.40*Math.sin(phase-.9)+.24*Math.sin(2*phase+.3))*2*Math.PI);
      const arch=Math.sin(Math.PI*t)**.65;
      thickness=.018+volume*(.09+.20*arch+.083*ridge*(.48+.52*arch)*(swept?1-.56*front:1))*(.50+.50*smooth(0,.20,t));
      const crest=(swept?.48:.34)*volume*(.85+.15*front)*Math.sin(t*Math.PI/2)**1.55;
      p=[p[0]+width*(swept?.09:-.11)*t*t,p[1]+height*crest,
        p[2]+depth*((swept?-.145:.028)*t+(swept?.025:.068)*front*arch)];
    }
    tones.push(parted?.78+.32*ridge:.91+.14*ridge);
    const n=normal(p);
    vertices.push(add(p,scale(n,thickness*width)));
    // A recessed return is sufficient at all visible borders. At the crown
    // both surfaces close separately above the dome.
    backs.push(sub(p,scale(n,.065*width)));
  }
  const layer=vertices.length;
  vertices.push(...backs);
  tones.push(...backs.map(()=>.85));
  const front=([a,b,c])=>triangles.push([a,b,c],[c+layer,b+layer,a+layer]);
  const wall=(a,b)=>triangles.push([b,a,a+layer],[b,a+layer,b+layer]);
  const segments=receding?stride-1:stride;
  for(let i=0;i<segments;i++){
    const j=(i+1)%stride;
    for(let r=0;r<rows.length-1;r++){
      const a=r*stride+i,b=r*stride+j,c=b+stride,d=a+stride;
      if((r+i)%2){front([a,b,d]);front([b,c,d]);}
      else {front([a,b,c]);front([a,c,d]);}
    }
    wall(i,j);
    if(receding)wall(layer-stride+j,layer-stride+i);
  }
  if(receding) {
    for(let r=0;r<rows.length-1;r++) {
      const a=r*stride,b=a+stride-1;
      wall(a+stride,a);wall(b,b+stride);
    }
  } else {
    const apex=vertices.push(parted?
      [tip[0]+.13*width,tip[1]+height*volume*(crestHeight+.075),tip[2]-.065*depth]:
      [tip[0]+width*(swept?.09:-.11),tip[1]+height*volume*(swept?.53:.41),tip[2]-.04*depth])-1;
    const inner=vertices.push(sub(vertices[apex],[0,.09,0]))-1;
    tones.push(1,.85);
    const last=layer-stride;
    for(let i=0;i<stride;i++){
      const a=last+i,b=last+(i+1)%stride;
      triangles.push([a,b,apex],[b+layer,a+layer,inner]);
    }
  }
  const data=shell(receding?'Fitted temple and occipital hair':'Fitted swept crown and nape',vertices,triangles,colour);
  data.rounding=vertices.map(()=>receding?.40:swept?.49:.35);
  data.tone=tones;
  const hair=[data], braid=[];
  if (braided) braid.push(gatheredEnd(style,pointAt,volume,colour,youth));
  if (bun) hair.push(gatheredEnd(style,pointAt,volume,colour,youth));
  return {hair,braid,fitted:true};
}
const bellHair=(x,c,w)=>Math.exp(-Math.pow((x-c)/w,2));

export const HEAD_HAIR_STYLES=Object.freeze(['side-braid','low-bun','gathered','short-sweep','tied-back','receding','tousled-crop','side-part']);

export function createHeadHair({style='side-braid',volume=1,colour=COPPER,pointAt,geometryVersion='v8',youth=0}={}) {
  if(!HEAD_HAIR_STYLES.includes(style))style='side-braid';
  volume=clamp(Number.isFinite(volume)?volume:1,.75,1.35);
  if (geometryVersion==='v9' || (geometryVersion!=='v7' && ['short-sweep','tied-back','receding','tousled-crop','side-part'].includes(style))) {
    return fittedGroom(style,volume,colour,pointAt??headSurface().pointAt,youth);
  }
  const recedes=style==='receding'||style==='gathered';
  const foundation=scalp();
  if(recedes) {
    // Inset the support behind the hairline, entirely under the frontal dome.
    foundation.vertices=foundation.vertices.map(([x,y,z])=>[x*.91,1.56+(y-1.56)*.77,z*.72-.29]);
  }
  // The older styles expose the frontal dome, with the remaining locks
  // sweeping back into the existing side and nape construction.
  let hair=[foundation,...(recedes?occipitalLocks(style):hairLocks())];
  let braid=style==='side-braid'?braidMeshes():style==='tied-back'?tiedTail():[];
  if(style==='low-bun'||style==='gathered')hair.push(...gatheredCoil(style));
  const recolourAndShape=(data,isBraid=false)=>{
    const vertices=data.vertices.map(point=>{
      if(!isBraid) return reshapeHair(point,style,volume);
      if(style!=='side-braid') return point.slice();
      const drop=1-smooth(-.52,1.34,point[1]);
      return [point[0]+.055*drop,point[1],point[2]-.39*drop];
    });
    return {...data,vertices,triangles:orientShell(vertices,data.triangles),colour:tintColour(data.colour,colour)};
  };
  return {hair:hair.map(data=>recolourAndShape(data)),braid:braid.map(data=>recolourAndShape(data,true))};
}

// Facial hair uses the same closed swept volume, in final fitted coordinates.
export { sweptLock as createHairLock };
