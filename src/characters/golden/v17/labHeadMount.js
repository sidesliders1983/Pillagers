import * as THREE from 'three';
import { crownToCollarShare } from './labHeadProfiles.js';
import { makeStudyGeometry } from './headStudyModel.js';

/**
 * The portrait, hair and beard keep their original local buffers. Only the
 * neck is fitted, from the exact torso rim and weights up to the moving skull.
 * All coordinates supplied here are in the character's neutral bind space.
 */
export function mountStudyHead(study, root, rig, collar, bones, soleY, adultHeightInHeads) {
  const {head, neck} = study.meshes;
  const {vertices, triangles} = neck.geometry.userData.topology;
  const sides = collar.length;
  const mean = points => points.reduce((v,p)=>v.add(p),new THREE.Vector3()).divideScalar(points.length);
  const base = mean(vertices.slice(0,sides).map(p=>new THREE.Vector3(...p)));
  const anchor = mean(collar);
  const pivot = rig.map.Head.getWorldPosition(new THREE.Vector3());
  const crownY = head.geometry.boundingBox.max.y;
  const chinY = head.geometry.userData.landmarks.chinBase[0][1];
  const share = crownToCollarShare(study.recipe.ageYears);
  const bodyLength = anchor.y - soleY;
  const referenceScale = bodyLength * share / ((1 - share) * (crownY - base.y));
  const neckLength = (chinY - base.y) * referenceScale;
  const skullLength = crownY - chinY;
  const referenceHeadLength = skullLength * referenceScale;
  let headLength = referenceHeadLength;
  if (adultHeightInHeads !== undefined) {
    // Sole to chin is the body's fixed reference. Keep the exposed neck as
    // fitted and ease from the reviewed age-12 head into adult proportions.
    const maturity = THREE.MathUtils.smoothstep(study.recipe.ageYears ?? 18, 12, 18);
    const adultHeadLength = (bodyLength + neckLength) / (adultHeightInHeads - 1);
    headLength = THREE.MathUtils.lerp(headLength, adultHeadLength, maturity);
  }
  const standingHeight = bodyLength + neckLength + headLength;
  const scale = headLength / skullLength;
  const offset = anchor.clone().addScaledVector(base,-scale);
  offset.y = anchor.y + neckLength - chinY * scale;

  neck.removeFromParent();
  study.root.scale.setScalar(scale);
  study.root.position.copy(offset).sub(pivot);
  rig.map.Head.add(study.root);
  const parts=[];
  study.root.traverse(part=>{
    if (part.isMesh) { part.userData.labRigidHead = true; parts.push(part); }
  });

  // Stitch the original three neck sections to the torso. Its open lower ring
  // has exactly the same ten positions and weights as the body's open upper ring.
  const points=vertices.map((p,i)=>i<sides ? collar[i] : new THREE.Vector3(...p).multiplyScalar(scale).add(offset));
  // Follow each meridian from the moving jaw to its matching point on the
  // opening. Widen progressively towards the clavicle and nape.
  for (let i=0;i<sides;i++) {
    const lower=collar[i], middle=points[sides+i], upper=points[2*sides+i];
    const down=THREE.MathUtils.clamp((upper.y-middle.y)/(upper.y-lower.y),0,1);
    const flare=down*(.22+.78*down);
    middle.x=THREE.MathUtils.lerp(upper.x,lower.x,flare);
    middle.z=THREE.MathUtils.lerp(upper.z,lower.z,flare);
  }
  const baseCap = vertices.length-2;
  const faces=triangles.filter(face=>!face.includes(baseCap));
  const sourceIndices=faces.flat();
  const skinTone=new THREE.Color().fromBufferAttribute(neck.geometry.attributes.color,0);
  const geometry=makeStudyGeometry(points.map(p=>p.toArray()),faces,skinTone,undefined,points.map(()=>.78));
  const indices=[], weights=[];
  for (const i of sourceIndices) {
    indices.push(bones.Neck,bones.Chest,bones.Head,0);
    if (i<sides) weights.push(.75,.25,0,0);
    else if (i<2*sides) weights.push(.48,.06,.46,0);
    else weights.push(0,0,1,0);
  }
  geometry.setAttribute('skinIndex',new THREE.Uint16BufferAttribute(indices,4));
  geometry.setAttribute('skinWeight',new THREE.Float32BufferAttribute(weights,4));
  geometry.userData.sourceIndices=sourceIndices;
  const join=new THREE.SkinnedMesh(geometry,neck.material);
  join.name='Fitted study neck';join.frustumCulled=false;join.castShadow=true;
  root.add(join);join.bind(rig.skeleton);
  return {
    study, join, parts, scale, standingHeight,
    // The game normalizes the entire rig to saved stature. When that stretches
    // the legs, proportionally slower footfalls keep the resident's travel speed.
    gaitCadenceScale: standingHeight / (bodyLength + neckLength + referenceHeadLength),
    proportions: { heightInHeads: standingHeight / headLength, neckInHeads: neckLength / headLength },
    setSurface(mode,silhouetteMaterial) {
      if(mode==='silhouette') {
        for(const part of parts)part.material=silhouetteMaterial;
        join.material=silhouetteMaterial;
      } else {
        study.setSurface(mode);join.material=neck.material;
      }
    },
    setGroom(hair,brows,beard) {
      study.setHairVisible(hair);study.setBrowsVisible(brows);study.setFacialHairVisible(beard);
    },
  };
}
