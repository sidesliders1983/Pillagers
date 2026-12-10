import * as THREE from 'three';
import { headSurface } from './headStudySurface.js';
import { createHeadHair } from './headStudyHair.js';
import { createHeadFacialHair } from './headStudyFacialHair.js';
import { resolveHeadStudyParameters } from './headStudyVariants.js';

/**
 * One deliberately authored construction shared by all editable recipes.
 * +Z is the face, +Y is up. Presentation never selects a different topology.
 * The skin is one closed surface; the nose and mouth belong to that surface.
 */
const SKIN = '#eba36f';
const BROW = '#a74c27';

// Reconcile the profile and top-view proportions with one shared construction
// map. The entire frontal half stays fixed, including the planar cheek patches.
// The posterior cranium, neck and hair/braid shells share the same expansion.
const modelPoint = ([x,y,z]) => [x,y,z>=0?z:z*1.8];

const smooth = (a,b,value) => {
  const t=Math.max(0,Math.min(1,(value-a)/(b-a)));
  return t*t*(3-2*t);
};
const bell = (value,centre,width) => Math.exp(-Math.pow((value-centre)/width,2));

/**
 * Global dimensions also fit the ears, neck and hair. Local feature controls
 * alter the same skin vertices, so lips and nose never become attached pieces.
 * The posterior depth correction is applied here once, after local sculpting.
 */
