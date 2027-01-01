import * as THREE from 'three/webgpu';
import { bake, ball, mesh } from './shapes.ts';
import type { Triple } from './shapes.ts';
import { getTexture } from './textures.ts';

export const BLADE_LENGTH = 0.72;

/**
 * Curved single-edge blade as a lofted cross-section: flat spine, ridge line, temper line (hamon) and edge.
 * Length goes along -Z, the cutting edge looks down (-Y). Vertex colours make the polished and the frosted steel;
 * UV: u = length, v = position around the cross-section (used by the blood layer).
 */
function createBladeGeometry(): THREE.BufferGeometry {
  const stations = 56;
  const ring = 7;
  const tipStart = 0.93;
  const rows: { p: Triple; c: number }[][] = [];
  for (let i = 0; i <= stations; i++) {
    const t = i / stations;
    const centre = 0.034 * t * t;
    const height = 0.032 - 0.007 * t;
    const s = t <= tipStart ? 0 : (t - tipStart) / (1 - tipStart);
    // In the tip the edge curves up to the spine and the blade gets thin.
    const thin = 1 - s * s;
    const top = centre + height / 2;
    const lift = (y: number): number => y + (top - y) * s * s;
    const ridge = lift(centre + height * 0.16);
    const edge = lift(centre - height / 2);
    const wave = 0.5 + 0.2 * Math.sin(t * 38) + 0.1 * Math.sin(t * 91 + 1);
    const hamon = edge + (ridge - edge) * (0.3 + 0.22 * wave);
    const z = -t * BLADE_LENGTH;
    rows.push([
      { p: [-0.0011 * thin, top, z], c: 0.62 },
      { p: [0.0011 * thin, top, z], c: 0.62 },
      { p: [0.0034 * thin, ridge, z], c: 0.7 },
      { p: [0.0022 * thin, hamon, z], c: 0.55 },
      { p: [0, edge, z], c: 1 },
      { p: [-0.0022 * thin, hamon, z], c: 0.55 },
      { p: [-0.0034 * thin, ridge, z], c: 0.7 },
    ]);
  }
  const positions: number[] = [];
  const colors: number[] = [];
  const uvs: number[] = [];
  const push = (i: number, j: number): void => {
    const v = rows[i]![j % ring]!;
    positions.push(...v.p);
    // The hamon line itself is dark only on its polished side; the edge side of it is frosted white.
    colors.push(v.c, v.c, v.c * 1.02);
    uvs.push(i / stations, j / ring);
  };
  for (let i = 0; i < stations; i++) {
    for (let j = 0; j < ring; j++) {
      push(i, j); push(i + 1, j); push(i + 1, j + 1);
      push(i, j); push(i + 1, j + 1); push(i, j + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.computeVertexNormals();
  return g;
}

/** Alpha map of blood on the blade: streaks along the length and drops, most of it near the edge and the tip. */
function createBladeBloodTexture(): THREE.CanvasTexture {
  const w = 256;
  const h = 64;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#000';
  g.fillRect(0, 0, w, h);
  let s = 77;
  const rand = (): number => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
  g.fillStyle = '#fff';
  for (let i = 0; i < 26; i++) {
    const x = w * (0.22 + rand() * 0.78);
    const y = rand() * h;
    const len = 6 + rand() * 40;
    g.globalAlpha = 0.6 + rand() * 0.4;
    g.fillRect(x - len, y, len, 2 + rand() * 3.5);
    g.beginPath();
    g.arc(x, y + 2, 2.5 + rand() * 3, 0, Math.PI * 2);
    g.fill();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.flipY = false;
  return texture;
}

/** Katana model with its blood layer. The guard is at the origin, the blade goes along -Z, the grip along +Z. */
export interface Katana {
  group: THREE.Group;
  bloodMesh: THREE.Mesh;
  bloodMaterial: THREE.MeshStandardMaterial;
}

export function createKatana(): Katana {
  const steel = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.85, roughness: 0.2, side: THREE.DoubleSide });
  const brass = new THREE.MeshStandardMaterial({ color: 0xc19a45, metalness: 0.85, roughness: 0.32 });
  const iron = new THREE.MeshStandardMaterial({ color: 0x2a2a30, metalness: 0.7, roughness: 0.5 });
  const wrapTexture = getTexture('wrap')!.clone();
  wrapTexture.repeat.set(1, 7);
  wrapTexture.needsUpdate = true;
  const grip = new THREE.MeshStandardMaterial({
    color: 0x9c2a22, map: wrapTexture, bumpMap: wrapTexture, bumpScale: 1.5, roughness: 0.85,
  });
  // Katana: the guard is at the origin, the blade goes along -Z, the grip along +Z.
  const fittings = new THREE.Group();
  // Blade collar (habaki) and the two washers at the guard.
  fittings.add(mesh(new THREE.BoxGeometry(0.0105, 0.035, 0.03), brass, 0, 0.0005, -0.02));
  for (const z of [-0.0055, 0.0055]) {
    const washer = mesh(new THREE.CylinderGeometry(0.021, 0.021, 0.0018, 20), brass, 0, 0, z);
    washer.rotation.x = Math.PI / 2;
    washer.scale.set(0.8, 1, 1.25);
    fittings.add(washer);
  }
  // Guard (tsuba): iron disc with two openings and a brass rim.
  const disc = new THREE.Shape();
  disc.absarc(0, 0, 0.041, 0, Math.PI * 2, false);
  for (const side of [-1, 1]) {
    const opening = new THREE.Path();
    opening.absellipse(side * 0.024, 0, 0.007, 0.012, 0, Math.PI * 2, true);
    disc.holes.push(opening);
  }
  const tsubaGeometry = new THREE.ExtrudeGeometry(disc, {
    depth: 0.004, bevelEnabled: true, bevelSize: 0.0015, bevelThickness: 0.0015, bevelSegments: 1, curveSegments: 24,
  });
  tsubaGeometry.translate(0, 0, -0.002);
  fittings.add(mesh(tsubaGeometry, iron));
  fittings.add(mesh(new THREE.TorusGeometry(0.0425, 0.003, 6, 28), brass));
  // Grip: collar, wrapped core, side ornaments, pommel cap with the cord knot.
  const oval = (m: THREE.Mesh): THREE.Mesh => {
    m.rotation.x = Math.PI / 2;
    m.scale.set(0.8, 1, 1.25);
    return m;
  };
  fittings.add(oval(mesh(new THREE.CylinderGeometry(0.0185, 0.0185, 0.014, 16), brass, 0, 0, 0.014)));
  fittings.add(oval(mesh(new THREE.CylinderGeometry(0.0165, 0.0178, 0.232, 16), grip, 0, 0, 0.137)));
  for (const side of [-1, 1]) {
    fittings.add(ball(brass, [side * 0.0138, 0.002, 0.1 + side * 0.03], 0.006, [0.5, 1, 2.6]));
  }
  fittings.add(oval(mesh(new THREE.CylinderGeometry(0.019, 0.0175, 0.02, 16), brass, 0, 0, 0.262)));
  fittings.add(ball(grip, [0, 0, 0.275], 0.007, [1, 1.4, 0.8]));
  bake(fittings);

  const bladeGeometry = createBladeGeometry();
  const blade = mesh(bladeGeometry, steel, 0, 0, -0.03);
  const bloodMaterial = new THREE.MeshStandardMaterial({
    color: 0xa3110d, roughness: 0.3, alphaMap: createBladeBloodTexture(), transparent: true, opacity: 0, depthWrite: false,
    side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
  const bloodMesh = mesh(bladeGeometry, bloodMaterial, 0, 0, -0.03);
  bloodMesh.scale.set(1.3, 1, 1);
  bloodMesh.visible = false;
  const group = new THREE.Group();
  group.add(fittings, blade, bloodMesh);
  return { group, bloodMesh, bloodMaterial };
}
