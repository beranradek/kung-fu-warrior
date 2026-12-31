import * as THREE from 'three/webgpu';
import { attribute, cos, positionLocal, sin, vec3 } from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { ModelTemplate } from '../../../engine/view/index.ts';
import type { PlantKind } from '../../sim/index.ts';
import { lcg, paintTexture, viewClock } from './noise.ts';

/**
 * Plants made in code: trees with branches and leaf cards, bushes, flowers, reeds. Each has a natural height; the level gives
 * the wanted height as for a model file. The leaves move in the wind (`sway` attribute, in the shader).
 */
export type FloraKind = PlantKind;

type Rand = () => number;
type Painter = (g: CanvasRenderingContext2D, rand: Rand) => void;

const CARD = 256;

/** One leaf as a pointed oval at (x, y), along the angle `a`. */
function leaf(g: CanvasRenderingContext2D, x: number, y: number, a: number, length: number, width: number, fill: string): void {
  g.save();
  g.translate(x, y);
  g.rotate(a);
  g.fillStyle = fill;
  g.beginPath();
  g.moveTo(0, 0);
  g.quadraticCurveTo(length * 0.45, -width, length, 0);
  g.quadraticCurveTo(length * 0.45, width, 0, 0);
  g.fill();
  g.strokeStyle = 'rgba(0,0,0,0.18)';
  g.lineWidth = 1;
  g.beginPath();
  g.moveTo(0, 0);
  g.lineTo(length * 0.9, 0);
  g.stroke();
  g.restore();
}

function blossom(g: CanvasRenderingContext2D, x: number, y: number, r: number, turn: number, petal: string, heart: string): void {
  for (let i = 0; i < 5; i++) {
    const a = turn + (i / 5) * Math.PI * 2;
    g.fillStyle = petal;
    g.beginPath();
    g.ellipse(x + Math.cos(a) * r * 0.55, y + Math.sin(a) * r * 0.55, r * 0.52, r * 0.42, a, 0, Math.PI * 2);
    g.fill();
  }
  g.fillStyle = heart;
  g.beginPath();
  g.arc(x, y, r * 0.2, 0, Math.PI * 2);
  g.fill();
}

const hsl = (h: number, s: number, l: number): string => `hsl(${h}, ${s}%, ${l}%)`;

/** Point in a round cluster, denser in the middle, always inside the card. */
function inDisc(rand: Rand, radius: number): [number, number, number] {
  const a = rand() * Math.PI * 2;
  const d = Math.sqrt(rand()) * radius;
  return [CARD / 2 + Math.cos(a) * d, CARD / 2 + Math.sin(a) * d, a];
}

function leafCluster(hue: [number, number], sat: number, light: [number, number], length: number, width: number, count: number): Painter {
  return (g, rand) => {
    g.strokeStyle = '#3a2a1c';
    g.lineWidth = 3;
    for (let i = 0; i < 7; i++) {
      const [x, y] = inDisc(rand, 80);
      g.beginPath();
      g.moveTo(CARD / 2, CARD / 2);
      g.lineTo(x, y);
      g.stroke();
    }
    for (let i = 0; i < count; i++) {
      const [x, y, a] = inDisc(rand, 92);
      const h = hue[0] + rand() * (hue[1] - hue[0]);
      // Later leaves lie on top and are lighter.
      const l = light[0] + ((light[1] - light[0]) * (i / count + rand() * 0.4)) / 1.4;
      leaf(g, x, y, a + (rand() - 0.5) * 1.6, length * (0.7 + rand() * 0.5), width, hsl(h, sat, l));
    }
  };
}

