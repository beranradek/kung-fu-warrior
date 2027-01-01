import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { ModelTemplate } from '../../../engine/view/index.ts';
import { embossed } from '../staticGeometry.ts';
import { getTexture } from '../textures.ts';
import { boxPart } from '../woodParts.ts';
import type { PartShape, WoodPart } from '../woodParts.ts';
import { lcg, paintTexture } from './noise.ts';

/**
 * Plain furniture of the open houses, made in code. Each piece fills a box of 1 x 1 x 1 m, so that `instantiate` fits it
 * exactly to the collider of the breakable. The name is the `material` of the breakable in the level.
 */
export type FurnitureKind = 'table' | 'stool' | 'shelf' | 'chest' | 'bed' | 'screen' | 'vase' | 'potion-chest';

type V3 = [number, number, number];

const OAK = 0xb07a48;
const OAK_DARK = 0x7c5230;
const IRON = 0x34343a;

interface Joined {
  geometry: THREE.BufferGeometry;
  wood: WoodPart[];
}

/** Collects boxes and turned parts in metres, with one colour each. It also keeps the list of real parts for the break. */
class Joinery {
  private readonly parts: THREE.BufferGeometry[] = [];
  readonly wood: WoodPart[] = [];
  private readonly rand = lcg(17);

  add(g: THREE.BufferGeometry, color: number, vary = 0.1): this {
    const c = new THREE.Color(color).multiplyScalar(1 + (this.rand() - 0.5) * 2 * vary);
    const count = g.getAttribute('position').count;
    const colors = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) c.toArray(colors, i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    this.parts.push(g.index ? g.toNonIndexed() : g);
    return this;
  }

  /** The next part of the break that is not a box: `size` is width, length (along Y before the turn) and thickness. */
  part(shape: PartShape, size: V3, at: V3, color: number, turn: V3 = [0, 0, 0]): this {
    this.wood.push({ shape, size, at, quat: new THREE.Quaternion().setFromEuler(new THREE.Euler(...turn, 'ZYX')), color });
    return this;
  }

  /** `at` is the centre. The long side takes the grain of the wood. */
  box(size: V3, at: V3, color = OAK, turn: V3 = [0, 0, 0]): this {
    const g = new THREE.BoxGeometry(...size);
    const p = g.getAttribute('position');
    const n = g.getAttribute('normal');
    const uv = g.getAttribute('uv');
    const long = size.indexOf(Math.max(...size));
    const shift = this.rand() * 3;
    for (let i = 0; i < p.count; i++) {
      const v: V3 = [p.getX(i), p.getY(i), p.getZ(i)];
      const flat = Math.abs(n.getX(i)) > 0.5 ? 0 : Math.abs(n.getY(i)) > 0.5 ? 1 : 2;
      const [a, b] = [0, 1, 2].filter((k) => k !== flat) as [number, number];
      const [along, across] = a === long ? [a, b] : [b, a];
      uv.setXY(i, v[across]! / 1.6 + shift, v[along]! / 1.6 + shift);
    }
    g.rotateX(turn[0]).rotateY(turn[1]).rotateZ(turn[2]).translate(...at);
    this.wood.push(boxPart(size, at, color, turn));
    return this.add(g, color);
  }

  build(size: V3): Joined {
    const g = mergeGeometries(this.parts)!;
    return { geometry: g.scale(1 / size[0], 1 / size[1], 1 / size[2]), wood: this.wood };
  }
}

function table(): Joined {
  const j = new Joinery();
  for (let i = 0; i < 4; i++) j.box([1.4, 0.05, 0.196], [0, 0.725, -0.3 + i * 0.2]);
  for (const x of [-0.6, 0.6]) {
    for (const z of [-0.31, 0.31]) j.box([0.08, 0.7, 0.08], [x, 0.35, z], OAK_DARK);
    j.box([0.05, 0.09, 0.56], [x, 0.63, 0], OAK_DARK);
  }
  for (const z of [-0.31, 0.31]) j.box([1.14, 0.09, 0.04], [0, 0.63, z], OAK_DARK);
  j.box([1.14, 0.05, 0.05], [0, 0.16, 0], OAK_DARK);
  return j.build([1.4, 0.75, 0.8]);
}

