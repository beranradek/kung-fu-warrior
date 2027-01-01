import * as THREE from 'three/webgpu';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mirror, mirrorTurn } from './hand.ts';
import type { HandModel, HandPose } from './hand.ts';

/**
 * The hands of the hero in the two views: the MPFB2 hand with skin, nails and a red wrap (`tools/mpfb/hero_hand.py`).
 * It has the frame of `Hand`. The finger angles are for this model only: other bones, other poses.
 */
const URL = '/characters/hero-hand.glb';

/** Weapons that lie in the closed hand. */
export type HeldWeapon = 'katana' | 'nunchaku' | 'staff';

/** Poses. Those with a weapon fit its thickness: each part of a finger touches the handle and none goes into it. */
export const HERO_POSES = {
  /** Flat hand, fingers a little apart. */
  open: {
    fingers: [[0.10, 0.10, 0.06, 0.10], [0.08, 0.10, 0.06, 0.02], [0.10, 0.12, 0.06, -0.06], [0.14, 0.14, 0.08, -0.14]],
    thumb: [[0.00, 0.00, 0.00], [0.00, 0.00, 0.00], [0.00, 0.00, 0.00]],
  },
  /** Hand that hangs without work: fingers half bent, more to the little finger. */
  relaxed: {
    fingers: [[0.42, 0.50, 0.28, 0.03], [0.52, 0.60, 0.32, 0.00], [0.60, 0.66, 0.34, -0.03], [0.66, 0.68, 0.36, -0.06]],
    thumb: [[0.16, -0.45, 0.19], [0.42, 0.00, 0.00], [0.44, 0.00, 0.00]],
  },
  /** A throwing star that lies on the fingers, with the thumb on it. */
  pinch: {
    fingers: [[0.08, 0.15, 0.07, 0.02], [0.07, 0.24, 0.15, 0.06], [0.08, 0.27, 0.15, 0.12], [0.17, 0.33, 0.17, -0.01]],
    thumb: [[0.56, 0.06, 0.85], [0.34, 0.00, 0.00], [0.71, 0.00, 0.00]],
  },
  /** Closed fist: the fingertips are on the palm, the thumb is across the fingers. */
  fist: {
    fingers: [
      [1.38, 1.73, 0.95, -0.10, 0.20], [1.42, 1.74, 0.95, -0.00],
      [1.42, 1.72, 0.95, -0.02, -0.18], [1.37, 1.64, 0.90, -0.05, -0.27],
    ],
    thumb: [[0.46, 0.38, 0.50], [0.88, 0.00, 0.00], [0.67, 0.00, 0.00]],
  },
  /** Closed around the oval grip of the katana. */
  katana: {
    fingers: [
      [0.77, 0.87, 1.06, -0.15, 0.28], [1.09, 1.07, 0.87, 0.06, 0.23],
      [1.17, 0.93, 0.63, -0.03, 0.02], [1.23, 0.55, 0.36, 0.24, -0.01],
    ],
    thumb: [[0.20, 0.60, 0.38], [0.97, 0.00, 0.00], [0.41, 0.00, 0.00]],
  },
  /** Closed around a stick of the nunchaku. */
  nunchaku: {
    fingers: [
      [0.99, 0.72, 0.84, -0.15, 0.27], [1.24, 0.86, 0.62, 0.06, 0.22],
      [1.38, 0.59, 0.48, -0.03, 0.02], [1.36, 0.50, 0.11, 0.25, -0.02],
    ],
    thumb: [[0.35, 0.68, 0.45], [0.68, 0.00, 0.00], [0.61, 0.00, 0.00]],
  },
  /** Closed around the staff. */
  staff: {
    fingers: [
      [0.95, 0.71, 0.83, -0.15, 0.27], [1.21, 0.84, 0.61, 0.06, 0.22],
      [1.36, 0.58, 0.46, -0.04, 0.02], [1.34, 0.49, 0.09, 0.25, -0.02],
    ],
    thumb: [[0.24, 0.72, 0.45], [0.81, 0.00, 0.00], [0.53, 0.00, 0.00]],
  },
} satisfies Record<string, HandPose>;