const PAINT: Record<string, Painter> = {
  sakura(g, rand) {
    g.strokeStyle = '#4a3026';
    g.lineWidth = 3;
    for (let i = 0; i < 6; i++) {
      const [x, y] = inDisc(rand, 84);
      g.beginPath();
      g.moveTo(CARD / 2, CARD / 2);
      g.lineTo(x, y);
      g.stroke();
    }
    for (let i = 0; i < 78; i++) {
      const [x, y] = inDisc(rand, 100);
      const l = 77 + (i / 78) * 13 + rand() * 4;
      blossom(g, x, y, 13 + rand() * 6, rand() * 6, hsl(341 + rand() * 9, 72 + rand() * 18, l), hsl(342, 62, 74));
    }
  },
  maple(g, rand) {
    for (let i = 0; i < 80; i++) {
      const [x, y, a] = inDisc(rand, 94);
      const fill = hsl(6 + rand() * 24, 74, 27 + (i / 80) * 20 + rand() * 6);
      // A maple leaf: five points from one stem.
      for (const [turn, k] of [[-1.25, 0.6], [-0.62, 0.86], [0, 1], [0.62, 0.86], [1.25, 0.6]] as const) {
        leaf(g, x, y, a + turn, 25 * k, 5, fill);
      }
    }
  },
  green: leafCluster([82, 112], 44, [20, 44], 26, 8, 130),
  bush: leafCluster([92, 124], 40, [15, 37], 19, 6, 210),
  camellia(g, rand) {
    leafCluster([110, 138], 42, [14, 30], 24, 9, 150)(g, rand);
    for (let i = 0; i < 7; i++) {
      const [x, y] = inDisc(rand, 82);
      blossom(g, x, y, 15, rand() * 6, hsl(354, 76, 42 + rand() * 10), hsl(46, 90, 62));
    }
  },
  azalea(g, rand) {
    leafCluster([95, 120], 40, [16, 30], 18, 6, 110)(g, rand);
    for (let i = 0; i < 46; i++) {
      const [x, y] = inDisc(rand, 96);
      blossom(g, x, y, 11 + rand() * 4, rand() * 6, hsl(318 + rand() * 18, 66, 56 + rand() * 18), hsl(330, 60, 40));
    }
  },
  hydrangea(g, rand) {
    leafCluster([100, 126], 38, [16, 32], 34, 12, 60)(g, rand);
    for (let k = 0; k < 6; k++) {
      const [cx, cy] = inDisc(rand, 74);
      const hue = 214 + rand() * 50;
      for (let i = 0; i < 40; i++) {
        const a = rand() * Math.PI * 2;
        const d = Math.sqrt(rand()) * 24;
        blossom(g, cx + Math.cos(a) * d, cy + Math.sin(a) * d, 5.5, rand() * 6, hsl(hue, 52, 60 + rand() * 20 - d * 0.4), hsl(hue, 40, 86));
      }
    }
  },
  cedar(g, rand) {
    // Flat spray of needles that hangs from the branch at the left edge.
    g.strokeStyle = '#33241a';
    g.lineWidth = 4;
    g.beginPath();
    g.moveTo(4, 118);
    g.quadraticCurveTo(140, 112, 248, 158);
    g.stroke();
    for (let i = 0; i < 520; i++) {
      const t = rand();
      const x = 4 + t * 240;
      const y = 118 + t * t * 40;
      const side = rand() < 0.5 ? -1 : 1;
      const length = (18 + rand() * 46) * (1.05 - t * 0.6);
      leaf(g, x, y, side * (0.7 + rand() * 0.6) + 0.15, length, 2.6, hsl(104 + rand() * 32, 32, 13 + rand() * 20));
    }
  },
  bamboo(g, rand) {
    for (let i = 0; i < 44; i++) {
      const [x, y] = inDisc(rand, 60);
      leaf(g, x, y, Math.PI / 2 + (rand() - 0.5) * 2.3, 54 + rand() * 34, 6, hsl(76 + rand() * 24, 46, 28 + rand() * 24));
    }
  },
  fern(g, rand) {
    // One frond that grows from the bottom edge.
    g.strokeStyle = '#4a5a2a';
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(CARD / 2, CARD);
    g.lineTo(CARD / 2, 10);
    g.stroke();
    for (let i = 0; i < 34; i++) {
      const t = i / 34;
      const length = 92 * Math.sin(Math.min(1, t * 2.4 + 0.25) * Math.PI * 0.5) * (1 - t) ** 0.7 + 6;
      for (const side of [-1, 1]) {
        leaf(g, CARD / 2, CARD - 14 - t * 226, side < 0 ? Math.PI + 0.5 : -0.5, length, 5,
          hsl(88 + rand() * 20, 44, 22 + t * 20 + rand() * 6));
      }
    }
  },
  grass(g, rand) {
    for (let i = 0; i < 60; i++) {
      const x = 20 + rand() * (CARD - 40);
      const lean = (rand() - 0.5) * 0.9;
      leaf(g, x, CARD, -Math.PI / 2 + lean, 90 + rand() * 150, 4, hsl(74 + rand() * 32, 42, 24 + rand() * 26));
    }
  },
  reeds(g, rand) {
    for (let i = 0; i < 26; i++) {
      const x = 30 + rand() * (CARD - 60);
      leaf(g, x, CARD, -Math.PI / 2 + (rand() - 0.5) * 0.45, 150 + rand() * 95, 4.5, hsl(70 + rand() * 26, 38, 26 + rand() * 22));
    }
    for (let i = 0; i < 4; i++) {
      const x = 60 + rand() * (CARD - 120);
      const top = 16 + rand() * 40;
      g.fillStyle = '#6a7a3a';
      g.fillRect(x - 1.5, top, 3, CARD - top);
      g.fillStyle = '#5a3820';
      g.beginPath();
      g.ellipse(x, top + 24, 5.5, 24, 0, 0, Math.PI * 2);
      g.fill();
    }
  },
  flowers(g, rand) {
    PAINT.grass!(g, rand);
    const hues = [[48, 88, 58], [2, 74, 54], [0, 0, 95], [276, 52, 62], [28, 88, 58]] as const;
    for (let i = 0; i < 17; i++) {
      const x = 26 + rand() * (CARD - 52);
      const y = 22 + rand() * 120;
      g.fillStyle = '#4f7a34';
      g.fillRect(x - 1, y, 2.4, CARD - y);
      const [h, s, l] = hues[i % hues.length]!;
      blossom(g, x, y, 12 + rand() * 5, rand() * 6, hsl(h, s, l), hsl(44, 90, i % 5 === 0 ? 34 : 56));
    }
  },
  lavender(g, rand) {
    for (let i = 0; i < 30; i++) {
      const x = 24 + rand() * (CARD - 48);
      const lean = (rand() - 0.5) * 50;
      const top = 18 + rand() * 70;
      g.strokeStyle = hsl(96, 24, 42);
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(x, CARD);
      g.lineTo(x + lean, top);
      g.stroke();
      for (let k = 0; k < 16; k++) {
        const t = k / 40;
        g.fillStyle = hsl(260 + rand() * 18, 48, 48 + rand() * 24);
        g.beginPath();
        g.ellipse(x + lean * (1 - t) + (rand() - 0.5) * 7, top + (CARD - top) * t, 4, 5, 0, 0, Math.PI * 2);
        g.fill();
      }
    }
  },
  ivy(g, rand) {
    for (let i = 0; i < 170; i++) {
      // Hangs down from the top edge and gets thin below.
      const y = rand() * rand() * (CARD - 20);
      const x = 12 + rand() * (CARD - 24);
      const fill = hsl(96 + rand() * 26, 40, 15 + rand() * 20);
      const a = Math.PI / 2 + (rand() - 0.5) * 1.2;
      for (const turn of [-0.9, 0, 0.9]) leaf(g, x, y, a + turn, 15, 5, fill);
    }
  },
};

