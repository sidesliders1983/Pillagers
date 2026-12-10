import { ARMOR, allowsArmor, armorSurface, buildArmor } from './armor.js';
import { WARDROBE, wardrobeForResident, wardrobeSurface, buildWardrobe } from './wardrobe.js';
import * as THREE from 'three';
import { SurfaceBuilder, skin } from './geometry.js';
import { sculptFace, faceEnvelope } from './face.js';
import { createHeadStudy } from './headStudyModel.js';
import { headwearMount } from './headwear.js';
import { handheldMount } from './handheld.js';
import { mountStudyHead } from './labHeadMount.js';
import { createMeshyPlayer, isMeshyClip } from './meshyMotion.js';
import { fitBodyDimensions } from './bodyFitDesign.js';
import { pelvicSeam, fitLeg, fitHand } from './bodyFitSurface.js';
import { createBodyFit, forearmHair, cloakPin, shirtHemTexture } from './bodyFit.js';
import { CHARACTER_PRESETS, varyProfile } from './profiles.js';
export { CHARACTER_PRESETS, varyProfile };

export const RIG_SIGNATURE = 'fjordside-character-study-v1';
const BONE_NAMES = ['Root', 'Hips', 'Spine', 'Chest', 'Neck', 'Head',
  'UpperArm_L', 'Forearm_L', 'Hand_L', 'UpperArm_R', 'Forearm_R', 'Hand_R',
  'Thigh_L', 'Shin_L', 'Foot_L', 'Thigh_R', 'Shin_R', 'Foot_R'];
const I = Object.fromEntries(BONE_NAMES.map((name, i) => [name, i]));
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const mix = (a, b, t) => a + (b - a) * t;
const shade = (hex, lightness) => '#' + new THREE.Color(hex).offsetHSL(0, 0, lightness).getHexString();

// The same anatomical centreline deforms bind joints, body and all garments.
// A forward head/upper torso therefore survives Still and Body study modes;
// it is an actual shape, not an idle-animation-only identity cue.
function posturePosition(a, point) {
  const u = THREE.MathUtils.clamp((point.y - a.hip) / (a.headBottom - a.hip), 0, 1);
  point.z += (a.forwardLean ?? 0) * u * u * (3 - 2 * u);
  return point;
}

function makeAnatomy(profile) {
  const a = { ...profile.anatomy };
  if (profile.studyHead) fitBodyDimensions(a,profile.studyHead);
  a.bellyHalf ??= mix(a.waistHalf, a.chestHalf, .38);
  a.bellyDepth ??= mix(a.waistDepth, a.chestDepth, .38);
  const joints = {
    Root: V(0, 0, 0), Hips: V(0, a.hip, 0), Spine: V(0, a.waist, 0),
    Chest: V(0, a.chest, 0), Neck: V(0, a.neck, 0), Head: V(0, a.headBottom + .10, 0)
  };
  for (const [side, sign] of [['L', 1], ['R', -1]]) {
    joints['UpperArm_' + side] = V(sign * a.shoulderHalf, a.shoulder, 0);
    joints['Forearm_' + side] = V(sign * (a.shoulderHalf + a.elbowOut), a.elbowY, .015);
    joints['Hand_' + side] = V(sign * (a.shoulderHalf + a.wristOut), a.wristY, .035);
    joints['Thigh_' + side] = V(sign * a.legSpread, a.hip, 0);
    joints['Shin_' + side] = V(sign * a.legSpread, a.knee, 0);
    joints['Foot_' + side] = V(sign * a.legSpread, .10, 0);
  }
  return { ...a, joints };
}

function makeSkeleton(a) {
  const bones = BONE_NAMES.map(name => { const bone = new THREE.Bone(); bone.name = name; return bone; });
  const parents = [-1, 0, 1, 2, 3, 4, 3, 6, 7, 3, 9, 10, 1, 12, 13, 1, 15, 16];
  bones.forEach((bone, index) => {
    const parent = parents[index];
    bone.position.copy(posturePosition(a, a.joints[bone.name].clone()));
    if (parent >= 0) {
      bone.position.sub(posturePosition(a, a.joints[BONE_NAMES[parent]].clone()));
      bones[parent].add(bone);
    }
  });
  const map = Object.fromEntries(bones.map(bone => [bone.name, bone]));
  return { bones, map, parents, skeleton: new THREE.Skeleton(bones) };
}

const section = (x, y, z, width, depth, influence) => ({ center: [x, y, z], width, depth, skin: influence });
function torsoSections(a, clearance = 0) {
  if (a.fitUnit) {
    const u=a.fitUnit;
    const collar=section(0,a.neck-.035,0,a.collarHalf+clearance,
      a.collarDepth+clearance,skin(I.Neck,I.Chest,.25));
    // The fitted opening and the portrait have the same front meridian.
    // The upper chest carries that depth into the slope of the shoulders.
    collar.phase=0;
    const shoulderDepth=Math.max(mix(a.collarDepth,a.chestDepth,.5),a.collarDepth*1.06+.0015*u);
    return [
      section(0,a.hip,-.012*u,a.hipHalf+clearance,a.hipDepth+clearance,skin(I.Hips)),
      section(0,mix(a.hip,a.waist,.31),-.004*u,mix(a.hipHalf,a.waistHalf,.32)+clearance,mix(a.hipDepth,a.waistDepth,.45)+clearance,skin(I.Hips,I.Spine,.18)),
      section(0,a.waist,a.bellyForward,a.waistHalf+clearance,a.waistDepth+clearance,skin(I.Spine,I.Hips,.25)),
      section(0,mix(a.waist,a.chest,.49),a.bellyForward*.7,mix(a.waistHalf,a.chestHalf,.48)+clearance,mix(a.waistDepth,a.chestDepth,.42)+clearance,skin(I.Spine,I.Chest,.4)),
      section(0,a.chest,.012*u,a.chestHalf+clearance,a.chestDepth+clearance,skin(I.Chest,I.Spine,.15)),
      section(0,a.shoulder-.042*u,-.004*u,a.shoulderHalf*.99+clearance,a.chestDepth*.94+clearance,skin(I.Chest)),
      section(0,a.shoulder+.008*u,0,a.shoulderHalf*.88+clearance,shoulderDepth+clearance,skin(I.Chest)),
      collar
    ];
  }
  return [
    section(0, a.hip - .07, 0, a.hipHalf*.94 + clearance, a.hipDepth*.92 + clearance, skin(I.Hips)),
    section(0, a.hip + (a.waist-a.hip)*.24, -.006, a.hipHalf*1.03 + clearance, a.hipDepth + clearance, skin(I.Hips,I.Spine,.15)),
    section(0, a.waist, .008, a.waistHalf + clearance, a.waistDepth + clearance, skin(I.Spine, I.Hips, .25)),
    section(0, a.waist + (a.chest - a.waist) * .38, .012, a.bellyHalf + clearance, a.bellyDepth + clearance, skin(I.Spine, I.Chest, .20)),
    section(0, a.chest-.025, .017, a.chestHalf + clearance, a.chestDepth + clearance, skin(I.Chest, I.Spine, .25)),
    section(0, a.shoulder-.035, -.013, a.shoulderHalf*.88 + clearance, a.chestDepth*.88 + clearance, skin(I.Chest)),
    section(0, a.shoulder+.035, -.018, a.shoulderHalf*.72 + clearance, a.chestDepth*.63 + clearance, skin(I.Chest)),
    section(0, a.neck - .035, 0, a.headHalf * .45 + clearance, a.headDepth * .53 + clearance, skin(I.Neck, I.Chest, .25))
  ];
}

