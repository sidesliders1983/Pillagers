import type { Bone, Mesh, Object3D, Vector3 } from 'three';
import type { MeshyHuman } from '../MeshyHuman';

export interface PortraitBasis { target: Vector3; across: Vector3; up: Vector3; forward: Vector3 }

/** Live presentation references. Hand contact points and the head basis use world space. */
export interface GoldenRigView {
    joints: Readonly<Record<string, Bone>>;
    scalp: Mesh;
    modules: ReadonlyMap<string, Object3D>;
    hand(side: 'L' | 'R'): Vector3;
    headFrame(): PortraitBasis;
    headSocket: Object3D;
    syncAttachments?(): void;
}

export type ResidentRig = MeshyHuman | {
    readonly root: Object3D;
    readonly rigView: GoldenRigView;
    readonly isDisposed: boolean;
    sampleAnimation(animation: string, time: number): void;
    dispose(): void;
};
