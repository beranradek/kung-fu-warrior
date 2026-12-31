import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import * as THREE from 'three/webgpu';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { PLANT_SHAPES } from '../../sim/levels/plantCheck.ts';

/** A canvas that draws nothing: only the shape of the models counts here. */
const context = new Proxy({}, {
  get: () => (...a: number[]) => (
    { data: new Uint8ClampedArray(4 * Math.ceil(Math.abs((a[2] ?? a[0] ?? 1) * (a[3] ?? a[1] ?? 1)))), addColorStop: () => undefined }
  ),
  set: () => true,
});

describe('flora', () => {
  beforeAll(() => void vi.stubGlobal('document', { createElement: () => ({ width: 1, height: 1, getContext: () => context }) }));
  afterAll(() => void vi.unstubAllGlobals());

  it('has the shapes that the placement check of the levels uses', async () => {
    const { createFlora, FLORA } = await import('./flora.ts');
    for (const kind of FLORA) {
      if (kind === 'ivy') continue;
      const root = createFlora(kind).instantiate(1);
      root.updateMatrixWorld(true);
      const radius = Array.from({ length: 10 }, () => 0);
      const p = new THREE.Vector3();
      root.traverse((o) => {
        const position = (o as THREE.Mesh).geometry?.getAttribute('position');
        for (let i = 0; i < (position?.count ?? 0); i++) {
          p.fromBufferAttribute(position as THREE.BufferAttribute, i).applyMatrix4(o.matrixWorld);
          const layer = Math.min(9, Math.max(0, Math.floor(p.y * 10)));
          radius[layer] = Math.max(radius[layer]!, Math.hypot(p.x, p.z));
        }
      });
      radius.forEach((r, i) => expect(Math.abs(PLANT_SHAPES[kind][i]! - r), `${kind}, layer ${i}`).toBeLessThan(0.02));
    }
  });

  it.each(['maple-tree', 'pine-tree'] as const)('has the shape of the model file %s', async (kind) => {
    await MeshoptDecoder.ready;
    const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
    const points: THREE.Vector3[] = [];
    for (const node of (await io.read(`public/props/${kind}.glb`)).getRoot().listNodes()) {
      const matrix = new THREE.Matrix4().fromArray(node.getWorldMatrix());
      for (const part of node.getMesh()?.listPrimitives() ?? []) {
        const position = part.getAttribute('POSITION')!;
        for (let i = 0; i < position.getCount(); i++) points.push(new THREE.Vector3(...position.getElement(i, [])).applyMatrix4(matrix));
      }
    }
    const box = new THREE.Box3().setFromPoints(points);
    const height = box.max.y - box.min.y;
    const radius = Array.from({ length: 10 }, () => 0);
    for (const p of points) {
      const layer = Math.min(9, Math.floor(((p.y - box.min.y) / height) * 10));
      radius[layer] = Math.max(radius[layer]!, Math.hypot(p.x, p.z) / height);
    }
    radius.forEach((r, i) => expect(Math.abs(PLANT_SHAPES[kind][i]! - r), `layer ${i}`).toBeLessThan(0.04));
  });
});