function buildFace(b, a, p) {
  const c = p.colors, s = skin(I.Head);
  const face = sculptFace(a, p);
  const head = face.envelope, h = head.headTop - head.headBottom, y = head.headBottom;
  const tint = (target, amount) => '#' + new THREE.Color(c.skin).lerp(new THREE.Color(target), amount).getHexString();
  // Broad material regions support the sculpted planes. The orbital colour is
  // a soft skin shadow, never an eye shape; clay mode keeps the same geometry.
  const palette = {
    skin: c.skin,
    orbital: tint('#704c52', .31),
    noseSide: tint('#93604f', .09),
    underNose: tint('#754b4a', .25),
    cheek: tint('#bf786c', .12),
    upperLip: tint('#8a4c4d', .38),
    lowerLip: tint('#ba7870', .25),
  };
  for (const patch of face.patches) b.polyhedron(face.vertices, patch.faces, palette[patch.region], s, .012);
  for (const sign of [-1, 1]) {
    // A small ear has a clear silhouette and a recessed warm plane.
    b.wedge([[sign * head.headHalf * .91, y + h * .54, -.005], [sign * head.headHalf * 1.13, y + h * .58, -.005],
      [sign * head.headHalf * 1.04, y + h * .32, .025], [sign * head.headHalf * .93, y + h * .42, .075]], c.skin, s);
  }
}

function limbSections(a, side, type, clearance = 0) {
  const sign = side === 'L' ? 1 : -1;
  if (type === 'arm') {
    const shoulder = a.joints['UpperArm_' + side], elbow = a.joints['Forearm_' + side], wrist = a.joints['Hand_' + side];
    const u = I['UpperArm_' + side], l = I['Forearm_' + side], hand = I['Hand_' + side];
    return [
      { center: shoulder.clone().add(V(-sign*a.arm*.72,.025,-.012)).toArray(), width: a.arm*.70 + clearance, depth: a.arm*.78 + clearance, skin: skin(u,I.Chest,.60) },
      { center: shoulder.clone().lerp(elbow,.15).toArray(), width: a.arm*1.12 + clearance, depth: a.arm*1.06 + clearance, skin: skin(u,I.Chest,.18) },
      { center: shoulder.clone().lerp(elbow,.44).add(V(sign*.008,0,.015)).toArray(), width: a.arm*1.01 + clearance, depth: a.arm*1.07 + clearance, skin: skin(u) },
      { center: elbow.toArray(), width: a.forearm*.82 + clearance, depth: a.forearm*.87 + clearance, skin: skin(u,l,.50) },
      { center: elbow.clone().lerp(wrist,.27).add(V(0,0,-.013)).toArray(), width: a.forearm*1.03 + clearance, depth: a.forearm*.95 + clearance, skin: skin(l) },
      { center: elbow.clone().lerp(wrist,.68).toArray(), width: a.forearm*.81 + clearance, depth: a.forearm*.76 + clearance, skin: skin(l) },
      { center: wrist.toArray(), width: a.wrist + clearance, depth: a.wrist * .88 + clearance, skin: skin(l, hand, .18) }
    ];
  }
  const thigh = I['Thigh_' + side], shin = I['Shin_' + side], foot = I['Foot_' + side], x = sign * a.legSpread;
  return [section(x*.87, a.hip + .045, -.012, a.thigh*.87 + clearance, a.thigh*.88 + clearance, skin(thigh, I.Hips, .45)),
    section(x, mix(a.hip, a.knee, .21), .008, a.thigh*1.02 + clearance, a.thigh*1.05 + clearance, skin(thigh)),
    section(x, mix(a.hip, a.knee, .60), .021, a.thigh*.85 + clearance, a.thigh*.94 + clearance, skin(thigh)),
    section(x, a.knee + .015, .024, a.calf*.91 + clearance, a.calf*.87 + clearance, skin(thigh, shin, .45)),
    section(x, mix(a.knee,.10,.27), -.020, a.calf*1.05 + clearance, a.calf*1.07 + clearance, skin(shin)),
    section(x, mix(a.knee,.10,.66), -.004, a.calf*.79 + clearance, a.calf*.85 + clearance, skin(shin)),
    section(x, .12, .02, a.ankle + clearance, a.ankle * .91 + clearance, skin(shin, foot, .20))];
}

// The shoulder is an opening in the torso surface, not a capped limb sitting
// on top of it. Its eight boundary points and weights are reused verbatim by
// the arm. Body and garment use this same junction construction.
const shoulderOpening=(r,n)=>(r===4||r===5)&&(n===1||n===2||n===6||n===7);
function joinedArmSections(a,side,clearance,torsoRings,torsoTemplate){
  const sections=limbSections(a,side,'arm',clearance);
  if(a.fitUnit){
    const shoulder=a.joints['UpperArm_'+side],elbow=a.joints['Forearm_'+side];
    sections[1].center=shoulder.clone().lerp(elbow,.22).toArray();
    sections[1].width=a.arm*.94+clearance;sections[1].depth=a.arm+clearance;
    sections[2].center=shoulder.clone().lerp(elbow,.60).toArray();
    sections[2].width=a.arm*.95+clearance;
  }
  const boundary=side==='L'?[[6,1],[6,2],[6,3],[5,3],[4,3],[4,2],[4,1],[5,1]]:
    [[6,8],[6,7],[6,6],[5,6],[4,6],[4,7],[4,8],[5,8]];
  const points=boundary.map(([r,n])=>torsoRings[r][n].clone());
  const center=points.reduce((sum,p)=>sum.add(p),V(0,0,0)).multiplyScalar(1/points.length);
  sections[0]={center:center.toArray(),width:0,depth:0,points,
    skin:boundary.map(([r])=>torsoTemplate[r].skin)};
  return sections;
}

const sleeveBoundary=(sections,amount)=>amount>.85?sections.length-1:amount>.55?4:2;

function buildFoot(b,a,side,base,clearance=0){
  const sign=side==='L'?1:-1,x=sign*a.legSpread,w=a.footWidth+clearance,l=a.footLength+clearance;
  const s=skin(I['Foot_'+side]);
  b.loft([
    section(x,0,l*.29-.048,w*.88,l*.52,s),
    section(x-sign*.010,.043,l*.29-.043,w,l*.54,s),
    section(x-sign*.013,.106,l*.16-.017,w*.82,l*.40,s),
    section(x,.178,-.012,a.ankle+clearance,a.ankle*.90+clearance,s)
  ],base,9,{vertical:true,sculpt:true,phase:0,point(point,ring,i,n,angle){
    // Narrow the rounded toe and turn its medial edge slightly inward.
    if(Math.cos(angle)>.2){point.x-=sign*.012*Math.cos(angle);if(i===2)point.y-=.027*Math.cos(angle);}
    return point;
  }});
}