function constructionMaps(p, version, ageYears) {
  // Continuous response to the authored controls, shared by every recipe.
  const relief=version==='v7'?0:smooth(.25,.49,p.chinProjection)*(.72+.28*smooth(0,.52,p.browWeight));
  const portrait=version==='v9'?1-smooth(.25,.44,p.chinProjection):0;
  const youth=ageYears===undefined?0:1-smooth(2,18,ageYears);
  const juvenile=Math.sqrt(youth);
  const detail=Math.max(relief,portrait*.88);
  const width=1+p.faceWidth*.21, height=1+p.faceLength*.20;
  const crownLift=.072+.69*p.age**3, crownHeight=2.62+relief*(crownLift-.052*p.age);
  const sideWidth=relief*(.045+.135*p.age*p.age+.035*smooth(0,.7,p.jawWidth));
  // Shift only the front orbital band. The brow sections use the same planar
  // shift and are then reprojected onto their actual, deformed surface.
  const eyeOffset=(x,y)=>(p.eyeSpacing??0)*.112*Math.sign(x)*smooth(.08,.27,Math.abs(x))
    *(1-smooth(.70,1.02,Math.abs(x)))*bell(y,1.68,.30);
  const envelope=([x,y,z])=>{
    if (youth) {
      // The face grows below the orbital line while the vault occupies a
      // larger share of a young child's head. Apply the same frame to ears,
      // brows and neck, including when a seed or shape value changes.
      const cranium=smooth(1.25,2.52,y), lower=1-smooth(.24,1.08,y);
      const size=1-.19*youth;
      x*=size*(1+youth*(.105*cranium-.070*lower)+.035*juvenile);
      z*=size*(1+youth*((z>0?.11:-.09)*cranium-.055*lower));
      if (z<0) z*=1-.22*juvenile;
      y=size*(y*(1-.22*youth)+.79*youth*cranium);
    }
    return modelPoint([x*width*(1+sideWidth*smooth(.28,.83,Math.abs(x))),y*height,z]);
  };
  const neutral=!portrait&&!youth&&Object.entries(p).every(([key,value])=>key==='hairVolume'||value===0);
  const skin=neutral?modelPoint:([sx,sy,sz])=>{
    let x=sx,y=sy,z=sz;
    const side=Math.abs(sx),front=smooth(-.04,.45,sz);
    const jaw=1-smooth(.32,1.30,sy);
    x*=1+p.jawWidth*(.24-.05*youth)*jaw;

    const cheek=smooth(.28,.65,side)*(1-smooth(.99,1.16,side))
      *smooth(.40,.79,sy)*(1-smooth(1.30,1.57,sy))*front;
    x+=Math.sign(sx)*(.10*p.cheekFullness-.025*p.age)*cheek*(1-.70*portrait);
    z+=(.14*p.cheekFullness-.060*p.age)*cheek*(1-.60*portrait);

    const mouth=smooth(.38,.49,sy)*(1-smooth(.78,.93,sy))
      *(1-smooth(.43,.71,side))*front;
    x*=1+p.mouthWidth*.24*mouth;
    const lip=(bell(sy,.555,.035)+bell(sy,.705,.040))
      *(1-smooth(.25,.48,side))*front;
    z+=(.022*p.lipFullness-.005*p.age)*lip;
    y-=.022*p.age*mouth*smooth(.17,.43,side);

    // Carry projection through the bridge and alae. A narrow central spike
    // would read as a second nose when the projection control is increased.
    const nose=smooth(.83,1.08,sy)*(1-smooth(1.17,1.72,sy))
      *(1-smooth(.22,.56,side))*front;
    x*=1+p.noseWidth*.25*nose;
    z+=p.noseProjection*.155*nose;
    const chin=(1-smooth(.30,.54,sy))*(1-smooth(.35,.78,side))*front;
    z+=p.chinProjection*.18*chin;
    z-=.026*p.age*bell(sy,.43,.075)*(1-smooth(.25,.64,side))*front;

    const brow=bell(sy,1.76,.25)*(1-smooth(.84,1.10,side))*front;
    z+=p.browWeight*.070*brow;
    if (relief) {
      const cheekbone=bell(sy,1.26,.24)*bell(side,.73,.31)*front;
      const hollow=bell(sy,.82,.39)*bell(side,.76,.32)*front;
      const orbit=bell(sy,1.53,.21)*bell(side,.51,.29)*front;
      const chinPad=bell(sy,.23,.22)*(1-smooth(.22,.62,side))*front;
      const shaft=bell(sy,1.42,.34)*bell(side,0,.23)*smooth(1.12,1.35,sy)*front;
      const alarFold=bell(sy,1.09,.20)*bell(side,.405,.11)*front;
      const lowerFace=bell(sy,.34,.34)*smooth(.29,.64,side);
      // A wide angle of the jaw stays behind the chin. Hollow cheeks expose
      // the zygomatic plane; a fuller cheek turns smoothly into the muzzle.
      x+=Math.sign(sx)*relief*(.055*cheekbone-(.046-.037*p.jawWidth)*lowerFace);
      z+=relief*(.078*cheekbone-(.047-.046*p.cheekFullness)*hollow-.13*orbit
        +.071*shaft-.068*alarFold+.077*chinPad);
      y+=relief*(.043*cheekbone-.038*chinPad+.029*smooth(.25,.90,side)*lowerFace);
      // Roll the tip into the wings and break the flat pedestal below it.
      z+=relief*((.043*bell(sy,1.14,.095)+.061*bell(sy,1.105,.107))*(1-smooth(.20,.38,side))
        -.045*bell(sy,1.018,.032)*bell(side,.205,.095))*front;
      const underside=bell(sy,1.085,.054)*(1-smooth(.19,.35,side))*front;
      y-=.021*relief*underside;
      const dome=smooth(1.90,2.44,sy);
      y+=relief*crownLift*dome+.13*bell(sy,2.38,.21)*smooth(.22,.74,Math.hypot(sx,sz));
      y-=relief*.052*p.age*smooth(2.47,2.62,sy);
      // Keep the high forehead on a convex dome from temple to occiput.
      // Posterior model space is deeper, so its crown radius is longer.
      const dz=(sz+.17)*(sz<-.17?1.60:1.04);
      const cranialArc=crownHeight-.47*(sx*sx+dz*dz);
      y-=relief*smooth(.30,.78,p.age)*smooth(2.10,2.36,sy)*Math.max(0,y-cranialArc);
      z+=relief*.050*smooth(1.80,2.20,sy)*(1-smooth(2.45,2.62,sy))*front;
    }
    if (portrait) {
      const mature=p.age*(1-youth);
      const compact=1-smooth(.02,.66,p.faceLength);
      const crest=bell(sy,1.26,.43)*bell(side,.69,.36)*front;
      const pad=bell(sy,.80-.105*mature,.49)*bell(side,.59,.37)*front;
      const orbit=bell(sy,1.51,.19)*bell(side,.49,.28)*front;
      const mandible=bell(sy,.35,.34)*smooth(.28,.68,side);
      const fold=bell(side,.36+.20*(1.12-sy),.115)*bell(sy,.91,.26)*front;
      const bulb=bell(sy,1.13,.14)*(1-smooth(.195,.37,side))*front;
      const wing=bell(sy,1.12,.18)*bell(side,.327,.105)*front;
      const shaft=bell(sy,1.42,.24)*bell(side,0,.235)*smooth(1.15,1.33,sy)*front;
      x+=Math.sign(sx)*portrait*((.026+.014*mature)*crest+(.022+.016*compact)*pad
        -(.033+.035*(1-compact))*smooth(-1,-.38,p.jawWidth)*mandible);
      z+=portrait*((.050+.03*mature)*crest+(.056+.050*compact+.018*youth)*pad-(.078-.061*youth)*orbit
        +(.040+.018*compact+.033*mature-.135*youth)*bulb+(.029+.046*(1-compact)-.075*youth)*shaft
        -(.034+.078*mature)*fold);
      // The wings settle into the cheeks while the middle of the bulb rolls
      // below them. The connected lower edge stays visible in profile.
      z+=portrait*((.018+.046*juvenile)*bulb-(.049+.034*juvenile)*wing);
      y-=portrait*.050*bell(sy,1.09,.135)*(1-smooth(.09,.30,side))*front;
      // A restrained lip seam and softly modelled chin remain visible in clay.
      z+=portrait*(.052-.042*youth)*bell(sy,.245,.18)*bell(side,0,.46)*front;
      y+=portrait*(.025*crest-.012*compact*bulb-.046*mature*mouth*smooth(.17,.43,side));
      const vault=smooth(1.75,2.48,sy);
      y+=portrait*(.025+.15*mature+.077*(1-compact)*(1-juvenile))*vault;
      z+=portrait*(.046+.052*mature)*bell(sy,2.16,.33)*front;
      if (youth) {
        // Ease the adult lip bevel, bring the frontal dome forward and narrow
        // the juvenile nose through its wings as well as its central bulb.
        const perioral=(1-smooth(.23,.55,side))*bell(sy,.64,.21)*front;
        z+=youth*((1.049-z)*.62*perioral
          +.155*bell(sy,1.97,.53)*front-.055*bell(sy,1.15,.23)*bell(side,.30,.15)*front);
        x*=1-.24*youth*nose;
      }
    }
    x+=front*eyeOffset(sx,sy);
    return envelope([x,y,z]);
  };
  const browEnvelope=([x,y,z])=>envelope([x+eyeOffset(x,y),y,z]);
  return {envelope,browEnvelope,skin,neutral,relief,portrait,detail,youth,juvenile};
}

