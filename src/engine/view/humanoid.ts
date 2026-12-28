import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/** Bone names follow the common humanoid naming (Hips, Spine, LeftArm...), so that clips map to imported rigs with small effort. */
export const HUMANOID_BONES = [
  'Hips', 'Spine', 'Head',
  'LeftArm', 'LeftForeArm', 'RightArm', 'RightForeArm',
  'LeftUpLeg', 'LeftLeg', 'RightUpLeg', 'RightLeg',
] as const;
export type HumanoidBone = (typeof HUMANOID_BONES)[number];

export interface HumanoidPalette {
  skin: number;
  cloth: number;
  trim: number;
  hat: number;
  weapon: number;
}

interface BoneSpec {
  parent?: HumanoidBone;
  /** Rest position in model space (metres). The model stands on y = 0 and faces +Z. */
  pos: [number, number, number];
}

const SKELETON: Record<HumanoidBone, BoneSpec> = {
  Hips: { pos: [0, 0.95, 0] },
  Spine: { parent: 'Hips', pos: [0, 1.07, 0] },
  Head: { parent: 'Spine', pos: [0, 1.58, 0] },
  LeftArm: { parent: 'Spine', pos: [0.27, 1.49, 0] },
  LeftForeArm: { parent: 'LeftArm', pos: [0.27, 1.19, 0] },
  RightArm: { parent: 'Spine', pos: [-0.27, 1.49, 0] },
  RightForeArm: { parent: 'RightArm', pos: [-0.27, 1.19, 0] },
  LeftUpLeg: { parent: 'Hips', pos: [0.11, 0.9, 0] },
  LeftLeg: { parent: 'LeftUpLeg', pos: [0.11, 0.45, 0] },
  RightUpLeg: { parent: 'Hips', pos: [-0.11, 0.9, 0] },
  RightLeg: { parent: 'RightUpLeg', pos: [-0.11, 0.45, 0] },
};

interface PartSpec {
  bone: HumanoidBone;
  geometry: THREE.BufferGeometry;
  center: [number, number, number];
  color: keyof HumanoidPalette;
}

const box = (x: number, y: number, z: number): THREE.BufferGeometry => new THREE.BoxGeometry(x, y, z);

function parts(): PartSpec[] {
  const out: PartSpec[] = [
    { bone: 'Hips', geometry: box(0.36, 0.22, 0.22), center: [0, 0.93, 0], color: 'trim' },
    { bone: 'Spine', geometry: box(0.42, 0.5, 0.24), center: [0, 1.29, 0], color: 'cloth' },
    { bone: 'Head', geometry: box(0.2, 0.25, 0.22), center: [0, 1.71, 0], color: 'skin' },
    { bone: 'Head', geometry: new THREE.ConeGeometry(0.36, 0.16, 12), center: [0, 1.88, 0], color: 'hat' },
    // Eyes and belt knot show which side is the front.
    { bone: 'Head', geometry: box(0.045, 0.03, 0.02), center: [0.05, 1.74, 0.112], color: 'trim' },
    { bone: 'Head', geometry: box(0.045, 0.03, 0.02), center: [-0.05, 1.74, 0.112], color: 'trim' },
    { bone: 'Hips', geometry: box(0.1, 0.12, 0.04), center: [0.06, 0.97, 0.125], color: 'hat' },
    { bone: 'RightForeArm', geometry: box(0.05, 0.05, 1.5), center: [-0.27, 0.93, 0.3], color: 'weapon' },
  ];
  for (const [side, x] of [['Left', 1], ['Right', -1]] as const) {
    out.push(
      { bone: `${side}Arm`, geometry: box(0.12, 0.32, 0.12), center: [0.27 * x, 1.34, 0], color: 'cloth' },
      { bone: `${side}ForeArm`, geometry: box(0.1, 0.3, 0.1), center: [0.27 * x, 1.04, 0], color: 'skin' },
      { bone: `${side}UpLeg`, geometry: box(0.16, 0.46, 0.17), center: [0.11 * x, 0.675, 0], color: 'cloth' },
      { bone: `${side}Leg`, geometry: box(0.13, 0.45, 0.14), center: [0.11 * x, 0.225, 0.0], color: 'trim' },
    );
  }
  return out;
}