function buildBody(a, p) {
  const b = new SurfaceBuilder(p.seed,p.studyHead ? .20 : 1), c = p.colors;
  b.armCoverage = [];
  const fitting=Boolean(a.fitUnit);
  // A neutral opaque sleeveless underlayer is part of the body study itself.
  const torsoTemplate=torsoSections(a);
  const torsoRings=b.loft(torsoTemplate,fitting?'#858178':'#8a7c6d',10,{vertical:true,sculpt:true,
    sculptStrength:fitting ? .30 : 1,skip:shoulderOpening,caps:{start:!fitting,end:!p.studyHead},trackCells:fitting});
  b.collar=torsoRings.at(-1);
  let pelvis;
  if(fitting){
    b.torsoRings=torsoRings;b.torsoSkins=torsoTemplate.map(section=>section.skin);
    b.fitRegions={torso:torsoRings.cells};b.hands={};
    b.fitCloth={shirt:[...torsoRings.segmentRanges],shorts:[]};
    b.fitLeather={boots:[],bracers:[]};
    const start=b.positions.length/3;
    pelvis=pelvicSeam(b,a,torsoRings[0],skin(I.Hips),'#686759');
    b.fitCloth.shorts.push([start,b.positions.length/3]);
  }
  if (!p.studyHead) b.loft([section(0, a.neck - .07, 0, a.headHalf * .39, a.headDepth * .43, skin(I.Neck)),
    section(0, a.headBottom + .07, .006, a.headHalf * .42, a.headDepth * .45, skin(I.Head, I.Neck, .45))], c.skin, 6, { vertical: true });
  for (const side of ['L', 'R']) {
    const sign = side === 'L' ? 1 : -1, hand = a.joints['Hand_' + side], hs = skin(I['Hand_' + side]);
    const arms=joinedArmSections(a,side,0,torsoRings,torsoTemplate);
    const surface=b.loft(arms,c.skin,8,{vertical:fitting,sculpt:true,sculptStrength:fitting ? .30 : 1,crossSectionSign:sign,
      caps:{start:false,end:!fitting},trackCells:fitting});
    b.armCoverage.push({segments:surface.segmentRanges,caps:surface.capRanges,sectionCount:arms.length});
    if(fitting) {
      b.fitRegions['arm'+side]=surface.cells;
      b.fitCloth.shirt.push(...surface.segmentRanges.slice(0,2));
      const {leg,foot}=fitLeg(b,a,side,limbSections(a,side,'leg'),pelvis[side],skin(I.Hips),skin(I['Foot_'+side]),c.skin,'#686759');
      b.fitRegions['leg'+side]=leg.cells;b.fitRegions['foot'+side]=foot.cells;
      b.fitCloth.shorts.push(...leg.segmentRanges.slice(0,2));
      b.fitLeather.bracers.push(surface.segmentRanges.at(-1));
      b.fitLeather.boots.push(leg.segmentRanges.at(-1),...foot.segmentRanges,...foot.capRanges.map(cap=>cap.range));
      const start=b.positions.length/3,rim=surface.at(-1),wristSkin=arms.at(-1).skin;
      fitHand(b,a,side,rim,wristSkin,hs,c.skin);
      b.hands[side]={start,end:b.positions.length/3,rim,wristSkin,handSkin:hs};
      continue;
    }
    b.loft(limbSections(a,side,'leg'),r=>r<=1?'#655e55':c.skin,9,{vertical:true,sculpt:true,caps:{start:false,end:true}});
    // The hand is one tapered faceted palm, with a triangular thumb.
    b.loft([
      section(hand.x, hand.y + .018, hand.z, a.wrist, a.wrist * .80, hs),
      section(hand.x + sign * .008, hand.y - a.hand * .60, hand.z + .012, a.hand * .65, a.hand * .46, hs),
      section(hand.x + sign * .012, hand.y - a.hand * 1.30, hand.z + .024, a.hand * .48, a.hand * .38, hs)
    ], c.skin, 7, { vertical: true,sculpt:true });
    b.wedge([[hand.x - sign * a.hand * .55, hand.y - .005, hand.z + .015],
      [hand.x - sign * a.hand * .95, hand.y - .07, hand.z + .04],
      [hand.x - sign * a.hand * .47, hand.y - .13, hand.z + .035],
      [hand.x - sign * a.hand * .30, hand.y - .04, hand.z + .075]], c.skinLight, hs);
    buildFoot(b,a,side,'#5b5148');
  }
  if (!p.studyHead) buildFace(b, a, p);
  return b;
}