const leafMaterials = new Map<string, THREE.Material>();

/** Leaves: cut out by the texture, lit softly from both sides, moved by the wind. */
function leafMaterial(name: string, wind: number): THREE.Material {
  const cached = leafMaterials.get(name);
  if (cached) return cached;
  const map = paintTexture(CARD, CARD, (g) => PAINT[name]!(g, lcg(name.length * 131 + name.charCodeAt(0))));
  const material = new THREE.MeshStandardNodeMaterial({ map, side: THREE.DoubleSide, roughness: 0.85, alphaTest: 0.45,
    vertexColors: true });
  // Light goes through thin leaves: they are never fully dark.
  material.emissive.setHex(0xffffff);
  material.emissiveMap = map;
  material.emissiveIntensity = name === 'sakura' ? 0.17 : 0.07;
  const sway = attribute<'float'>('sway', 'float');
  // Place of the plant in the world gives each one its own moment.
  const phase = positionLocal.x.mul(0.6).add(positionLocal.z.mul(0.47));
  const slow = sin(viewClock.mul(1.1).add(phase));
  const quick = sin(viewClock.mul(3.7).add(phase.mul(3.1)));
  const push = sway.mul(wind);
  material.positionNode = positionLocal.add(vec3(
    slow.mul(0.11).add(quick.mul(0.03)).mul(push), quick.mul(0.018).mul(push), cos(viewClock.mul(0.9).add(phase)).mul(0.07).mul(push),
  ));
  leafMaterials.set(name, material);
  return material;
}

