import * as THREE from 'three';

const point=(x,y,z)=>new THREE.Vector3(x,y,z);

function bridge(b,top,bottom,color,topSkin,bottomSkin,skip=-1) {
  // Zip two closed rims, also when they have different vertex counts.
  let a=0,c=0;
  while (a<top.length || c<bottom.length) {
    const nextTop=(a+1)*bottom.length, nextBottom=(c+1)*top.length;
    const t=top[a%top.length],d=bottom[c%bottom.length];
    const nt=top[(a+1)%top.length],nd=bottom[(c+1)%bottom.length];
    const draw=a!==skip;
    if (nextTop<=nextBottom) {
      if (draw) b.triangle(t,nt,d,color,[topSkin,topSkin,bottomSkin],.023);
      a++;
    }
    if (nextBottom<=nextTop) {
      if (draw) b.triangle(nextTop<=nextBottom?nt:t,nd,d,color,[topSkin,bottomSkin,bottomSkin],.023);
      c++;
    }
  }
}

export function pelvicSeam(b,a,ring,hipSkin,colour) {
  const u=a.fitUnit, z=-.007*u;
  const front=point(0,a.hip-.047*u,z+a.hipDepth*.88);
  const back=point(0,a.hip-.049*u,z-a.hipDepth*.79);
  const saddle=point(0,a.hip-.094*u,z+.018*u);
  b.triangle(ring[9],ring[0],front,colour,hipSkin);
  b.triangle(ring[4],ring[5],back,colour,hipSkin);
  return {L:[...ring.slice(0,5),back,saddle,front],R:[...ring.slice(5).reverse(),back,saddle,front]};
}

export function fitLeg(b,a,side,sections,pelvis,hipSkin,footSkin,skinTone,shorts) {
  const sign=side==='L'?1:-1, x=sign*a.legSpread, u=a.fitUnit;
  sections[0]={center:[x,a.hip,0],points:pelvis,skin:hipSkin};
  sections[1].center=[x,a.hip-(a.hip-a.knee)*.35,-.010*u];
  sections[1].width=a.thigh;sections[1].depth=Math.max(a.thigh*1.2,a.hipDepth*.88);
  sections[2].center[1]=a.hip-(a.hip-a.knee)*a.shortsBreak;
  sections[2].center[2]=.003*u;
  sections[2].width=a.thigh*.84;sections[2].depth=Math.max(a.thigh*.98,a.hipDepth*.71);
  sections[3].center[2]=.010*u;sections[3].width=a.calf*.79;sections[3].depth=a.calf*.80;
  sections[4].center[2]=-.013*u;
  sections[5].center[1]=a.bootTop;
  sections[6].center=[x,.071*u,-.004*u];sections[6].skin=footSkin;
  const leg=b.loft(sections,row=>row<1?shorts:skinTone,8,{
    vertical:true,phase:0,sculpt:true,sculptStrength:.24,crossSectionSign:sign,caps:false,trackCells:true,
  });
  const w=a.footWidth,l=a.footLength;
  const foot=b.loft([
    {center:sections[6].center,points:leg.at(-1),skin:footSkin},
    {center:[x,.049*u,.119*l],width:w*.71,depth:l*.39,skin:footSkin},
    {center:[x,.025*u,.175*l],width:w,depth:l*.53,skin:footSkin},
    {center:[x,0,.175*l],width:w*.97,depth:l*.53,skin:footSkin},
  ],skinTone,8,{vertical:true,phase:0,crossSectionSign:sign,caps:{start:false,end:true},trackCells:true,
    point(p,section,row,n,angle) {
      const fore=Math.max(0,Math.cos(angle));
      p.x+=sign*(Math.max(0,p.z)*.18-w*.06*fore);
      if(row===2) p.y+=u*(.012*(1-fore)-.006*fore);
      if(row>=2 && fore>.35) p.z-=l*.07*Math.max(0,Math.sin(angle));
      return p;
    }
  });
  return {leg,foot};
}

