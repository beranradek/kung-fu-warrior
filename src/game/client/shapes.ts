import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/** Helpers that build body parts and weapons from simple shapes. View-only. */

export type Triple = [number, number, number];

const UP = new THREE.Vector3(0, 1, 0);

export function mesh(geometry: THREE.BufferGeometry, material: THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh {
  const m = new THREE.Mesh(geometry, material);
  m.position.set(x, y, z);
  return m;
}

/** Round limb segment (capsule) from `a` to `b`. Finger bones, thumb and hand bones are made from it. */
export function limb(material: THREE.Material, a: Triple, b: Triple, radius: number): THREE.Mesh {
  const from = new THREE.Vector3(...a);
  const dir = new THREE.Vector3(...b).sub(from);
  const length = dir.length();
  const m = new THREE.Mesh(new THREE.CapsuleGeometry(radius, length, 3, 10), material);
  m.position.copy(from).addScaledVector(dir, 0.5);
  m.quaternion.setFromUnitVectors(UP, dir.normalize());
  return m;
}

/** Chain of limb segments through the given points. */
export function chain(material: THREE.Material, points: Triple[], radius: number, taper = 0.9): THREE.Mesh[] {
  const out: THREE.Mesh[] = [];
  for (let i = 0; i + 1 < points.length; i++) out.push(limb(material, points[i]!, points[i + 1]!, radius * taper ** i));
  return out;
}

export function ball(material: THREE.Material, pos: Triple, radius: number, scale: Triple = [1, 1, 1]): THREE.Mesh {
  const m = mesh(new THREE.SphereGeometry(radius, 12, 8), material, ...pos);
  m.scale.set(...scale);
  return m;
}

/**
 * Merges all meshes of a rigid group into one mesh per material. The group keeps its transform.
 * It cuts the draw calls of the detailed hand and weapon models.
 */
export function bake(group: THREE.Group): void {
  group.updateMatrixWorld(true);
  const inverse = new THREE.Matrix4().copy(group.matrixWorld).invert();
  const byMaterial = new Map<THREE.Material, THREE.BufferGeometry[]>();
  const meshes: THREE.Mesh[] = [];
  group.traverse((o) => {
    if (o instanceof THREE.Mesh) meshes.push(o);
  });
  for (const m of meshes) {
    const source = m.geometry as THREE.BufferGeometry;
    const g = source.index ? source.toNonIndexed() : source.clone();
    for (const name of Object.keys(g.attributes)) if (name !== 'position' && name !== 'normal' && name !== 'uv') g.deleteAttribute(name);
    g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inverse, m.matrixWorld));
    const material = m.material as THREE.Material;
    const list = byMaterial.get(material) ?? [];
    list.push(g);
    byMaterial.set(material, list);
    m.removeFromParent();
  }
  for (const [material, list] of byMaterial) group.add(new THREE.Mesh(mergeGeometries(list, false), material));
}