function stool(): Joined {
  const j = new Joinery();
  j.add(new THREE.CylinderGeometry(0.2, 0.19, 0.05, 20).translate(0, 0.425, 0), OAK);
  j.add(new THREE.CylinderGeometry(0.17, 0.18, 0.02, 20).translate(0, 0.455, 0), 0xa23a28);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.5;
    const leg = new THREE.CylinderGeometry(0.02, 0.026, 0.42, 8).rotateX(0.18).translate(0, 0.205, 0.14).rotateY(a);
    j.add(leg, OAK_DARK);
    j.part('rod', [0.046, 0.42, 0.046], [Math.sin(a) * 0.14, 0.205, Math.cos(a) * 0.14], OAK_DARK, [0.18, a, 0]);
  }
  for (const side of [0, Math.PI]) j.part('half', [0.4, 0.2, 0.05], [0, 0.43, 0], side === 0 ? 0xa23a28 : OAK, [Math.PI / 2, side, 0]);
  return j.build([0.42, 0.47, 0.42]);
}

function shelf(): Joined {
  const j = new Joinery();
  const rand = lcg(5);
  for (const x of [-0.57, 0.57]) j.box([0.05, 1.7, 0.38], [x, 0.85, 0], OAK_DARK);
  j.box([1.1, 1.62, 0.02], [0, 0.85, -0.18], OAK_DARK);
  for (const y of [0.1, 0.62, 1.12, 1.66]) j.box([1.12, 0.04, 0.38], [0, y, 0]);
  // Bowls, jars, books and rolls of paper.
  const pots = [0x3e6a78, 0xa8452e, 0xd8c8a4, 0x55683c];
  for (const [row, y] of [0.12, 0.64, 1.14].entries()) {
    for (let x = -0.46; x < 0.48; x += 0.14 + rand() * 0.07) {
      const kind = rand();
      if (row === 1 && kind < 0.6) {
        j.box([0.045, 0.2 + rand() * 0.07, 0.17], [x, y + 0.12, 0.02], pots[Math.floor(rand() * 4)]!, [0, 0, (rand() - 0.5) * 0.12]);
        x -= 0.09;
      } else if (kind < 0.55) {
        const h = 0.13 + rand() * 0.12;
        const jar = new THREE.LatheGeometry([[0.03, 0], [0.055, 0.25], [0.06, 0.6], [0.035, 0.85], [0.045, 1]].map(([r, t]) => (
          new THREE.Vector2(r, t! * h))), 14);
        j.add(jar.translate(x, y, 0.02), pots[Math.floor(rand() * 4)]!);
      } else {
        const bowl = new THREE.LatheGeometry([[0.03, 0], [0.06, 0.03], [0.075, 0.075],
          [0.06, 0.06]].map(([r, h]) => new THREE.Vector2(r, h)), 14);
        j.add(bowl.translate(x, y, 0.03), pots[Math.floor(rand() * 4)]!);
      }
    }
  }
  return j.build([1.19, 1.7, 0.4]);
}

function chest(): Joined {
  const j = new Joinery();
  // One block for the eye, boards for the break.
  j.box([0.92, 0.38, 0.5], [0, 0.21, 0]).wood.pop();
  for (const y of [0.085, 0.21, 0.335]) {
    for (const z of [-0.235, 0.235]) j.wood.push(boxPart([0.92, 0.12, 0.03], [0, y, z], OAK));
    for (const x of [-0.445, 0.445]) j.wood.push(boxPart([0.03, 0.12, 0.44], [x, y, 0], OAK));
  }
  for (const z of [-0.15, 0, 0.15]) j.wood.push(boxPart([0.9, 0.03, 0.145], [0, 0.04, z], OAK_DARK));
  for (let i = 0; i < 5; i++) {
    const a = (i / 4 - 0.5) * 2.2;
    j.box([0.94, 0.03, 0.14], [0, 0.4 + Math.cos(a) * 0.14, Math.sin(a) * 0.23], OAK, [a, 0, 0]);
  }
  for (const x of [-0.34, 0.34]) {
    j.box([0.05, 0.42, 0.53], [x, 0.21, 0], IRON).wood.pop();
    for (const z of [-0.26, 0.26]) j.wood.push(boxPart([0.05, 0.42, 0.01], [x, 0.21, z], IRON));
    for (let i = 0; i < 5; i++) {
      const a = (i / 4 - 0.5) * 2.2;
      j.box([0.05, 0.034, 0.145], [x, 0.408 + Math.cos(a) * 0.14, Math.sin(a) * 0.235], IRON, [a, 0, 0]);
    }
  }
  j.box([0.12, 0.13, 0.03], [0, 0.38, 0.26], 0xb08a3c);
  return j.build([0.95, 0.57, 0.55]);
}

