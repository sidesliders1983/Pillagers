import * as THREE from 'three';

// Every surface in the study is authored as a small set of purposeful polygonal
// sections. No cylinders, spheres or imported character meshes are used.
export const skin = (joint, other = joint, blend = 0) => ({ indices: [joint, other, 0, 0], weights: [1 - blend, blend, 0, 0] });
const v3 = p => p?.isVector3 ? p.clone() : new THREE.Vector3(...p);
const color = value => new THREE.Color(value);

export class SurfaceBuilder {
  constructor(seed = 1, shadeStrength = 1) {
    this.seed = seed >>> 0;
    this.shadeStrength=shadeStrength;
    this.positions = []; this.colors = []; this.skinIndices = []; this.skinWeights = [];
    this.face = 0;
  }
  triangle(a, b, c, base, weights, shade = .055) {
    const points = [v3(a), v3(b), v3(c)];
    const normal = new THREE.Vector3().subVectors(points[1], points[0]).cross(new THREE.Vector3().subVectors(points[2], points[0]));
    if (normal.lengthSq() < 1e-14) return;
    const hash = Math.sin((++this.face + this.seed % 99991) * 127.1) * 43758.5453;
    const variation = (hash - Math.floor(hash) - .5) * shade * this.shadeStrength;
    const tint = color(base).offsetHSL(variation * .18, 0, variation);
    for (let i = 0; i < 3; i++) {
      this.positions.push(points[i].x, points[i].y, points[i].z);
      this.colors.push(tint.r, tint.g, tint.b);
      const s = Array.isArray(weights) ? weights[i] : weights;
      this.skinIndices.push(...s.indices); this.skinWeights.push(...s.weights);
    }
  }
  polygon(points, base, weights, reverse = false, shade = .055) {
    for (let i = 1; i < points.length - 1; i++) {
      const indexes = reverse ? [0, i + 1, i] : [0, i, i + 1];
      this.triangle(...indexes.map(j => points[j]), base,
        Array.isArray(weights) ? indexes.map(j => weights[j]) : weights, shade);
    }
  }
  loft(sections, base, count = 8, options = {}) {
    const reference=options.referenceSections??sections;
    const rings = sections.map((s, i) => {
      if(s.points) return s.points.map(v3);
      const center = v3(s.center);
      const tangent = options.vertical ? new THREE.Vector3(0, 1, 0) :
        v3(reference[Math.min(reference.length - 1, i + 1)].center).sub(v3(reference[Math.max(0, i - 1)].center)).normalize();
      let horizontal = new THREE.Vector3(0, 0, 1).cross(tangent).normalize();
      if (horizontal.lengthSq() < .1) horizontal.set(1, 0, 0);
      // Keep every ring oriented the same way, including descending limbs.
      if (horizontal.x < 0) horizontal.negate();
      const depth = horizontal.clone().cross(tangent).normalize();
      if (depth.z < 0) depth.negate();
      return Array.from({ length: count }, (_, n) => {
        const strength = options.sculptStrength ?? 1;
        const stagger = options.sculpt ? [0,.16,-.10,.09,-.14,.12,-.06,.08,0][i % 9] * strength : 0;
        const phase = s.phase ?? ((options.phase ?? Math.PI / count) + stagger);
        const angle = n * Math.PI * 2 / count + phase;
        const point = center.clone().addScaledVector(horizontal, Math.sin(angle) * s.width * (options.crossSectionSign??1))
          .addScaledVector(depth, Math.cos(angle) * s.depth);
        // Alternating anatomical rings meet on staggered, non-coplanar
        // triangles. The small height offset follows the plane directions;
        // it is a shared sculpture rule, not random displacement noise.
        if (options.sculpt && i > 0 && i < reference.length - 1) {
          const gap = Math.min(v3(reference[i-1].center).distanceTo(center),v3(reference[i+1].center).distanceTo(center));
          point.addScaledVector(tangent,Math.sin(angle*2 + (i%2)*.7)*gap*.13*strength);
        }
        return options.point ? options.point(point,s,i,n,angle) : point;
      });
    });
    rings.segmentRanges=[];
    if (options.trackCells) rings.cells=[];
    for (let r = 0; r < rings.length - 1; r++) {
      const start=this.positions.length/3;
      if (options.trackCells) rings.cells.push(Array(count).fill(-1));
      for (let n = 0; n < count; n++) {
        if (options.skip?.(r, n)) continue;
        if (options.trackCells) rings.cells[r][n]=this.positions.length/9;
        const next = (n + 1) % count;
        const a = rings[r][n], b = rings[r][next], c = rings[r + 1][next], d = rings[r + 1][n];
        const s0 = sections[r].skin, s1 = sections[r + 1].skin;
        const weight=(s,index)=>Array.isArray(s)?s[index]:s;
        const col = typeof base === 'function' ? base(r, n) : base;
        // The middle seam alternates to create broad deliberate facets instead
        // of a visible regular ladder of diagonal edges.
        if ((n + r) % 2) {
          this.triangle(a, b, d, col, [weight(s0,n),weight(s0,next),weight(s1,n)]);
          this.triangle(b, c, d, col, [weight(s0,next),weight(s1,next),weight(s1,n)]);
        } else {
          this.triangle(a, b, c, col, [weight(s0,n),weight(s0,next),weight(s1,next)]);
          this.triangle(a, c, d, col, [weight(s0,n),weight(s1,next),weight(s1,n)]);
        }
      }
      rings.segmentRanges.push([start,this.positions.length/3]);
    }
    rings.capRanges=[];
    if (options.caps !== false) {
      const baseColor = typeof base === 'function' ? base(0, 0) : base;
      if(options.caps?.start!==false){const start=this.positions.length/3;this.polygon(rings[0], baseColor, sections[0].skin, true);rings.capRanges.push({end:'start',range:[start,this.positions.length/3]});}
      if(options.caps?.end!==false){const start=this.positions.length/3;this.polygon(rings.at(-1), baseColor, sections.at(-1).skin);rings.capRanges.push({end:'end',range:[start,this.positions.length/3]});}
    }
    return rings;
  }
  polyhedron(points, faces, base, weights, shade = .055) {
    for (let i = 0; i < faces.length; i++) {
      const f = faces[i];
      this.polygon(f.map(j => points[j]), Array.isArray(base) ? base[i % base.length] : base,
        Array.isArray(weights) ? f.map(j => weights[j]) : weights, false, shade);
    }
  }
  box(center, size, base, weights, tilt = 0) {
    const p = []; const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), tilt);
    for (let z of [-1, 1]) for (let y of [-1, 1]) for (let x of [-1, 1])
      p.push(new THREE.Vector3(x * size[0] / 2, y * size[1] / 2, z * size[2] / 2).applyQuaternion(q).add(v3(center)));
    this.polyhedron(p, [[0, 2, 3, 1], [4, 5, 7, 6], [0, 1, 5, 4], [2, 6, 7, 3], [0, 4, 6, 2], [1, 3, 7, 5]], base, weights);
  }
  wedge(points, base, weights) {
    this.polyhedron(points, [[0, 1, 2], [0, 3, 1], [1, 3, 2], [2, 3, 0]], base, weights);
  }
  ribbon(points, width, base, weights, depth = .012) {
    for (let i = 0; i < points.length - 1; i++) {
      const a = v3(points[i]), b = v3(points[i + 1]);
      const direction = b.clone().sub(a).normalize();
      const across = new THREE.Vector3(-direction.y, direction.x, 0).normalize().multiplyScalar(width / 2);
      if (across.lengthSq() < 1e-8) across.set(width / 2, 0, 0);
      const front = new THREE.Vector3(0, 0, depth / 2);
      this.polyhedron([a.clone().sub(across).add(front), a.clone().add(across).add(front), b.clone().add(across).add(front), b.clone().sub(across).add(front),
        a.clone().sub(across).sub(front), a.clone().add(across).sub(front), b.clone().add(across).sub(front), b.clone().sub(across).sub(front)],
        [[0, 1, 2, 3], [4, 7, 6, 5], [0, 4, 5, 1], [1, 5, 6, 2], [2, 6, 7, 3], [3, 7, 4, 0]], base, weights);
    }
  }
  finish(deform) {
    const g = new THREE.BufferGeometry();
    const positions = [...this.positions];
    if (deform) for (let i = 0; i < positions.length; i += 3) {
      const point = deform(new THREE.Vector3(positions[i], positions[i + 1], positions[i + 2]));
      positions[i] = point.x; positions[i + 1] = point.y; positions[i + 2] = point.z;
    }
    g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.colors, 3));
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(this.skinIndices, 4));
    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(this.skinWeights, 4));
    g.computeVertexNormals(); g.computeBoundingBox(); g.computeBoundingSphere();
    return g;
  }
}