let barkMap: THREE.CanvasTexture | undefined;
const barkMaterials = new Map<number, THREE.MeshStandardMaterial>();

function barkMaterial(tint: number): THREE.MeshStandardMaterial {
  const cached = barkMaterials.get(tint);
  if (cached) return cached;
  if (!barkMap) {
    barkMap = paintTexture(128, 256, (g) => {
      const rand = lcg(5);
      g.fillStyle = '#9a9a9a';
      g.fillRect(0, 0, 128, 256);
      for (let i = 0; i < 420; i++) {
        const v = Math.floor(60 + rand() * 170);
        g.fillStyle = `rgba(${v},${v},${v},0.5)`;
        g.fillRect(rand() * 128, rand() * 256, 1.5 + rand() * 4, 10 + rand() * 46);
      }
    });
    barkMap.wrapS = barkMap.wrapT = THREE.RepeatWrapping;
  }
  const material = new THREE.MeshStandardMaterial({ color: tint, map: barkMap, bumpMap: barkMap, bumpScale: 4, roughness: 0.95 });
  barkMaterials.set(tint, material);
  return material;
}

const UP = new THREE.Vector3(0, 1, 0);

/** Tapered tube through the points. */
function limb(points: THREE.Vector3[], r0: number, r1: number, sides: number): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(points);
  const steps = Math.max(2, points.length * 2);
  const frames = curve.computeFrenetFrames(steps);
  const length = curve.getLength();
  const position: number[] = [];
  const normal: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  const p = new THREE.Vector3();
  const n = new THREE.Vector3();
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    curve.getPointAt(t, p);
    const r = r0 + (r1 - r0) * t ** 0.85;
    for (let k = 0; k <= sides; k++) {
      const a = (k / sides) * Math.PI * 2;
      n.copy(frames.normals[i]!).multiplyScalar(Math.cos(a)).addScaledVector(frames.binormals[i]!, Math.sin(a));
      position.push(p.x + n.x * r, p.y + n.y * r, p.z + n.z * r);
      normal.push(n.x, n.y, n.z);
      uv.push((k / sides) * Math.max(1, Math.round(r0 * 6)), t * length * 0.7);
      if (i < steps && k < sides) {
        const a0 = i * (sides + 1) + k;
        const b0 = a0 + sides + 1;
        index.push(a0, a0 + 1, b0, a0 + 1, b0 + 1, b0);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  return g;
}

/** Builds one mesh of leaf cards. The normals point away from the middle of the cluster: a crown gets round, soft shading. */
class Cards {
  private readonly position: number[] = [];
  private readonly normal: number[] = [];
  private readonly uv: number[] = [];
  private readonly color: number[] = [];
  private readonly sway: number[] = [];
  private readonly index: number[] = [];
  private readonly right = new THREE.Vector3();
  private readonly up = new THREE.Vector3();
  private readonly n = new THREE.Vector3();

  /**
   * A card with its middle (or the middle of its lower edge when `rooted`) at `at`. `right` and `up` are its half axes.
   * `shade` darkens it; `moves` is how far the wind moves it (a rooted card does not move at its foot).
   */
  add(at: THREE.Vector3, right: THREE.Vector3, up: THREE.Vector3, centre: THREE.Vector3, shade: number, moves: number,
    rooted = false): void {
    const base = this.position.length / 3;
    for (const [u, v] of [[0, 0], [1, 0], [1, 1], [0, 1]] as const) {
      const a = u * 2 - 1;
      const b = rooted ? v * 2 : v * 2 - 1;
      const x = at.x + right.x * a + up.x * b;
      const y = at.y + right.y * a + up.y * b;
      const z = at.z + right.z * a + up.z * b;
      this.position.push(x, y, z);
      this.n.set(x - centre.x, y - centre.y, z - centre.z).normalize();
      this.n.y += 0.35;
      this.n.normalize();
      this.normal.push(this.n.x, this.n.y, this.n.z);
      this.uv.push(u, v);
      this.color.push(shade, shade, shade);
      this.sway.push(rooted ? moves * v : moves);
    }
    this.index.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  /** Card in a random direction, `size` wide. */
  scatter(at: THREE.Vector3, size: number, centre: THREE.Vector3, shade: number, moves: number, rand: Rand): void {
    this.n.set(rand() - 0.5, (rand() - 0.5) * 0.8, rand() - 0.5).normalize();
    this.right.crossVectors(this.n, UP).normalize();
    this.up.crossVectors(this.right, this.n);
    const turn = rand() * Math.PI * 2;
    const r = this.right.clone().multiplyScalar(Math.cos(turn)).addScaledVector(this.up, Math.sin(turn)).multiplyScalar(size / 2);
    const u = this.up.clone().multiplyScalar(Math.cos(turn)).addScaledVector(this.right, -Math.sin(turn)).multiplyScalar(size / 2);
    this.add(at, r, u, centre, shade, moves);
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.position, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.normal, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.color, 3));
    g.setAttribute('sway', new THREE.Float32BufferAttribute(this.sway, 1));
    g.setIndex(this.index);
    return g;
  }
}

