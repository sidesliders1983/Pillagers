/**
 * All three silhouettes grow from the final head's triangle chart. The back
 * of each volume is embedded in the same patch that its visible face covers,
 * including the underside of the chin and the region in front of each ear.
 */
export const HEAD_BEARD_STYLES = Object.freeze(['none', 'short', 'pointed', 'full', 'goatee']);
const mix = (a,b,t) => a+(b-a)*t;
const smooth = (a,b,x) => {
  const t = Math.max(0,Math.min(1,(x-a)/(b-a)));
  return t*t*(3-2*t);
};
const cross = (a,b) => [a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const sub = (a,b) => a.map((v,i)=>v-b[i]);
const unit = a => a.map(v=>v/Math.hypot(...a));

// Each section locates its upper and lower hairlines on the common face.
// The last sections of the cheek beard wrap beyond the frontal projection.
const cheeks = [
  [0,.45,-.20], [1,.44,-.20], [2,.45,-.18], [2.7,.466,-.17],
  [3.25,.635,-.16], [3.75,.79,-.15], [4.35,.76,-.15], [4.9,.87,-.14],
  [5.4,1.07,-.12], [5.85,1.48,-.10], [6.12,1.56,.04], [6.42,1.31,.27],
];
const chin = [[0,.448,-.15],[.9,.473,-.14],[1.7,.45,-.12],[2.22,.415,-.060],[2.61,.333,.12]];
const moustache = [
  [0,.967,.826],[.6,.990,.804],[1.3,.981,.782],[2,.952,.755],
  [2.7,.899,.751],[3.32,.836,.658],[3.85,.763,.623],
];

const cheekGrowth=[
  [0,.457,-.19],[1,.458,-.19],[1.9,.445,-.18],[2.63,.457,-.17],[3.10,.61,-.16],
  [3.36,.79,-.155],[3.85,.85,-.15],[4.30,.84,-.14],[4.85,.97,-.13],
  [5.13,1.21,-.12],[5.35,1.50,-.09],[5.54,1.59,.05],[5.73,1.35,.33],
];
const tuft=[[0,.423,-.11],[.76,.458,-.10],[1.48,.445,-.09],[2.10,.395,-.052],[2.63,.297,.090]];
const lipGrowth=[
  [0,.987,.805],[.60,.999,.776],[1.25,1.000,.758],[2.00,.985,.739],
  [2.70,.954,.738],[3.22,.911,.700],[3.71,.851,.659],[4.12,.775,.611],[4.45,.700,.591],
];

function fittedPatch(name, sections, pointAt, shape, colour, rounding=0, jawWrap=0) {
  const mirrored = [...sections.slice(1).reverse().map(([u,hi,lo])=>[-u,hi,lo]),...sections];
  // Small intervals keep the shell against the turning plane at the jaw.
  const columns = [];
  for (let i=0;i<mirrored.length-1;i++) {
    const a=mirrored[i], b=mirrored[i+1], steps=Math.ceil((b[0]-a[0])/.40);
    for (let j=0;j<steps;j++) columns.push(a.map((v,k)=>mix(v,b[k],j/steps)));
  }
  columns.push(mirrored.at(-1));
  const rows = [0,.075,.22,.40,.57,.72,.84,.93,1];
  const vertices=[], inner=[], triangles=[], anchors=[];
  const maxSpan=sections.at(-1)[0];
  const width=pointAt(6,.26)[0], height=pointAt(0,1.73)[1]/1.73;
  for (const t of rows) for (const [column,upper,lower] of columns) {
    // At the sideburn the shell stops ahead of the ear. Lower rows turn
    // progressively behind the earlobe to follow the mandibular angle.
    const span=column+Math.sign(column)*jawWrap*smooth(4.6,maxSpan,Math.abs(column))*smooth(.08,.59,t);
    const level=mix(upper,lower,t), skin=pointAt(span,level);
    const across=sub(pointAt(span+.025,level),pointAt(span-.025,level));
    const up=sub(pointAt(span,level+.012),pointAt(span,level-.012));
    const normal=unit(cross(across,up));
    const horizontal=Math.abs(column)/maxSpan;
    const edge=smooth(0,.15,t)*smooth(1,.89,horizontal)*smooth(1,.88,t);
    const offset=shape({span,level,t,horizontal,edge,normal,skin,upper,lower,width});
    // A small outward roll makes the hairline legible; the return wall
    // terminates inside the skin even at the sideburn and goatee corners.
    const roll=.012+edge*.015;
    vertices.push(skin.map((v,i)=>v+normal[i]*roll+offset[i]*(i===1?height:width)));
    inner.push(skin.map((v,i)=>v-normal[i]*.050));
    anchors.push({span,level,point:skin});
  }
  const count=vertices.length, stride=columns.length;
  vertices.push(...inner);
  const front=([a,b,c])=>triangles.push([a,b,c],[count+c,count+b,count+a]);
  for (let j=0;j<rows.length-1;j++) for (let i=0;i<stride-1;i++) {
    const a=j*stride+i,b=a+1,d=a+stride,c=d+1;
    front([a,d,c]); front([a,c,b]);
  }
  const boundary=[];
  for(let i=0;i<stride;i++) boundary.push(i);
  for(let j=1;j<rows.length;j++) boundary.push(j*stride+stride-1);
  for(let i=stride-2;i>=0;i--) boundary.push(count-stride+i);
  for(let j=rows.length-2;j>0;j--) boundary.push(j*stride);
  boundary.forEach((a,i)=>{
    const b=boundary[(i+1)%boundary.length];
    triangles.push([a,b,b+count],[a,b+count,a+count]);
  });
  return {name,vertices,triangles,colour,anchors,rounding:rounding?vertices.map(()=>rounding):undefined};
}

export function createHeadFacialHair({style='none',colour='#754d38',landmarks,pointAt=landmarks?.pointAt,geometryVersion='v8'}={}) {
  if(style==='none'||!HEAD_BEARD_STYLES.includes(style)) return [];
  if(typeof pointAt!=='function') throw new TypeError('Facial hair requires the final head surface.');
  const goatee=style==='goatee', long=style==='full'||style==='pointed';
  if (geometryVersion!=='v7') {
    const beard=fittedPatch(goatee?'Fitted chin tuft':'Fitted cheek and jaw beard',goatee?tuft:cheekGrowth,pointAt,
      ({span,t,level,horizontal,edge})=>{
        const angle=Math.min(Math.abs(span)/5.73,1)*Math.PI*.52;
        const under=smooth(.52,-.065,level);
        const cheek=Math.sin(Math.PI*horizontal);
        // Keep broad paired jaws and a central chin mass. Only their outer
        // volume grows past the mandible; the entire return hugs its skin.
        const chinMass=Math.exp(-Math.pow(horizontal/(long?.55:.64),2));
        const lobe=1-.18*Math.exp(-Math.pow((horizontal-.39)/.14,2));
        const depth=edge*(goatee?.165:long?.38:.254)*(.73+.27*cheek)*lobe;
        const drop=goatee?.095:long?.76:.27;
        return [Math.sign(span)*Math.sin(angle)*depth,
          -drop*under*(.15+.85*chinMass)*edge**.62,
          Math.cos(angle)*depth+under*edge*chinMass*(long?.20:.060)];
      },colour,goatee?.33:.52,goatee?0:.89);
    // Horizontal levels of the face chart rise towards the outer cheek. Fit
    // both contours at their intended physical height so the wings sweep down.
    const height=pointAt(0,1.73)[1]/1.73;
    const levelAtHeight=(u,wanted)=>{
      let low=.32,high=1.18;
      for(let i=0;i<16;i++){
        const mid=(low+high)/2;
        if(pointAt(u,mid)[1]<wanted*height)low=mid; else high=mid;
      }
      return (low+high)/2;
    };
    const ends=lipGrowth.map(([span,hi,lo])=>{
      const side=smooth(2.52,4.45,span), wing=Math.exp(-Math.pow((span-3.1)/.94,2));
      const u=span*(goatee?.99:long?1.10:1.04);
      const fan=smooth(1,2.45,span)*(1-smooth(3.56,4.45,span));
      const upper=hi+(long?.185*fan:wing*(goatee?.008:.043))-.060*side;
      const lower=lo+(goatee?.010:long?-.14:-.035)*side;
      return [u,levelAtHeight(u,upper),levelAtHeight(u,lower)];
    });
    const lip=fittedPatch('Fitted moustache',ends,pointAt,
      ({span,t,horizontal,skin,width,upper,lower})=>{
        const a=pointAt(span,upper),b=pointAt(span,lower);
        const bridge=Math.max(0,(mix(a[2],b[2],t)-skin[2])/width);
        const lobe=1-.18*Math.exp(-Math.pow(horizontal/.14,2));
        const wing=1-smooth(.82,1,horizontal);
        const radius=goatee?.118:long?.184:.135;
        const bevel=smooth(0,.33,t)*(1-.55*smooth(.66,1,t));
        return [0,0,(.014+bevel*radius*lobe+bridge)*wing];
      },colour,.54);
    return [beard,lip];
  }
  const growth=long?.80:goatee?.19:.14;
  const beard=fittedPatch(goatee?'Fitted chin tuft':'Fitted cheek and jaw beard',goatee?chin:cheeks,pointAt,
    ({span,level,horizontal,edge})=>{
      const under=smooth(.47,-.10,level), centre=1-horizontal;
      const direction=Math.min(Math.abs(span)/6.4,1)*Math.PI*.54;
      const depth=edge*(long?.20:goatee?.105:.095);
      return [
        Math.sign(span)*Math.sin(direction)*depth,
        -growth*under*(.12+.88*centre**1.45)*(edge**.62),
        Math.cos(direction)*depth + under*edge*centre*(long?.16:.018),
      ];
    },colour);
  const lip=fittedPatch('Fitted moustache',moustache,pointAt,({span,horizontal,edge})=>{
    const lobe=.62+.38*Math.sin(Math.PI*horizontal);
    return [Math.sign(span)*.014*edge,0,.128*lobe*edge];
  },colour);
  return [beard,lip];
}
