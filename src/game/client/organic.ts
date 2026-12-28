import * as THREE from 'three/webgpu';
import { edgeTable, triTable } from 'three/addons/objects/MarchingCubes.js';
import type { Triple } from './shapes.ts';

/**
 * One continuous skin over a set of bones and soft volumes, for hands. The shape is a distance field (parts melt
 * into each other like flesh), turned into a mesh with marching cubes. Colour per vertex gives living skin:
 * red over the joints, dark in the folds. It runs one time at start-up.
 */

/** Bone with a round cross-section that can get thinner to one end. */
export interface SkinBone {
  a: Triple;
  b: Triple;
  ra: number;
  rb: number;
}

/** Soft volume: an ellipsoid with centre `c` and radii `r`. */
export interface SkinBlob {
  c: Triple;
  r: Triple;
}

export interface SkinPart {
  bones?: SkinBone[];
  blobs?: SkinBlob[];
}

export interface SkinOptions {
  /** Palm and back of the hand. Each finger melts into it, but two fingers never melt into each other. */
  base?: SkinPart;
  fingers: SkinPart[];
  /** Width of the soft join between parts, in metres. */
  blend: number;
  /** Size of one cell of the mesh, in metres. */
  cell: number;
  color: number;
  /** Points with more blood below the skin (knuckles, fingertips): position and radius. */
  flush?: { at: Triple; radius: number }[];
  /** Finger nails, as colour on the skin: centre, direction out of the nail, direction to the fingertip, sizes. */
  nails?: { at: Triple; normal: Triple; along: Triple; length: number; width: number }[];
  /** Strength of the dark colour in folds, 0..1. */
  shade?: number;
  /** Cloth on the skin: the surface lies this far above the skin, only between `min` and `max` on one axis. */
  cloth?: { thickness: number; axis: 0 | 1 | 2; min: number; max: number };
}

/** Chain of finger bones through the points. `radius` is at the first point; each next joint is thinner by `taper`. */
export function fingerBones(points: Triple[], radius: number, taper = 0.9): SkinBone[] {
  const bones: SkinBone[] = [];
  for (let i = 0; i + 1 < points.length; i++) {
    const r = radius * taper ** i;
    // A little thinner in the middle of the bone than at the joint.
    bones.push({ a: points[i]!, b: points[i + 1]!, ra: r * 1.04, rb: r * taper * 0.98 });
  }
  return bones;
}

const smoothMin = (a: number, b: number, k: number): number => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
};

function boneDistance(bone: SkinBone, x: number, y: number, z: number): number {
  const [ax, ay, az] = bone.a;
  const bx = bone.b[0] - ax;
  const by = bone.b[1] - ay;
  const bz = bone.b[2] - az;
  const px = x - ax;
  const py = y - ay;
  const pz = z - az;
  const t = Math.min(1, Math.max(0, (px * bx + py * by + pz * bz) / (bx * bx + by * by + bz * bz || 1)));
  return Math.hypot(px - bx * t, py - by * t, pz - bz * t) - (bone.ra + (bone.rb - bone.ra) * t);
}

function blobDistance(blob: SkinBlob, x: number, y: number, z: number): number {
  const [rx, ry, rz] = blob.r;
  const k = Math.hypot((x - blob.c[0]) / rx, (y - blob.c[1]) / ry, (z - blob.c[2]) / rz);
  return (k - 1) * Math.min(rx, ry, rz);
}

function partDistance(part: SkinPart, x: number, y: number, z: number, blend: number): number {
  let d = Infinity;
  for (const bone of part.bones ?? []) d = d === Infinity ? boneDistance(bone, x, y, z) : smoothMin(d, boneDistance(bone, x, y, z), blend);
  for (const blob of part.blobs ?? []) d = d === Infinity ? blobDistance(blob, x, y, z) : smoothMin(d, blobDistance(blob, x, y, z), blend);
  return d;
}

/** Offsets of the 8 cube corners and the corner pairs of the 12 cube edges, in the order of the tables. */
const CORNERS = [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0], [0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]] as const;
const EDGES = [[0, 1], [1, 2], [2, 3], [3, 0], [4, 5], [5, 6], [6, 7], [7, 4], [0, 4], [1, 5], [2, 6], [3, 7]] as const;