interface Plant {
  /** Natural height in metres. */
  height: number;
  leaves: THREE.BufferGeometry;
  leaf: string;
  wind: number;
  wood?: THREE.BufferGeometry;
  bark?: number;
}

interface TreeShape {
  height: number;
  /** Height of the first fork, trunk radius and lean of the trunk. */
  fork: number;
  radius: number;
  lean: number;
  limbs: number;
  /** Reach of the main limbs to the side and up. */
  spread: number;
  rise: number;
  cards: number;
  cardSize: number;
  leaf: string;
  bark: number;
  /** Flattens the leaf clouds. */
  flat: number;
}

/** Tree with a bent trunk, main limbs that fork twice, and clouds of leaves at the ends. */
function broadTree(shape: TreeShape, seed: number): Plant {
  const rand = lcg(seed);
  const wood: THREE.BufferGeometry[] = [];
  const cards = new Cards();
  const clouds: { at: THREE.Vector3; r: number }[] = [];
  const v = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
  const top = v(shape.lean, shape.fork, shape.lean * 0.4);
  wood.push(limb([
    v(0, -0.3, 0), v(-shape.lean * 0.25, shape.fork * 0.35, 0.05), v(shape.lean * 0.35, shape.fork * 0.7, -0.05), top,
  ], shape.radius * 1.35, shape.radius * 0.72, 10));
  // Roots.
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + rand();
    const d = shape.radius * (2.6 + rand() * 1.4);
    wood.push(limb([
      v(0, shape.radius * 1.5, 0), v(Math.cos(a) * d * 0.5, shape.radius * 0.5, Math.sin(a) * d * 0.5),
        v(Math.cos(a) * d, -0.12, Math.sin(a) * d),
    ], shape.radius * 0.55, shape.radius * 0.12, 6));
  }
  for (let i = 0; i < shape.limbs; i++) {
    const a = (i / shape.limbs) * Math.PI * 2 + rand() * 0.7;
    const reach = shape.spread * (0.7 + rand() * 0.45);
    const rise = shape.rise * (0.55 + rand() * 0.6);
    const end = top.clone().add(v(Math.cos(a) * reach, rise, Math.sin(a) * reach));
    const middle = top.clone().lerp(end, 0.5).add(v((rand() - 0.5) * 0.5, rise * 0.16, (rand() - 0.5) * 0.5));
    wood.push(limb([top.clone().add(v(0, -0.15, 0)), middle, end], shape.radius * 0.5, shape.radius * 0.13, 7));
    clouds.push({ at: end, r: shape.spread * (0.36 + rand() * 0.14) });
    for (let k = 0; k < 2; k++) {
      const b = a + (k === 0 ? 0.7 : -0.75) + (rand() - 0.5) * 0.4;
      const tip = middle.clone().add(v(Math.cos(b) * reach * 0.62, rise * (0.45 + rand() * 0.5), Math.sin(b) * reach * 0.62));
      wood.push(limb([middle, middle.clone().lerp(tip, 0.5).add(v(0, 0.12, 0)), tip], shape.radius * 0.24, shape.radius * 0.07, 5));
      clouds.push({ at: tip, r: shape.spread * (0.3 + rand() * 0.14) });
    }
  }
  clouds.push({ at: top.clone().add(v(0, shape.rise * 1.02, 0)), r: shape.spread * 0.5 });
  const middle = top.clone().add(v(0, shape.rise * 0.55, 0));
  const total = clouds.reduce((sum, c) => sum + c.r ** 2, 0);
  const at = new THREE.Vector3();
  for (const cloud of clouds) {
    const count = Math.round((shape.cards * cloud.r ** 2) / total);
    for (let i = 0; i < count; i++) {
      // On the shell of the cloud more than inside.
      at.set(rand() - 0.5, rand() - 0.5, rand() - 0.5).normalize().multiplyScalar(cloud.r * (0.45 + 0.55 * rand() ** 0.5));
      at.y *= shape.flat;
      const low = at.y < 0 ? 0.74 : 0.94;
      const shade = low + rand() * 0.16;
      at.add(cloud.at);
      const centre = cloud.at.clone().lerp(middle, 0.35);
      cards.scatter(at, shape.cardSize * (0.75 + rand() * 0.5), centre, shade, 1, rand);
    }
  }
  return {
    height: shape.height, leaves: cards.build(), leaf: shape.leaf, wind: 1, wood: mergeGeometries(wood)!, bark: shape.bark,
  };
}

