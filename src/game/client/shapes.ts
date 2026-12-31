import * as THREE from 'three/webgpu';
import { attribute } from 'three/tsl';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';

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

/** Surface values that `solidMaterial` reads from the vertices, so that parts with different plain materials are one draw call. */
const SURFACE = 'surface';
const solids = new Map<THREE.Side, THREE.MeshStandardNodeMaterial>();

function solidMaterial(side: THREE.Side): THREE.MeshStandardNodeMaterial {
  let material = solids.get(side);
  if (!material) {
    material = new THREE.MeshStandardNodeMaterial({ vertexColors: true, side });
    const surface = attribute<'vec2'>(SURFACE, 'vec2');
    material.roughnessNode = surface.x;
    material.metalnessNode = surface.y;
    solids.set(side, material);
  }
  return material;
}

/** A material with one colour, one roughness and one metalness, and nothing else that the vertices cannot hold. */
function isPlain(m: THREE.Material): m is THREE.MeshStandardMaterial {
  const s = m as THREE.MeshStandardMaterial;
  const maps = [
    s.map, s.bumpMap, s.normalMap, s.roughnessMap, s.metalnessMap, s.alphaMap, s.aoMap, s.lightMap, s.displacementMap, s.envMap,
  ];
  return s.type === 'MeshStandardMaterial' && maps.every((m) => !m) && !s.vertexColors && !s.transparent && s.depthWrite
    && !s.polygonOffset && s.emissive.getHex() === 0;
}

/**
 * Merges all meshes of a rigid group: the ones with plain materials into one mesh, the others into one mesh per material.
 * The group keeps its transform. It cuts the draw calls of the body and weapon models. The materials must not change later.
 */
export function bake(group: THREE.Group): void {
  group.updateMatrixWorld(true);
  const inverse = new THREE.Matrix4().copy(group.matrixWorld).invert();
  const byMaterial = new Map<THREE.Material, { parts: THREE.BufferGeometry[]; cast: boolean }>();
  const meshes: THREE.Mesh[] = [];
  group.traverse((o) => {
    if (o instanceof THREE.Mesh) meshes.push(o);
  });
  for (const m of meshes) {
    const source = m.geometry as THREE.BufferGeometry;
    const g = source.index ? source.toNonIndexed() : source.clone();
    for (const name of Object.keys(g.attributes)) if (name !== 'position' && name !== 'normal' && name !== 'uv') g.deleteAttribute(name);
    g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inverse, m.matrixWorld));
    const own = m.material as THREE.Material;
    if (own === solids.get(own.side)) throw new Error('A baked part cannot be baked again');
    const material = isPlain(own) ? solidMaterial(own.side) : own;
    if (isPlain(own)) {
      if (own.flatShading) g.computeVertexNormals();
      g.deleteAttribute('uv');
      const { count } = g.getAttribute('position');
      const { r, g: green, b } = own.color;
      const fill = (values: number[]): THREE.BufferAttribute =>
        new THREE.BufferAttribute(new Float32Array(count * values.length).map((_, i) => values[i % values.length]!), values.length);
      g.setAttribute('color', fill([r, green, b]));
      g.setAttribute(SURFACE, fill([own.roughness, own.metalness]));
    }
    const entry = byMaterial.get(material) ?? { parts: [], cast: false };
    entry.parts.push(g);
    entry.cast ||= m.castShadow;
    byMaterial.set(material, entry);
    m.removeFromParent();
  }
  for (const [material, { parts, cast }] of byMaterial) {
    const merged = new THREE.Mesh(mergeVertices(mergeGeometries(parts, false)), material);
    merged.castShadow = cast;
    group.add(merged);
    for (const part of parts) part.dispose();
  }
}
