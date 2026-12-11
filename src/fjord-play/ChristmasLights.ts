import {
    type Box3, BufferGeometry, Color, Group, InstancedMesh, LineBasicMaterial, LineSegments,
    Matrix4, MeshBasicMaterial, OctahedronGeometry, type Object3D, Vector3
} from 'three';
import type { generatedHouseFiles } from '../config/HousingAssets';
import type { Point2 } from '../world-generation/WorldBlueprint';

type Dwelling = Exclude<keyof typeof generatedHouseFiles, `${string}Terrain`>;
type HearthLayout = 'gathering-shelter' | 'clan-hall';
type Structure = Dwelling | HearthLayout;
type Eave = readonly [from: number, to: number, height: number, depth: number, alongZ?: true];
export interface ChristmasStructure {
    anchor: Object3D;
    lit: boolean;
    layout?: HearthLayout;
}
type StringGeometry = { cord: BufferGeometry; bulbs: Vector3[] };

// Coordinates in the authored house's grounded local frame. Most ridges run along X;
// the farm and smith huts run along Z. Gaps on long fronts leave room for their porches.
const eaves: Record<Structure, { alongZ?: true; spans: readonly Eave[] }> = {
    hut: { spans: [[-1.87, 1.86, 1.43, 1.81], [-1.87, 1.86, 1.43, -1.82]] },
    homestead: { spans: [[-4.25, -1.54, 1.65, 2.13], [1.50, 4.26, 1.65, 2.13],
        [-4.25, 4.26, 1.68, -3.08]] },
    longhouse: { spans: [[-4.20, -1.17, 1.30, 1.93], [1.17, 4.20, 1.30, 1.93],
        [-4.20, 4.20, 1.32, -2.80]] },
    greatHall: { spans: [[-2.95, -1.60, 1.57, 2.67], [1.60, 2.95, 1.57, 2.67],
        [-4.92, -3.55, 1.68, .10], [3.55, 4.92, 1.68, .10], [-4.92, 4.92, 1.63, -4.01]] },
    farmHut: { alongZ: true, spans: [[-1.93, 1.95, 1.36, 1.86], [-1.93, 1.95, 1.36, -1.86]] },
    farmHomestead: { spans: [[-2.63, -1.08, 1.80, 1.10], [-2.64, 2.60, 1.76, -2.40]] },
    smithHut: { alongZ: true, spans: [[-1.75, 1.40, 1.40, 1.63], [-1.75, 1.40, 1.40, -1.64]] },
    smithHomestead: { spans: [[-3.27, -1.54, 1.84, 1.91], [1.31, 3.40, 1.84, 1.89],
        [-3.35, 3.45, 1.88, -2.77]] },
    'gathering-shelter': { spans: [[-1.72, 2.16, 1.22, 1.96, true],
        [-1.72, 2.16, 1.22, -2.02, true], [-1.48, 1.56, 1.28, 2.30]] },
    'clan-hall': { spans: [[-5.64, -2.30, 1.35, .63], [1.95, 5.67, 1.35, .69],
        [-5.64, -2.38, 1.33, -2.92], [1.61, 5.67, 1.35, -2.94],
        [-2.35, -.14, .94, 6.72, true], [-2.35, -.14, .94, -6.72, true]] }
};

const colours = [0xff4b40, 0xffc15c, 0x67e07b, 0x2267ff].map(value => new Color(value));
const unlit = .12;
const lit = 1.7;
const ignorePicking = () => {};

function makeStringGeometry({ alongZ, spans }: (typeof eaves)[Structure]): StringGeometry {
    const cords: Vector3[] = [], bulbs: Vector3[] = [];
    for (const [from, to, height, depth, side = alongZ] of spans) {
        const sections = Math.ceil((to - from) / 3.5);
        const width = (to - from) / sections;
        const sag = Math.min(.25, width * .09);
        const count = Math.ceil(width / .39);
        for (let section = 0; section < sections; section++) {
            const point = (fraction: number) => {
                const along = from + (section + fraction) * width;
                const y = height - sag * 4 * fraction * (1 - fraction);
                return side ? new Vector3(depth, y, along) : new Vector3(along, y, depth);
            };
            const steps = 2 * count;
            let previous = point(0);
            for (let step = 1; step <= steps; step++) {
                const next = point(step / steps);
                cords.push(previous, next);
                previous = next;
                if (step % 2 === 1) bulbs.push(next.clone().add(new Vector3(0, -.058, 0)));
            }
        }
    }
    return { cord: new BufferGeometry().setFromPoints(cords), bulbs };
}

/** Pick a few standing conifers on separate sides of the paths rather than one dense clump. */
export function christmasTreeCandidates<T extends Point2 & { key: string }>(trees: readonly T[], center: Point2) {
    const distance = (point: Point2) => (point.x - center.x) ** 2 + (point.z - center.z) ** 2;
    const nearby = trees.filter(tree => tree.key.startsWith('kaykit-conifer-') && distance(tree) <= 68 ** 2)
        .sort((a, b) => distance(a) - distance(b) || a.key.localeCompare(b.key));
    const selected: T[] = [];
    for (const tree of nearby) {
        if (selected.every(other => (other.x - tree.x) ** 2 + (other.z - tree.z) ** 2 >= 7 ** 2))
            selected.push(tree);
        if (selected.length === 4) break;
    }
    return selected;
}