/** Tall straight conifer: rings of hanging sprays that get shorter to the top. */
function cedar(): Plant {
  const rand = lcg(41);
  const cards = new Cards();
  const height = 14;
  const right = new THREE.Vector3();
  const up = new THREE.Vector3();
  const at = new THREE.Vector3();
  const centre = new THREE.Vector3();
  for (let ring = 0; ring < 25; ring++) {
    const t = ring / 24;
    const y = 2.2 + t * (height - 2.5);
    const reach = 2.7 * (1 - t) ** 0.75 + 0.35;
    const count = Math.round(5 + (1 - t) * 6);
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + ring * 1.3 + rand() * 0.5;
      const length = reach * (0.8 + rand() * 0.35);
      const out = new THREE.Vector3(Math.cos(a), -0.28 - (1 - t) * 0.12, Math.sin(a)).normalize();
      right.copy(out).multiplyScalar(length / 2);
      // Each branch has a flat spray and one that stands on edge.
      for (const tilt of [0.25, 1.15]) {
        up.crossVectors(out, UP).normalize().multiplyScalar(Math.cos(tilt)).addScaledVector(UP,
          Math.sin(tilt)).multiplyScalar(length * 0.36);
        at.copy(out).multiplyScalar(length / 2).add(centre.set(0, y, 0));
        cards.add(at, right, up, centre.set(0, y - 1.2, 0), 0.72 + t * 0.2 + rand() * 0.12, 0.35 + t * 0.6);
      }
    }
  }
  const v = (y: number): THREE.Vector3 => new THREE.Vector3(Math.sin(y) * 0.03, y, 0);
  return { height, leaves: cards.build(), leaf: 'cedar', wind: 0.8, wood: limb([v(-0.3), v(4), v(9), v(height - 0.4)], 0.3, 0.04, 9),
    bark: 0x6a4a38 };
}

