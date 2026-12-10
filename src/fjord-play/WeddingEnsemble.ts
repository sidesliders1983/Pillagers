import { Bone, Box3, Group, Mesh, Quaternion, Vector3, type Object3D, type Texture } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { assetDigest } from '../characters/AssetDigest';
import type { ResidentRig } from '../characters/golden/GoldenRigView';
import { weddingAssets } from './WeddingAssets';
import type { WeddingInstrument, WeddingRole } from './WeddingCast';

export type WeddingResident = { id: string; human: ResidentRig };
type WeddingProp = WeddingInstrument | 'wedding-book' | 'wedding-crown';
const propFor = (role: WeddingRole): WeddingProp | undefined => role.instrument ??
    (role.role === 'officiant' ? 'wedding-book' : role.crown ? 'wedding-crown' : undefined);
type Performer = WeddingResident & { role: WeddingRole; rigHead?: Bone; prop?: Object3D;
    headwear?: { node: Object3D; visible: boolean };
    pose?: { bone: Bone; before: Quaternion; applied: Quaternion }[] };
type JoinedHands = { left: Vector3; right: Vector3; leftContact: Vector3; rightContact: Vector3 };
const point = (x: number, y: number, z: number) => new Vector3(x, y, z);

function disposeAsset(root: Object3D) {
    const textures = new Set<Texture>();
    root.traverse(node => {
        if (!(node instanceof Mesh)) return;
        node.geometry.dispose();
        for (const material of Array.isArray(node.material) ? node.material : [node.material]) {
            for (const value of Object.values(material)) if ((value as Texture)?.isTexture) textures.add(value as Texture);
            material.dispose();
        }
    });
    for (const texture of textures) { texture.dispose(); (texture.image as ImageBitmap)?.close?.(); }
}
type Side = 'Left' | 'Right';
const sides: readonly Side[] = ['Left', 'Right'];
const code = (side: Side) => side === 'Left' ? 'L' : 'R';
function midline(human: ResidentRig, joint: 'Head' | 'Spine') {
    return 'rigView' in human ? human.rigView.joints[joint] :
        human.fit.nativeSkeleton.bones.find(bone => bone.name.endsWith(joint));
}
function arm(human: ResidentRig, side: Side) {
    if ('rigView' in human) {
        const joints = human.rigView.joints, suffix = '_' + code(side);
        return { upper: joints['UpperArm' + suffix], lower: joints['Forearm' + suffix],
            hand: joints['Hand' + suffix], clavicle: undefined, fingertip: undefined };
    }
    const find = (name: string) => human.fit.nativeSkeleton.bones.find(bone => bone.name.endsWith(side + name));
    return { upper: find('Arm'), lower: find('ForeArm'), hand: find('Hand'),
        clavicle: find('Shoulder'), fingertip: find('HandMiddle4') };
}
function swing(joint: Bone, child: Bone | Vector3, target: Vector3) {
    const origin = joint.getWorldPosition(new Vector3());
    const current = ('isVector3' in child ? child.clone() : child.getWorldPosition(new Vector3())).sub(origin);
    const desired = target.clone().sub(origin);
    if (current.lengthSq() < 1e-12 || desired.lengthSq() < 1e-12) return;
    const world = new Quaternion().setFromUnitVectors(current.normalize(), desired.normalize())
        .multiply(joint.getWorldQuaternion(new Quaternion()));
    const parent = joint.parent?.getWorldQuaternion(new Quaternion()) ?? new Quaternion();
    joint.quaternion.copy(parent.invert().multiply(world));
    joint.updateWorldMatrix(false, true);
}
/** Analytic two-bone reach measured on the posed resident. Generated hands
 * use their actual contact point beyond the wrist for instrument placement. */