/**
 * How a hand takes a weapon. `room` is the distance that the hand moves away from the middle of the handle, along the back of the
 * hand: a thick handle needs more.
 */
export interface Hold {
  pose: HandPose;
  room: number;
}
const HOLDS: Record<HeldWeapon, Hold> = {
  katana: { pose: HERO_POSES.katana, room: 0.0047 },
  nunchaku: { pose: HERO_POSES.nunchaku, room: 0.0081 },
  staff: { pose: HERO_POSES.staff, room: 0.0092 },
};
/** Empty hands or stars: there is no handle. */
const NO_HANDLE: Hold = { pose: HERO_POSES.katana, room: 0 };

export function heroHold(weapon: string): Hold {
  return Object.hasOwn(HOLDS, weapon) ? HOLDS[weapon as HeldWeapon] : NO_HANDLE;
}

const models = new Map<1 | -1, HandModel>();

/** Loads the hands. Call it before the first `heroHand`. */
export async function loadHeroHand(): Promise<void> {
  const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(URL);
  gltf.scene.updateMatrixWorld(true);
  const skinned = (name: string): THREE.SkinnedMesh => {
    const found = gltf.scene.getObjectByName(name) as THREE.SkinnedMesh | undefined;
    if (!found?.isSkinnedMesh) throw new Error(`${URL}: no mesh "${name}"`);
    return found;
  };
  const hand = skinned('hand');
  const wrap = skinned('arm-wrap');
  const { bones } = hand.skeleton;
  const bone = (name: string): THREE.Bone => {
    const found = bones.find((b) => b.name === name);
    if (!found) throw new Error(`${URL}: no bone "${name}"`);
    return found;
  };
  const order = ['wrist', ...[0, 1, 2, 3, 4].flatMap((f) => [0, 1, 2].map((k) => `finger${f}-${k}`)), 'arm'];
  if (order.some((name, i) => bones[i]?.name !== name)) throw new Error(`${URL}: wrong order of the bones`);
  const armBone = bone('arm');
  for (const side of [1, -1] as const) {
    const flip = new THREE.Matrix4().makeScale(side, 1, 1);
    const geometry = (source: THREE.BufferGeometry): THREE.BufferGeometry => (side > 0 ? source : mirror(source));
    // Each mesh has its own matrices: they also hold the scale of its compressed positions.
    const inverses = (mesh: THREE.SkinnedMesh): THREE.Matrix4[] =>
      mesh.skeleton.boneInverses.map((m) => flip.clone().multiply(m).multiply(flip));
    models.set(side, {
      geometry: geometry(hand.geometry),
      material: hand.material as THREE.Material,
      chains: [0, 1, 2, 3, 4].map((f) => {
        const first = bone(`finger${f}-0`);
        const turn = first.quaternion.clone();
        if (f < 4) {
          // Without angles a finger is straight, along -Z. It keeps the axis of its bend, as far as that is square to the finger.
          const x = new THREE.Vector3(1, 0, 0).applyQuaternion(turn).setZ(0).normalize();
          const z = new THREE.Vector3(0, 0, 1);
          turn.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, new THREE.Vector3().crossVectors(z, x), z));
        }
        return {
          base: first.position.clone().setX(first.position.x * side),
          turn: mirrorTurn(turn, side),
          lengths: [bone(`finger${f}-1`).position.length(), bone(`finger${f}-2`).position.length()],
        };
      }),
      inverses: inverses(hand),
      armRest: mirrorTurn(armBone.quaternion.clone(), side),
      arm: {
        geometry: geometry(wrap.geometry),
        inverses: inverses(wrap),
        dir: new THREE.Vector3(0, 0, 1).applyQuaternion(mirrorTurn(armBone.quaternion.clone(), side)),
      },
    });
  }
}

/** The model of a hand for `Hand`. `arm` adds the wrap of the forearm: the first person has no other arm. */
export function heroHand(side: 1 | -1, arm = false): HandModel {
  const model = models.get(side);
  if (!model) throw new Error('The hands of the hero are not loaded');
  return arm ? model : { ...model, arm: undefined };
}