// Match the accepted original palette exactly; other complexions retain the
// same broad material relationships rather than receiving painted-on features.
function featureColour(skin,baseline) {
  if(skin===SKIN)return baseline;
  const source=new THREE.Color(SKIN),target=new THREE.Color(skin),tone=new THREE.Color(baseline);
  tone.r*=target.r/source.r;tone.g*=target.g/source.g;tone.b*=target.b/source.b;
  return '#'+tone.getHexString();
}

export function makeStudyGeometry(vertices, triangles, colour, faceColour, rounding, tone) {
  const positions = [], colours = [];
  for (let i = 0; i < triangles.length; i++) {
    const tint = new THREE.Color(faceColour?.(i, triangles[i]) ?? colour);
    for (const index of triangles[i]) {
      positions.push(...vertices[index]);
      const value=tone?.[index]??1;
      colours.push(tint.r*value,tint.g*value,tint.b*value);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
  if (tone) geometry.setAttribute('surfaceTone',new THREE.Float32BufferAttribute(triangles.flatMap(face=>face.map(i=>tone[i])),1));
  geometry.computeVertexNormals();
  if (rounding) {
    // Angle weighting keeps a large cheek triangle from flattening the
    // normal of the much smaller adjacent nasal wing or lip bevel.
    const normals=geometry.attributes.normal;
    const points=vertices.map(v=>new THREE.Vector3(...v));
    const average=vertices.map(()=>new THREE.Vector3());
    const normal=new THREE.Vector3(), a=new THREE.Vector3(), b=new THREE.Vector3();
    triangles.forEach((face,f)=>{
      normal.fromBufferAttribute(normals,f*3);
      face.forEach((vertex,j)=>{
        a.subVectors(points[face[(j+1)%3]],points[vertex]);
        b.subVectors(points[face[(j+2)%3]],points[vertex]);
        average[vertex].addScaledVector(normal,a.angleTo(b));
      });
    });
    average.forEach(n=>n.normalize());
    triangles.forEach((face,f)=>face.forEach((vertex,j)=>{
      const corner=f*3+j;
      normal.fromBufferAttribute(normals,corner).lerp(average[vertex],rounding[vertex]).normalize();
      normals.setXYZ(corner,normal.x,normal.y,normal.z);
    }));
    geometry.userData.blendedNormals=true;
  }
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  // Keep the shared topological description for constructive checks and reuse.
  geometry.userData.topology = { vertices, triangles };
  return geometry;
}

function sectionShell(sections, count=10) {
  const vertices=[], triangles=[];
  for(const s of sections) for(let j=0;j<count;j++) {
    const angle=j/count*Math.PI*2;
    vertices.push([s.x+Math.sin(angle)*s.w,s.y,s.z+Math.cos(angle)*s.d]);
  }
  for(let r=0;r<sections.length-1;r++) for(let j=0;j<count;j++) {
    const a=r*count+j,b=r*count+(j+1)%count,c=(r+1)*count+(j+1)%count,d=(r+1)*count+j;
    triangles.push([a,b,c],[a,c,d]);
  }
  for(const [r,reverse] of [[0,true],[sections.length-1,false]]) {
    const s=sections[r], centre=vertices.push([s.x,s.y,s.z])-1;
    for(let j=0;j<count;j++) triangles.push(reverse?[r*count+(j+1)%count,r*count+j,centre]:[r*count+j,r*count+(j+1)%count,centre]);
  }
  return {vertices,triangles};
}

function eyebrow(sign, frontZ, {envelope=point=>point,weight=0,clearance=0,relief=0}={}) {
  // Six-sided beveled sections make a thick arched mass with a tapered tail.
  // Every section follows the actual skin at both its upper and lower edges.
  const sections=[
    [.16,1.81,.19],[.30,1.83,.21],[.48,1.85,.215],
    [.64,1.825,.19],[.77,1.785,.15],[.83,1.755,.12],
    [.85,1.7417,.1044],[.865,1.7317,.0928],
    [.875,1.725,.085],[.91,1.70,.045],
  ];
  const vertices=[],triangles=[];
  for(const [span,mid,originalHeight] of sections) {
    const inner=smooth(.52,.15,span);
    const height=originalHeight*(1+weight*.36)*(1+relief*(.53*weight-.27+.055*inner));
    const arch=relief*(.008*bell(span,.48,.31)+.046*inner);
    const x=span*sign, low=mid+arch-height/2, high=mid+arch+height/2;
    const bevel=Math.min(.03,height*.22);
    for(const [y,depth] of [[low,.03],[high,.03],[high,.105],
      [high-bevel,.165],[low+bevel,.165],[low,.105]]) {
      const [px,py]=envelope([x,y,0]);
      vertices.push([px,py,frontZ(px,py)+depth*(1+weight*.28)*(1-.16*relief)+clearance]);
    }
  }
  for(let s=0;s<sections.length-1;s++)for(let i=0;i<6;i++) {
    const a=s*6+i,b=s*6+(i+1)%6,c=(s+1)*6+(i+1)%6,d=(s+1)*6+i;
    triangles.push([a,b,c],[a,c,d]);
  }
  const end=(sections.length-1)*6;
  for(let i=1;i<5;i++)triangles.push([0,i+1,i],[end,end+i,end+i+1]);
  return {vertices,triangles:sign<0?triangles.map(([a,b,c])=>[a,c,b]):triangles,rounding:relief?vertices.map(()=>.32*relief):undefined};
}

function ear(sign,relief) {
  const outline=[
    [1.01,1.48,.08],[1.19,1.58,.13],[1.36,1.46,.17],
    [1.37,1.26,.19],[1.27,1.055,.16],[1.15,.975,.10],
    [1.035,1.025,.06],[1.01,1.25,.04],
  ].reverse();
  const vertices=outline.map(([x,y,z])=>[x*sign,y,z]);
  const inner=vertices.length;
  outline.forEach(([x,y,z])=>vertices.push([(1.17+(x-1.17)*.56)*sign,1.29+(y-1.29)*.59,z+.045]));
  const bowl=vertices.push([sign*1.18,1.285,.035])-1;
  const back=vertices.length;
  outline.forEach(([x,y,z])=>vertices.push([(x-.025)*sign,y,z-.15]));
  const backCentre=vertices.push([sign*1.15,1.285,-.08])-1;
  const triangles=[],regions=[];
  const add=(face,region='skin')=>{triangles.push(face);regions.push(region);};
  for(let i=0;i<outline.length;i++) {
    const n=(i+1)%outline.length;
    add([i,n,inner+n]);add([i,inner+n,inner+i]);
    add([inner+i,inner+n,bowl],'earBowl');
    add([back+n,back+i,backCentre]);
    add([i,back+i,back+n]);add([i,back+n,n]);
  }
  // The auricle has relief towards the temple, and a broad bowl in side
  // view. The deep ring remains embedded; the rim projects beyond the skull.
  const turned=vertices.map(([x,y,z])=>{
    const radial=x*sign-1.015, depth=z-.08;
    return [sign*(1.065+radial*.47+depth*.95),1.27+(y-1.27)*1.12,
      .33+depth*.25-radial*1.62];
  });
  if (relief) {
    // Radial rim, shallow concha and soft lobe. The back ring folds inward to
    // meet the temporal surface; all eight outline points retain their indices.
    const rim=[
      [1.09,1.48,.33],[1.21,1.59,.16],[1.32,1.55,-.075],[1.34,1.39,-.23],
      [1.32,1.17,-.22],[1.26,.99,-.060],[1.16,.94,.13],[1.085,1.12,.31],
    ].reverse();
    const target=[...rim,
      ...rim.map(([x,y,z])=>[1.265+(x-1.22)*.39,1.31+(y-1.30)*.66,.08+(z-.08)*.67]),
      [1.185,1.255,.115],...rim.map(([x,y,z])=>[x-.205,y,z-.025]),[1.02,1.27,.05]];
    turned.forEach((v,i)=>{for(let k=0;k<3;k++)v[k]+=(target[i][k]*(k===0?sign:1)-v[k])*relief;});
  }
  return {vertices:turned,regions,rounding:relief?turned.map(()=>.69*relief):undefined,triangles:sign<0?triangles.map(([a,b,c])=>[a,c,b]):triangles};
}

export function createHeadStudy(options={}) {
  const recipe=resolveHeadStudyParameters(options);
  const p=recipe.parameters,maps=constructionMaps(p,recipe.geometryVersion,recipe.ageYears);
  const palette={...recipe.palette};
  if (maps.relief && !recipe.residentAppearance) {
    // The matte clay and hair keep their authored colour relationships in a
    // warm portrait range. The recipe itself retains its original swatches.
    const blend=(a,b,t)=>'#'+new THREE.Color(a).lerp(new THREE.Color(b),t).getHexString();
    const grey=smooth(.20,.52,new THREE.Color(palette.hair).g);
    palette.skin=blend(palette.skin,'#ff915a',maps.relief*.86);
    palette.hair=blend(palette.hair,blend('#a2532d','#d5b79e',grey),maps.relief*(.43+.38*grey));
    palette.brow=blend(palette.brow,blend(palette.hair,'#e3c3a9',grey),maps.relief*(.72+.25*grey));
  }
  if (maps.portrait && !recipe.residentAppearance) {
    const mix=(a,b,t)=>'#'+new THREE.Color(a).lerp(new THREE.Color(b),t).getHexString();
    const grey=smooth(.19,.51,new THREE.Color(palette.hair).g);
    const brunette=1-smooth(.08,.27,new THREE.Color(palette.hair).r);
    const warmHair=mix('#a65b34','#d7baa5',grey);
    palette.skin=mix(palette.skin,'#ff935a',maps.portrait*(.84-.04*maps.youth));
    palette.hair=mix(palette.hair,warmHair,maps.portrait*(.12+.34*brunette+.58*grey));
    palette.brow=mix(palette.brow,mix(palette.hair,'#e3c9b2',grey),maps.portrait*(.40+.56*grey));
  }
  const root=new THREE.Group();
  root.name=`FjordSide · ${recipe.presentation.toLowerCase()} · ${recipe.title}`;
  root.userData.modelId=`${recipe.geometryVersion}:${recipe.id}:${recipe.seed}`;
  root.userData.recipe=recipe;
  const materials={
    color:new THREE.MeshStandardMaterial({vertexColors:true,roughness:1,metalness:0}),
    clay:new THREE.MeshStandardMaterial({color:'#c7b7a3',roughness:1,metalness:0}),
    wire:new THREE.MeshBasicMaterial({color:'#765246',wireframe:true}),
  };
  const allMeshes=[];
  function mesh(name,data,colour,faceColour,parent=root,pointMap=maps.envelope) {
    const vertices=pointMap?data.vertices.map(pointMap):data.vertices;
    const object=new THREE.Mesh(makeStudyGeometry(vertices,data.triangles,colour,faceColour,data.rounding,data.tone),materials.color);
    object.name=name;object.castShadow=true;object.receiveShadow=true;
    parent.add(object);allMeshes.push(object);return object;
  }
  function group(name) {const g=new THREE.Group();g.name=name;root.add(g);return g;}
  const surface=headSurface(maps.skin);
  const detail=maps.detail;
  if (detail) {
    // Broad cheek and temple planes read across consecutive mouth rings.
    // Local occlusion in the folds of the same mesh keeps the alae,
    // nasal underside and orbital plane legible under diffuse studio light.
    const nasalTone={
      9:[.88,.84,.91,.94,1],10:[.77,.57,.72,.86,1],11:[1.02,1.015,.95,.81,.99],
      12:[1.04,1.02,.91,.80,1.02],13:[1.035,.97,.78,.85,1.02],14:[1,.94,.84,.86,.96],
    };
    surface.tone=surface.vertices.map((_,i)=>{
      const tone=nasalTone[Math.floor(i/18)]?.[Math.abs(i%18-6)]??1;
      return 1+(tone-1)*detail;
    });
    surface.rounding=surface.rounding.map((n,i)=>{
      const [x,y,z]=surface.vertices[i];
      const jawAndTemple=smooth(.26,.65,Math.abs(x))*smooth(-.30,.66,z)*smooth(.10,.60,y);
      const dome=smooth(1.85,2.32,y);
      const column=Math.abs(i%18-6), row=Math.floor(i/18);
      const midface=column>=3 && column<=5 && row>=2 && row<=14 ? 1:0;
      return n+(.91-n)*detail*Math.max(jawAndTemple,dome,midface);
    });
  }
  const regionColours={skin:palette.skin,...Object.fromEntries(Object.entries({
    upperLip:'#c97e52',lowerLip:'#e59a68',seam:'#a56740',
  }).map(([name,colour])=>[name,featureColour(palette.skin,colour)]))};
  if (detail) for (const zone of ['upperLip','lowerLip','seam']) {
    const tint=new THREE.Color(regionColours[zone]).lerp(new THREE.Color(palette.skin),(zone==='seam'?.25:.52)*detail);
    regionColours[zone]='#'+tint.getHexString();
  }
  const head=mesh('Continuous head skin',surface,palette.skin,i=>regionColours[surface.regions[i]]??palette.skin,root,null);
  head.geometry.userData.landmarks=surface.landmarks;
  head.geometry.userData.regions=surface.regions;
  head.geometry.userData.pointAt=surface.pointAt;
  head.geometry.userData.generatorVersion=recipe.generatorVersion;
  const r=Math.max(maps.relief,maps.portrait*(.57+.20*p.age));
  const neckSurface=sectionShell([
    {x:0,y:-.65,z:-.19-.11*r,w:.74+.18*r,d:.57+.14*r},{x:0,y:-.25,z:-.12-.13*r,w:.63+.13*r,d:.54+.10*r},
    {x:0,y:.30+.46*r,z:-.10-.085*r,w:.58+.095*r,d:.53+.055*r},
  ],10);
  if (r) {
    neckSurface.vertices=neckSurface.vertices.map(([x,y,z])=>[x,y+.24*r*smooth(.45,-.96,z)*smooth(-.23,-.65,y),z]);
    neckSurface.rounding=neckSurface.vertices.map(()=>.50*r);
  }
  if(maps.portrait || maps.youth) {
    const taper=1-.30*maps.juvenile-.075*maps.portrait*smooth(.12,.65,p.faceLength)*(1-maps.juvenile);
    neckSurface.vertices=neckSurface.vertices.map(([x,y,z])=>[x*taper,y,(z+.15)*taper-.15]);
    neckSurface.rounding=neckSurface.vertices.map(()=>.64);
  }
  const neck=mesh('Short neck',neckSurface,palette.skin);
  const ears=group('Ears'),brows=group('Eyebrows'),hair=group('Hair'),braid=group('Braid'),facialHair=group('Facial hair');
  // Fit the brows after the recipe deforms the facial surface.
  for(const sign of [-1,1]){
    const earSurface=ear(sign,detail);
    if (maps.portrait) {
      const growth=maps.portrait*(.65+.35*maps.youth);
      earSurface.vertices=earSurface.vertices.map(([x,y,z])=>[
        x+sign*.055*growth,1.28+(y-1.28)*(1+.23*growth),
        .08+(z-.08)*(1+.43*growth)+.10*growth,
      ]);
    }
    mesh(sign<0?'Left ear':'Right ear',earSurface,palette.skin,
      i=>earSurface.regions[i]==='earBowl'?featureColour(palette.skin,'#d19569'):palette.skin,ears);
    const brow=eyebrow(sign,surface.frontZ,maps.neutral?{}:{
      envelope:maps.browEnvelope,weight:p.browWeight-.13*maps.youth+maps.portrait*(.35-.13*smooth(.10,.50,p.faceLength)),
      clearance:.012+.025*detail,relief:detail,
    });
    mesh(sign<0?'Left eyebrow':'Right eyebrow',brow,palette.brow??BROW,undefined,brows,null);
  }
  const hairstyle=recipe.hairStyle==='none'?{hair:[],braid:[],fitted:true}:createHeadHair({style:recipe.hairStyle,volume:p.hairVolume,colour:palette.hair,
    geometryVersion:recipe.geometryVersion,pointAt:surface.pointAt,youth:maps.youth});
  for(const data of hairstyle.hair)mesh(data.name,data,data.colour,undefined,hair,hairstyle.fitted?null:maps.envelope);
  for(const data of hairstyle.braid)mesh(data.name,data,data.colour,undefined,braid,hairstyle.fitted?null:maps.envelope);
  const beard=createHeadFacialHair({
    style:recipe.beardStyle,colour:palette.hair,pointAt:surface.pointAt,geometryVersion:recipe.geometryVersion,
  });
  for(const data of beard)mesh(data.name,data,data.colour,undefined,facialHair,null);

  const stats={
    modelId:root.userData.modelId,
    headVertices:surface.vertices.length,
    headTriangles:surface.triangles.length,
    triangles:allMeshes.reduce((n,m)=>n+m.geometry.attributes.position.count/3,0),
    vertices:allMeshes.reduce((n,m)=>n+m.geometry.attributes.position.count,0),
  };
  let disposed=false;
  return {
    root,meshes:{head,neck,ears,hair,brows,braid,facialHair},stats,recipe,
    setSurface(mode){
      const material=materials[mode]??materials.color;
      allMeshes.forEach(object=>{object.material=material;});
    },
    setHairVisible(visible){hair.visible=braid.visible=Boolean(visible);},
    setBrowsVisible(visible){brows.visible=Boolean(visible);},
    setFacialHairVisible(visible){facialHair.visible=Boolean(visible);},
    dispose(){
      if(disposed)return;disposed=true;
      allMeshes.forEach(object=>object.geometry.dispose());
      Object.values(materials).forEach(material=>material.dispose());
      root.removeFromParent();
    },
  };
}
