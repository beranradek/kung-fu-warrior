import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { daylight } from './air.ts';

type P3 = readonly [number, number, number];

/** Collects simple solids in one mesh with colours at the corners. */
export class Solids {
  private readonly parts: THREE.BufferGeometry[] = [];

  /** Adds a geometry with one colour, or with the colours it has. */
  add(g: THREE.BufferGeometry, hex?: number): void {
    g.deleteAttribute('uv');
    if (!g.index) g.setIndex(Array.from({ length: g.getAttribute('position').count }, (_, i) => i));
    if (hex !== undefined) {
      const c = new THREE.Color(hex);
      const count = g.getAttribute('position').count;
      g.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: count }, () => [c.r, c.g, c.b]).flat(), 3));
    }
    this.parts.push(g);
  }

  /** Box with its middle at `pos`. `turn`: angles around X, Y and Z, Y first. */
  box(pos: P3, size: P3, hex: number, turn: P3 = [0, 0, 0]): void {
    const g = new THREE.BoxGeometry(...size);
    g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...turn, 'YXZ')).setPosition(...pos));
    this.add(g, hex);
  }

  /** Cone or cylinder that stands on `foot`. */
  round(foot: P3, low: number, high: number, height: number, sides: number, hex: number): void {
    this.add(new THREE.CylinderGeometry(high, low, height, sides).translate(foot[0], foot[1] + height / 2, foot[2]), hex);
  }

  /** House with a pitched roof; its floor is at `foot`. */
  house(foot: P3, size: P3, yaw: number, wall: number, roof: number): void {
    const [w, h, d] = size;
    const turn = new THREE.Matrix4().makeRotationY(yaw).setPosition(...foot);
    this.add(new THREE.BoxGeometry(w, h + 2, d).translate(0, h / 2 - 1, 0).applyMatrix4(turn), wall);
    const top = new THREE.CylinderGeometry(0.0001, 1, 1, 4).rotateY(Math.PI / 4).scale(w * 0.8, h * 0.8, d * 0.8);
    this.add(top.translate(0, h * 1.4, 0).applyMatrix4(turn), roof);
  }

  merge(): THREE.BufferGeometry {
    const out = mergeGeometries(this.parts)!;
    for (const g of this.parts) g.dispose();
    return out;
  }
}

/** Puts the light of the sun and of the sky into the colours of the corners. Only for things that do not turn. */
export function bakeLight(g: THREE.BufferGeometry, { sun, air, dir }: ReturnType<typeof daylight>): THREE.BufferGeometry {
  const normal = g.getAttribute('normal');
  const colour = g.getAttribute('color');
  for (let i = 0; i < normal.count; i++) {
    const direct = Math.max(0, normal.getX(i) * dir.x + normal.getY(i) * dir.y + normal.getZ(i) * dir.z);
    const open = 0.55 + 0.45 * normal.getY(i);
    colour.setXYZ(i, colour.getX(i) * (sun.r * direct + air.r * open), colour.getY(i) * (sun.g * direct + air.g * open),
      colour.getZ(i) * (sun.b * direct + air.b * open));
  }
  return g;
}

interface Axis { from: number; to: number; cell: number; fine?: { reach: number; cell: number } }

/** Lines of the grid along one axis; `fine` gives small squares from `-reach` to `reach`. */
function lines({ from, to, cell, fine }: Axis): number[] {
  const out = [from];
  while (out.at(-1)! < to - 0.01) {
    const at = out.at(-1)!;
    out.push(Math.min(to, at + (fine && Math.abs(at) < fine.reach ? fine.cell : cell)));
  }
  return out;
}

/**
 * Ground from a height function on a grid. Squares that are deeper than `below` are left out. `colour` gives the colour from the
 * place and the steepness (0 = flat, 1 = wall).
 */
export function terrain(
  area: { x: [number, number]; z: [number, number]; cell: number; fine?: Axis['fine'] },
  height: (x: number, z: number) => number, below: number,
  colour: (x: number, y: number, z: number, steep: number, out: THREE.Color) => void,
): THREE.BufferGeometry {
  const xs = lines({ ...area, from: area.x[0], to: area.x[1] });
  const zs = lines({ ...area, from: area.z[0], to: area.z[1] });
  const nx = xs.length - 1;
  const nz = zs.length - 1;
  const position: number[] = [];
  const index: number[] = [];
  for (const z of zs) for (const x of xs) position.push(x, height(x, z), z);
  const y = (i: number): number => position[i * 3 + 1]!;
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const a = j * (nx + 1) + i;
      const [b, c, d] = [a + 1, a + nx + 1, a + nx + 2];
      if (Math.max(y(a), y(b), y(c), y(d)) < below) continue;
      index.push(a, c, b, b, c, d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  const normal = g.getAttribute('normal');
  const colors = new Float32Array(position.length);
  const c = new THREE.Color();
  for (let i = 0; i < normal.count; i++) {
    colour(position[i * 3]!, y(i), position[i * 3 + 2]!, 1 - normal.getY(i), c);
    c.toArray(colors, i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return g;
}
