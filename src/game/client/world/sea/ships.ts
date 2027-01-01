import * as THREE from 'three/webgpu';
import { attribute, color, max, normalWorld, uniform, vec3 } from 'three/tsl';
import type { EnvironmentDef, SeaDef } from '../../../sim/index.ts';
import { daylight, farMaterial } from './air.ts';
import { seabedHeight, WATER } from './seabed.ts';
import { Solids } from './solid.ts';

/** Measures of a boat in metres; `sails`: place of each mast along the hull (-1 stern, 1 bow), height and width of its sail. */
interface Boat { length: number; beam: number; side: number; draught: number; hull: number; rim: number; sails: [number, number, number][];
  cloth: number; cabin?: boolean }

const FISHING: Boat = {
  length: 7.5, beam: 2.3, side: 0.75, draught: 0.55, hull: 0x5a3c26, rim: 0x8a6a46, sails: [[0.12, 6.2, 3.1]], cloth: 0xb0603a,
};
const JUNK: Boat = {
  length: 23, beam: 6.2, side: 1.9, draught: 1.5, hull: 0x4b3022, rim: 0xa04a2c, cabin: true,
  sails: [[0.62, 9.5, 5], [0.05, 15, 8.4], [-0.66, 8, 4]], cloth: 0xd8bd8a,
};