function buildClothing(a, p, signature) {
  const b = new SurfaceBuilder(p.seed + 11);
  const c = signature ? p.colors : { ...p.colors, cloth: '#8a8979', clothDark: '#5e665d', leather: '#51483e', trim: '#b7a074', trouser: '#555b54' };
  const clearance = .020;
  const torsoTemplate=torsoSections(a,clearance);
  const torsoRings=b.loft(torsoTemplate,(r,n)=>n===3||n===4?shade(c.cloth,-.025):c.cloth,10,
    {vertical:true,sculpt:true,sculptStrength:a.fitUnit ? .30 : 1,skip:shoulderOpening});
  // Four separate tapered skirt panels follow the hips and the corresponding
  // thigh. Their front/back gaps and 2 cm neutral clearance are generated from
  // exactly the same anatomy sections as the body above.
  const shortHem=a.hip-(a.hip-a.knee-.06)*(signature?p.style.tunic/.60:1);
  const longRobe=signature&&p.style.hood?1:0;
  const hem=mix(shortHem,.18,longRobe);
  const w = Math.max(a.hipHalf, a.legSpread + a.thigh) + clearance, z = a.hipDepth + clearance;
  for (const sign of [-1, 1]) for (const front of [-1, 1]) {
    const thigh = I['Thigh_' + (sign > 0 ? 'L' : 'R')];
    const upper=skin(I.Hips),middle=skin(I.Hips,thigh,.42);
    const lower=longRobe?{indices:[I.Hips,thigh,I['Shin_'+(sign>0?'L':'R')],0],weights:[.20,.55,.25,0]}:skin(I.Hips,thigh,.72);
    const mid=mix(a.hip,hem,.53),spread=.025+longRobe*.075;
    // The hem is a folded volume with a raised ridge, not a flat rectangle.
    // Six irregular perimeter points flow around one deliberately offset fold.
    const points=[[sign*.018,a.hip+.025,front*z],[sign*w,a.hip-.015,front*z*.65],
      [sign*(w+spread*.55),mid+.035,front*z*.77],[sign*(w+spread),hem+.055,front*(z*.77+.025)],
      [sign*.065,hem-.015,front*(z+.075)],[sign*.025,mid-.025,front*(z+.025)],
      [sign*w*.46,mid+.045,front*(z+.092+longRobe*.025)]];
    const weights=[upper,upper,middle,lower,lower,middle,middle];
    b.polyhedron(points,[[0,1,6],[1,2,6],[2,3,6],[3,4,6],[4,5,6],[5,0,6]],
      front>0?[c.cloth,shade(c.cloth,.025),shade(c.cloth,-.035)]:c.clothDark,weights,.025);
    if(front<0){
      const sidePoints=[[sign*w,a.hip-.015,-z*.65],[sign*w,a.hip-.015,z*.65],
        [sign*(w+spread),hem+.055,z*.77+.025],[sign*(w+spread),hem+.055,-z*.77-.025],
        [sign*(w+spread+.045),mid-.025,.01]];
      b.polyhedron(sidePoints,[[0,1,4],[1,2,4],[2,3,4],[3,0,4]],c.clothDark,[upper,upper,lower,lower,middle]);
    }
  }
  const beltY = a.waist - .055;
  b.loft([section(0,beltY-.050,.01,a.waistHalf+.038,a.waistDepth+.033,skin(I.Spine,I.Hips,.25)),
    section(0,beltY+.050,.01,a.waistHalf+.040,a.waistDepth+.035,skin(I.Spine,I.Hips,.25))], c.leather, 8, {vertical:true});
  b.box([.015,beltY,a.waistDepth+.064],[.105,.114,.028],c.trim,skin(I.Spine,I.Hips,.25),.08);
  b.box([.015,beltY,a.waistDepth+.081],[.056,.064,.012],c.leather,skin(I.Spine,I.Hips,.25),.08);
  b.ribbon([[.035,beltY-.04,a.waistDepth+.067],[.07,a.hip-.12,a.hipDepth+.070]],.060,c.leather,skin(I.Hips),.022);
  // Collar triangle and seam are broad authored colour fields, not tiny noise.
  b.polygon([[-a.headHalf*.48,a.neck-.03,a.headDepth*.52+.028],[a.headHalf*.48,a.neck-.03,a.headDepth*.52+.028],
    [0,a.chest+.025,a.chestDepth+.031]],c.clothDark,skin(I.Chest,I.Neck,.25));
  for (const side of ['L','R']) {
    const sign=side==='L'?1:-1,sections=joinedArmSections(a,side,clearance*.65,torsoRings,torsoTemplate);
    const amount=signature?p.style.sleeves:1;
    const boundary=sleeveBoundary(sections,amount);
    b.loft(sections.slice(0,boundary+1),c.cloth,8,{vertical:Boolean(a.fitUnit),sculpt:true,sculptStrength:a.fitUnit ? .30 : 1,crossSectionSign:sign,caps:{start:false,end:true},referenceSections:sections});
    if(a.fitUnit) continue;
    const wrist=a.joints['Hand_'+side], fore=skin(I['Forearm_'+side]);
    b.loft([section(wrist.x,wrist.y+.035,wrist.z,a.wrist+.025,a.wrist+.023,fore),
      section(wrist.x-sign*.006,wrist.y+.14,wrist.z,a.forearm+.018,a.forearm*.92+.018,fore)],c.leather,7);
    const x=sign*a.legSpread, foot=skin(I['Foot_'+side]), shin=skin(I['Shin_'+side]);
    b.loft([section(x,.12,.015,a.ankle+.025,a.ankle+.03,skin(I['Shin_'+side],I['Foot_'+side],.45)),
      section(x,mix(.12,a.bootTop,.52),-.004,a.calf*.91+.018,a.calf*.96+.020,shin),
      section(x,a.bootTop,.005,a.calf*1.08+.02,a.calf+.022,shin)],c.leather,9,{vertical:true,sculpt:true});
    buildFoot(b,a,side,c.leather,.013);
    b.loft([section(x,a.bootTop-.037,.005,a.calf*1.09+.023,a.calf+.027,shin),
      section(x,a.bootTop-.009,.005,a.calf*1.09+.023,a.calf+.027,shin)],signature?c.trim:c.clothDark,9,{vertical:true});
  }
  if(signature&&p.style.cape>0) {
    const top=a.shoulder-.045, end=mix(a.hip-.12,.31,p.style.cape), cw=a.shoulderHalf*.93;
    b.polygon([[-cw,top,-a.chestDepth*.84],[0,a.neck-.05,-.10],[cw,top,-a.chestDepth*.84],
      [cw*1.18,end+.08,-a.hipDepth-.11],[0,end,-a.hipDepth-.18],[-cw*1.18,end+.08,-a.hipDepth-.11]],
      c.clothDark,[skin(I.Chest),skin(I.Neck,I.Chest,.6),skin(I.Chest),skin(I.Hips),skin(I.Hips),skin(I.Hips)]);
  }
  if(signature&&p.style.mantle>0) {
    // Broad overlapping fur planes form a shoulder mass. The front centre is
    // open, with short, irregular tips instead of an even necklace of teeth.
    const scale=.65+p.style.mantle*.35;
    for(const sign of[-1,1]){
      const x=sign*a.shoulderHalf*.72, y=a.shoulder+.065, z=a.chestDepth*.30;
      b.polyhedron([[sign*.13,y+.035,-.08],[x,y+.11,z],[sign*(a.shoulderHalf+.15*scale),y-.005,.035],
        [sign*(a.shoulderHalf+.10*scale),y-.13,-a.chestDepth*.48],[sign*.17,y-.045,-a.chestDepth-.04],
        [sign*.22,y-.10,a.chestDepth+.035]],[[0,1,2],[0,2,3,4],[1,5,2],[0,4,5,1]],
        [c.fur,shade(c.fur,-.07),shade(c.fur,.04)],skin(I.Chest));
      const blades=[{dx:-.10,dz:.07,dy:0,w:.19,l:.14},{dx:.025,dz:.02,dy:-.035,w:.21,l:.11},
        {dx:.10,dz:-.08,dy:-.055,w:.18,l:.16}];
      blades.forEach((v,i)=>{
        const bx=sign*(a.shoulderHalf*.72+v.dx*scale),bz=a.chestDepth*.68+v.dz,by=y+v.dy;
        b.wedge([[bx-sign*v.w,by+.045,bz-.04],[bx+sign*v.w*.65,by+.035,bz-.035],
          [bx+sign*(.09+i*.025),by-v.l*scale,bz+.035],[bx,by+.08,bz+.055]],
          i===1?shade(c.fur,-.035):c.fur,skin(I.Chest));
      });
    }
  }
  return b;
}

