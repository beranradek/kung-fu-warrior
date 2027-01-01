import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { levels } from '../sim/index.ts';
import { breakUp, modelParts } from './woodParts.ts';
import type { Strike, WoodPart } from './woodParts.ts';
import { FURNITURE, furnitureParts } from './world/furniture.ts';
import type { FurnitureKind } from './world/furniture.ts';
import { lcg } from './world/noise.ts';

const partsOf = (material: string): readonly WoodPart[] =>
  modelParts(material) ?? ((FURNITURE as string[]).includes(material) ? furnitureParts(material as FurnitureKind) : []);
const strike = (by: Strike['by'], force = 1): Strike => ({ point: new THREE.Vector3(0, 0.6, 0.36), by, force });
const wood = (list: readonly { size: readonly number[] }[]): number => list.reduce((sum, { size: [a, b, c] }) => sum + a! * b! * c!, 0);

describe('woodParts', () => {
  it('each wooden breakable thing of the levels has its own parts, inside its box', () => {
    const things = new Map(Object.values(levels).flatMap((l) => [...l.props, ...l.breakables, ...(l.scatter ?? []).map((s) => s.box)])
      .filter((b) => b.hp !== undefined).map((b) => [b.material, b] as const));
    expect(things.size).toBeGreaterThan(10);
    for (const [material, { size }] of things) {
      if (material === 'vase') continue;
      const parts = partsOf(material!);
      expect(parts.length, material).toBeGreaterThan(4);
      for (const { at } of parts) {
        // A crate is a cube of 1 m that the view fits to its box.
        const [x, y, z] = material === 'crate' ? [1, 1, 1] : size;
        expect(Math.abs(at[0]), material).toBeLessThanOrEqual(x / 2 + 0.05);
        expect(Math.abs(at[2]), material).toBeLessThanOrEqual(z / 2 + 0.05);
        expect(at[1], material).toBeGreaterThan(0);
        expect(at[1], material).toBeLessThan(y + 0.05);
      }
    }
  });

  it('a break keeps all the wood', () => {
    for (const by of ['blade', 'blunt'] as const) {
      const pieces = breakUp(partsOf('barrel'), strike(by), lcg(3));
      expect(pieces.length).toBeGreaterThan(partsOf('barrel').length);
      expect(wood(pieces)).toBeCloseTo(wood(partsOf('barrel')), 5);
    }
  });

  it('a blade cuts clean, a blunt weapon leaves rough ends', () => {
    const rough = (by: Strike['by']): number => (
      breakUp(partsOf('table'), strike(by), lcg(3)).filter((p) => p.shape.startsWith('snapped')).length);
    expect(rough('blade')).toBe(0);
    expect(rough('blunt')).toBeGreaterThan(3);
  });

  it('a heavy strike breaks more parts than a light one', () => {
    expect(breakUp(partsOf('crate'), strike('blunt', 1.8), lcg(3)).length)
      .toBeGreaterThan(breakUp(partsOf('crate'), strike('blunt', 0.36), lcg(3)).length);
  });
});
