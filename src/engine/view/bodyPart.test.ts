import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { bodyPart } from './bodyPart.ts';

/** Two triangles: the first one moves with the leg, the second one with the chest. */
function body(indexed: boolean): { mesh: THREE.SkinnedMesh; leg: THREE.Bone } {
  const [leg, chest] = [new THREE.Bone(), new THREE.Bone()];
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(Array.from({ length: 18 }, (_, i) => i), 3));
  const bones = [0, 0, 0, 1, 1, 1];
  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(bones.flatMap((b) => [b, 0, 0, 0]), 4));
  geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(bones.flatMap(() => [1, 0, 0, 0]), 4));
  if (indexed) geometry.setIndex([3, 4, 5, 0, 1, 2]);
  const mesh = new THREE.SkinnedMesh(geometry, new THREE.MeshBasicMaterial());
  mesh.bind(new THREE.Skeleton([leg, chest]));
  return { mesh, leg };
}

describe('bodyPart', () => {
  it.each([true, false])('keeps only the triangles of the bones (index: %s)', (indexed) => {
    const { mesh, leg } = body(indexed);
    const part = bodyPart(mesh, new Set([leg]));
    expect([...part.geometry.index!.array]).toEqual([0, 1, 2]);
  });

  it('shares the skeleton, the material and the vertices', () => {
    const { mesh, leg } = body(true);
    const part = bodyPart(mesh, new Set([leg]));
    expect(part.skeleton).toBe(mesh.skeleton);
    expect(part.material).toBe(mesh.material);
    expect(part.geometry.getAttribute('position')).toBe(mesh.geometry.getAttribute('position'));
    expect(mesh.geometry.index!.count).toBe(6);
  });
});