function buildHair(a,p,signature=false) {
  a = { ...a, ...faceEnvelope(a) };
  const b=new SurfaceBuilder(p.seed+23),c=p.colors,s=skin(I.Head),h=a.headTop-a.headBottom;
  const volume=p.style.hairVolume;
  b.loft([section(0,a.headBottom+h*.74,-.02,a.headHalf*1.01,a.headDepth*1.03,s),
    section(-a.headHalf*.07,a.headTop-.005,-.025,a.headHalf*.86*volume,a.headDepth*.88*volume,s),
    section(-a.headHalf*.12,a.headTop+.075*volume,-.028,a.headHalf*.30,a.headDepth*.45,s)],c.hair,7,{vertical:true});
  for(let i=0;i<6;i++){
    const x=(i/5-.5)*a.headHalf*1.65, y=a.headTop-.005+Math.sin(i*1.9+p.variation.hair)*.035;
    b.wedge([[x-.055,y-.035,a.headDepth*.56],[x+.066,y-.018,a.headDepth*.55],
      [x+.025,y+.105*volume,a.headDepth*.19],[x-.025,y-.07,a.headDepth*.92]],i%2?c.hair:c.hairLight,s);
  }
  // Side/back locks share the same emitter. Their lengths are profile inputs.
  for(const sign of [-1,1]){
    const x=sign*a.headHalf*.87,y=a.headBottom+h*.62;
    b.wedge([[x-sign*.035,y+.09,-.035],[x+sign*.055,y+.045,-.045],
      [x+sign*.03,y-p.style.hairLength*.65,-.08],[x-sign*.015,y-.04,.075]],c.hair,s);
  }
  if(p.style.braid){
    const start=V(a.headHalf*.80,a.headBottom+h*.60,-.12),end=V(a.headHalf*1.25,a.waist-.07,-.19);
    for(let i=0;i<6;i++){
      const u=i/6,v=(i+1)/6,pa=start.clone().lerp(end,u),pb=start.clone().lerp(end,v);
      pa.x+=Math.sin(i*Math.PI)*.015;pb.x+=Math.sin((i+1)*Math.PI)*.015;
      const radius=.058*(1-u*.55);
      b.loft([{center:pa.toArray(),width:radius,depth:radius*.65,skin:s},
        {center:pa.clone().lerp(pb,.48).toArray(),width:radius*1.18,depth:radius*.85,skin:s},
        {center:pb.toArray(),width:radius*.73,depth:radius*.55,skin:s}],i%2?c.hairLight:c.hair,5);
    }
    b.loft([{center:end.clone().add(V(0,.045,0)).toArray(),width:.04,depth:.03,skin:s},
      {center:end.clone().add(V(0,.015,0)).toArray(),width:.036,depth:.028,skin:s}],c.trim,5);
  }
  if(p.style.beard>0){
    // The beard begins below the lip rather than covering the whole lower
    // face. Two moustache lobes leave the sculpted mouth readable in between.
    const y=a.headBottom+h*.22,z=a.headDepth*.83,len=p.style.beard,w=a.headHalf*p.style.beardWidth;
    const beard=[[-w,y+.012,z*.73],[w,y+.012,z*.73],[w*.85,y-.16,z+.075],[w*.20,y-len,z+.135],
      [-w*.16,y-len-.025,z+.12],[-w*.83,y-.16,z+.075],[0,y-.09,z+.155],[0,y-len*.61,z+.22]];
    b.polyhedron(beard,[[0,6,5],[0,1,6],[1,2,6],[5,6,7],[6,2,7],[5,7,4],[7,3,4],[2,3,7]],
      [c.hair,shade(c.hair,-.045),c.hairLight,c.hair,c.hairLight],s,.035);
    if(p.style.beardSplit>0){
      const split=p.style.beardSplit;
      for(const sign of[-1,1])b.polyhedron([[sign*w*.13,y-len*.28,z+.16],[sign*w*.86,y-len*.24,z+.08],
        [sign*w*(.40+split),y-len*(sign>0?.94:1.04),z+.11],[sign*w*.36,y-len*.58,z+.22]],
        [[0,1,3],[1,2,3],[2,0,3]],sign>0?[c.hairLight,c.hair]:[c.hair,shade(c.hair,-.05)],s,.025);
    }
    for(const sign of[-1,1]) b.wedge([[sign*a.headHalf*.12,a.headBottom+h*.315,a.headDepth*1.12],
      [sign*w*.88,a.headBottom+h*.29,a.headDepth*.91],
      [sign*w*.67,a.headBottom+h*.15,a.headDepth*1.03],
      [sign*a.headHalf*.30,a.headBottom+h*.26,a.headDepth*1.16]],c.hairLight,s);
    if(p.style.beardRing){
      const by=y-len*.84;
      b.loft([section(0,by+.035,z+.15,w*.28,.062,s),section(0,by-.008,z+.15,w*.25,.055,s)],c.trim,5,{vertical:true});
    }
  }
  if(signature&&p.style.hood){
    const x=a.headHalf*1.18,d=a.headDepth*1.13,y=a.headBottom;
    b.polyhedron([[-x,y+.10,-d*.4],[-x,y+h*.63,d*.47],[-x*.65,y+h+.09,d*.18],[.035,y+h+.19,-d*.6],
      [x*.76,y+h+.08,d*.15],[x,y+h*.64,d*.47],[x,y+.10,-d*.4],[0,y+.06,-d*1.17]],
      [[0,1,2,3,7],[3,4,5,6,7],[0,7,6],[2,4,3]],c.clothDark,s);
    // Two angular hood lips frame the face and leave it fully readable.
    for(const sign of[-1,1])b.ribbon([[sign*x,y+.10,.01],[sign*x,y+h*.65,d*.48],
      [sign*x*.67,y+h+.09,d*.19]],.048,c.cloth,s,.025);
  }
  return b;
}

function buildEquipment(a,p){
  const b=new SurfaceBuilder(p.seed+37),c=p.colors,hand=a.joints.Hand_R,s=skin(I.Hand_R);
  if(p.style.equipment==='axe'){
    const bottom=hand.clone().add(V(.03,-.20,.04)),top=hand.clone().add(V(-.18,1.00,.035));
    b.loft([{center:bottom.toArray(),width:.033,depth:.033,skin:s},{center:top.toArray(),width:.033,depth:.033,skin:s}],c.leather,6);
    const x=top.x,y=top.y,z=top.z;
    b.polyhedron([[x-.39,y+.21,z-.045],[x-.47,y-.12,z-.045],[x-.12,y-.18,z-.045],[x+.05,y+.03,z-.045],
      [x-.39,y+.21,z+.045],[x-.47,y-.12,z+.045],[x-.12,y-.18,z+.045],[x+.05,y+.03,z+.045],
      [x-.23,y+.02,z+.11]],[[0,3,2,1],[0,4,7,3],[1,2,6,5],[0,1,5,4],[3,7,6,2],[4,5,8],[5,6,8],[6,7,8],[7,4,8]],
      [c.metal,shade(c.metal,.10),shade(c.metal,-.10)],s);
  }else if(p.style.equipment==='sword'){
    const grip=hand.clone().add(V(0,-.04,.06)),tip=grip.clone().add(V(-.40,-.79,.16));
    const direction=tip.clone().sub(grip).normalize(),side=V(-direction.y,direction.x,0).multiplyScalar(.055),base=grip.clone().addScaledVector(direction,.12);
    b.polyhedron([base.clone().sub(side),base.clone().add(side),tip,base.clone().add(V(0,0,.025))],
      [[0,2,3],[3,2,1],[0,3,1],[0,1,2]],[c.metal,shade(c.metal,.13)],s);
    b.ribbon([grip.clone().sub(side.clone().multiplyScalar(1.7)),grip.clone().add(side.clone().multiplyScalar(1.7))],.045,c.trim,s,.03);
    b.loft([{center:grip.clone().addScaledVector(direction,-.10).toArray(),width:.031,depth:.025,skin:s},
      {center:grip.toArray(),width:.028,depth:.025,skin:s}],c.leather,6);
    const shieldSkin=skin(I.Forearm_L),arm=a.joints.Forearm_L,center=arm.clone().add(V(.16,-.10,-.075)),radius=.325;
    const front=[],back=[];
    for(let n=0;n<10;n++){const q=n*Math.PI*2/10;front.push([center.x+Math.sin(q)*radius,center.y+Math.cos(q)*radius,center.z+.028]);back.push([center.x+Math.sin(q)*radius,center.y+Math.cos(q)*radius,center.z-.025]);}
    b.polygon(front,c.clothDark,shieldSkin);b.polygon(back,c.leather,shieldSkin,true);
    for(let n=0;n<10;n++)b.polygon([front[n],front[(n+1)%10],back[(n+1)%10],back[n]],c.leather,shieldSkin);
    b.wedge([[center.x-.07,center.y-.07,center.z+.03],[center.x+.07,center.y-.07,center.z+.03],
      [center.x,center.y+.08,center.z+.03],[center.x,center.y,center.z+.085]],c.trim,shieldSkin);
  }else{
    const x=hand.x-.045,z=hand.z+.10;
    b.loft([section(x+.06,0,z,.031,.033,s),section(x,a.wristY,z,.039,.037,s),
      section(x-.04,a.headTop+.09,z-.015,.035,.032,s),section(x+.055,a.headTop+.21,z-.035,.013,.012,s)],c.leather,6);
    b.loft([section(x-.04,a.headTop-.14,z-.015,.026,.025,s),section(x-.17,a.headTop+.01,z-.03,.021,.020,s),
      section(x-.20,a.headTop+.19,z-.03,.009,.009,s)],c.leather,5);
    b.ribbon([[x-.06,a.headTop-.18,z+.022],[x+.03,a.headTop-.49,z+.035],[x-.015,a.headTop-.65,z+.035]],.065,c.accent,s,.012);
  }
  return b;
}

