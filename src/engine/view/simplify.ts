import { MeshoptSimplifier } from 'meshoptimizer/simplifier';
import * as THREE from 'three/webgpu';

/** Resolves when `simplifyGeometry` can be used. */
export const simplifierReady: Promise<void> = MeshoptSimplifier.ready;

export interface SimplifyOptions {
  /** Wanted number of triangles. The result has more of them when the error would be too large. */
  triangles: number;
  /** Largest error in the units of the geometry. */
  error: number;
  /** Attributes whose change counts as an error, with their weight (as if their units were metres of a mesh of size 1). */
  keep: Record<string, number>;
}

/**
 * A copy of an indexed geometry with fewer triangles. The vertices that stay do not move and keep all their attributes, so
 * normals, colours and bone weights stay right. Vertices that are not in use any more go away.
 */
export function simplifyGeometry(source: THREE.BufferGeometry, options: SimplifyOptions): THREE.BufferGeometry {
  const position = source.getAttribute('position');
  const index = source.getIndex()!;
  const count = position.count;
  const names = Object.keys(options.keep);
  const parts = names.map((name) => source.getAttribute(name));
  const stride = parts.reduce((sum, part) => sum + part.itemSize, 0);
  const values = new Float32Array(count * stride);
  for (let v = 0; v < count; v++) {
    let at = v * stride;
    for (const part of parts) for (let k = 0; k < part.itemSize; k++) values[at++] = part.getComponent(v, k);
  }
  const weights = parts.flatMap((part, i) => Array.from({ length: part.itemSize }, () => options.keep[names[i]!]!));
  const places = new Float32Array(position.array);
  const [kept] = MeshoptSimplifier.simplifyWithAttributes(
    new Uint32Array(index.array), places, 3, values, stride, weights, null, Math.min(options.triangles * 3, index.count),
    options.error, ['ErrorAbsolute'],
  );
  const [remap, unique] = MeshoptSimplifier.compactMesh(kept);
  const result = new THREE.BufferGeometry();
  for (const [name, attribute] of Object.entries(source.attributes)) {
    const { itemSize, normalized } = attribute;
    const Values = attribute.array.constructor as new (length: number) => THREE.TypedArray;
    const array = new Values(unique * itemSize);
    for (let v = 0; v < count; v++) {
      const to = remap[v]!;
      if (to === UNUSED) continue;
      for (let k = 0; k < itemSize; k++) array[to * itemSize + k] = attribute.array[v * itemSize + k]!;
    }
    result.setAttribute(name, new THREE.BufferAttribute(array, itemSize, normalized));
  }
  result.setIndex(new THREE.BufferAttribute(unique > 65535 ? kept : new Uint16Array(kept), 1));
  return result;
}

const UNUSED = 0xffffffff;