/** Group of bamboo stems that lean a little to the outside. */
function bamboo(): Plant {
  const rand = lcg(17);
  const wood: THREE.BufferGeometry[] = [];
  const cards = new Cards();
  for (let i = 0; i < 11; i++) {
    const a = rand() * Math.PI * 2;
    const d = Math.sqrt(rand()) * 0.95;
    const h = 5.2 + rand() * 2.4;
    const foot = new THREE.Vector3(Math.cos(a) * d, -0.1, Math.sin(a) * d);
    const lean = 0.35 + rand() * 0.8;
    const tip = foot.clone().add(new THREE.Vector3(Math.cos(a) * lean, h, Math.sin(a) * lean));
    const middle = foot.clone().lerp(tip, 0.55).add(new THREE.Vector3(-Math.cos(a) * 0.12, 0, -Math.sin(a) * 0.12));
    wood.push(limb([foot, middle, tip], 0.045, 0.014, 6));
    // Knots of the stem.
    for (let k = 1; k < 13; k++) {
      const t = k / 14;
      const p = t < 0.55 ? foot.clone().lerp(middle, t / 0.55) : middle.clone().lerp(tip, (t - 0.55) / 0.45);
      const ring = new THREE.CylinderGeometry(0.05 - t * 0.027, 0.05 - t * 0.027, 0.03, 6);
      wood.push(ring.translate(p.x, p.y, p.z));
      if (t < 0.34) continue;
      for (let c = 0; c < 2; c++) {
        const at = p.clone().add(new THREE.Vector3((rand() - 0.5) * 0.7, (rand() - 0.5) * 0.3, (rand() - 0.5) * 0.7));
        cards.scatter(at, 0.85 + rand() * 0.4, p, 0.78 + rand() * 0.22, 0.4 + t * 1.4, rand);
      }
    }
  }
  return { height: 7, leaves: cards.build(), leaf: 'bamboo', wind: 1.5, wood: mergeGeometries(wood.map((g) => g.toNonIndexed()))!,
    bark: 0x9dae5a };
}

/** Round bush: cards on a dome. */
function roundBush(leafName: string, count: number, size: number, seed: number): Plant {
  const rand = lcg(seed);
  const cards = new Cards();
  const centre = new THREE.Vector3(0, 0.12, 0);
  const at = new THREE.Vector3();
  for (let i = 0; i < count; i++) {
    at.set(rand() - 0.5, rand() * 0.62 - 0.08, rand() - 0.5).normalize().multiplyScalar(0.5 + 0.5 * rand() ** 0.4);
    at.set(at.x * 0.62, Math.max(0.02, at.y * 0.72 + 0.12), at.z * 0.62);
    cards.scatter(at, size * (0.8 + rand() * 0.4), centre, 0.66 + at.y * 0.42 + rand() * 0.1, 0.25 * at.y, rand);
  }
  return { height: 1, leaves: cards.build(), leaf: leafName, wind: 1 };
}

/** Plants that stand on the ground as crossed cards: grass, flowers, reeds, ferns. */
function tuft(leafName: string, count: number, spread: number, width: number, height: number, lean: number, seed: number,
  wind: number): Plant {
  const rand = lcg(seed);
  const cards = new Cards();
  const centre = new THREE.Vector3(0, -1, 0);
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2 + rand() * 0.6;
    const d = Math.sqrt(rand()) * spread;
    const at = new THREE.Vector3(Math.cos(a) * d, -0.02, Math.sin(a) * d);
    const face = lean > 0.4 ? a + Math.PI / 2 : rand() * Math.PI;
    const right = new THREE.Vector3(Math.cos(face), 0, Math.sin(face)).multiplyScalar(width / 2);
    const h = height * (0.75 + rand() * 0.35);
    const up = new THREE.Vector3(Math.cos(a) * lean, 1, Math.sin(a) * lean).normalize().multiplyScalar(h / 2);
    cards.add(at, right, up, centre, 0.8 + rand() * 0.2, 1, true);
  }
  return { height, leaves: cards.build(), leaf: leafName, wind };
}

