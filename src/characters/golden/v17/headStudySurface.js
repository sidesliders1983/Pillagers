const bell = (value,centre,width) => Math.exp(-Math.pow((value-centre)/width,2));

/**
 * One connected, bilaterally constructed skin. The central columns follow
 * actual lip, philtrum, nose-wing and bridge landmarks. Lateral columns follow
 * much larger cheek planes, so a lip bevel does not become a whole-head band.
 * Every named facial feature is a contour in this surface, not an attached part.
 */
export function headSurface(pointMap) {
  const outerKeys = [
    {y:.04, p:[[.48,.10,.73],[.66,.19,.44],[.74,.26,-.04]],depth:.45},
    {y:.26, p:[[.63,.32,.88],[.85,.40,.55],[.95,.47,-.03]],depth:.70},
    {y:1.18,p:[[.68,1.22,1.00],[.95,1.30,.79],[1.12,1.25,-.015]],depth:1.00},
    {y:1.42,p:[[.65,1.44,.950],[.92,1.47,.74],[1.09,1.46,-.025]],depth:1.03},
    {y:1.73,p:[[.65,1.755,.85],[.86,1.75,.67],[1.055,1.72,-.035]],depth:1.02},
    {y:2.11,p:[[.65,2.11,.75],[.84,2.05,.60],[.98,1.97,-.06]],depth:.94},
    {y:2.43,p:[[.56,2.39,.40],[.71,2.34,.27],[.79,2.29,-.10]],depth:.68},
  ];
  const outerAt = y => {
    let b=outerKeys.findIndex(key=>key.y>=y);
    if(b<0)b=outerKeys.length-1;
    const a=outerKeys[Math.max(0,b-1)],c=outerKeys[b];
    const t=c.y===a.y?0:(y-a.y)/(c.y-a.y);
    return {p:a.p.map((p,j)=>p.map((v,k)=>v+(c.p[j][k]-v)*t)),depth:a.depth+(c.depth-a.depth)*t};
  };
  // Four frontal columns per side: centre, inner feature, feature shoulder,
  // feature edge. The y coordinates deliberately draw the lip peaks and wings.
  const sections = [
    {name:'chinBase',y:.04,p:[[0,.04,.82],[.14,.035,.83],[.28,.045,.82],[.41,.07,.78]]},
    {name:'chin',y:.26,p:[[0,.26,1.02],[.14,.265,1.02],[.29,.27,1.01],[.43,.28,.96]]},
    {name:'chinCrease',y:.43,p:[[0,.43,.994],[.12,.435,1.002],[.27,.46,1.005],[.43,.515,.965]]},
    {name:'lowerLipEdge',y:.50,p:[[0,.49,1.055],[.12,.50,1.06],[.27,.535,1.035],[.43,.578,.98]]},
    {name:'lowerLip',y:.56,p:[[0,.555,1.128],[.12,.555,1.125],[.27,.57,1.079],[.43,.604,.99]]},
    {name:'seamLower',y:.621,p:[[0,.621,1.085],[.12,.626,1.095],[.27,.627,1.045],[.43,.630,.99]]},
    {name:'seamUpper',y:.627,p:[[0,.627,1.085],[.12,.632,1.095],[.27,.631,1.045],[.43,.633,.99]]},
    {name:'upperLip',y:.70,p:[[0,.687,1.124],[.12,.710,1.139],[.27,.680,1.077],[.43,.652,.985]]},
    {name:'upperLipRoot',y:.78,p:[[0,.78,1.045],[.12,.78,1.045],[.27,.77,1.035],[.43,.745,.99]]},
    {name:'philtrum',y:.88,p:[[0,.88,1.072],[.14,.875,1.087],[.265,.88,1.064],[.43,.88,.995]]},
    {name:'noseUnderside',y:1.02,p:[[0,1.009,1.202],[.158,1.020,1.164],[.298,1.040,1.187],[.391,1.047,1.030]]},
    {name:'noseTipLower',y:1.06,p:[[0,1.090,1.309],[.184,1.091,1.303],[.324,1.091,1.253],[.409,1.087,1.068]]},
    {name:'noseTipUpper',y:1.18,p:[[0,1.198,1.309],[.178,1.183,1.296],[.303,1.155,1.216],[.429,1.183,1.068]]},
    {name:'bridge',y:1.42,p:[[0,1.42,1.134],[.148,1.425,1.109],[.304,1.435,.994],[.47,1.45,.930]]},
    {name:'brow',y:1.73,p:[[0,1.73,1.001],[.13,1.74,.976],[.29,1.75,.949],[.47,1.755,.921]]},
    {name:'forehead',y:2.11,p:[[0,2.11,.865],[.16,2.12,.86],[.32,2.12,.835],[.48,2.12,.805]]},
    {name:'scalp',y:2.43,p:[[0,2.43,.57],[.13,2.445,.565],[.26,2.44,.54],[.41,2.42,.49]]},
  ];
  const vertices = [], rings = [], landmarks = {};
  for (const section of sections) {
    const outer=outerAt(section.y);
    const points=[...section.p,...outer.p];
    // Two genuinely planar cheek patches prevent the many mouth contours
    // from introducing alternating slope bands across the cheeks.
    if(section.y>=.26&&section.y<=1.18){
      for(const i of [3,4]){
        const [x,y]=points[i];points[i][2]=.99+.1765*(y-.63)-.3892*(x-.43);
      }
      const [x,y]=points[5];points[5][2]=.85+.193*(y-.30)-.921*(x-.64);
      // A shallow fold separates the alar wing from the cheek pedestal.
      points[3][2]-=.071*bell(section.y,1.055,.16);
      points[4][2]+=.075*bell(section.y,1.13,.34)-.027*bell(section.y,.55,.24);
      points[5][2]+=.037*bell(section.y,1.18,.32);
    }
    const front = [...points.slice(1).reverse().map(([x,y,z]) => [-x,y,z]), ...points];
    const [width,y]=points.at(-1),depth=outer.depth;
    // Continue from the right cheek around the full posterior skull to the left.
    const back = [
      [width*.87,y+.015,-depth*.55],
      [width*.48,y+.025,-depth*.89],
      [0,y+.03,-depth],
      [-width*.48,y+.025,-depth*.89],
      [-width*.87,y+.015,-depth*.55],
    ];
    const ring = [...front,...back].map(p => { vertices.push(p); return vertices.length-1; });
    rings.push(ring);
    landmarks[section.name]=section.p.map(p=>[...p]);
  }
  const triangles = [], regions = [], frontTriangles = [];
  const add = (face, region='skin', front=false) => {
    triangles.push(face); regions.push(region); if(front) frontTriangles.push(face);
  };
  for (let row = 0; row < rings.length-1; row++) {
    for (let col = 0; col < 18; col++) {
      const n = (col+1)%18;
      const a=rings[row][col], b=rings[row][n], c=rings[row+1][n], d=rings[row+1][col];
      const front=col<12;
      const mouth=col>=3&&col<=8;
      let region='skin';
      if(mouth&&(row===3||row===4))region='lowerLip';
      if(mouth&&row===5)region='seam';
      if(mouth&&row===6)region='upperLip';
      const faces=(col+row)%2?[[a,b,d],[b,c,d]]:[[a,b,c],[a,c,d]];
      for(const face of faces) add(face,region,front);
    }
  }
  const bottom=vertices.push([0,-.005,-.05])-1, top=vertices.push([-.025,2.62,-.17])-1;
  for(let col=0;col<18;col++) {
    const n=(col+1)%18;
    add([rings[0][n],rings[0][col],bottom]);
    add([rings.at(-1)[col],rings.at(-1)[n],top]);
  }
  // Fitting anchors include the actual outer jaw and cheek, not just the
  // central feature columns. Accessories receive these in final coordinates.
  landmarks.jawEdge=[vertices[rings[1][0]].slice(),vertices[rings[1][12]].slice()];
  landmarks.cheekEdge=[vertices[rings[12][0]].slice(),vertices[rings[12][12]].slice()];
  if(pointMap){
    for(let i=0;i<vertices.length;i++)vertices[i]=pointMap(vertices[i]);
    for(const name of Object.keys(landmarks))landmarks[name]=landmarks[name].map(pointMap);
  }
  /** Barycentric projection onto the authored frontal skin, for brow anchors. */
  const frontZ = (x,y) => {
    for(const face of frontTriangles) {
      const [a,b,c]=face.map(i=>vertices[i]);
      const den=(b[1]-c[1])*(a[0]-c[0])+(c[0]-b[0])*(a[1]-c[1]);
      if(Math.abs(den)<1e-10) continue;
      const u=((b[1]-c[1])*(x-c[0])+(c[0]-b[0])*(y-c[1]))/den;
      const v=((c[1]-a[1])*(x-c[0])+(a[0]-c[0])*(y-c[1]))/den;
      if(u>=-1e-6&&v>=-1e-6&&u+v<=1.000001) return u*a[2]+v*b[2]+(1-u-v)*c[2];
    }
    return .75;
  };
  // A continuous chart on the actual triangulated skin, including the
  // underside of the jaw. Span counts front columns from the midline, and
  // level follows the canonical rings before any recipe deformation.
  function pointAt(span, level) {
    const column = 6 + span, cell = Math.floor(column), u = column - cell;
    const left = (cell + 18) % 18, right = (left + 1) % 18;
    const mix = (a,b,t) => a.map((v,i) => v + (b[i]-v)*t);
    const a0 = vertices[rings[0][left]], b0 = vertices[rings[0][right]];
    if (level <= sections[0].y) {
      return mix(mix(a0,b0,u), vertices[bottom], Math.min(1,(sections[0].y-level)/.32));
    }
    const last = sections.at(-1).y;
    if (level > last) {
      const ring = rings.at(-1);
      return mix(mix(vertices[ring[left]],vertices[ring[right]],u), vertices[top], Math.min(1,(level-last)/(2.62-last)));
    }
    const row = sections.findIndex(section => section.y >= level) - 1;
    if (row < 0) throw new RangeError('Surface sample above the scalp');
    const t = (level-sections[row].y)/(sections[row+1].y-sections[row].y);
    const a = vertices[rings[row][left]], b = vertices[rings[row][right]];
    const c = vertices[rings[row+1][right]], d = vertices[rings[row+1][left]];
    if ((row+left)%2) {
      return u+t <= 1 ? a.map((v,i)=>v+(b[i]-v)*u+(d[i]-v)*t)
        : c.map((v,i)=>v+(d[i]-v)*(1-u)+(b[i]-v)*(1-t));
    }
    return u >= t ? a.map((v,i)=>v+(b[i]-v)*(u-t)+(c[i]-v)*t)
      : a.map((v,i)=>v+(c[i]-v)*u+(d[i]-v)*(t-u));
  }
  // Soften the neighbouring nasal and lip planes only; retain the larger
  // cheek, jaw and forehead facets. Connectivity and silhouette stay explicit.
  const rounding = vertices.map((_,i) => {
    const row = Math.floor(i/18), column = Math.abs(i%18-6);
    if (column>5 || row>=sections.length) return 0;
    const lateral = [1,1,.95,.75,.40,.25][column];
    if (row>=9 && row<=14) return lateral*[.72,.80,.78,.81,.76,.44][row-9];
    if (row===5 || row===6) return lateral*.52;
    return row>=1 && row<=8 ? .54*(.70+.30*lateral) : .24;

  });
  // Legacy accessory callers pass the model's landmarks. Keep their numeric
  // entries serializable while offering the final side/underside chart too.
  Object.defineProperty(landmarks,'pointAt',{value:pointAt});
  return {vertices,triangles,regions,frontZ,landmarks,pointAt,rounding};
}