/** Chest with a potion: more iron than on the chest of a house, red lacquer on the lid and the picture of a bottle on the front. */
function potionChest(): Joined {
  const j = new Joinery();
  const [red, brass, jade] = [0x9c2b1f, 0xc79a44, 0x4fb98a];
  for (const [i, y] of [0.1, 0.225, 0.35].entries()) {
    for (const z of [-0.265, 0.265]) j.box([0.92, 0.12, 0.03], [0, y, z], OAK);
    for (const x of [-0.455, 0.455]) j.box([0.03, 0.12, 0.5], [x, y, 0], i === 1 ? OAK_DARK : OAK);
  }
  j.box([0.98, 0.05, 0.6], [0, 0.025, 0], OAK_DARK);
  j.box([0.96, 0.045, 0.58], [0, 0.425, 0], OAK_DARK);
  // Round lid of eight planks, with a closed end at each side.
  const [planks, rise] = [8, 0.165];
  for (let i = 0; i < planks; i++) {
    const a = ((i + 0.5) / planks - 0.5) * Math.PI;
    j.box([0.94, 0.03, 0.118], [0, 0.44 + Math.cos(a) * rise * 0.92, Math.sin(a) * 0.262], red, [Math.atan2(Math.sin(a) * rise,
      Math.cos(a) * 0.27), 0, 0]);
  }
  const end = new THREE.CylinderGeometry(1, 1, 1, 20, 1, false, 0, Math.PI).rotateZ(Math.PI / 2).rotateX(Math.PI);
  end.computeBoundingBox();
  for (const x of [-0.45, 0.45]) {
    const g = end.clone().scale(0.03, 1, 1);
    // The half disc looks up: its flat side is on the rim.
    if (end.boundingBox!.max.y < 0.5) g.rotateX(Math.PI);
    j.add(g.scale(1, rise * 0.9, 0.262).translate(x, 0.44, 0), OAK_DARK);
    j.part('half', [0.52, 0.16, 0.03], [x, 0.44, 0], OAK_DARK, [0, Math.PI / 2, 0]);
  }
  for (const x of [-0.36, 0.36]) {
    for (const z of [-0.285, 0.285]) j.box([0.06, 0.4, 0.018], [x, 0.23, z], IRON);
    for (let i = 0; i < planks; i++) {
      const a = ((i + 0.5) / planks - 0.5) * Math.PI;
      j.box([0.06, 0.022, 0.125], [x, 0.448 + Math.cos(a) * rise, Math.sin(a) * 0.278], IRON,
        [Math.atan2(Math.sin(a) * rise, Math.cos(a) * 0.27), 0, 0]);
    }
    for (const y of [0.08, 0.2, 0.32]) {
      for (const z of [-0.296, 0.296]) j.add(new THREE.SphereGeometry(0.014, 8, 6).translate(x, y, z), brass, 0);
    }
  }
  // Brass plate with a jade bottle, on the front and on the back.
  for (const side of [-1, 1]) {
    const flat = (g: THREE.BufferGeometry, color: number, y: number, z: number): unknown => j.add(g.translate(0, y, side * z), color, 0);
    flat(new THREE.CylinderGeometry(0.135, 0.135, 0.02, 28).rotateX(Math.PI / 2), brass, 0.25, 0.288);
    flat(new THREE.CylinderGeometry(0.115, 0.115, 0.012, 28).rotateX(Math.PI / 2), 0x3a1712, 0.25, 0.296);
    flat(new THREE.SphereGeometry(0.058, 16, 12).scale(1, 1, 0.35), jade, 0.225, 0.302);
    flat(new THREE.CylinderGeometry(0.02, 0.026, 0.07, 12).scale(1, 1, 0.5), jade, 0.29, 0.302);
    flat(new THREE.BoxGeometry(0.056, 0.018, 0.02), brass, 0.327, 0.303);
  }
  return j.build([1, 0.62, 0.6]);
}

