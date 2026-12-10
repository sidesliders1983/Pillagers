import type { Bone, Group, Mesh, Skeleton, SkinnedMesh, Vector3 } from 'three';

export type GoldenSide = 'R' | 'L';
export type GoldenPartStats = { id: string; triangles: number; vertices: number; gameId?: string };
export type GoldenOutfit = 'field' | 'fisher' | 'farm-breeches' | 'farm-skirt' | 'hunter' | 'smith' | 'child' | 'base' | 'auto';
export type GoldenHat = 'none' | 'farmer' | 'fisher' | 'hunter' | 'smith' | 'leather-helmet' | 'iron-helmet';
export type GoldenArmor = 'none' | 'leather' | 'iron';
export type GoldenHandheld = 'none' | 'farmer' | 'fisher' | 'hunter' | 'smith' | 'wooden-spear' | 'iron-spear' |
    'wooden-shield' | 'leather-shield' | 'iron-shield' | 'v04-sword';
export type GoldenJoint = 'Root' | 'Hips' | 'Spine' | 'Chest' | 'Neck' | 'Head' |
    `${'UpperArm' | 'Forearm' | 'Hand' | 'Thigh' | 'Shin' | 'Foot'}_${GoldenSide}`;
export type GoldenHeadId = 'woman-broad' | 'woman-long' | 'woman-older' | 'man-broad' | 'man-angular' | 'man-older' |
    'child-young' | 'child-middle' | 'child-older';
export type GoldenHair = 'none' | 'side-braid' | 'low-bun' | 'gathered' | 'short-sweep' | 'tied-back' | 'receding' | 'tousled-crop' | 'side-part';
export type GoldenBeard = 'none' | 'short' | 'pointed' | 'full' | 'goatee';
export type GoldenPalette = { skin: string; hair: string; brow: string };
export type GoldenAppearance = { palette: GoldenPalette; hairStyle: GoldenHair; beardStyle: GoldenBeard };
export type GoldenHead = {
    id: GoldenHeadId; seed: number; ageYears?: number; parameters: Record<string, number>; geometryVersion: 'v7' | 'v8' | 'v9';
    palette: GoldenPalette; hairStyle: GoldenHair; beardStyle: GoldenBeard; residentAppearance?: GoldenAppearance;
};
export type GoldenProfile = {
    id: string; seed: number; name: string; age: number; sex?: 'male' | 'female';
    rigScale: number; studyHead: GoldenHead;
    anatomy: {
        height: number; forwardLean: number; stoop: number;
        bodyFitMeasurements?: Record<string, number>; adultHeightInHeads?: number;
    };
    colors: Record<string, string>; style: { equipment: string }; identity: { name: string };
};
export interface GoldenFigure {
    root: Group;
    height: number;
    profile: GoldenProfile;
    joints: Record<GoldenJoint, Bone>;
    skeleton: Skeleton;
    anatomy: { height: number; fitUnit: number; handLength: number; shoulderHalf: number; joints: Record<GoldenJoint, Vector3>; [field: string]: unknown };
    meshes: Record<string, Mesh> & { body: SkinnedMesh };
    studyHead: {
        study: { root: Group; meshes: { head: Mesh; neck: Mesh; ears: Group; hair: Group; braid: Group; brows: Group; facialHair: Group }; recipe: GoldenHead };
        join: SkinnedMesh; parts: Mesh[]; scale: number; standingHeight: number; gaitCadenceScale: number;
        setGroom(hair: boolean, brows: boolean, beard: boolean): void;
    };
    readonly headwear: GoldenPartStats | null;
    readonly headwearMesh: Mesh | null;
    readonly armor: GoldenPartStats | null;
    readonly wardrobe: GoldenPartStats | null;
    readonly handheld: { right: GoldenPartStats | null; left: GoldenPartStats | null };
    readonly handheldMeshes: Mesh[];
    handGripPosition(side: GoldenSide, out: Vector3): Vector3 | null;
    setOutfit(mode: 'body' | 'signature' | 'simple'): void;
    setFitLayers(options: { clothes?: boolean; wardrobe?: GoldenOutfit; pin?: boolean; hair?: boolean }): void;
    setArmor(id: GoldenArmor): void;
    setHeadwear(id: GoldenHat): void;
    setHandheld(id: GoldenHandheld, side?: GoldenSide): void;
    setEquipment(visible: boolean): void;
    setViewMode(mode: 'color' | 'clay' | 'silhouette' | 'wire'): void;
    getStats(): { triangles: number; meshes: number; bones: number; seed: number; allocatedTriangles: number };
    syncAttachments(): void;
    sampleMotionRig(time: number, clipName: string): void;
    update(absoluteSeconds: number, clipName?: string): void;
    dispose(): void;
}
