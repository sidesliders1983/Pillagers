import { createHash } from 'node:crypto';

export function merchantTriangleCount(document) {
    return document.getRoot().listMeshes().reduce((sum, mesh) => sum + mesh.listPrimitives().reduce((count, primitive) =>
        count + (primitive.getIndices()?.getCount() ?? primitive.getAttribute('POSITION').getCount()) / 3, 0), 0);
}

/** A face fingerprint preserves positions, normals, UVs and winding across lossless buffer packing. */
export function merchantGeometryHash(document) {
    const faces = [];
    for (const mesh of document.getRoot().listMeshes()) for (const primitive of mesh.listPrimitives()) {
        const attributes = primitive.listSemantics().sort().map(name => {
            const accessor = primitive.getAttribute(name);
            return { name, size: accessor.getElementSize(), data: accessor.getArray() };
        });
        const indices = primitive.getIndices()?.getArray();
        const count = indices?.length ?? primitive.getAttribute('POSITION').getCount();
        for (let offset = 0; offset < count; offset += 3) {
            const vertices = [0, 1, 2].map(corner => {
                const index = indices ? indices[offset + corner] : offset + corner;
                return JSON.stringify(attributes.map(attribute => [attribute.name,
                    ...attribute.data.slice(index * attribute.size, (index + 1) * attribute.size)]));
            });
            faces.push([0, 1, 2].map(index => [...vertices.slice(index), ...vertices.slice(0, index)].join('|')).sort()[0]);
        }
    }
    return createHash('sha256').update(faces.sort().join('\n')).digest('hex');
}
