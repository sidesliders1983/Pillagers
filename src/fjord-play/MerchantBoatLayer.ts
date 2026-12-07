import {
    Box3, BufferGeometry, Group, Mesh, Raycaster, Vector2,
    type Camera, type Intersection, type Material, type Object3D, type Texture,
} from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'meshoptimizer';
import { assetDigest } from '../characters/AssetDigest';
import { merchantBoatAsset } from './MerchantBoatAssets';
import type { MerchantBoatBerth } from './MerchantBerth';
import { MerchantBoatPresentation, type MerchantBoatVisit } from './MerchantBoatPresentation';

type Viewport = { left: number; top: number; width: number; height: number };
export type MerchantBoatSourceLoader = (base: string, signal: AbortSignal) => Promise<Object3D>;

function releaseSource(root: Object3D): void {
    const geometries = new Set<BufferGeometry>();
    const materials = new Set<Material>();
    const textures = new Set<Texture>();
    root.traverse(node => {
        if (!(node instanceof Mesh)) return;
        geometries.add(node.geometry);
        for (const material of Array.isArray(node.material) ? node.material : [node.material]) {
            materials.add(material);
            for (const value of Object.values(material)) {
                if ((value as Texture)?.isTexture) textures.add(value as Texture);
            }
        }
    });
    for (const geometry of geometries) geometry.dispose();
    for (const material of materials) material.dispose();
    for (const texture of textures) {
        texture.dispose();
        (texture.image as ImageBitmap)?.close?.();
    }
}

async function loadMerchantBoat(base: string, signal: AbortSignal): Promise<Object3D> {
    const response = await fetch(base + merchantBoatAsset.path + '?v=' + merchantBoatAsset.sha256.slice(0, 12),
        { signal });
    if (!response.ok) throw new Error('The visiting merchant ship is unavailable.');
    const bytes = await response.arrayBuffer();
    if (bytes.byteLength !== merchantBoatAsset.bytes || await assetDigest(bytes) !== merchantBoatAsset.sha256)
        throw new Error('The visiting merchant ship asset identity differs.');
    await MeshoptDecoder.ready;
    return (await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(bytes, '')).scene;
}

function visibleHit(hit: Intersection): boolean {
    for (let node: Object3D | null = hit.object; node; node = node.parent) {
        if (!node.visible) return false;
    }
    if (hit.object instanceof Mesh) {
        const material = Array.isArray(hit.object.material)
            ? hit.object.material[hit.face?.materialIndex ?? 0] : hit.object.material;
        if (material && (!material.visible || material.opacity === 0)) return false;
    }
    return Number.isFinite(hit.distance) && hit.distance >= 0;
}

/** One optional, scene-owned ship. Its presenter reads visits but never commands Core. */
export class MerchantBoatLayer {
    readonly root = new Group();
    private readonly presentation = new MerchantBoatPresentation();
    private readonly abort = new AbortController();
    private source?: Object3D;
    private model?: Object3D;
    private preparation?: Promise<void>;
    private disposed = false;
    private unavailable = false;
    private bounds?: Box3;

    constructor(private base = '/', private decorate?: (root: Object3D) => void,
        private loadSource: MerchantBoatSourceLoader = loadMerchantBoat) {
        this.root.name = 'Visiting merchant ship';
    }

    /** Loading is deliberately not part of the campaign startup or clock transaction. */
    sync(visit: MerchantBoatVisit | null, context: string, berth: MerchantBoatBerth | null,
        canonicalTick: number): Promise<void> {
        if (this.disposed) return Promise.resolve();
        this.presentation.sync(visit, context, berth, canonicalTick);
        this.applyFrame();
        if (!this.presentation.inspect() || this.source || this.unavailable) return Promise.resolve();
        this.preparation ??= this.prepareSource();
        return this.preparation;
    }

    private async prepareSource(): Promise<void> {
        const request = new AbortController();
        let cancel!: () => void;
        const cancelled = new Promise<undefined>(resolve => {
            cancel = () => { request.abort(); resolve(undefined); };
        });
        this.abort.signal.addEventListener('abort', cancel, { once: true });
        const timeout = setTimeout(cancel, 15_000);
        try {
            const loading = this.loadSource(this.base, request.signal).then(source => {
                // Parsers can finish after cancellation even when fetch has been aborted.
                if (this.disposed || request.signal.aborted) {
                    releaseSource(source);
                    return undefined;
                }
                return source;
            });
            const source = await Promise.race([loading, cancelled]);
            if (source && (this.disposed || request.signal.aborted)) {
                releaseSource(source);
                return;
            }
            if (!source) {
                if (!this.disposed) this.unavailable = true;
                return;
            }
            source.traverse(node => {
                if (node instanceof Mesh) {
                    node.castShadow = true;
                    node.receiveShadow = true;
                }
            });
            this.source = source;
            // A visit, world or phase can change during parsing. Read only the current
            // presenter's frame; a captured arrival pose could reattach an expired ship.
            this.applyFrame();
        } catch {
            if (!this.disposed) this.unavailable = true;
        } finally {
            clearTimeout(timeout);
            this.abort.signal.removeEventListener('abort', cancel);
            this.preparation = undefined;
        }
    }