function reach(human: ResidentRig, side: Side, target: Vector3, contact?: Vector3) {
    const { upper, lower, hand } = arm(human, side);
    if (!upper || !lower || !hand) return 0;
    const a = upper.getWorldPosition(new Vector3()), b = lower.getWorldPosition(new Vector3());
    const c = hand.getWorldPosition(new Vector3());
    const l1 = a.distanceTo(b), l2 = b.distanceTo(c);
    if (l1 < .001 || l2 < .001) return 0;
    const palmTarget = contact ?? target;
    if ('rigView' in human) {
        const offset = human.rigView.hand(code(side)).distanceTo(c);
        const direction = palmTarget.clone().sub(contact ? target : b).normalize();
        target = palmTarget.clone().addScaledVector(direction, -offset);
    }
    const vector = target.clone().sub(a);
    const distance = Math.max(.01, Math.min(vector.length(), l1 + l2 - .001));
    const direction = vector.normalize();
    const bend = point(side === 'Left' ? 1 : -1, -.65, -.15)
        .transformDirection(human.root.matrixWorld);
    bend.addScaledVector(direction, -bend.dot(direction)).normalize();
    const along = Math.max(-l1, Math.min(l1, (l1 * l1 + distance * distance - l2 * l2) / (2 * distance)));
    const elbow = a.clone().addScaledVector(direction, along)
        .addScaledVector(bend, Math.sqrt(Math.max(0, l1 * l1 - along * along)));
    swing(upper, lower, elbow);
    swing(lower, hand, target);
    if ('rigView' in human) {
        swing(hand, human.rigView.hand(code(side)), palmTarget);
        return human.rigView.hand(code(side)).distanceTo(palmTarget);
    }
    return hand.getWorldPosition(new Vector3()).distanceTo(target);
}

