import { BufferAttribute, BufferGeometry, Matrix3, SkinnedMesh, Vector3 } from 'three';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { facialAxes, type FacialAxis, type FacialShapeV1 } from './FacialIdentity';
import type { MeshyBodyFitAdapter } from './MeshyBodyFitAdapter';

export const facialPresentationAxes = ['feminine', 'juvenile'] as const;
export type FacialPresentationAxis = typeof facialPresentationAxes[number];
export const nativeFacialAxes = [...facialAxes, ...facialPresentationAxes] as const;
export type FacialPresentation = Record<FacialPresentationAxis, number>;

const prepared = new WeakMap<BufferGeometry, BufferGeometry>();
const smooth = (low: number, high: number, value: number) => {
    const amount = Math.max(0, Math.min(1, (value - low) / (high - low)));
    return amount * amount * (3 - 2 * amount);
};
const bell = (value: number, center: number, radius: number) =>
    Math.exp(-(((value - center) / radius) ** 2));

/** Bounded offsets in the audited native metre bind frame. The neck blend reaches
 * exactly zero at 1.44 m; no gameplay/personality parameter enters this field. */
export function nativeFacialOffset(point: Vector3, axis: FacialAxis | FacialPresentationAxis,
    target = new Vector3()) {
    const { x, y, z } = point;
    const head = smooth(1.44, 1.465, y) * (1 - smooth(.14, .18, Math.abs(x)));
    const front = smooth(.025, .075, z);
    target.set(0, 0, 0);
    if (axis === 'faceWidth') target.x = x * .10;
    if (axis === 'faceLength') target.y = (y - 1.44) * .07;
    // The coarse LODs have a long, thin triangle across the lower jaw/neck.
    // Fade jaw breadth toward the back of that seam rather than shearing it.
    if (axis === 'jawWidth') target.x = x * .18 * bell(y, 1.465, .025) * smooth(.02, .075, z);
    if (axis === 'chinProjection') target.z = .006 * bell(y, 1.454, .017) * bell(x, 0, .045) * front;
    if (axis === 'noseWidth') target.x = x * .20 * bell(x, 0, .027) * bell(y, 1.505, .020) * front;
    if (axis === 'noseProjection') target.z = .007 * bell(x, 0, .019) * bell(y, 1.505, .018) * front;
    if (axis === 'eyeSpacing') {
        target.x = Math.sign(x) * .0035 * bell(Math.abs(x), .037, .02)
            * bell(y, 1.542, .014) * front;
    }
    // These source-specific art correctives sit above the unchanged neck seam.
    // Neither belongs to the inherited identity or gameplay DNA.
    if (axis === 'feminine') {
        target.x = -x * .11 * bell(y, 1.465, .034) * front;
        target.z = -.004 * bell(y, 1.550, .014) * front
            - .001 * bell(y, 1.490, .025) * front;
    }
    if (axis === 'juvenile') {
        target.x = -x * .16 * bell(y, 1.466, .037) * front
            + x * .035 * bell(y, 1.570, .04);
        target.y = .004 * bell(y, 1.455, .026) * front;
        target.z = -.0015 * bell(y, 1.505, .023) * front
            - .002 * bell(y, 1.550, .014) * front;
    }
    return target.multiplyScalar(head);
}

function prepareGeometry(mesh: SkinnedMesh): BufferGeometry {
    const original = mesh.geometry;
    const cached = prepared.get(original);
    if (cached) return cached;
    if (Object.keys(original.morphAttributes).length)
        throw new Error('The facial proof requires the audited native body without authored morphs.');
    mesh.updateWorldMatrix(true, false);
    mesh.skeleton.update();
    const encoding = mesh.skeleton.bones[0].matrixWorld.clone()
        .multiply(mesh.skeleton.boneInverses[0]);
    const inverse = new Matrix3().setFromMatrix4(encoding.clone().invert());
    const positions = original.getAttribute('position');
    const geometry = new BufferGeometry();
    geometry.name = original.name + ':facial-identity-v1';
    // Baseline positions, UVs, joints, weights and index remain shared with the source.
    for (const [name, attribute] of Object.entries(original.attributes)) {
        geometry.setAttribute(name, attribute);
    }
    geometry.setIndex(original.index);
    geometry.groups = original.groups.map(group => ({ ...group }));
    geometry.morphTargetsRelative = true;
    geometry.morphAttributes.position = [];
    geometry.morphAttributes.normal = [];
    const baseline = new Float32Array(positions.count * 3);
    const sourcePoints = new Float64Array(baseline.length);
    const point = new Vector3(), delta = new Vector3();
    for (let index = 0; index < positions.count; index++) {
        point.fromBufferAttribute(positions, index).toArray(baseline, index * 3);
        mesh.getVertexPosition(index, point).toArray(sourcePoints, index * 3);
    }
    const normalGeometry = new BufferGeometry();
    normalGeometry.setIndex(original.index);
    const deformed = baseline.slice();
    normalGeometry.setAttribute('position', new BufferAttribute(deformed, 3));
    normalGeometry.computeVertexNormals();
    const normals = normalGeometry.getAttribute('normal').array;
    const baseNormals = normals.slice();
    for (const axis of nativeFacialAxes) {
        const deltas = new Float32Array(baseline.length);
        for (let index = 0; index < positions.count; index++) {
            point.fromArray(sourcePoints, index * 3);
            nativeFacialOffset(point, axis, delta).applyMatrix3(inverse).toArray(deltas, index * 3);
        }
        for (let i = 0; i < baseline.length; i++) deformed[i] = baseline[i] + deltas[i];
        const position = new BufferAttribute(deltas, 3);
        position.name = axis;
        geometry.morphAttributes.position.push(position);
        normalGeometry.computeVertexNormals();
        const differences = new Float32Array(normals.length);
        for (let i = 0; i < normals.length; i++) differences[i] = normals[i] - baseNormals[i];
        geometry.morphAttributes.normal.push(new BufferAttribute(differences, 3));
    }
    // This temporary CPU helper never owns the source's shared index buffer.
    normalGeometry.setIndex(null);
    normalGeometry.dispose();
    geometry.computeBoundingBox();
    geometry.boundingBox!.expandByScalar(.04);
    geometry.computeBoundingSphere();
    geometry.boundingSphere!.radius += .04;
    prepared.set(original, geometry);
    return geometry;
}