function bed(): Joined {
  const j = new Joinery();
  for (const x of [-0.95, 0.95]) {
    for (const z of [-0.45, 0.45]) j.box([0.08, x < 0 ? 0.8 : 0.5, 0.08], [x, x < 0 ? 0.4 : 0.25, z], OAK_DARK);
  }
  j.box([0.04, 0.4, 0.84], [-0.95, 0.52, 0]).box([0.04, 0.2, 0.84], [0.95, 0.34, 0]);
  for (const z of [-0.46, 0.46]) j.box([1.86, 0.14, 0.04], [0, 0.27, z]);
  // Mattress, folded cover and pillow: soft blocks.
  const soft = (size: V3, at: V3, color: number): void => {
    const g = new THREE.SphereGeometry(0.5, 18, 12);
    const p = g.getAttribute('position');
    for (let i = 0; i < p.count; i++) {
      const c = (v: number): number => Math.sign(v) * Math.min(0.5, Math.abs(v) ** 0.35 * 0.62);
      p.setXYZ(i, c(p.getX(i)) * size[0], c(p.getY(i)) * size[1], c(p.getZ(i)) * size[2]);
    }
    g.computeVertexNormals();
    j.add(g.translate(...at), color, 0.02).part('soft', size, at, color);
  };
  soft([1.84, 0.18, 0.86], [0, 0.37, 0], 0xd8ccb2);
  soft([1.25, 0.12, 0.92], [0.28, 0.44, 0], 0x35566e);
  soft([0.16, 0.13, 0.93], [-0.3, 0.45, 0], 0xc9b98f);
  soft([0.36, 0.14, 0.62], [-0.7, 0.49, 0], 0xf0e8d6);
  return j.build([1.98, 0.8, 0.98]);
}

/** Folding screen: three frames with painted paper. The painting is a separate mesh. */
function screenFrame(): Joined {
  const j = new Joinery();
  for (const [i, turn] of SCREEN_LEAVES.entries()) {
    const put = (size: V3, x: number, y: number): void => {
      j.box(size, [x * Math.cos(turn) + (i - 1) * 0.53, y, -x * Math.sin(turn)], 0x33221a, [0, turn, 0]);
    };
    for (const x of [-0.26, 0.26]) put([0.03, 1.6, 0.03], x, 0.8);
    for (const y of [0.1, 1.58]) put([0.52, 0.04, 0.03], 0, y);
  }
  return j.build(SCREEN_SIZE);
}

const SCREEN_LEAVES = [0.35, -0.35, 0.35];
const SCREEN_SIZE: V3 = [1.62, 1.6, 0.24];

function screenPaper(): THREE.BufferGeometry {
  const out = SCREEN_LEAVES.map((turn, i) => {
    const g = new THREE.PlaneGeometry(0.5, 1.46);
    const uv = g.getAttribute('uv');
    for (let k = 0; k < uv.count; k++) uv.setX(k, (uv.getX(k) + i) / 3);
    return g.translate(0, 0.84, 0).rotateY(turn).translate((i - 1) * 0.53, 0, 0);
  });
  return mergeGeometries(out)!.scale(1 / SCREEN_SIZE[0], 1 / SCREEN_SIZE[1], 1 / SCREEN_SIZE[2]);
}

/** Ink painting: hills in mist, a branch with blossoms, a red sun. */
function screenPainting(): THREE.CanvasTexture {
  return paintTexture(768, 512, (g) => {
    const rand = lcg(77);
    g.fillStyle = '#ecdfc0';
    g.fillRect(0, 0, 768, 512);
    g.fillStyle = '#c4553a';
    g.beginPath();
    g.arc(540, 130, 46, 0, 7);
    g.fill();
    for (let layer = 0; layer < 4; layer++) {
      const base = 300 + layer * 52;
      const fill = g.createLinearGradient(0, base - 110, 0, base + 60);
      fill.addColorStop(0, `rgba(62,84,88,${0.28 + layer * 0.14})`);
      fill.addColorStop(1, 'rgba(236,223,192,0)');
      g.fillStyle = fill;
      g.beginPath();
      g.moveTo(0, 512);
      for (let x = 0; x <= 768; x += 8) {
        g.lineTo(x, base - 60 * Math.abs(Math.sin(x * 0.006 + layer * 1.9)) - 34 * Math.abs(Math.sin(x * 0.017 + layer)));
      }
      g.lineTo(768, 512);
      g.fill();
    }
    g.strokeStyle = '#33261f';
    g.lineCap = 'round';
    let [x, y] = [-10, 60];
    for (let i = 0; i < 16; i++) {
      g.lineWidth = 13 - i * 0.75;
      g.beginPath();
      g.moveTo(x, y);
      x += 24;
      y += Math.sin(i * 0.9) * 12 + 4;
      g.lineTo(x, y);
      g.stroke();
      for (let k = 0; k < 5; k++) {
        const [bx, by] = [x + (rand() - 0.5) * 70, y + (rand() - 0.5) * 60];
        g.fillStyle = `rgba(${205 + rand() * 40}, ${100 + rand() * 60}, ${120 + rand() * 50}, 0.9)`;
        g.beginPath();
        g.arc(bx, by, 4 + rand() * 5, 0, 7);
        g.fill();
      }
    }
  });
}

