import { Box3, Matrix4, Vector3, WebGLCoordinateSystem, type Camera, type Mesh } from 'three';
import type { TerrainField } from '../world-generation/WorldBlueprint';

/** Each blended layer stores its non-empty quads in row order, followed by its sea
 * apron. Trim invisible rows from the draw without changing the persistent picking
 * index or issuing an extra draw call. Bounds are in local space, including height. */
export function bindTerrainDrawRange(mesh: Mesh, terrain: TerrainField) {
    const geometry = mesh.geometry;
    const index = geometry.getIndex();
    if (!index) return;
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    const { bounds, rows, spacing } = terrain;
    const positions = geometry.getAttribute('position');
    const range = geometry.boundingBox!;
    const heights = [range.min.y - .001, range.max.y + .001];
    const apron = Array.from({length: 4}, (_, side) => {
        const box = new Box3(), point = new Vector3();
        const first = (geometry.groups[0]?.count ?? index.count) - 24 + side * 6;
        for (let corner = first; corner < first + 6; corner++)
            box.expandByPoint(point.fromBufferAttribute(positions, index.getX(corner)));
        return box;
    });
    const projection = new Matrix4(), previous = new Matrix4(), inverse = new Matrix4();
    const clipCorners = Array.from({length: 8}, () => new Vector3());
    const footprint = new Box3(), intersection = new Vector3();
    let firstRow = 0, lastRow = 0, apronVisible = false;
    let coordinateSystem: number | undefined, reversedDepth: boolean | undefined;
    function limit(camera: Camera, renderGroup: unknown) {
        const index = geometry.getIndex();
        if (!index || !geometry.drawRange.count) return;
        const group = renderGroup as {start: number; count: number} | null;
        const groupStart = group?.start ?? 0, groupCount = group?.count ?? index.count;
        if (groupCount < 24) return;
        projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(mesh.matrixWorld);
        if (!projection.equals(previous) || coordinateSystem !== camera.coordinateSystem ||
            reversedDepth !== camera.reversedDepth) {
            previous.copy(projection);
            coordinateSystem = camera.coordinateSystem;
            reversedDepth = camera.reversedDepth;
            // The frustum is convex. Its intersection with the terrain's vertical slab
            // has vertices only at original corners or where its 12 edges cross a slab plane.
            inverse.copy(projection).invert();
            const nearZ = coordinateSystem === WebGLCoordinateSystem && !reversedDepth ? -1 : 0;
            footprint.makeEmpty();
            for (let i = 0; i < 8; i++) {
                const p = clipCorners[i].set(i & 1 ? 1 : -1, i & 2 ? 1 : -1, i & 4 ? 1 : nearZ)
                    .applyMatrix4(inverse);
                if (p.y >= heights[0] && p.y <= heights[1]) footprint.expandByPoint(p);
            }
            if (clipCorners.some(p => !Number.isFinite(p.x + p.y + p.z))) {
                // Singular transforms and infinite projections cannot bound a finite footprint.
                firstRow = 0;
                lastRow = rows - 1;
                apronVisible = true;
                return;
            }
            for (let i = 0; i < 8; i++) for (const bit of [1, 2, 4]) {
                if (i & bit) continue;
                const a = clipCorners[i], b = clipCorners[i | bit];
                for (const height of heights) {
                    if ((a.y < height) === (b.y < height)) continue;
                    footprint.expandByPoint(intersection.lerpVectors(a, b, (height - a.y) / (b.y - a.y)));
                }
            }
            footprint.expandByScalar(.001);
            firstRow = rows - 1;
            lastRow = 0;
            if (!footprint.isEmpty() && footprint.max.x >= bounds.minX && footprint.min.x <= bounds.maxX) {
                firstRow = Math.max(0, Math.min(rows - 1, Math.floor((footprint.min.z - bounds.minZ) / spacing)));
                lastRow = Math.max(0, Math.min(rows - 1, Math.ceil((footprint.max.z - bounds.minZ) / spacing)));
            }
            apronVisible = apron.some(box => footprint.intersectsBox(box));
        }
        const gridQuads = (groupCount - 24) / 6;
        const startOfRow = (row: number) => {
            if (row === 0) return groupStart;
            if (row >= rows - 1) return groupStart + gridQuads * 6;
            // Each canonical quad starts at its minimum Z corner, even in sparse layers.
            const z = Math.fround(bounds.minZ + row * spacing);
            let low = 0, high = gridQuads;
            while (low < high) {
                const mid = Math.floor((low + high) / 2);
                const vertex = index.getX(groupStart + mid * 6);
                if (positions.getZ(vertex) < z) low = mid + 1;
                else high = mid;
            }
            return groupStart + low * 6;
        }
        const start = Math.max(geometry.drawRange.start, startOfRow(firstRow));
        const end = Math.min(geometry.drawRange.start + geometry.drawRange.count, apronVisible ? groupStart + groupCount : startOfRow(lastRow));
        geometry.setDrawRange(start, Math.max(0, end - start));
    }
    let savedStart = 0, savedCount = Infinity;
    mesh.onBeforeRender = (_renderer, _scene, camera, drawn, _material, group) => {
        savedStart = drawn.drawRange.start;
        savedCount = drawn.drawRange.count;
        if (drawn === geometry) limit(camera, group);
    };
    mesh.onAfterRender = (_renderer, _scene, _camera, drawn) => drawn.setDrawRange(savedStart, savedCount);
    if (mesh.castShadow) {
        const beforeShadow = mesh.onBeforeShadow;
        mesh.onBeforeShadow = (...args) => {
            beforeShadow.apply(mesh, args);
            const [, , , shadowCamera, drawn, , group] = args;
            // The terrain shadow hook already restores the original range after the draw.
            if (shadowCamera?.isCamera && drawn === geometry) limit(shadowCamera, group);
        };
    }
}
