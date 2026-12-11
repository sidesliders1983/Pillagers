import {
    BufferGeometry, Color, Group, InstancedMesh, LineBasicMaterial, LineSegments,
    Matrix4, MeshBasicMaterial, OctahedronGeometry, type Object3D, Vector3
} from 'three';
import type { generatedHouseFiles } from '../config/HousingAssets';

type Dwelling = Exclude<keyof typeof generatedHouseFiles, `${string}Terrain`>;
type Eave = readonly [from: number, to: number, height: number, depth: number];

// Coordinates in the authored house's grounded local frame. Most ridges run along X;
// the farm and smith huts run along Z. Gaps on long fronts leave room for their porches.
const eaves: Record<Dwelling, { alongZ?: true; spans: readonly Eave[] }> = {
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
        [-3.35, 3.45, 1.88, -2.77]] }
};

const colours = [0xff4b40, 0xffc15c, 0x67e07b, 0x48a8ff].map(value => new Color(value));
const unlit = .12;
const lit = 1.7;
const ignorePicking = () => {};

function makeStringGeometry({ alongZ, spans }: (typeof eaves)[Dwelling]) {
    const cords: Vector3[] = [], bulbs: Vector3[] = [];
    for (const [from, to, height, depth] of spans) {
        const sections = Math.ceil((to - from) / 3.5);
        const width = (to - from) / sections;
        const sag = Math.min(.25, width * .09);
        const count = Math.ceil(width / .39);
        for (let section = 0; section < sections; section++) {
            const point = (fraction: number) => {
                const along = from + (section + fraction) * width;
                const y = height - sag * 4 * fraction * (1 - fraction);
                return alongZ ? new Vector3(depth, y, along) : new Vector3(along, y, depth);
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

/** Separate from house meshes so the strings don't affect selection, shadows or construction. */
export class ChristmasLights {
    readonly root = new Group();
    private bulbGeometry = new OctahedronGeometry(1).scale(.081, .101, .081);
    private cordMaterial = new LineBasicMaterial({ color: 0x423629 });
    private litBulbs = new MeshBasicMaterial();
    private unlitBulbs = new MeshBasicMaterial();
    private layouts = new Map<string, ReturnType<typeof makeStringGeometry>>();
    private homes = new Map<string, { anchor: Object3D; group: Group; bulbs: InstancedMesh }>();
    private toLocal = new Matrix4();

    constructor() {
        this.root.name = 'christmas-lights';
        this.unlitBulbs.color.setScalar(unlit);
        this.setDarkness(0);
    }

    setDarkness(darkness: number) {
        this.litBulbs.color.setScalar(unlit + (lit - unlit) * darkness);
    }

    sync(houses: ReadonlyMap<string, { anchor: Object3D; inhabited: boolean }>) {
        for (const [key, home] of this.homes)
            if (home.anchor !== houses.get(key)?.anchor) this.remove(key);
        if (!houses.size) return;
        this.root.updateWorldMatrix(true, false);
        this.toLocal.copy(this.root.matrixWorld).invert();
        for (const [key, { anchor, inhabited }] of houses) {
            const home = this.homes.get(key) ?? this.add(key, anchor);
            if (!home) continue;
            home.bulbs.material = inhabited ? this.litBulbs : this.unlitBulbs;
            anchor.updateWorldMatrix(true, false);
            home.group.matrix.multiplyMatrices(this.toLocal, anchor.matrixWorld);
            home.group.matrixWorldNeedsUpdate = true;
        }
    }

    private add(key: string, anchor: Object3D) {
        if (!Object.hasOwn(eaves, anchor.name)) return;
        let layout = this.layouts.get(anchor.name);
        if (!layout) {
            layout = makeStringGeometry(eaves[anchor.name as Dwelling]);
            this.layouts.set(anchor.name, layout);
        }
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
        const home = { anchor, group, bulbs };
        this.homes.set(key, home);
        return home;
    }

    remove(key: string) {
        const home = this.homes.get(key);
        if (!home) return;
        home.group.removeFromParent();
        home.bulbs.dispose();
        this.homes.delete(key);
    }

    dispose() {
        for (const key of this.homes.keys()) this.remove(key);
        for (const layout of this.layouts.values()) layout.cord.dispose();
        this.bulbGeometry.dispose();
        this.litBulbs.dispose();
        this.unlitBulbs.dispose();
        this.cordMaterial.dispose();
        this.root.removeFromParent();
    }
}
