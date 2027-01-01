import * as THREE from 'three/webgpu';

/** Places on the sleeve along the arm, in metres from the wrist. The cloth in front of the edge belongs to the hand (`heroHand.ts`). */
const EDGE = 0.13;
const ELBOW = 0.27;
const END = 0.72;
/** Half width of the zone where the sleeve bends at the elbow. */
const BEND = 0.075;
/** The edge hangs and swings: to here the cloth is loose, and so far it can go to the side. */
const LOOSE = 0.2;
const SWING = 0.016;
const DOWN = new THREE.Vector3(0, -1, 0);
const AROUND = 40;

const smoothstep = (a: number, b: number, v: number): number => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Radius of the sleeve at `s` along the arm: a wide edge, slimmer over the forearm, wide again at the upper arm. */
function radius(s: number): number {
  return 0.06 - 0.005 * smoothstep(EDGE, 0.19, s) + 0.032 * smoothstep(0.2, 0.5, s);
}

/** Height of the folds of the cloth at the angle `a` and the place `s`: long ones from the edge, short ones across at the elbow. */
function fold(a: number, s: number, seed: number): number {
  const wave = (n: number, z: number, p: number): number => Math.sin(a * n + s * z + p * seed);
  const long = wave(3, 9, 1.3) * 0.5 + wave(5, -14, 2.1) * 0.35 + wave(8, 6, 0.7) * 0.25;
  const across = Math.sin(s * 150 + Math.sin(a + seed) * 2.6 + Math.sin(a * 2 - seed) * 1.2);
  const atElbow = Math.exp(-(((s - ELBOW) / 0.075) ** 2));
  return long * 0.0055 * (1 - 0.5 * atElbow) + across * 0.0062 * atElbow + wave(2, 38, 1.9) * 0.003;
}

/** The sleeve around the axis -Y, the wrist at the origin: cloth outside, rim, and a lining a little way in. */
function sleeveGeometry(seed: number): THREE.BufferGeometry {
  // Rows of points: [place along the arm, step inward from the surface, lightness].
  const rows: [number, number, number][] = [
    [EDGE + 0.07, 0.007, 0.28], [EDGE + 0.03, 0.006, 0.45], [EDGE + 0.004, 0.0045, 0.8],
    [EDGE - 0.001, 0.002, 1.7], [EDGE, 0, 1.9], [EDGE + 0.006, -0.0012, 1.9], [EDGE + 0.0115, -0.001, 1.6], [EDGE + 0.013, 0.0006, 0.75],
  ];
  for (let s = EDGE + 0.02; s < END; s += s < 0.4 ? 0.0085 : 0.03) rows.push([s, 0, 1]);
  const position: number[] = [];
  const color: number[] = [];
  const skinIndex: number[] = [];
  const skinWeight: number[] = [];
  const index: number[] = [];
  rows.forEach(([s, inward, light], r) => {
    for (let i = 0; i <= AROUND; i++) {
      const a = (i / AROUND) * Math.PI * 2;
      const height = fold(a, s, seed);
      const d = radius(s) - inward + height;
      position.push(Math.sin(a) * d, -s, Math.cos(a) * d * 1.08);
      // The valleys of the folds are darker.
      const shade = light * (1 + Math.max(-0.45, Math.min(0.35, height * 62)));
      color.push(shade, shade, shade);
      // Bones: forearm, upper arm, edge.
      const upper = smoothstep(ELBOW - BEND, ELBOW + BEND, s);
      const edge = 1 - smoothstep(EDGE, LOOSE, s);
      skinIndex.push(0, 1, 2, 0);
      skinWeight.push((1 - upper) * (1 - edge), upper * (1 - edge), edge, 0);
      if (r === 0 || i === AROUND) continue;
      const v = r * (AROUND + 1) + i;
      const below = v - AROUND - 1;
      index.push(below, v, below + 1, v, v + 1, below + 1);
    }
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndex, 4));
  geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeight, 4));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  // The first and the last point of a row are at the same place: one normal for the two.
  const normal = geometry.getAttribute('normal');
  const n = new THREE.Vector3();
  for (let r = 0; r < rows.length; r++) {
    const first = r * (AROUND + 1);
    n.fromBufferAttribute(normal, first).add(new THREE.Vector3().fromBufferAttribute(normal, first + AROUND)).normalize();
    for (const v of [first, first + AROUND]) normal.setXYZ(v, n.x, n.y, n.z);
  }
  return geometry;
}

/**
 * Sleeve of the first-person view. It goes from the forearm around the elbow to the shoulder below the picture, bends at the elbow,
 * and its edge hangs down and comes after the arm. All places are in the space of the parent of `mesh`.
 */
export class Sleeve {
  readonly mesh: THREE.SkinnedMesh;
  private readonly fore = new THREE.Bone();
  private readonly upper = new THREE.Bone();
  private readonly edge = new THREE.Bone();
  private readonly shoulder: THREE.Vector3;
  private readonly lastWrist = new THREE.Vector3();
  private readonly swing = new THREE.Vector3();
  private readonly v = new THREE.Vector3();
  private readonly q = new THREE.Quaternion();
  private started = false;

  constructor(material: THREE.Material, shoulder: THREE.Vector3, seed: number) {
    this.shoulder = shoulder;
    this.mesh = new THREE.SkinnedMesh(sleeveGeometry(seed), material);
    this.mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 2);
    this.upper.position.y = -ELBOW;
    this.fore.add(this.upper, this.edge);
    this.mesh.add(this.fore);
    this.mesh.updateMatrixWorld(true);
    this.mesh.bind(new THREE.Skeleton([this.fore, this.upper, this.edge]), this.mesh.matrixWorld);
  }

  /** `wrist` is the place of the wrist, `elbow` the direction from it to the elbow, `down` the direction of the weight; `dt` in seconds. */
  update(wrist: THREE.Vector3, elbow: THREE.Vector3, down: THREE.Vector3, dt: number): void {
    const { fore, upper, edge, v, q, swing } = this;
    fore.position.copy(wrist);
    fore.quaternion.setFromUnitVectors(DOWN, v.copy(elbow).normalize());
    // Upper arm: from the elbow to the shoulder, in the frame of the forearm.
    v.multiplyScalar(ELBOW).add(wrist).sub(this.shoulder).negate().normalize();
    upper.quaternion.setFromUnitVectors(DOWN, v.applyQuaternion(q.copy(fore.quaternion).invert()));
    if (!this.started) this.lastWrist.copy(wrist);
    this.started = true;
    if (dt > 0) {
      // The edge stays behind a fast arm and hangs to the ground.
      v.copy(wrist).sub(this.lastWrist).multiplyScalar(-0.012 / dt).addScaledVector(down, SWING * 0.55).clampLength(0, SWING);
      swing.lerp(v, 1 - Math.exp(-dt * 16));
      this.lastWrist.copy(wrist);
    }
    edge.position.copy(swing).applyQuaternion(q);
  }
}
