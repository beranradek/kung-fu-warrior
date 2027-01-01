import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { ModelShell } from './modelShell.ts';

const box = (): ModelShell => {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1, 10, 10, 10));
  mesh.scale.setScalar(2);
  mesh.position.y = 1;
  new THREE.Group().add(mesh);
  return new ModelShell(mesh);
};

describe('ModelShell', () => {
  it('finds the first front side on a ray, in the space of the parent', () => {
    const hit = box().cast(new THREE.Vector3(0.3, 1.2, 5), new THREE.Vector3(0, 0, -1), 10)!;
    expect(hit.point.z).toBeCloseTo(1);
    expect(hit.normal.z).toBeCloseTo(1);
    expect(box().cast(new THREE.Vector3(3, 1, 5), new THREE.Vector3(0, 0, -1), 10)).toBeUndefined();
  });

  it('takes only the triangles at the place, on the side of the strike', () => {
    const g = box().decal(new THREE.Vector3(0, 1, 1), new THREE.Quaternion(), 0.3, 0.3, 0.1);
    const [p, uv] = [g.getAttribute('position'), g.getAttribute('uv')];
    expect(p.count).toBeGreaterThan(0);
    for (let i = 0; i < p.count; i++) {
      expect(p.getZ(i)).toBeCloseTo(1);
      expect(Math.abs(p.getX(i))).toBeLessThan(0.45);
      expect(uv.getX(i)).toBeCloseTo(p.getX(i) / 0.3 + 0.5);
    }
  });
});