/** Builds one geometry for the whole body. Each part is rigidly bound to one bone (weight 1), so the body is one draw call. */
function buildGeometry(palette: HumanoidPalette): THREE.BufferGeometry {
  const color = new THREE.Color();
  const geometries = parts().map((part) => {
    const g = part.geometry;
    g.translate(...part.center);
    const count = g.getAttribute('position').count;
    const boneIndex = HUMANOID_BONES.indexOf(part.bone);
    const skinIndex = new Uint16Array(count * 4);
    const skinWeight = new Float32Array(count * 4);
    const colors = new Float32Array(count * 3);
    color.setHex(palette[part.color]);
    for (let i = 0; i < count; i++) {
      skinIndex[i * 4] = boneIndex;
      skinWeight[i * 4] = 1;
      colors.set([color.r, color.g, color.b], i * 3);
    }
    g.setAttribute('skinIndex', new THREE.BufferAttribute(skinIndex, 4));
    g.setAttribute('skinWeight', new THREE.BufferAttribute(skinWeight, 4));
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    return g;
  });
  const merged = mergeGeometries(geometries, false);
  if (!merged) throw new Error('Humanoid geometry merge failed');
  for (const g of geometries) g.dispose();
  return merged;
}

function buildSkeleton(): { root: THREE.Bone; skeleton: THREE.Skeleton } {
  const bones = new Map<HumanoidBone, THREE.Bone>();
  for (const name of HUMANOID_BONES) {
    const spec = SKELETON[name];
    const bone = new THREE.Bone();
    bone.name = name;
    const parentPos = spec.parent ? SKELETON[spec.parent].pos : [0, 0, 0];
    bone.position.set(spec.pos[0] - parentPos[0]!, spec.pos[1] - parentPos[1]!, spec.pos[2] - parentPos[2]!);
    if (spec.parent) bones.get(spec.parent)!.add(bone);
    bones.set(name, bone);
  }
  return { root: bones.get('Hips')!, skeleton: new THREE.Skeleton(HUMANOID_BONES.map((n) => bones.get(n)!)) };
}

const geometryCache = new Map<string, THREE.BufferGeometry>();
let sharedMaterial: THREE.MeshStandardMaterial | undefined;

/** Procedural placeholder character: skeleton + skinned mesh, 1.8 m tall. An imported GLB character replaces it later. */
export function createHumanoid(palette: HumanoidPalette): THREE.Group {
  const key = JSON.stringify(palette);
  let geometry = geometryCache.get(key);
  if (!geometry) {
    geometry = buildGeometry(palette);
    geometryCache.set(key, geometry);
  }
  sharedMaterial ??= new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0 });
  const { root, skeleton } = buildSkeleton();
  const mesh = new THREE.SkinnedMesh(geometry, sharedMaterial);
  mesh.name = 'HumanoidMesh';
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  mesh.add(root);
  mesh.bind(skeleton);
  const group = new THREE.Group();
  group.name = 'Humanoid';
  group.add(mesh);
  return group;
}

type Pose = Partial<Record<HumanoidBone, [number, number, number]>> & { hipsY?: number };

const HIPS_REST_Y = SKELETON.Hips.pos[1];

/** Samples a pose function at a fixed rate and makes keyframe tracks. `u` goes from 0 to 1 over the clip. */
function bakeClip(name: string, duration: number, pose: (u: number) => Pose, fps = 30): THREE.AnimationClip {
  const frames = Math.max(2, Math.round(duration * fps) + 1);
  const times = new Float32Array(frames);
  const rotations = new Map<HumanoidBone, Float32Array>();
  const hipsY = new Float32Array(frames * 3);
  const euler = new THREE.Euler();
  const quat = new THREE.Quaternion();
  for (let f = 0; f < frames; f++) {
    const u = f / (frames - 1);
    times[f] = u * duration;
    const p = pose(u);
    for (const bone of HUMANOID_BONES) {
      const r = p[bone] ?? [0, 0, 0];
      quat.setFromEuler(euler.set(r[0], r[1], r[2], 'XYZ'));
      let arr = rotations.get(bone);
      if (!arr) {
        arr = new Float32Array(frames * 4);
        rotations.set(bone, arr);
      }
      quat.toArray(arr, f * 4);
    }
    hipsY.set([0, HIPS_REST_Y + (p.hipsY ?? 0), 0], f * 3);
  }
  const tracks: THREE.KeyframeTrack[] = [new THREE.VectorKeyframeTrack('Hips.position', times, hipsY)];
  for (const [bone, values] of rotations) tracks.push(new THREE.QuaternionKeyframeTrack(`${bone}.quaternion`, times, values));
  return new THREE.AnimationClip(name, duration, tracks);
}

const TAU = Math.PI * 2;
const smooth = (u: number): number => u * u * (3 - 2 * u);
const ramp = (u: number, from: number, to: number): number => smooth(Math.min(1, Math.max(0, (u - from) / (to - from))));

