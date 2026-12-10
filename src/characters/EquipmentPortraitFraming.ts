import { Box3, Vector3, type Mesh, type Object3D, type SkinnedMesh } from 'three';
import type { PortraitBasis, ResidentRig } from './golden/GoldenRigView';
import { characterAsset } from './CharacterAssets';

function frameDistance(references: Iterable<Vector3>, target: Vector3, frame: PortraitBasis,
    fieldOfView: number, aspect: number, padding: number) {
    const direction = frame.forward.clone().multiplyScalar(Math.SQRT1_2)
        .addScaledVector(frame.across, Math.SQRT1_2).addScaledVector(frame.up, .03).normalize();
    const right = frame.up.clone().cross(direction).normalize();
    const up = direction.clone().cross(right).normalize();
    const tangent = Math.tan(fieldOfView * Math.PI / 360), delta = new Vector3();
    let distance = 0;
    for (const reference of references) {
        delta.subVectors(reference, target);
        distance = Math.max(distance, delta.dot(direction) + padding * Math.max(
            Math.abs(delta.dot(right)) / (tangent * aspect), Math.abs(delta.dot(up)) / tangent));
    }
    return distance;
}

/** The generated skull changes in width and height independently with age and DNA. */
export function goldenPortraitDistance(scalp: Mesh, frame: PortraitBasis, fieldOfView: number) {
    function* vertices() {
        const point = new Vector3();
        for (let i = 0; i < scalp.geometry.getAttribute('position').count; i++)
            yield scalp.getVertexPosition(i, point).applyMatrix4(scalp.matrixWorld);
    }
    return frameDistance(vertices(), frame.target, frame, fieldOfView, 1, 1.21);
}

/** The small emblem keeps face/chest and real grip/shield references; QA can request complete props. */
export function equipmentPortraitFrame(human: ResidentRig, frame: PortraitBasis,
    fieldOfView: number, full = false) {
    const bounds = new Box3(), references: Vector3[] = [];
    const scale = human.root.getWorldScale(new Vector3()).y;
    const include = (point: Vector3) => { bounds.expandByPoint(point); references.push(point); };
    // A single saved loadout can have several mounts, e.g. bow in hand, quiver on back.
    const equipmentParts = new Map<string, Object3D[]>();
    if (full && 'rigView' in human) human.root.traverseVisible(node => {
        const id = node.userData.gameModule;
        if (!id) return;
        const parts = equipmentParts.get(id);
        if (parts) parts.push(node); else equipmentParts.set(id, [node]);
    });
    for (const [id, module] of ('rigView' in human ? human.rigView.modules : human.fit.modules)) {
        if (!module.visible || !/^(equipment|garment|headwear)\//.test(id)) continue;
        const asset = characterAsset(id);
        const personalArmor = asset.tags.some(tag =>
            tag === 'personal-body-armor' || tag === 'personal-headgear');
        if (!id.startsWith('equipment/') && !personalArmor) continue;
        if (personalArmor || full) {
            const complete = new Box3();
            for (const part of equipmentParts.get(id) ?? [module]) complete.expandByObject(part, true);
            for (const x of [complete.min.x, complete.max.x]) for (const y of [complete.min.y, complete.max.y])
                for (const z of [complete.min.z, complete.max.z]) include(new Vector3(x, y, z));
            continue;
        }
        const anchor = asset.metadata?.anchor;
        const side = anchor === 'socket_hand_R' ? 'R' : anchor === 'socket_hand_L' ? 'L' : undefined;
        const hand = !side ? undefined : 'rigView' in human ? human.rigView.hand(side) :
            human.fit.nativeSkeleton.bones[side === 'R' ? 24 : 11].getWorldPosition(new Vector3());
        if (hand) include(hand);
        const shield = asset.tags.some(tag => tag.toLowerCase().endsWith('shield'));
        module.traverse(node => {
            const mesh = node as Mesh;
            if (!mesh.isMesh) return;
            const positions = mesh.geometry.getAttribute('position');
            for (let vertex = 0; vertex < positions.count; vertex++) {
                const point = (mesh as SkinnedMesh).isSkinnedMesh
                    ? (mesh as SkinnedMesh).getVertexPosition(vertex, new Vector3())
                    : new Vector3().fromBufferAttribute(positions, vertex);
                point.applyMatrix4(mesh.matrixWorld);
                const visibleShield = shield && hand && point.distanceTo(hand) <= .32 * scale &&
                    point.clone().sub(frame.target).dot(frame.up) >= -.62 * scale;
                const visibleGrip = !shield && hand && point.distanceTo(hand) <= .16 * scale &&
                    point.clone().sub(hand).dot(frame.up) >= -.02 * scale;
                if (visibleShield || visibleGrip) include(point);
            }
        });
    }
    if (bounds.isEmpty()) return undefined;
    const margin = .18 * scale;
    for (const x of [-margin, margin]) for (const y of [-margin, margin])
        for (const z of [-margin, margin]) include(frame.target.clone().add(new Vector3(x, y, z)));
    const target = bounds.getCenter(new Vector3());
    const distance = frameDistance(references, target, frame, fieldOfView, full ? 1 : 8 / 9, full ? 1.08 : 1.04);
    return { target, distance };
}