const PLANTS: Record<FloraKind, () => Plant> = {
  sakura: () => broadTree({
    height: 6.4, fork: 1.75, radius: 0.24, lean: 0.35, limbs: 6, spread: 2.7, rise: 2.1, cards: 620, cardSize: 1.02, leaf: 'sakura',
    bark: 0x5a4038, flat: 0.72,
  }, 11),
  maple: () => broadTree({
    height: 7, fork: 2.0, radius: 0.22, lean: 0.25, limbs: 6, spread: 2.5, rise: 2.7, cards: 600, cardSize: 1.0, leaf: 'maple',
    bark: 0x5c4a3e, flat: 0.62,
  }, 23),
  'green-tree': () => broadTree({
    height: 8, fork: 2.3, radius: 0.27, lean: -0.2, limbs: 6, spread: 2.6, rise: 3.2, cards: 640, cardSize: 1.12, leaf: 'green',
    bark: 0x6a5a48, flat: 0.8,
  }, 37),
  cedar, bamboo,
  bush: () => roundBush('bush', 84, 0.5, 3),
  azalea: () => roundBush('azalea', 84, 0.48, 5),
  hydrangea: () => roundBush('hydrangea', 70, 0.56, 7),
  camellia: () => roundBush('camellia', 80, 0.52, 9),
  fern: () => tuft('fern', 13, 0.08, 0.42, 0.85, 0.95, 13, 0.4),
  'grass-tuft': () => tuft('grass', 7, 0.28, 0.6, 0.5, 0.1, 15, 0.6),
  reeds: () => tuft('reeds', 9, 0.38, 0.75, 1.6, 0.06, 19, 0.9),
  flowers: () => tuft('flowers', 9, 0.42, 0.6, 0.55, 0.08, 21, 0.5),
  lavender: () => tuft('lavender', 9, 0.34, 0.6, 0.62, 0.12, 25, 0.5),
  ivy: () => {
    // Hangs on a wall: the wall is at -Z, the plant looks to +Z.
    const cards = new Cards();
    const rand = lcg(29);
    for (let i = 0; i < 7; i++) {
      const at = new THREE.Vector3((rand() - 0.5) * 1.1, 0.5 + (rand() - 0.5) * 0.2, 0.03 + i * 0.018);
      cards.add(
        at, new THREE.Vector3(0.45, 0, (rand() - 0.5) * 0.08), new THREE.Vector3(0, 0.5, -0.03), new THREE.Vector3(0, 0.3, -1), 0.8
          + rand() * 0.2,
        0.05,
      );
    }
    return { height: 1, leaves: cards.build(), leaf: 'ivy', wind: 0.3 };
  },
};

export const FLORA = Object.keys(PLANTS) as FloraKind[];

/** Model of a plant, with the same interface as a model file. */
export function createFlora(kind: FloraKind): ModelTemplate {
  const plant = PLANTS[kind]();
  const root = new THREE.Group();
  const leaves = new THREE.Mesh(plant.leaves, leafMaterial(plant.leaf, plant.wind));
  // Small plants on the ground give no shadow: it costs a draw call and is hard to see.
  leaves.castShadow = plant.height >= 1;
  leaves.receiveShadow = true;
  root.add(leaves);
  if (plant.wood) {
    const wood = new THREE.Mesh(plant.wood, barkMaterial(plant.bark ?? 0x6a5040));
    wood.castShadow = wood.receiveShadow = true;
    root.add(wood);
  }
  return {
    size: new THREE.Vector3(1, plant.height, 1),
    instantiate(fit) {
      const copy = root.clone();
      copy.scale.setScalar((typeof fit === 'number' ? fit : fit.y) / plant.height);
      return copy;
    },
  };
}