/** Walk cycle shared by walk and run. Negative X rotation swings a limb forward (+Z). */
function gait(u: number, legSwing: number, armSwing: number, lean: number, bob: number): Pose {
  const s = Math.sin(u * TAU);
  const c = Math.cos(u * TAU);
  return {
    hipsY: -bob + Math.abs(c) * bob,
    Hips: [lean * 0.4, s * 0.08, 0],
    Spine: [lean, -s * 0.12, 0],
    LeftUpLeg: [-s * legSwing, 0, 0],
    RightUpLeg: [s * legSwing, 0, 0],
    LeftLeg: [Math.max(0, c) * legSwing * 1.5, 0, 0],
    RightLeg: [Math.max(0, -c) * legSwing * 1.5, 0, 0],
    LeftArm: [s * armSwing, 0, 0.08],
    RightArm: [-s * armSwing * 0.4 - 0.5, 0, -0.08],
    LeftForeArm: [-0.4 - Math.max(0, s) * 0.3, 0, 0],
    RightForeArm: [-0.9, 0, 0],
  };
}

/** Standard clip set of the placeholder character. Names are the engine's clip vocabulary. */
export function createHumanoidClips(): Record<string, THREE.AnimationClip> {
  const clips = [
    bakeClip('idle', 2.4, (u) => {
      const b = Math.sin(u * TAU);
      return {
        hipsY: -0.01 + b * 0.01,
        Spine: [0.04 + b * 0.02, 0, 0],
        Head: [-0.03 - b * 0.01, Math.sin(u * TAU) * 0.08, 0],
        LeftArm: [0, 0, 0.1 + b * 0.02],
        RightArm: [-0.45, 0, -0.1],
        RightForeArm: [-0.8 + b * 0.03, 0, 0],
        LeftForeArm: [-0.15, 0, 0],
      };
    }),
    bakeClip('walk', 1.0, (u) => gait(u, 0.45, 0.4, 0.05, 0.02)),
    bakeClip('run', 0.62, (u) => gait(u, 0.8, 0.8, 0.22, 0.05)),
    // The strike lands at about 60 % of the clip - keep in step with the wind-up time of the simulation.
    bakeClip('attack', 0.62, (u) => {
      const raise = ramp(u, 0, 0.45);
      const strike = ramp(u, 0.48, 0.62);
      const back = ramp(u, 0.75, 1);
      const arm = -0.45 + (-2.4 * raise + 2.0 * strike) * (1 - back) + 0.0;
      return {
        hipsY: -0.04 * strike * (1 - back),
        Hips: [0, (0.35 * raise - 0.6 * strike) * (1 - back), 0],
        Spine: [(-0.15 * raise + 0.4 * strike) * (1 - back), (0.3 * raise - 0.5 * strike) * (1 - back), 0],
        RightArm: [arm, 0, -0.1],
        RightForeArm: [-0.8 + (-0.5 * raise + 0.9 * strike) * (1 - back), 0, 0],
        LeftArm: [-0.6 * raise * (1 - back), 0, 0.25],
        LeftForeArm: [-0.6, 0, 0],
        LeftUpLeg: [-0.35 * strike * (1 - back), 0, 0],
        LeftLeg: [0.3 * strike * (1 - back), 0, 0],
        RightUpLeg: [0.2 * strike * (1 - back), 0, 0],
      };
    }),
    bakeClip('hit', 0.3, (u) => {
      const k = Math.sin(Math.min(1, u * 1.2) * Math.PI);
      return {
        Hips: [0.12 * k, 0, 0],
        Spine: [-0.35 * k, 0.15 * k, 0],
        Head: [-0.3 * k, 0, 0],
        LeftArm: [-0.4 * k, 0, 0.5 * k],
        RightArm: [-0.45 - 0.3 * k, 0, -0.4 * k],
        RightForeArm: [-0.8, 0, 0],
      };
    }),
    bakeClip('death', 1.1, (u) => {
      const fall = ramp(u, 0, 0.75);
      const knees = Math.sin(ramp(u, 0, 0.5) * Math.PI);
      return {
        hipsY: -0.82 * fall * fall,
        Hips: [-1.5 * fall, 0.15 * fall, 0],
        Spine: [-0.15 * fall + 0.2 * knees, 0, 0],
        Head: [-0.25 * fall, 0.4 * fall, 0],
        LeftArm: [-0.3 * fall, 0, 1.2 * fall],
        RightArm: [-0.45 + 0.2 * fall, 0, -1.0 * fall],
        RightForeArm: [-0.8 + 0.6 * fall, 0, 0],
        LeftUpLeg: [-0.9 * knees + 0.1 * fall, 0, 0.12 * fall],
        RightUpLeg: [-0.6 * knees, 0, -0.15 * fall],
        LeftLeg: [1.4 * knees, 0, 0],
        RightLeg: [1.0 * knees, 0, 0],
      };
    }),
  ];
  return Object.fromEntries(clips.map((c) => [c.name, c]));
}
