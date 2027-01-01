import * as THREE from 'three/webgpu';

/**
 * A second mesh for a part of a skinned body: the triangles that the bones in `keep` move. It has the vertices, the material and
 * the skeleton of `mesh`, so it makes the same motion and costs only its own triangles.
 */
export function bodyPart(mesh: THREE.SkinnedMesh, keep: ReadonlySet<THREE.Object3D>): THREE.SkinnedMesh {
  const { geometry, skeleton } = mesh;
  const index = geometry.index;
  const joints = geometry.getAttribute('skinIndex');
  const weights = geometry.getAttribute('skinWeight');
  const count = index?.count ?? geometry.getAttribute('position').count;
  const corner = (i: number): number => index?.getX(i) ?? i;
  const own = skeleton.bones.map((bone) => keep.has(bone));
  const shareOf = (vertex: number): number => {
    let share = 0;
    for (let k = 0; k < 4; k++) if (own[joints.getComponent(vertex, k)]) share += weights.getComponent(vertex, k);
    return share;
  };
  const kept: number[] = [];
  for (let i = 0; i < count; i += 3) {
    const [a, b, c] = [corner(i), corner(i + 1), corner(i + 2)];
    if (shareOf(a) + shareOf(b) + shareOf(c) > 1.5) kept.push(a, b, c);
  }
  const part = new THREE.BufferGeometry();
  for (const [name, attribute] of Object.entries(geometry.attributes)) part.setAttribute(name, attribute);
  part.setIndex(kept);
  const out = new THREE.SkinnedMesh(part, mesh.material);
  out.position.copy(mesh.position);
  out.quaternion.copy(mesh.quaternion);
  out.scale.copy(mesh.scale);
  out.bindMode = mesh.bindMode;
  out.bind(skeleton, mesh.bindMatrix);
  out.boundingSphere = mesh.boundingSphere?.clone() ?? null;
  return out;
}
