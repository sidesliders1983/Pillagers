import type { ObservedPalisade } from './ObservedPalisades';
import { Color, Group, InstancedMesh, Matrix4, Mesh, MeshStandardMaterial, Object3D, Raycaster, Vector2, type Camera } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { StructureSeasonTint } from '../world/StructureSeasonTint';
import { createBlueprintSurface } from '../world-generation/TerrainQueries';
import type { Point2, WorldBlueprint } from '../world-generation/WorldBlueprint';
import { palisadeKit, palisadePoint, palisadeSegments, type PalisadeLine } from '../fortifications/PalisadeKit';
import { palisadeSegmentId, type FortificationState } from '../simulation/Fortifications';

type PickId = { type: 'owned'; projectId: string; segmentId: string } |
    { type: 'observed'; segment: ObservedPalisade };
interface Instance { transform: Matrix4; pick?: PickId; color: Color }
export interface PalisadePreview { line: PalisadeLine; valid: boolean }

/** Project meshes share one template and one material. Preview instances cannot be picked. */
export class PalisadeLayer {
    readonly root = new Group();
    private library?: Promise<void>;
    private parts = new Map<string, Mesh>();
    private batches = new Map<string, { mesh: InstancedMesh; picks: (PickId | undefined)[] }>();
    private season?: StructureSeasonTint;
    private snow = 0;
    private disposed = false;
    private epoch = -1;
    private signature = '';
    private preview?: PalisadePreview;
    private terrain?: WorldBlueprint;
    private stamp = 0;
    private abort = new AbortController();
    constructor(private base: string, private decorate?: (root: Object3D) => void) { this.root.name = 'Settlement palisades'; }