    advance(seconds: number, running: boolean): void {
        if (this.disposed) return;
        this.presentation.advance(seconds, running);
        this.applyFrame();
    }

    private applyFrame(): void {
        const frame = this.presentation.inspect();
        if (!frame) {
            this.clearInstance();
            return;
        }
        if (!this.source) return;
        if (!this.model) {
            this.model = this.source.clone(true);
            this.root.add(this.model);
            this.decorate?.(this.model);
        }
        this.model.name = 'merchant-boat:' + frame.visitId;
        if (this.bounds && this.model.position.x === frame.position.x &&
            this.model.position.y === frame.position.y && this.model.position.z === frame.position.z &&
            this.model.rotation.y === frame.rotation) return;
        this.model.position.set(frame.position.x, frame.position.y, frame.position.z);
        this.model.rotation.y = frame.rotation;
        this.root.updateMatrixWorld(true);
        this.bounds = new Box3().setFromObject(this.model);
    }

    private clearInstance(): void {
        this.root.clear();
        this.model = undefined;
        this.bounds = undefined;
    }

    reset(): void {
        this.presentation.reset();
        this.clearInstance();
    }

    /** Mesh hits and the small touch search both respect nearer visible scenery and actors. */
    pick(camera: Camera, x: number, y: number, viewport: Viewport,
        occluders: readonly Object3D[], pointerType: 'mouse' | 'touch' = 'mouse'): boolean {
        if (!this.model || !this.bounds || !this.presentation.inspect()?.selectable ||
            ![x, y, viewport.left, viewport.top, viewport.width, viewport.height].every(Number.isFinite) ||
            viewport.width <= 0 || viewport.height <= 0 ||
            x < viewport.left || x > viewport.left + viewport.width ||
            y < viewport.top || y > viewport.top + viewport.height) return false;
        this.root.updateMatrixWorld(true);
        camera.updateMatrixWorld(true);
        const ray = new Raycaster();
        const setRay = (screenX: number, screenY: number) => ray.setFromCamera(new Vector2(
            (screenX - viewport.left) / viewport.width * 2 - 1,
            -(screenY - viewport.top) / viewport.height * 2 + 1), camera);
        const boatHit = () => {
            if (!ray.ray.intersectsBox(this.bounds!)) return undefined;
            return ray.intersectObject(this.root, true).find(visibleHit);
        };
        let obstaclesReady = false;
        const foreground = (probe: Raycaster) => {
            if (!obstaclesReady) {
                for (const root of occluders) root.updateWorldMatrix(true, true);
                obstaclesReady = true;
            }
            return probe.intersectObjects([...occluders], true).find(visibleHit);
        };
        setRay(x, y);
        const exact = boatHit();
        if (exact) {
            const blocking = foreground(ray);
            return !blocking || blocking.distance >= exact.distance - .001;
        }
        // Ordinary mouse hover misses do not walk the world or actors at all.
        if (pointerType !== 'touch') return false;
        const pointerRay = new Raycaster();
        pointerRay.ray.copy(ray.ray);
        let pointerObstacle: Intersection | undefined;
        let pointerChecked = false;
        // Sample actual ship triangles in a fixed CSS-pixel radius, rather than a
        // sail-sized bounding rectangle that accepts distant empty-water taps.
        for (const radius of [11, 22]) {
            for (let angle = 0; angle < Math.PI * 2; angle += Math.PI / 4) {
                const sampleX = x + Math.cos(angle) * radius;
                const sampleY = y + Math.sin(angle) * radius;
                if (sampleX < viewport.left || sampleX > viewport.left + viewport.width ||
                    sampleY < viewport.top || sampleY > viewport.top + viewport.height) continue;
                setRay(sampleX, sampleY);
                const hit = boatHit();
                if (!hit) continue;
                if (!pointerChecked) {
                    pointerObstacle = foreground(pointerRay);
                    pointerChecked = true;
                }
                if (pointerObstacle && pointerObstacle.distance < hit.distance - .001) return false;
                const obstacle = foreground(ray);
                if (!obstacle || obstacle.distance >= hit.distance - .001) return true;
            }
        }
        return false;
    }

    inspect() {
        const frame = this.presentation.inspect();
        return {
            state: this.disposed ? 'disposed' : !frame ? 'absent' : this.model ? 'ready' :
                this.unavailable ? 'unavailable' : 'loading',
            ...frame,
            selectable: !!this.model && !!frame?.selectable,
            rendered: !!this.model,
            bounds: this.bounds ? { min: this.bounds.min.toArray(), max: this.bounds.max.toArray() } : null,
        };
    }

    dispose(): void {
        if (this.disposed) return;
        this.disposed = true;
        this.abort.abort();
        this.reset();
        if (this.source) releaseSource(this.source);
        this.source = undefined;
        this.root.removeFromParent();
    }
}