// A closed palm has the same knuckles, four fingers and thumb as the open
// hand. Its cross sections turn around the measured handle radius.
export function palmGrip(a,side,radius,axis){
  const across=axis.clone().negate();
  const down=point(0,-1,0).projectOnPlane(across).normalize();
  const front=across.clone().cross(down).multiplyScalar(side==='L'?1:-1);
  const center=down.clone().multiplyScalar(.54*a.handLength)
    .addScaledVector(front,.090*a.handLength+radius);
  return {across,front,down,center,radius};
}

export function fitHand(b,a,side,wristRing,wristSkin,handSkin,skinTone,grasp) {
  const s=side==='L'?1:-1,L=a.handLength,wrist=a.joints['Hand_'+side];
  const {across,front,down}=grasp??{across:point(.67*s,0,-.742),front:point(-.742*s,0,-.67),down:point(0,-1,0)};
  const local=(u,v,d)=>wrist.clone().addScaledVector(across,u*L).addScaledVector(front,v*L).addScaledVector(down,d*L);
  const rim=(depth,width,thickness)=>{
    const face=[],back=[];
    for(let i=0;i<5;i++){
      const u=(i/2-1)*width;
      face.push(local(u,thickness,depth-.028*Math.cos((i-2)*.9)));
      back.unshift(local(u,-thickness,depth));
    }
    return [...face,...back];
  };
  const palm=rim(.23,.21,.093),knuckles=rim(.54,.255,.105);
  bridge(b,[...wristRing].reverse(),palm,skinTone,wristSkin,handSkin);
  bridge(b,palm,knuckles,skinTone,handSkin,handSkin,9);
  const thumbRoot=[palm[9],palm[0],knuckles[0],knuckles[9]];
  const r=grasp?grasp.radius/L:0, handle=.090+r;
  const thumbMiddle=grasp
    ?[local(-.31,.03+.4*r,.35),local(-.32,.15+.4*r,.34),local(-.34,.17+.4*r,.45),local(-.32,.04+.4*r,.46)]
    :[local(-.26,-.048,.43),local(-.26,.084,.42),local(-.33,.092,.60),local(-.32,-.032,.62)];
  const thumbEnd=grasp
    ?[local(-.135,handle-.03,.46-r),local(-.13,handle+.08,.45-r),local(-.14,handle+.09,.54-r),local(-.15,handle-.015,.54-r)]
    :[local(-.34,.005,.63),local(-.33,.095,.64),local(-.35,.10,.72),local(-.38,.025,.72)];
  bridge(b,thumbRoot,thumbMiddle,skinTone,handSkin,handSkin);
  bridge(b,thumbMiddle,thumbEnd,skinTone,handSkin,handSkin);b.polygon(thumbEnd,skinTone,handSkin);
  for(let i=0;i<4;i++){
    const root=[knuckles[i],knuckles[i+1],knuckles[8-i],knuckles[9-i]];
    const center=local(-.255+(i+.5)*.1275,0,.54);
    const length=[.43,.47,.425,.335][i]*L;
    const section=(t,width,curl)=>{
      if(!grasp)return root.map(p=>p.clone().sub(center).multiplyScalar(width).add(center)
        .addScaledVector(down,t*length).addScaledVector(front,curl*L));
      const sweep=Math.min(3.0,length/(L*(r+.054))),angle=t*sweep;
      const radius=t===1?handle:handle/Math.cos(.25*sweep);
      const mid=local(-.255+(i+.5)*.1275,handle-radius*Math.cos(angle),.54+radius*Math.sin(angle));
      const radial=front.clone().multiplyScalar(Math.cos(angle)).addScaledVector(down,-Math.sin(angle));
      return root.map(p=>{
        const offset=p.clone().sub(center);
        return mid.clone().addScaledVector(across,width*offset.dot(across))
          .addScaledVector(radial,width*offset.dot(front));
      });
    };
    const joint=section(.52,.83,.025),tip=section(1,.57,.082);
    bridge(b,root,joint,skinTone,handSkin,handSkin);bridge(b,joint,tip,skinTone,handSkin,handSkin);
    b.polygon(tip,skinTone,handSkin);
  }
}