/** Builds the skin mesh: position, normal and colour per vertex, with an index. */
export function createSkin(options: SkinOptions): THREE.BufferGeometry {
  const { base, fingers, blend, cell, cloth } = options;
  const field = (x: number, y: number, z: number): number => {
    if (!cloth) return body(x, y, z);
    const along = cloth.axis === 0 ? x : cloth.axis === 1 ? y : z;
    return Math.max(body(x, y, z) - cloth.thickness, cloth.min - along, along - cloth.max);
  };
  const body = (x: number, y: number, z: number): number => {
    const b = base ? partDistance(base, x, y, z, blend) : Infinity;
    let d = b;
    for (const finger of fingers) {
      const f = partDistance(finger, x, y, z, blend * 0.5);
      d = Math.min(d, b === Infinity ? f : smoothMin(f, b, blend));
    }
    return d;
  };

  // Bounds of all parts.
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  const grow = (p: Triple, r: Triple | number): void => {
    for (let i = 0; i < 3; i++) {
      const radius = typeof r === 'number' ? r : r[i]!;
      min[i] = Math.min(min[i]!, p[i]! - radius);
      max[i] = Math.max(max[i]!, p[i]! + radius);
    }
  };
  for (const part of [...(base ? [base] : []), ...fingers]) {
    for (const bone of part.bones ?? []) {
      grow(bone.a, bone.ra);
      grow(bone.b, bone.rb);
    }
    for (const blob of part.blobs ?? []) grow(blob.c, blob.r);
  }
  const margin = cell * 2 + blend;
  const origin = min.map((v) => v - margin);
  const size = max.map((v, i) => Math.ceil((v + margin - origin[i]!) / cell) + 1);
  const [nx, ny, nz] = size as [number, number, number];
  const values = new Float32Array(nx * ny * nz);
  for (let k = 0; k < nz; k++) {
    for (let j = 0; j < ny; j++) {
      for (let i = 0; i < nx; i++) {
        values[i + nx * (j + ny * k)] = field(origin[0]! + i * cell, origin[1]! + j * cell, origin[2]! + k * cell);
      }
    }
  }

  const positions: number[] = [];
  const index: number[] = [];
  // One vertex per grid edge that the surface crosses; cells share it.
  const vertexOfEdge = new Map<number, number>();
  const corner = new Float32Array(8);
  const cornerIndex = new Int32Array(8);
  const edgeVertex = new Int32Array(12);
  for (let k = 0; k + 1 < nz; k++) {
    for (let j = 0; j + 1 < ny; j++) {
      for (let i = 0; i + 1 < nx; i++) {
        let cube = 0;
        for (let c = 0; c < 8; c++) {
          const o = CORNERS[c]!;
          cornerIndex[c] = i + o[0] + nx * (j + o[1] + ny * (k + o[2]));
          corner[c] = values[cornerIndex[c]!]!;
          if (corner[c]! < 0) cube |= 1 << c;
        }
        const bits = edgeTable[cube]!;
        if (bits === 0) continue;
        for (let e = 0; e < 12; e++) {
          if (!(bits & (1 << e))) continue;
          const [c0, c1] = EDGES[e]!;
          const lowCorner = Math.min(cornerIndex[c0]!, cornerIndex[c1]!);
          const axis = CORNERS[c0]![0] !== CORNERS[c1]![0] ? 0 : CORNERS[c0]![1] !== CORNERS[c1]![1] ? 1 : 2;
          const key = lowCorner * 3 + axis;
          let v = vertexOfEdge.get(key);
          if (v === undefined) {
            const t = corner[c0]! / (corner[c0]! - corner[c1]! || 1);
            const p0 = CORNERS[c0]!;
            const p1 = CORNERS[c1]!;
            v = positions.length / 3;
            positions.push(
              origin[0]! + (i + p0[0] + (p1[0] - p0[0]) * t) * cell,
              origin[1]! + (j + p0[1] + (p1[1] - p0[1]) * t) * cell,
              origin[2]! + (k + p0[2] + (p1[2] - p0[2]) * t) * cell,
            );
            vertexOfEdge.set(key, v);
          }
          edgeVertex[e] = v;
        }
        for (let t = cube * 16; triTable[t] !== -1; t += 3) {
          index.push(edgeVertex[triTable[t]!]!, edgeVertex[triTable[t + 1]!]!, edgeVertex[triTable[t + 2]!]!);
        }
      }
    }
  }

  // Normals from the slope of the field; colour from the fold depth and the blood points.
  const count = positions.length / 3;
  const normals = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const skin = new THREE.Color(options.color);
  const blood = new THREE.Color(options.color).lerp(new THREE.Color(0xb4483c), 0.55);
  const shade = new THREE.Color(options.color).lerp(new THREE.Color(0x4a2418), 0.85);
  const nailColor = new THREE.Color(0xe0b3a2);
  const nailTip = new THREE.Color(0xf3e6dc);
  const foldShade = options.shade ?? 0.85;
  const c = new THREE.Color();
  const h = cell * 0.6;
  const reach = 0.006;
  for (let v = 0; v < count; v++) {
    const x = positions[v * 3]!;
    const y = positions[v * 3 + 1]!;
    const z = positions[v * 3 + 2]!;
    let gx = field(x + h, y, z) - field(x - h, y, z);
    let gy = field(x, y + h, z) - field(x, y - h, z);
    let gz = field(x, y, z + h) - field(x, y, z - h);
    const length = Math.hypot(gx, gy, gz) || 1;
    gx /= length;
    gy /= length;
    gz /= length;
    normals.set([gx, gy, gz], v * 3);
    // In a fold the surface comes back near the point that lies a little above the skin.
    const open = Math.min(1, Math.max(0, field(x + gx * reach, y + gy * reach, z + gz * reach) / reach));
    let flush = 0;
    for (const f of options.flush ?? []) {
      const d = Math.hypot(x - f.at[0], y - f.at[1], z - f.at[2]) / f.radius;
      flush = Math.max(flush, Math.exp(-d * d));
    }
    c.copy(skin).lerp(blood, cloth ? 0 : flush * 0.8);
    for (const nail of cloth ? [] : options.nails ?? []) {
      const px = x - nail.at[0];
      const py = y - nail.at[1];
      const pz = z - nail.at[2];
      const [nx0, ny0, nz0] = nail.normal;
      const [ax, ay, az] = nail.along;
      const u = (px * ax + py * ay + pz * az) / (nail.length / 2);
      // Side direction = normal x along.
      const v = (px * (ny0 * az - nz0 * ay) + py * (nz0 * ax - nx0 * az) + pz * (nx0 * ay - ny0 * ax)) / (nail.width / 2);
      const facing = gx * nx0 + gy * ny0 + gz * nz0;
      const r4 = u ** 4 + v ** 4;
      if (r4 >= 1 || facing < 0.15) continue;
      const mask = Math.min(1, (1 - r4) * 4) * Math.min(1, (facing - 0.15) * 4);
      c.lerp(nailColor, mask * 0.9).lerp(nailTip, mask * Math.min(1, Math.max(0, (u - 0.62) * 6)));
    }
    c.lerp(shade, (1 - open) ** 1.3 * foldShade);
    c.toArray(colors, v * 3);
  }

  // The tables do not promise one winding; turn each triangle to its normals.
  for (let t = 0; t < index.length; t += 3) {
    const i0 = index[t]! * 3;
    const i1 = index[t + 1]! * 3;
    const i2 = index[t + 2]! * 3;
    const ux = positions[i1]! - positions[i0]!;
    const uy = positions[i1 + 1]! - positions[i0 + 1]!;
    const uz = positions[i1 + 2]! - positions[i0 + 2]!;
    const vx = positions[i2]! - positions[i0]!;
    const vy = positions[i2 + 1]! - positions[i0 + 1]!;
    const vz = positions[i2 + 2]! - positions[i0 + 2]!;
    const facing = (uy * vz - uz * vy) * normals[i0]! + (uz * vx - ux * vz) * normals[i0 + 1]! + (ux * vy - uy * vx) * normals[i0 + 2]!;
    if (facing < 0) {
      const swap = index[t + 1]!;
      index[t + 1] = index[t + 2]!;
      index[t + 2] = swap;
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.setIndex(index);
  return geometry;
}