    private async load() {
        const response = await fetch(this.base + 'game-assets/fortifications/kit.glb', { signal: this.abort.signal });
        if (!response.ok) throw new Error('The palisade kit could not be loaded.');
        const source = (await new GLTFLoader().parseAsync(await response.arrayBuffer(), '')).scene;
        // Apply the shared season binding to templates once. Batches retain the bound material.
        source.traverse(node => { if (node instanceof Mesh) this.parts.set(node.name, node); });
        this.season = new StructureSeasonTint(source);
        this.season.setSnowAmount(this.snow);
        this.decorate?.(source);
        if (this.disposed) this.releaseTemplates();
    }
    async sync(world: WorldBlueprint, epoch: number, registry?: FortificationState, preview?: PalisadePreview,
        observed: readonly ObservedPalisade[] = []) {
        const signature = JSON.stringify([registry?.worldId, registry?.clanId, registry?.projects
            .filter(p => p.status !== 'cancelled').map(p => [p.id, p.status, p.line, p.gateOpen]), observed]);
        if (this.disposed || this.terrain === world && this.epoch === epoch && this.signature === signature && this.preview === preview) return;
        this.terrain = world; this.epoch = epoch; this.signature = signature; this.preview = preview;
        const stamp = ++this.stamp;
        for (const batch of this.batches.values()) { batch.mesh.count = 0; batch.picks = []; }
        if (!preview && !observed.length && !registry?.projects.some(p => p.status !== 'cancelled')) { this.clear(); return; }
        try { await (this.library ??= this.load()); }
        catch (error) {
            if (this.disposed) return;
            this.library = undefined; this.signature = '';
            throw error;
        }
        if (stamp !== this.stamp || this.disposed) return;
        const instances = new Map<string, Instance[]>(), posts = new Set<string>();
        const ground = createBlueprintSurface(world), pose = new Object3D();
        const white = new Color(0xffffff), valid = new Color('#98d496'), invalid = new Color('#ec8178');
        function add(part: string, p: Point2, angle: number, y: number, color: Color, pick?: PickId) {
            pose.position.set(p.x, y, p.z); pose.rotation.y = -angle; pose.updateMatrix();
            if (!instances.has(part)) instances.set(part, []);
            instances.get(part)!.push({ transform: pose.matrix.clone(), pick, color });
        }
        function line(layout: PalisadeLine, done: boolean, open: boolean, tone: Color, projectId?: string, observedSegment?: ObservedPalisade) {
            for (const s of palisadeSegments(layout)) {
                const pick: PickId | undefined = observedSegment ? { type: 'observed', segment: observedSegment } :
                    projectId ? { type: 'owned', projectId, segmentId: palisadeSegmentId(projectId, s.index) } : undefined;
                const y = ground.surfaceHeightAt(s.center.x, s.center.z);
                if (!done) { add('unfinished-' + s.kind, s.center, s.angle, y, tone, pick); continue; }
                for (const pos of [s.a, s.b]) {
                    const key = (observedSegment ? observedSegment.ownerId + '/' : projectId ? 'built/' : 'preview/') + pos.x.toFixed(3) + '/' + pos.z.toFixed(3);
                    if (posts.has(key)) continue;
                    posts.add(key); add('post', pos, s.angle, ground.surfaceHeightAt(pos.x, pos.z), tone, pick);
                }
                if (s.kind !== 'gate') { add(s.kind, s.center, s.angle, y, tone, pick); continue; }
                add('gate-frame', s.center, s.angle, y, tone, pick);
                for (const [part, sign] of [['gate-left', -1], ['gate-right', 1]] as const) {
                    const hinge = palisadePoint(s.center, s.angle, sign * palisadeKit.gateClearWidth / 2);
                    add(part, hinge, s.angle + (open ? sign * Math.PI / 2 : 0), y, tone, pick);
                }
            }
        }
        for (const p of registry?.projects ?? []) if (p.status !== 'cancelled')
            line(p.line, p.status === 'complete', p.gateOpen, white, p.id);
        for (const s of observed) line({ start: s.start, heading: s.heading, modules: [s.module] },
            s.complete, s.gateOpen ?? true, white, undefined, s);
        if (preview) line(preview.line, true, true, preview.valid ? valid : invalid);
        for (const [part, batch] of this.batches) if (!instances.has(part)) { batch.mesh.count = 0; batch.picks = []; }
        for (const [part, group] of instances) {
            const template = this.parts.get(part);
            if (!template) throw new Error('Palisade kit is missing ' + part + '.');
            let batch = this.batches.get(part);
            if (!batch || batch.mesh.instanceMatrix.count < group.length) {
                if (batch) { batch.mesh.removeFromParent(); batch.mesh.dispose(); }
                const mesh = new InstancedMesh(template.geometry, template.material, group.length);
                mesh.name = part; mesh.castShadow = true; mesh.receiveShadow = true;
                this.root.add(mesh); this.batches.set(part, batch = { mesh, picks: [] });
            }
            batch.mesh.count = group.length; batch.picks = group.map(i => i.pick);
            group.forEach((v, index) => { batch.mesh.setMatrixAt(index, v.transform); batch.mesh.setColorAt(index, v.color); });
            batch.mesh.instanceMatrix.needsUpdate = true; batch.mesh.instanceColor!.needsUpdate = true;
            batch.mesh.computeBoundingSphere();
        }
        this.root.updateMatrixWorld(true);
    }
    setSnowAmount(snow: number) { this.snow = snow; this.season?.setSnowAmount(snow); }
    pick(camera: Camera, x: number, y: number, rect: DOMRect) {
        if (!this.batches.size || !rect.width || !rect.height) return;
        const ray = new Raycaster();
        ray.setFromCamera(new Vector2((x - rect.left) / rect.width * 2 - 1, 1 - (y - rect.top) / rect.height * 2), camera);
        for (const hit of ray.intersectObjects(this.root.children, false)) {
            const picked = hit.instanceId === undefined ? undefined : this.batches.get(hit.object.name)?.picks[hit.instanceId];
            if (picked) return picked;
        }
    }
    private clear() {
        for (const { mesh } of this.batches.values()) { mesh.removeFromParent(); mesh.dispose(); }
        this.batches.clear();
    }
    private releaseTemplates() {
        this.season?.dispose(); this.season = undefined;
        const shared = this.parts.values().next().value?.material;
        if (shared instanceof MeshStandardMaterial) {
            shared.map?.dispose(); (shared.map?.image as ImageBitmap | undefined)?.close?.(); shared.dispose();
        }
        for (const p of this.parts.values()) p.geometry.dispose();
        this.parts.clear();
    }
    dispose() {
        this.disposed = true; this.abort.abort(); this.clear(); this.releaseTemplates(); this.root.removeFromParent();
    }
}