/** One lazily prepared geometry per original LOD, never a unique body per resident. */
export function nativeFacialSource(source: Pick<GLTF, 'scene' | 'animations'>) {
    const scene = clone(source.scene) as GLTF['scene'];
    let skins = 0;
    scene.traverse(node => {
        if (!(node as SkinnedMesh).isSkinnedMesh) return;
        const mesh = node as SkinnedMesh;
        skins++;
        mesh.geometry = prepareGeometry(mesh);
        mesh.updateMorphTargets();
    });
    if (skins !== 1) throw new Error('Facial identity requires the audited single native body skin.');
    return { scene, animations: source.animations };
}

/** Freeze a resident's current face after all garment cuts and rim welds. The
 * shared native geometry stays available for socket evaluation and future refits. */
export function bakeNativeFacialGeometry(source: BufferGeometry, weights: readonly number[], owned: boolean) {
    if (!source.morphTargetsRelative || source.morphAttributes.position?.length !== nativeFacialAxes.length ||
        source.morphAttributes.normal?.length !== nativeFacialAxes.length || weights.length !== nativeFacialAxes.length)
        throw new Error('Facial baking requires the audited native relative position and normal targets.');
    const geometry = owned ? source : new BufferGeometry();
    if (!owned) {
        geometry.name = source.name;
        if (source.index) geometry.setIndex(source.index.clone());
        const buffers = {};
        for (const [name, attribute] of Object.entries(source.attributes))
            if (name !== 'position' && name !== 'normal' && name !== 'joints_1' && name !== 'weights_1')
                geometry.setAttribute(name, attribute.clone(buffers));
        geometry.groups = source.groups.map(group => ({ ...group }));
        geometry.setDrawRange(source.drawRange.start, source.drawRange.count);
    }
    for (const name of ['position', 'normal'] as const) {
        const base = source.getAttribute(name);
        // A completed coverage cut owns packed float positions and normals; fold the
        // face into those arrays in place. The factory's shared source is read-only.
        const inPlace = owned && !('data' in base) && !base.normalized && base.array instanceof Float32Array;
        const baked = inPlace ? base.array as Float32Array : new Float32Array(base.count * 3);
        if (!inPlace) for (let vertex = 0; vertex < base.count; vertex++)
            for (let component = 0; component < 3; component++)
                baked[vertex * 3 + component] = base.getComponent(vertex, component);
        for (const [axis, delta] of source.morphAttributes[name]!.entries()) {
            const influence = Math.fround(weights[axis]);
            if (influence === 0) continue;
            if (!('data' in delta) && !delta.normalized && delta.array instanceof Float32Array) {
                for (let i = 0; i < baked.length; i++) baked[i] += Math.fround(delta.array[i] * influence);
            } else {
                for (let vertex = 0; vertex < base.count; vertex++)
                    for (let component = 0; component < 3; component++)
                        baked[vertex * 3 + component] += Math.fround(delta.getComponent(vertex, component) * influence);
            }
        }
        if (inPlace) base.needsUpdate = true;
        else geometry.setAttribute(name, new BufferAttribute(baked, 3));
    }
    // Three.js skinning uses the four native skinIndex/skinWeight influences.
    // The audited source retains its secondary export channels for future refits.
    geometry.deleteAttribute('joints_1');
    geometry.deleteAttribute('weights_1');
    geometry.morphAttributes = {};
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    return geometry;
}

/** Existing module fitting owns these buffers. Apply the same bind-space field
 * once per real refit; source assets, native joints and per-frame animation stay intact. */
export function fitNativeFacialModule(mesh: SkinnedMesh, fit: MeshyBodyFitAdapter, face: FacialShapeV1) {
    const positions = mesh.geometry.getAttribute('position');
    const inverse = fit.encoding.clone().invert();
    const point = new Vector3(), delta = new Vector3(), offset = new Vector3();
    let changedVertices = 0, maximumMeters = 0;
    for (let vertex = 0; vertex < positions.count; vertex++) {
        point.fromBufferAttribute(positions, vertex).applyMatrix4(fit.encoding);
        delta.set(0, 0, 0);
        for (const axis of facialAxes)
            delta.addScaledVector(nativeFacialOffset(point, axis, offset), face.axes[axis]);
        for (const axis of facialPresentationAxes)
            delta.addScaledVector(nativeFacialOffset(point, axis, offset), fit.facialPresentation?.[axis] ?? 0);
        const distance = delta.length();
        if (distance < 1e-9) continue;
        maximumMeters = Math.max(maximumMeters, distance);
        point.add(delta).applyMatrix4(inverse);
        positions.setXYZ(vertex, point.x, point.y, point.z);
        changedVertices++;
    }
    if (changedVertices) {
        positions.needsUpdate = true;
        mesh.geometry.computeVertexNormals();
        mesh.geometry.computeBoundingSphere();
    }
    mesh.userData.facialCorrective = { version: face.version, changedVertices, maximumMeters };
}
