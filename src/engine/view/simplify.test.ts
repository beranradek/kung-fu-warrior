import * as THREE from 'three/webgpu';
import { beforeAll, describe, expect, it } from 'vitest';
import { simplifierReady, simplifyGeometry } from './simplify.ts';

describe('simplifyGeometry', () => {
  beforeAll(() => simplifierReady);

  it('takes away triangles of a smooth form, and keeps its size and its attributes', () => {
    const ball = new THREE.SphereGeometry(1, 96, 64);
    const count = ball.getAttribute('position').count;
    ball.setAttribute('mark', new THREE.BufferAttribute(new Uint8Array(count).fill(7), 1));
    const simple = simplifyGeometry(ball, { triangles: 1500, error: 0.02, keep: { normal: 0.05 } });
    const position = simple.getAttribute('position');
    expect(simple.getIndex()!.count).toBeLessThan(ball.getIndex()!.count / 4);
    expect(position.count).toBeLessThan(count / 3);
    // Each vertex that stays is a vertex of the ball: the normal belongs to the place.
    const [p, n] = [new THREE.Vector3(), new THREE.Vector3()];
    for (let v = 0; v < position.count; v++) {
      p.fromBufferAttribute(position, v);
      n.fromBufferAttribute(simple.getAttribute('normal'), v);
      expect(p.length()).toBeCloseTo(1, 4);
      expect(p.dot(n)).toBeCloseTo(1, 4);
    }
    expect([...simple.getAttribute('mark').array].every((m) => m === 7)).toBe(true);
    expect(Math.max(...simple.getIndex()!.array)).toBeLessThan(position.count);
  });

  it('keeps more triangles than wanted when the error would be too large', () => {
    const ball = new THREE.SphereGeometry(1, 48, 32);
    const simple = simplifyGeometry(ball, { triangles: 10, error: 0.01, keep: {} });
    expect(simple.getIndex()!.count / 3).toBeGreaterThan(100);
  });
});