function makeTreeString(bounds: Box3): StringGeometry {
    const cords: Vector3[] = [], bulbs: Vector3[] = [];
    const center = bounds.getCenter(new Vector3()), size = bounds.getSize(new Vector3());
    const turns = 2.75, steps = 96;
    const count = Math.max(12, Math.min(32, Math.round(Math.PI * (size.x + size.z) * .5 * turns / 1.15)));
    const point = (fraction: number) => {
        const angle = fraction * turns * Math.PI * 2;
        const radius = 1.025 - fraction * .72;
        return new Vector3(center.x + Math.cos(angle) * size.x * .5 * radius,
            bounds.min.y + size.y * (.25 + fraction * .56),
            center.z + Math.sin(angle) * size.z * .5 * radius);
    };
    let previous = point(0);
    for (let i = 1; i <= steps; i++) {
        const next = point(i / steps);
        cords.push(previous, next);
        previous = next;
    }
    for (let i = 0; i < count; i++) bulbs.push(point((i + .5) / count).add(new Vector3(0, -.058, 0)));
    return { cord: new BufferGeometry().setFromPoints(cords), bulbs };
}

type StringInstance = { group: Group; bulbs: InstancedMesh };

/** Separate from the models so the strings don't affect selection, shadows or construction. */
export class ChristmasLights {
    readonly root = new Group();
    private bulbGeometry = new OctahedronGeometry(1).scale(.081, .101, .081);
    private cordMaterial = new LineBasicMaterial({ color: 0x423629 });
    // Keep saturated bulb colours through the scene's filmic tone mapping.
    private litBulbs = new MeshBasicMaterial({ toneMapped: false });
    private unlitBulbs = new MeshBasicMaterial({ toneMapped: false });
    private layouts = new Map<Structure, StringGeometry>();
    private structures = new Map<string, StringInstance & { anchor: Object3D }>();
    private trees = new Map<string, StringInstance & { bounds: Box3; cord: BufferGeometry }>();
    private toLocal = new Matrix4();

    constructor() {
        this.root.name = 'christmas-lights';
        this.unlitBulbs.color.setScalar(unlit);
        this.setDarkness(0);
    }

    setDarkness(darkness: number) {
        this.litBulbs.color.setScalar(unlit + (lit - unlit) * darkness);
    }

    sync(structures: ReadonlyMap<string, ChristmasStructure>) {
        for (const [key, entry] of this.structures)
            if (entry.anchor !== structures.get(key)?.anchor) this.remove(key);
        if (!structures.size) return;
        this.root.updateWorldMatrix(true, false);
        this.toLocal.copy(this.root.matrixWorld).invert();
        for (const [key, structure] of structures) {
            const entry = this.structures.get(key) ?? this.addStructure(key, structure);
            if (!entry) continue;
            const { anchor, lit } = structure;
            entry.bulbs.material = lit ? this.litBulbs : this.unlitBulbs;
            anchor.updateWorldMatrix(true, false);
            entry.group.matrix.multiplyMatrices(this.toLocal, anchor.matrixWorld);
            entry.group.matrixWorldNeedsUpdate = true;
        }
    }

    syncTrees(trees: ReadonlyMap<string, Box3>) {
        for (const [key, tree] of this.trees) {
            const bounds = trees.get(key);
            if (!bounds || !tree.bounds.equals(bounds)) this.removeTree(key);
        }
        if (!trees.size) return;
        this.root.updateWorldMatrix(true, false);
        this.toLocal.copy(this.root.matrixWorld).invert();
        for (const [key, bounds] of trees) {
            let tree = this.trees.get(key);
            if (!tree) {
                const layout = makeTreeString(bounds);
                tree = { ...this.addString('tree:' + key, layout), bounds: bounds.clone(), cord: layout.cord };
                this.trees.set(key, tree);
            }
            tree.group.matrix.copy(this.toLocal);
            tree.group.matrixWorldNeedsUpdate = true;
        }
    }

    private addStructure(key: string, structure: ChristmasStructure) {
        const name = (structure.layout ?? structure.anchor.name) as Structure;
        if (!Object.hasOwn(eaves, name)) return;
        let layout = this.layouts.get(name);
        if (!layout) {
            layout = makeStringGeometry(eaves[name]);
            this.layouts.set(name, layout);
        }
        const entry = { ...this.addString(key, layout), anchor: structure.anchor };
        this.structures.set(key, entry);
        return entry;
    }

    private addString(key: string, layout: StringGeometry): StringInstance {
        const group = new Group();
        group.name = 'christmas-lights:' + key;
        group.matrixAutoUpdate = false;
        const cord = new LineSegments(layout.cord, this.cordMaterial);
        const bulbs = new InstancedMesh(this.bulbGeometry, this.litBulbs, layout.bulbs.length);
        const matrix = new Matrix4();
        layout.bulbs.forEach((point, index) => {
            bulbs.setMatrixAt(index, matrix.setPosition(point));
            bulbs.setColorAt(index, colours[index % colours.length]);
        });
        cord.raycast = bulbs.raycast = ignorePicking;
        group.add(cord, bulbs);
        this.root.add(group);
        return { group, bulbs };
    }

    remove(key: string) {
        const home = this.structures.get(key);
        if (!home) return;
        home.group.removeFromParent();
        home.bulbs.dispose();
        this.structures.delete(key);
    }

    private removeTree(key: string) {
        const tree = this.trees.get(key)!;
        tree.group.removeFromParent();
        tree.bulbs.dispose();
        tree.cord.dispose();
        this.trees.delete(key);
    }

    dispose() {
        for (const key of this.structures.keys()) this.remove(key);
        for (const key of this.trees.keys()) this.removeTree(key);
        for (const layout of this.layouts.values()) layout.cord.dispose();
        this.bulbGeometry.dispose();
        this.litBulbs.dispose();
        this.unlitBulbs.dispose();
        this.cordMaterial.dispose();
        this.root.removeFromParent();
    }
}