/** Tall vase with three branches of blossoms. */
function vase(): Joined {
  const j = new Joinery();
  const profile = [[0.05, 0], [0.09, 0.02], [0.15, 0.16], [0.15, 0.25], [0.08, 0.38], [0.055, 0.44], [0.075, 0.48], [0.055, 0.47]];
  const body = new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), 24);
  j.add(body, 0x2d5f73, 0);
  for (const y of [0.13, 0.28]) {
    j.add(new THREE.TorusGeometry(y < 0.2 ? 0.143 : 0.142, 0.007, 6, 28).rotateX(Math.PI / 2).translate(0, y, 0), 0xe6d9b8, 0);
  }
  const rand = lcg(9);
  for (let i = 0; i < 3; i++) {
    const lean = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(0.2 + rand() * 0.18, (i / 3) * 6.28 + 0.4, 0, 'YXZ'));
    j.add(new THREE.CylinderGeometry(0.004, 0.008, 0.45, 5).translate(0, 0.22, 0).applyMatrix4(lean).translate(0, 0.42, 0), 0x4a3224);
    for (let k = 0; k < 9; k++) {
      const flower = new THREE.IcosahedronGeometry(0.014 + rand() * 0.016, 0);
      flower.translate((rand() - 0.5) * 0.07, 0.12 + k * 0.035, (rand() - 0.5) * 0.07).applyMatrix4(lean).translate(0, 0.42, 0);
      j.add(flower, k % 3 === 0 ? 0xfbe3ea : 0xe88aa6);
    }
  }
  return j.build([0.32, 0.9, 0.32]);
}

const MAKERS: Record<FurnitureKind, () => Joined> = {
  table, stool, shelf, chest, bed, screen: screenFrame, vase,
  'potion-chest': potionChest,
};

export const FURNITURE = Object.keys(MAKERS) as FurnitureKind[];

/** Pieces that fill their box exactly, in place of keeping the proportions at the height of the box. */
export const FILLS_BOX: ReadonlySet<string> = new Set<string>(['crate', ...FURNITURE]);

const made = new Map<FurnitureKind, Joined>();

function joined(kind: FurnitureKind): Joined {
  const known = made.get(kind) ?? MAKERS[kind]();
  made.set(kind, known);
  return known;
}

/** Real parts of a piece of furniture in metres, for the break (`woodwork.ts`). The origin is the middle of its bottom. */
export const furnitureParts = (kind: FurnitureKind): readonly WoodPart[] => joined(kind).wood;

export function createFurniture(kind: FurnitureKind): ModelTemplate {
  const plain = kind === 'vase';
  const material = new THREE.MeshStandardNodeMaterial({
    vertexColors: true, roughness: plain ? 0.3 : 0.7, map: plain ? null : getTexture('wood') ?? null,
  });
  if (!plain) embossed(material, 'wood', 0);
  const root = new THREE.Group();
  root.add(new THREE.Mesh(joined(kind).geometry, material));
  if (kind === 'screen') {
    root.add(new THREE.Mesh(screenPaper(),
      new THREE.MeshStandardMaterial({ map: screenPainting(), roughness: 0.9, side: THREE.DoubleSide })));
  }
  for (const mesh of root.children) mesh.castShadow = mesh.receiveShadow = true;
  return {
    size: new THREE.Vector3(1, 1, 1),
    instantiate(fit) {
      const copy = root.clone();
      if (typeof fit === 'number') copy.scale.setScalar(fit);
      else copy.scale.copy(fit);
      return copy;
    },
  };
}