/** Hull from cross-sections, higher at the two ends; a flat deck inside. The water line is at y = 0, the bow is at +Z. */
function addHull(solids: Solids, { length, beam, side, draught, hull, rim }: Boat): void {
  const stations = 14;
  const ribs = 7;
  const point = (i: number, k: number): [number, number, number] => {
    const t = (i / stations) * 2 - 1;
    const wide = (beam / 2) * Math.sqrt(Math.max(0, 1 - Math.abs(t) ** (t > 0 ? 2.6 : 5))) + 0.03;
    const top = side * (1 + (t > 0 ? 1.0 * t * t : 1.25 * t * t));
    const a = (k / ribs) * Math.PI;
    const low = -draught * (1 - 0.75 * Math.abs(t) ** 3);
    return [-Math.cos(a) * wide, top - Math.sin(a) ** 0.55 * (top - low), (t * length) / 2];
  };
  const sheet = (at: (i: number, k: number) => [number, number, number], across: number, hex: number): void => {
    const points: number[] = [];
    const index: number[] = [];
    for (let i = 0; i <= stations; i++) for (let k = 0; k <= across; k++) points.push(...at(i, k));
    for (let i = 0; i < stations; i++) {
      for (let k = 0; k < across; k++) {
        const a = i * (across + 1) + k;
        index.push(a, a + across + 1, a + 1, a + 1, a + across + 1, a + across + 2);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
    g.setIndex(index);
    g.computeVertexNormals();
    solids.add(g, hex);
  };
  sheet(point, ribs, hull);
  const deck = side * 0.55;
  sheet((i, k) => {
    const [x, top, z] = point(i, k === 0 ? ribs : 0);
    return [x * 0.97, Math.max(deck, top - side * 0.5), z];
  }, 1, 0x9a7a54);
  // Rail on the two sides.
  for (const k of [0, ribs]) {
    for (let i = 0; i < stations; i++) {
      const [a, b] = [new THREE.Vector3(...point(i, k)), new THREE.Vector3(...point(i + 1, k))];
      const way = b.clone().sub(a);
      solids.box(a.clone().lerp(b, 0.5).toArray(), [beam * 0.045, side * 0.16, way.length() * 1.05], rim,
        [-Math.asin(way.y / way.length()), Math.atan2(way.x, way.z), 0]);
    }
  }
}

/** Sail with battens, as on the coasts of the east: it swells between its thin poles. */
function addSail(solids: Solids, boat: Boat, [place, height, width]: [number, number, number]): void {
  const z = (place * boat.length) / 2;
  const foot = boat.side * 0.8;
  solids.round([0, foot - 0.3, z], boat.length * 0.009 + 0.04, boat.length * 0.005 + 0.02, height * 1.12, 6, 0x4a3524);
  const panels = 6;
  const at = (i: number, k: number): [number, number, number] => {
    const v = i / (panels * 2);
    const u = k / 4;
    // The back edge goes up in a curve; the top is cut at an angle.
    const reach = width * (0.86 + 0.2 * Math.sin(v * 2.4)) * (1 - 0.25 * v ** 4);
    const belly = Math.sin(u * Math.PI) * 0.1 * width * (0.75 + 0.35 * (i % 2));
    return [0.12 + belly, foot + 0.5 + height * 0.98 * v + (u - 0.3) * -0.16 * width * v, z + (0.26 - u) * reach];
  };
  const points: number[] = [];
  const index: number[] = [];
  for (let i = 0; i <= panels * 2; i++) for (let k = 0; k <= 4; k++) points.push(...at(i, k));
  for (let i = 0; i < panels * 2; i++) {
    for (let k = 0; k < 4; k++) {
      const a = i * 5 + k;
      index.push(a, a + 1, a + 5, a + 1, a + 6, a + 5);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  solids.add(g, boat.cloth);
  for (let i = 0; i <= panels; i++) {
    const [a, b] = [new THREE.Vector3(...at(i * 2, 0)), new THREE.Vector3(...at(i * 2, 4))];
    const way = b.clone().sub(a);
    solids.box([0.1, (a.y + b.y) / 2, (a.z + b.z) / 2], [0.05, width * 0.016 + 0.03, way.length()], 0x5a3a24,
      [-Math.asin(way.y / way.length()), Math.atan2(0, way.z), 0]);
  }
}

function boatGeometry(boat: Boat): THREE.BufferGeometry {
  const solids = new Solids();
  addHull(solids, boat);
  for (const sail of boat.sails) addSail(solids, boat, sail);
  if (boat.cabin) solids.house([0, boat.side * 1.1, -boat.length * 0.36], [boat.beam * 0.6, 2, boat.length * 0.16], 0, 0x7a5236, 0x3f4650);
  return solids.merge();
}

/** Place of a boat in the bay; `cruise` = radius of its slow round in metres, without it the boat lies at anchor. */
interface Berth { boat: 'fishing' | 'junk'; x: number; z: number; yaw: number; cruise?: number }

const BERTHS: Berth[] = [
  { boat: 'junk', x: -290, z: 55, yaw: 0.4, cruise: 46 }, { boat: 'junk', x: -520, z: -130, yaw: 2.1, cruise: 70 },
  { boat: 'junk', x: -190, z: -330, yaw: 4, cruise: 52 }, { boat: 'junk', x: 290, z: -90, yaw: 1, cruise: 40 },
  { boat: 'junk', x: -900, z: 90, yaw: 1.2, cruise: 160 },
  // At the pier and on the sand beside it.
  { boat: 'fishing', x: -101, z: 47.6, yaw: 1.44 }, { boat: 'fishing', x: -130.6, z: 52, yaw: 0.1 },
  { boat: 'fishing', x: -121.5, z: 44, yaw: 0.15 },
  { boat: 'fishing', x: -84, z: 62, yaw: 2.3 }, { boat: 'fishing', x: -71, z: 20, yaw: 0.8 },
  // In the bay.
  { boat: 'fishing', x: -158, z: 20, yaw: 0.9, cruise: 14 }, { boat: 'fishing', x: -190, z: 70, yaw: 2.4 },
  { boat: 'fishing', x: -236, z: -70, yaw: 5.2, cruise: 22 }, { boat: 'fishing', x: -140, z: -110, yaw: 1.1 },
  { boat: 'fishing', x: 62, z: 84, yaw: 1.9 }, { boat: 'fishing', x: 47, z: 62, yaw: 2.6 }, { boat: 'fishing', x: -40, z: 104, yaw: 0.5 },
  { boat: 'fishing', x: 120, z: 30, yaw: 3.4 }, { boat: 'fishing', x: 150, z: -40, yaw: 0.2, cruise: 16 },
  { boat: 'fishing', x: 26, z: 178, yaw: 4 },
];
/** Speed of a boat under sail (metres per second). */
const KNOTS = { fishing: 0.9, junk: 1.7 };

/** All boats of the bay: two meshes of instances. Where the tide is out, a boat lies on the sand, on its side. */
export class Ships {
  readonly object = new THREE.Group();
  private readonly fleets: { mesh: THREE.InstancedMesh; berths: (Berth & { ground: number })[]; kind: Berth['boat'] }[] = [];
  private readonly matrix = new THREE.Matrix4();
  private readonly turn = new THREE.Quaternion();
  private readonly euler = new THREE.Euler();
  private readonly at = new THREE.Vector3();
  private readonly size = new THREE.Vector3(1, 1, 1);

  constructor(def: SeaDef, env: EnvironmentDef) {
    const light = daylight(env);
    // The boats turn, so their light is worked out for each pixel; a sail also lets some light through.
    const direct = max(normalWorld.dot(uniform(light.dir)), 0).mul(0.85).add(0.12);
    const day = vec3(light.sun.r, light.sun.g, light.sun.b).mul(direct)
      .add(color(light.air).mul(normalWorld.y.mul(0.4).add(0.6)));
    for (const [kind, boat] of [['fishing', FISHING], ['junk', JUNK]] as const) {
      const berths = BERTHS.filter((b) => b.boat === kind).map((b) => ({ ...b, ground: seabedHeight(def, b.x, b.z) }));
      const material = farMaterial(env, attribute<'vec3'>('color', 'vec3').mul(day));
      material.side = THREE.DoubleSide;
      const mesh = new THREE.InstancedMesh(boatGeometry(boat), material, berths.length);
      mesh.frustumCulled = false;
      this.fleets.push({ mesh, berths, kind });
      this.object.add(mesh);
    }
    this.object.position.y = def.y;
    this.update(0);
  }

  update(time: number): void {
    for (const { mesh, berths, kind } of this.fleets) {
      const draught = (kind === 'junk' ? JUNK : FISHING).draught;
      berths.forEach((berth, i) => {
        const { x, z, yaw, ground, cruise } = berth;
        const aground = ground > WATER - draught;
        const wave = kind === 'junk' ? 0.55 : 1;
        if (aground) {
          this.euler.set(0.02, yaw, (i % 2 ? 1 : -1) * 0.24, 'YXZ');
          this.at.set(x, ground + draught * 0.82, z);
        } else {
          const a = cruise ? yaw + (time * KNOTS[kind]) / cruise : 0;
          this.at.set(x + (cruise ? Math.cos(a) * cruise : 0), WATER + Math.sin(time * 0.9 + i * 2) * 0.1 * wave,
            z + (cruise ? Math.sin(a) * cruise : 0));
          // The bow (+Z) looks along the way; at anchor it swings a little.
          const course = cruise ? -a : yaw + Math.sin(time * 0.11 + i) * 0.12;
          this.euler.set(Math.sin(time * 0.8 + i * 1.3) * 0.035 * wave, course,
            Math.sin(time * 0.63 + i * 2.1) * 0.06 * wave + (cruise ? 0.05 : 0), 'YXZ');
        }
        mesh.setMatrixAt(i, this.matrix.compose(this.at, this.turn.setFromEuler(this.euler), this.size));
      });
      mesh.instanceMatrix.needsUpdate = true;
    }
  }
}