/** Five shared rigid templates; all bodies and rigs remain the existing live residents. */
export class WeddingEnsemble {
    private templates = new Map<WeddingProp, Group>();
    private performers = new Map<string, Performer>();
    private preparation?: Promise<void>;
    private disposed = false;
    private maximumGripError = 0;
    private failures: string[] = [];
    private downloads = new AbortController();
    constructor(private readonly download: (url: string) => Promise<ArrayBuffer> = async url => {
        const response = await fetch(url, { signal: this.downloads.signal });
        if (!response.ok) throw new Error('Wedding prop unavailable.');
        return response.arrayBuffer();
    }, private readonly base = '/') {}
    prepare(): Promise<void> {
        if (this.disposed) return Promise.resolve();
        return this.preparation ??= Promise.all([...weddingAssets.instruments, ...weddingAssets.accessories].map(async asset => {
            try {
                const bytes = await this.download(this.base + 'game-assets/wedding/' + asset.file);
                if (bytes.byteLength !== asset.bytes || await assetDigest(bytes) !== asset.sha256)
                    throw new Error('Wedding prop identity differs.');
                const gltf = await new GLTFLoader().parseAsync(bytes, '');
                if (this.disposed) { disposeAsset(gltf.scene); return; }
                gltf.scene.name = asset.id;
                gltf.scene.traverse(node => { if (node instanceof Mesh) { node.castShadow = true; node.receiveShadow = true; } });
                this.templates.set(asset.id, gltf.scene);
            } catch { if (!this.disposed) this.failures.push(asset.id); }
        })).then(() => {});
    }
    update(roles: readonly WeddingRole[], residents: readonly WeddingResident[], seconds: number) {
        if (this.disposed) return;
        const active = new Set<string>();
        this.maximumGripError = 0;
        for (const role of roles.slice(0, 8)) {
            const resident = residents.find(item => item.id === role.id && !item.human.isDisposed);
            if (!resident) continue;
            active.add(role.id);
            let performer = this.performers.get(role.id);
            const rigHead = midline(resident.human, 'Head');
            if (performer && (performer.human !== resident.human || performer.rigHead !== rigHead || performer.role.role !== role.role ||
                propFor(performer.role) !== propFor(role))) {
                this.release(performer); this.performers.delete(role.id); performer = undefined;
            }
            if (!performer) {
                performer = { ...resident, role, rigHead };
                this.performers.set(role.id, performer);
            }
            const propId = propFor(role);
            if (propId && !performer.prop && this.templates.has(propId)) {
                performer.prop = this.templates.get(propId)!.clone(true);
                if (propId === 'wedding-crown') this.attachCrown(resident.human, performer.prop);
                else resident.human.root.add(performer.prop);
            }
            if (propId === 'wedding-crown' && performer.prop?.parent) {
                const human = resident.human, headwearId = human.root.userData.selectedAssets?.headwear;
                const node = ('rigView' in human ? human.rigView.modules : human.fit.modules).get(headwearId);
                if (node !== performer.headwear?.node) {
                    if (performer.headwear) performer.headwear.node.visible = performer.headwear.visible;
                    performer.headwear = node ? { node, visible: node.visible } : undefined;
                    if (node) node.visible = false;
                }
            }
        }
        for (const [id, performer] of this.performers) if (!active.has(id)) {
            this.release(performer); this.performers.delete(id);
        }
        for (const performer of this.performers.values()) this.preparePose(performer);
        const couple = [...this.performers.values()].filter(performer => performer.role.role === 'couple');
        if (couple.length === 2) for (const person of couple) {
            const partner = couple.find(other => other !== person)!;
            const forward = partner.human.root.getWorldPosition(new Vector3())
                .sub(person.human.root.getWorldPosition(new Vector3()));
            forward.y = 0;
            forward.normalize();
            const spine = midline(person.human, 'Spine'), head = midline(person.human, 'Head');
            if (spine && head) swing(spine, head, head.getWorldPosition(new Vector3()).addScaledVector(forward, .17));
            // A small native clavicle reach brings the hands forward without a deep torso bow.
            for (const side of sides) {
                const { clavicle, upper } = arm(person.human, side);
                if (clavicle && upper) swing(clavicle, upper, upper.getWorldPosition(new Vector3()).addScaledVector(forward, .045));
            }
        }
        const joined = couple.length === 2 ? this.shoulderCenter(couple[0].human)
            .add(this.shoulderCenter(couple[1].human)).multiplyScalar(.5).add(point(0, -.10, 0)) : undefined;
        for (const performer of this.performers.values()) {
            let hands: JoinedHands | undefined;
            if (joined && performer.role.role === 'couple') {
                const partner = couple.find(other => other !== performer)!;
                const forward = partner.human.root.getWorldPosition(new Vector3())
                    .sub(performer.human.root.getWorldPosition(new Vector3()));
                forward.y = 0;
                forward.normalize();
                const side = point(forward.z, 0, -forward.x);
                const wrist = joined.clone().addScaledVector(forward, -.14);
                hands = { left: wrist.clone().addScaledVector(side, .11), right: wrist.clone().addScaledVector(side, -.11),
                    leftContact: joined.clone().addScaledVector(side, .11),
                    rightContact: joined.clone().addScaledVector(side, -.11) };
            }
            this.pose(performer, seconds, hands);
        }
    }
    private attachCrown(human: ResidentRig, crown: Object3D) {
        const socket = 'rigView' in human ? human.rigView.headSocket : human.fit.sockets.get('socket_head_top');
        if (!socket) return;
        human.root.updateWorldMatrix(true, true);
        const mesh = 'rigView' in human ? human.rigView.scalp : human.fit.mesh;
        const toSocket = socket.matrixWorld.clone().invert().multiply(mesh.matrixWorld);
        const scalp = new Box3(), vertex = new Vector3();
        if ('rigView' in human) {
            for (let i = 0; i < mesh.geometry.getAttribute('position').count; i++)
                scalp.expandByPoint(mesh.getVertexPosition(i, vertex).applyMatrix4(toSocket));
        } else {
            const surface = human.fit.surface('posed');
            for (let i = 0; i < surface.regions.length; i++) if (surface.regions[i] === 'HEAD')
                scalp.expandByPoint(vertex.fromArray(surface.positions, i * 3).applyMatrix4(toSocket));
        }
        if (scalp.isEmpty()) return;
        const asset = new Box3().setFromObject(crown);
        const size = asset.getSize(new Vector3()), head = scalp.getSize(new Vector3());
        const center = scalp.getCenter(new Vector3()), assetCenter = asset.getCenter(new Vector3());
        let band = scalp;
        if ('rigView' in human) {
            // Measure the ring at its own height. Ears and noses are lower and
            // should not widen the crown or push it forward on a broad face.
            const at = scalp.max.y - head.y * .19, ring = new Box3();
            const geom = mesh.geometry, pos = geom.getAttribute('position'), index = geom.index;
            const points = [new Vector3(), new Vector3(), new Vector3()];
            for (let i = 0; i < (index?.count ?? pos.count); i += 3) {
                points.forEach((v, j) => mesh.getVertexPosition(index?.getX(i + j) ?? i + j, v).applyMatrix4(toSocket));
                for (let j = 0; j < 3; j++) {
                    const a = points[j], b = points[(j + 1) % 3];
                    if ((a.y <= at) !== (b.y <= at))
                        ring.expandByPoint(vertex.lerpVectors(a, b, (at - a.y) / (b.y - a.y)));
                }
            }
            if (!ring.isEmpty()) band = ring;
        }
        const span = band.getSize(new Vector3());
        band.getCenter(center);
        const clearance = 'rigView' in human ? Math.max(span.x, span.z) * .10 : .045;
        const sx = (span.x + clearance) / size.x, sz = (span.z + clearance) / size.z;
        const sy = Math.min(sx, sz);
        crown.scale.set(sx, sy, sz);
        crown.position.set(center.x - assetCenter.x * sx,
            scalp.max.y - head.y * .19 - asset.min.y * sy, center.z - assetCenter.z * sz);
        socket.add(crown);
    }
    private preparePose(performer: Performer) {
        const { human } = performer;
        // The native mixer normally supplies a fresh base every frame. Also support repeated
        // zero-time inspection without accumulating our own overlay.
        for (const saved of performer.pose ?? [])
            if (saved.bone.quaternion.equals(saved.applied)) saved.bone.quaternion.copy(saved.before);
        if (!performer.pose) {
            const bones = [midline(human, 'Spine'), ...sides.flatMap(side => {
                const { clavicle, upper, lower, hand } = arm(human, side);
                return [clavicle, upper, lower, hand];
            })].filter((bone): bone is Bone => Boolean(bone));
            performer.pose = bones.map(bone => ({ bone, before: bone.quaternion.clone(), applied: bone.quaternion.clone() }));
        }
        for (const saved of performer.pose) saved.before.copy(saved.bone.quaternion);
        human.root.updateWorldMatrix(true, true);
    }
    private shoulderCenter(human: ResidentRig) {
        const shoulders = sides.map(side => arm(human, side).upper).filter((bone): bone is Bone => Boolean(bone));
        return shoulders.reduce((sum, bone) => sum.add(bone.getWorldPosition(new Vector3())), new Vector3())
            .divideScalar(Math.max(1, shoulders.length));
    }
    private pose(performer: Performer, seconds: number, hands?: JoinedHands) {
        const { human, role, prop } = performer;
        const h = Math.max(1.3, Math.min(2.2, Number(human.root.userData.character?.height) || 1.75));
        const scale = h / 1.75, pulse = Math.sin(seconds * Math.PI * 3.2);
        let left: Vector3, right: Vector3;
        if (role.role === 'couple' && hands) {
            left = human.root.worldToLocal(hands.left.clone());
            right = human.root.worldToLocal(hands.right.clone());
        } else if (role.role === 'officiant' && prop) {
            const center = human.root.worldToLocal(this.shoulderCenter(human));
            prop.position.copy(center).add(point(0, -.24 * scale, .25 * scale));
            prop.rotation.x = .20;
            prop.scale.setScalar(.32 * scale);
            human.root.updateWorldMatrix(true, true);
            left = human.root.worldToLocal(prop.localToWorld(point(.55, .02, .05)));
            right = human.root.worldToLocal(prop.localToWorld(point(-.55, .02, .05)));
        } else if (role.instrument === 'wedding-lyre') {
            if (prop) { prop.position.set(.08 * scale, h * .48, h * .09); prop.scale.setScalar(scale); }
            left = point(.21 * scale, h * .48 + .35 * scale, h * .09 + .035 * scale);
            right = point(-.035 * scale, h * .48 + (.30 + .018 * pulse) * scale, h * .09 + .08 * scale);
        } else if (role.instrument === 'wedding-flute') {
            human.root.updateWorldMatrix(true, true);
            const scalp = 'rigView' in human ? human.rigView.scalp : undefined;
            const lip = scalp?.geometry.userData.landmarks?.seamUpper?.[0];
            const head = midline(human, 'Head');
            const mouth = scalp && lip ? human.root.worldToLocal(scalp.localToWorld(new Vector3().fromArray(lip))) :
                (head ? human.root.worldToLocal(head.getWorldPosition(new Vector3())) : point(0, h * .88, 0))
                    .add(point(0, -.08 * scale, .14 * scale));
            if (prop) { prop.position.copy(mouth); prop.scale.set(.32 * scale, .13 * scale, .13 * scale); }
            left = mouth.clone().add(point(.14 * scale, .02 * scale, .025 * scale));
            right = mouth.clone().add(point(-.14 * scale, .02 * scale, .025 * scale));
        } else if (role.instrument === 'wedding-frame-drum') {
            if (prop) { prop.position.set(.10 * scale, h * .56, h * .11); prop.scale.setScalar(scale); }
            left = point(.28 * scale, h * .56 + .20 * scale, h * .11 + .015 * scale);
            right = point(-.01 * scale, h * .56 + .22 * scale, h * .11 + (.075 + .025 * pulse) * scale);
        } else {
            human.root.updateWorldMatrix(true, true);
            const center = human.root.worldToLocal(this.shoulderCenter(human));
            const clapping = role.role === 'clapper';
            const gap = clapping ? .035 + .12 * (.5 + .5 * pulse) : .18;
            const drop = clapping ? .18 : role.role === 'officiant' ? .20 : .30;
            left = center.clone().add(point(gap * scale, -drop * scale, .20 * scale));
            right = center.clone().add(point(-gap * scale,
                (-drop + (role.role === 'officiant' ? .025 * pulse : 0)) * scale, .20 * scale));
        }
        human.root.updateWorldMatrix(true, true);
        this.maximumGripError = Math.max(this.maximumGripError,
            reach(human, 'Left', human.root.localToWorld(left), hands?.leftContact),
            reach(human, 'Right', human.root.localToWorld(right), hands?.rightContact));
        if (hands && !('rigView' in human)) for (const side of sides) {
            const { hand, fingertip } = arm(human, side);
            if (hand && fingertip) swing(hand, fingertip, side === 'Left' ? hands.leftContact : hands.rightContact);
        }
        if ('rigView' in human) human.rigView.syncAttachments?.();
        for (const saved of performer.pose ?? []) saved.applied.copy(saved.bone.quaternion);
    }
    private release(performer: Performer) {
        performer.prop?.removeFromParent();
        if (performer.headwear) performer.headwear.node.visible = performer.headwear.visible;
        if (!performer.human.isDisposed) {
            for (const saved of performer.pose ?? [])
                if (saved.bone.quaternion.equals(saved.applied)) saved.bone.quaternion.copy(saved.before);
            performer.human.root.updateWorldMatrix(true, true);
            if ('rigView' in performer.human) performer.human.rigView.syncAttachments?.();
        }
    }
    stop() {
        for (const performer of this.performers.values()) this.release(performer);
        this.performers.clear();
    }
    inspect() {
        const performers = [...this.performers.values()];
        return { actors: performers.length,
            instruments: performers.filter(item => item.prop && item.role.instrument).length,
            accessories: performers.filter(item => item.prop && !item.role.instrument).length,
            templates: this.templates.size, maximumGripError: this.maximumGripError, unavailable: [...this.failures] };
    }
    dispose() {
        if (this.disposed) return;
        this.stop();
        this.disposed = true;
        this.downloads.abort();
        for (const root of this.templates.values()) disposeAsset(root);
        this.templates.clear();
    }
}