export function createCharacter(input,options={}){
  const preset=typeof input==='string'?CHARACTER_PRESETS.find(p=>p.id===input):input;
  if(!preset)throw new Error('A character preset or study profile is required.');
  const profile=preset.isStudyProfile?structuredClone(preset):varyProfile(preset,options.seed??preset.seed);
  const study=profile.studyHead?createHeadStudy(profile.studyHead):null;
  if (study) {
    const tone=new THREE.Color().fromBufferAttribute(study.meshes.neck.geometry.attributes.color,0);
    profile.colors.skin='#'+tone.getHexString();
    profile.colors.skinLight=shade(profile.colors.skin,.055);
  }
  const a=makeAnatomy(profile), rig=makeSkeleton(a),root=new THREE.Group();
  root.name=profile.name;root.userData.rigSignature=RIG_SIGNATURE;root.userData.profileId=profile.id;
  root.add(rig.bones[0]);root.updateMatrixWorld(true);
  const colorMaterial=new THREE.MeshStandardMaterial({vertexColors:true,roughness:.98,metalness:0,flatShading:!study,side:THREE.DoubleSide});
  const clayMaterial=new THREE.MeshStandardMaterial({color:'#c5b7a1',roughness:1,metalness:0,flatShading:!study,side:THREE.DoubleSide});
  const silhouetteMaterial=new THREE.MeshBasicMaterial({color:'#313137',side:THREE.DoubleSide});
  const wireMaterial=new THREE.MeshBasicMaterial({color:'#59453c',wireframe:true,side:THREE.DoubleSide});
  const meshes={};
  const add=(name,builder)=>{
    const mesh=new THREE.SkinnedMesh(builder.finish(point=>posturePosition(a,point)),colorMaterial);mesh.name=name;mesh.castShadow=true;mesh.receiveShadow=true;mesh.frustumCulled=false;
    root.add(mesh);mesh.bind(rig.skeleton);meshes[name]=mesh;return mesh;
  };
  const bodyBuilder=buildBody(a,profile);
  add('body',bodyBuilder);add('signature',buildClothing(a,profile,true));add('simple',buildClothing(a,profile,false));
  if (!study) {add('hair',buildHair(a,profile,false));add('signatureHair',buildHair(a,profile,true));}
  if (profile.style.equipment!=='none') add('equipment',buildEquipment(a,profile));
  const mounted=study?mountStudyHead(study,root,rig,bodyBuilder.collar.map(p=>posturePosition(a,p.clone())),
    I,meshes.body.geometry.boundingBox.min.y,a.adultHeightInHeads):null;
  const hats=mounted?headwearMount(study,profile.age):null;
  if (mounted) meshes.neck=mounted.join;
  const bodyGeometries={body:meshes.body.geometry};
  const fit=mounted?createBodyFit(meshes.body,root,bodyBuilder.fitRegions,a.fitUnit,bodyBuilder.fitCloth):null;
  const handhelds=fit?handheldMount(a,profile.age,rig,bodyBuilder.hands,meshes.body,p=>posturePosition(a,p)):null;
  for(const mode of['signature','simple']){
    const sleeves=mode==='simple'?1:profile.style.sleeves;
    const omit=bodyBuilder.armCoverage.flatMap(range=>{
      const coveredSegments=sleeveBoundary({length:range.sectionCount},sleeves);
      return [...range.segments.slice(0,coveredSegments),...range.caps
        .filter(cap=>cap.end==='start'||coveredSegments===range.sectionCount-1).map(cap=>cap.range)];
    });
    if(fit) omit.push(...bodyBuilder.fitLeather.boots,...bodyBuilder.fitLeather.bracers,...bodyBuilder.fitCloth.shirt.slice(0,7));
    const count=meshes.body.geometry.attributes.position.count;
    const kept=Array.from({length:count},(_,i)=>i).filter(i=>!omit.some(([first,last])=>i>=first&&i<last));
    const geometry=meshes.body.geometry.clone();geometry.setIndex(kept);bodyGeometries[mode]=geometry;
  }
  let fitHair=null,clothMaterial=null;
  const layers={clothes:true,hair:false,pin:false,wardrobe:'base'};
  let patternSurface=null, worn=null, wardrobeMesh=null;
  function fitWardrobe(id){
    if(worn?.id===id || (!worn && id==='base'))return;
    if(id==='base'){
      root.remove(wardrobeMesh);delete meshes.wardrobe;wardrobeMesh=null;
      worn.geometry.dispose();worn.exposed.dispose();worn=null;return;
    }
    patternSurface??=wardrobeSurface(bodyGeometries.body,fit);
    const next=buildWardrobe(patternSurface,id,a);
    if(!wardrobeMesh){
      wardrobeMesh=new THREE.SkinnedMesh(next.geometry,meshes.body.material);
      wardrobeMesh.frustumCulled=false;wardrobeMesh.castShadow=true;wardrobeMesh.receiveShadow=false;
      root.add(wardrobeMesh);wardrobeMesh.bind(rig.skeleton,meshes.body.bindMatrix);
      meshes.wardrobe=wardrobeMesh;
    }else{
      wardrobeMesh.geometry=next.geometry;
      worn.geometry.dispose();worn.exposed.dispose();
    }
    wardrobeMesh.name=WARDROBE[id].label;worn=next;
  }
  if(mounted) {
    const garment=fit.makeGarment();
    bodyGeometries.fitted=garment.uncovered;
    clothMaterial=colorMaterial.clone();clothMaterial.map=shirtHemTexture(garment.geometry,meshes.body.userData.bodyFit);
    const shirt=new THREE.SkinnedMesh(garment.geometry,clothMaterial);
    shirt.name='Fitted shirt and shorts';shirt.frustumCulled=false;root.add(shirt);shirt.bind(rig.skeleton);meshes.fitClothes=shirt;
    const leather=fit.makeGarment(bodyBuilder.fitLeather,{clearance:.009,colours:{boots:profile.colors.leather,bracers:profile.colors.leather}});
    leather.uncovered.dispose();
    const boots=new THREE.SkinnedMesh(leather.geometry,colorMaterial);
    boots.name='Fitted boots and bracers';boots.frustumCulled=false;root.add(boots);boots.bind(rig.skeleton);meshes.fitLeather=boots;
    const pin=new THREE.Mesh(cloakPin(a.fitUnit),colorMaterial);
    pin.name='Cloak pin';pin.userData.bodyFitAttachment=true;meshes.fitPin=pin;
    fit.attach(pin,'leftCollar',.007);
    if(study.recipe.ageYears===undefined){
      fitHair=forearmHair(fit,study.recipe.palette.hair,study.recipe.seed);
      const hair=new THREE.Mesh(fitHair.geometry,colorMaterial);hair.name='Forearm hair';
      hair.userData.bodyFitAttachment=true;hair.frustumCulled=false;root.add(hair);meshes.bodyHair=hair;
    }
  }
  let outfit='signature',equipment=true,viewMode='color',disposed=false;
  let armorId='none',armorFit=null,armorCage=null;
  function fitArmor(){
    const id=outfit==='body' && allowsArmor(armorId,profile.age)?armorId:'none';
    const underlay=layers.clothes?(worn?'wardrobe':'base'):'bare';
    const cloth=layers.clothes?(worn?.geometry??meshes.fitClothes.geometry):null;
    if(armorFit?.stats.id===id && armorFit.cloth===cloth)return;
    if(!armorFit && id==='none')return;
    if(id==='none'){
      meshes.armor.removeFromParent();delete meshes.armor;armorFit.dispose();armorFit=null;return;
    }
    armorCage??=armorSurface(bodyBuilder.torsoRings.map(ring=>ring.map(p=>posturePosition(a,p.clone()))),bodyBuilder.torsoSkins,bodyGeometries.body,fit.regions);
    const next=buildArmor(id,armorCage,a,underlay,cloth);
    if(!meshes.armor){
      const mesh=new THREE.SkinnedMesh(next.geometry,next.material);
      mesh.frustumCulled=false;mesh.castShadow=true;root.add(mesh);mesh.bind(rig.skeleton,meshes.body.bindMatrix);meshes.armor=mesh;
    }else meshes.armor.geometry=next.geometry;
    meshes.armor.material=viewMode==='color'?next.material:meshes.body.material;
    meshes.armor.name=ARMOR[id];meshes.armor.userData.gameModule=next.stats.gameId;
    armorFit?.dispose();armorFit=next;
  }
  const applyVisibility=()=>{
    const dressed=Boolean(fit && outfit==='body' && layers.clothes);
    if(dressed){
      const choice=layers.wardrobe==='auto'?wardrobeForResident({age:profile.age,sex:profile.sex,occupation:profile.game?.resident?.occupation}):layers.wardrobe;
      fitWardrobe(choice);
    }
    if(wardrobeMesh)wardrobeMesh.visible=dressed;
    meshes.body.geometry=dressed ? (worn?.exposed??bodyGeometries.fitted) : bodyGeometries[outfit];
    meshes.body.visible=true;meshes.signature.visible=outfit==='signature';meshes.simple.visible=outfit==='simple';
    if(fit) {
      meshes.fitClothes.visible=dressed && !worn;
      meshes.fitLeather.visible=outfit!=='body';
      meshes.fitPin.visible=outfit==='body' && layers.pin;
      if(meshes.bodyHair) meshes.bodyHair.visible=outfit==='body' && layers.hair;
    }
    if(fit)fitArmor();
    if(handhelds){
      const layers=[bodyGeometries.body];
      if(dressed)layers.push(worn?.geometry??meshes.fitClothes.geometry);
      if(armorFit)layers.push(armorFit.geometry);
      meshes.body.geometry=handhelds.present(outfit==='body',meshes.body.geometry,layers);
    }
    if (!mounted) {meshes.hair.visible=outfit==='simple';meshes.signatureHair.visible=outfit==='signature';}
    if (meshes.equipment) meshes.equipment.visible=equipment&&outfit!=='body';
  };
  const rest=rig.bones.map(bone=>({position:bone.position.clone(),quaternion:bone.quaternion.clone()}));
  let poseMeshy;
  // The world may blend or pose joints after clip sampling. Refresh the fitted
  // surfaces at that final pose without reapplying the carrying-arm solver.
  function syncAttachments(){
    root.updateMatrixWorld(true);rig.skeleton.update();handhelds?.updateBack();fit?.update();
    if(meshes.bodyHair?.visible) fitHair.update();
  }
  function updateSurfaces(mode){
    handhelds?.pose(mode);syncAttachments();
  }
  // Locomotion calibration reads just the foot bones. It can use the exact
  // retargeted pose without refitting clothing and equipment at every sample.
  function sampleMotionRig(time,name){
    poseMeshy??=createMeshyPlayer(rig,{geometry:bodyGeometries.body},mounted);
    poseMeshy(time,name);
  }
  function update(timeSeconds,mode='idle'){
    if(disposed)return;
    const t=Number.isFinite(timeSeconds)?timeSeconds:0,walk=mode==='walk',alive=mode==='idle'||walk;
    rig.bones.forEach((bone,i)=>{bone.position.copy(rest[i].position);bone.quaternion.copy(rest[i].quaternion);});
    if(mounted && isMeshyClip(mode)){
      sampleMotionRig(t,mode);updateSurfaces(mode);return;
    }
    if(mode==='fit'){updateSurfaces(mode);return;}
    const joints=rig.map,breath=alive?Math.sin(t*1.8+profile.seed*.001):0;
    joints.Spine.rotation.x=a.stoop*.57+breath*.009;joints.Chest.rotation.x=a.stoop*.43;
    joints.Head.rotation.x=a.headTilt;joints.Head.rotation.y=alive?Math.sin(t*.47+profile.seed)*.055:0;
    joints.Chest.rotation.y=walk?Math.sin(t*4.5*a.gait)*.045:Math.sin(t*.54)*.012*(alive?1:0);
    if(walk){
      const phase=t*4.5*a.gait,hipY=a.hip-.045+Math.cos(phase*2)*.012;
      joints.Hips.position.y=hipY;
      for(const[side,offset]of[['L',0],['R',Math.PI]]){
        const cycle=phase+offset,swing=Math.max(0,Math.cos(cycle)),forward=Math.sin(cycle)*(.20+.045*a.gait);
        const targetY=.10+swing*.115,dy=targetY-hipY,dz=forward;
        const l1=a.hip-a.knee,l2=a.knee-.10,dist=Math.min(l1+l2-.001,Math.max(Math.abs(l1-l2)+.001,Math.hypot(dy,dz)));
        const knee=Math.PI-Math.acos(THREE.MathUtils.clamp((l1*l1+l2*l2-dist*dist)/(2*l1*l2),-1,1));
        const offsetAngle=Math.acos(THREE.MathUtils.clamp((l1*l1+dist*dist-l2*l2)/(2*l1*dist),-1,1));
        const thigh=Math.atan2(-dz,-dy)-offsetAngle;
        joints['Thigh_'+side].rotation.x=thigh;joints['Shin_'+side].rotation.x=knee;
        joints['Foot_'+side].rotation.x=-thigh-knee;
        joints['UpperArm_'+side].rotation.x=-Math.sin(cycle)*.20-a.stoop*.35;
        joints['Forearm_'+side].rotation.x=-.11-swing*.10;
      }
    }else{
      // The neutral pose has an actual weight shift, rather than a mirrored
      // mannequin stance. Both feet still solve to the ground. The profile's
      // single stance axis controls the strength; the emitter/solver is shared.
      const shift=a.stance*1.10;
      joints.Hips.position.x=shift;
      joints.Hips.position.y=a.hip-.018-Math.abs(a.stance)*.35;
      joints.Spine.rotation.z=-a.stance*1.6;
      joints.Chest.rotation.z=a.stance*.8;
      joints.Chest.rotation.y-=a.stance*.8;
      joints.Head.rotation.z=a.stance*.4;
      for(const[side,sign]of[['L',1],['R',-1]]){
        const target=V(-shift,.10-joints.Hips.position.y,side==='R'?Math.abs(a.stance)*1.25:-Math.abs(a.stance)*.22);
        const l1=a.hip-a.knee,l2=a.knee-.10,dist=Math.min(l1+l2-.001,Math.max(Math.abs(l1-l2)+.001,target.length()));
        const knee=Math.PI-Math.acos(THREE.MathUtils.clamp((l1*l1+l2*l2-dist*dist)/(2*l1*l2),-1,1));
        const bend=Math.acos(THREE.MathUtils.clamp((l1*l1+dist*dist-l2*l2)/(2*l1*dist),-1,1));
        const aim=new THREE.Quaternion().setFromUnitVectors(V(0,-1,0),target.normalize());
        joints['Thigh_'+side].quaternion.copy(aim).multiply(new THREE.Quaternion().setFromAxisAngle(V(1,0,0),-bend));
        joints['Shin_'+side].rotation.x=knee;
        joints['Foot_'+side].quaternion.copy(joints['Thigh_'+side].quaternion).multiply(joints['Shin_'+side].quaternion).invert();
        joints['UpperArm_'+side].rotation.x=-a.stoop*.46+(alive?Math.sin(t*.75+sign)*.012:0);
        joints['UpperArm_'+side].rotation.z=sign*(side==='L'?.10+a.stance*.45:.035);
        joints['Forearm_'+side].rotation.x=-.07;
        joints['Forearm_'+side].rotation.z=side==='L'?-.20-a.stance:.025;
      }
    }
    updateSurfaces(mode);
  }
  // Apply world scale after all meshes share the same neutral bind matrices.
  root.scale.setScalar(profile.rigScale??1);
  applyVisibility();update(0,'idle');
  return{
    root,height:(mounted?.standingHeight??profile.anatomy.height)*root.scale.y,profile,joints:rig.map,skeleton:rig.skeleton,anatomy:a,meshes,update,sampleMotionRig,syncAttachments,studyHead:mounted,bodyFit:fit,
    get armor(){return armorFit?.stats??null;},
    get handheld(){return handhelds?.stats??{right:null,left:null};},
    handGripPosition(side,out){return handhelds?.gripPosition(side,out)??null;},
    get handheldMeshes(){return handhelds?.meshes??[];},
    setHandheld(id,side){if(side!==undefined && !['R','L'].includes(side))throw new RangeError('Unknown hand');if(handhelds?.choose(id,side))applyVisibility();},
    setArmor(id){if(id!=='none' && !Object.hasOwn(ARMOR,id))throw new RangeError('Unknown body armor');armorId=id;if(fit)applyVisibility();},
    get headwear(){return hats?.current?.stats??null;},
    get headwearMesh(){return hats?.current?.mesh??null;},
    setHeadwear(id){hats?.set(id);},
    get wardrobe(){return worn&&{id:worn.id,vertices:worn.vertices,triangles:worn.triangles};},
    setFitLayers(options){
      const id=options.wardrobe;
      if(id!==undefined && id!=='base' && id!=='auto' && !Object.hasOwn(WARDROBE,id))throw new RangeError('Unknown wardrobe cut');
      Object.assign(layers,options);applyVisibility();
    },
    setViewMode(mode){if(!['color','clay','silhouette','wire'].includes(mode))throw new Error('Invalid view mode.');viewMode=mode;const mat=mode==='clay'?clayMaterial:mode==='silhouette'?silhouetteMaterial:mode==='wire'?wireMaterial:colorMaterial;Object.values(meshes).forEach(m=>{m.material=mat;});if(clothMaterial && mode==='color')meshes.fitClothes.material=clothMaterial;if(armorFit && mode==='color')meshes.armor.material=armorFit.material;mounted?.setSurface(mode,silhouetteMaterial);hats?.surface(mode,mat);handhelds?.surface(mode,mat);},
    setOutfit(mode){if(!['signature','simple','body'].includes(mode))throw new Error('Invalid outfit mode.');outfit=mode;applyVisibility();},
    setEquipment(visible){equipment=!!visible;applyVisibility();},
    getStats(){
      const bodyParts=[...Object.values(meshes),...(handhelds?.meshes??[])];
      const visible=bodyParts.filter(m=>m.visible);
      study?.root.traverseVisible(m=>{if(m.isMesh)visible.push(m);});
      const allocated=new Set(Object.values(bodyGeometries));
      for (const part of [...bodyParts,...(mounted?.parts??[])]) allocated.add(part.geometry);
      if(hats?.current){allocated.add(hats.current.mesh.geometry);for(const original of hats.originalGeometry())allocated.add(original);}
      const triangles=g=>(g.index?.count??g.attributes.position.count)/3;
      return {rigSignature:RIG_SIGNATURE,bones:rig.bones.length,meshes:visible.length,
        triangles:visible.reduce((sum,m)=>sum+triangles(m.geometry),0),
        allocatedTriangles:[...allocated].reduce((sum,g)=>sum+triangles(g),0),
        outfit,viewMode,seed:profile.seed,bodySections:8,sharedPipeline:true};
    },
    dispose(){if(disposed)return;disposed=true;if(handhelds){handhelds.dispose();meshes.body.geometry=bodyGeometries.body;}if(armorFit){armorFit.dispose();delete meshes.armor;}hats?.dispose();study?.dispose();new Set([...Object.values(meshes).map(m=>m.geometry),...Object.values(bodyGeometries),worn?.exposed].filter(Boolean)).forEach(g=>g.dispose());clothMaterial?.map.dispose();clothMaterial?.dispose();colorMaterial.dispose();clayMaterial.dispose();silhouetteMaterial.dispose();wireMaterial.dispose();rig.skeleton.dispose();root.clear();}
  };
}
