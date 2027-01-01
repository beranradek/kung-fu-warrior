import * as THREE from 'three/webgpu';
import { findBone } from '../../engine/view/index.ts';
import { codeHand, Hand } from './hand.ts';
import type { HandModel } from './hand.ts';

/** A vertex is part of the hand when this much of its weight is on the hand bones. */
const HAND_CUT_WEIGHT = 0.6;
/** `Hand` is made for a person of 1.8 m. The models have a little larger hands. */
const HAND_SCALE = 1.05;
/** The wrist of `Hand` sits this far up the forearm from the wrist bone, so that the two meshes overlap. */
const HAND_WRIST_OFFSET = 0.02;

export interface HandFit {
  /** Multiplies the skin colour of the hands, to match the skin of the model. */
  tint?: THREE.Color;
  /** Colour of the cloth wrap around the palm. */
  cloth?: number;
  /** Size of the hands relative to the body. */
  size?: number;
  /** Other hands than those made in code. They have their own colours. */
  model?: (side: 1 | -1) => HandModel;
}

const cutCache = new WeakMap<THREE.BufferGeometry, THREE.BufferGeometry>();

/**
 * Meshy models have hands without finger bones. This takes the hand triangles out of the model and puts hands
 * with fingers (`Hand`) on the wrist bones. The hands can then hold a weapon with a real grip.
 * The model must be in its rest pose, with `updateMatrixWorld` done.
 */
export function fitHands(root: THREE.Object3D, fit: HandFit = {}): { right: Hand; left: Hand } {
  const bone = (name: string): THREE.Object3D => findBone(root, `mixamorig:${name}`);
  root.updateMatrixWorld(true);
  removeHandMesh(root, [bone('RightHand'), bone('LeftHand')]);
  const right = attachHand(root, 1, bone('RightHand'), bone('RightHandMiddle4'), fit);
  const left = attachHand(root, -1, bone('LeftHand'), bone('LeftHandMiddle4'), fit);
  for (const hand of [right, left]) hand.root.traverse((o) => (o.castShadow = true));
  return { right, left };
}

/** Drops the triangles of the hands. Instances of one model share the result. */
function removeHandMesh(root: THREE.Object3D, hands: THREE.Object3D[]): void {
  root.traverse((o) => {
    const mesh = o as THREE.SkinnedMesh;
    if (!mesh.isSkinnedMesh) return;
    const source = mesh.geometry;
    const index = source.getIndex();
    if (!index) return;
    let geometry = cutCache.get(source);
    if (!geometry) {
      const handBones = new Set<number>();
      mesh.skeleton.bones.forEach((b, i) => {
        if (hands.some((h) => h.name === b.name || h.name === b.parent?.name)) handBones.add(i);
      });
      const skinIndex = source.getAttribute('skinIndex');
      const skinWeight = source.getAttribute('skinWeight');
      const inHand = (v: number): boolean => {
        let w = 0;
        for (let k = 0; k < 4; k++) if (handBones.has(skinIndex.getComponent(v, k))) w += skinWeight.getComponent(v, k);
        return w > HAND_CUT_WEIGHT;
      };
      const kept: number[] = [];
      for (let i = 0; i < index.count; i += 3) {
        const a = index.getX(i);
        const b = index.getX(i + 1);
        const c = index.getX(i + 2);
        if (!(inHand(a) && inHand(b) && inHand(c))) kept.push(a, b, c);
      }
      // Same attribute buffers, own index.
      geometry = new THREE.BufferGeometry();
      for (const [name, attribute] of Object.entries(source.attributes)) geometry.setAttribute(name, attribute);
      geometry.setIndex(kept);
      geometry.boundingBox = source.boundingBox;
      geometry.boundingSphere = source.boundingSphere;
      cutCache.set(source, geometry);
    }
    mesh.geometry = geometry;
  });
}

function attachHand(root: THREE.Object3D, side: 1 | -1, wrist: THREE.Object3D, tip: THREE.Object3D, fit: HandFit): Hand {
  const hand = new Hand(side, fit.model?.(side) ?? codeHand(side, fit.tint, fit.cloth));
  const scale = root.scale.x * (fit.size ?? 1);
  const from = wrist.getWorldPosition(new THREE.Vector3());
  const z = from.clone().sub(tip.getWorldPosition(new THREE.Vector3())).normalize();
  // The right hand of the model is on its -X side.
  const out = new THREE.Vector3(-side, 0, 0).applyQuaternion(root.getWorldQuaternion(new THREE.Quaternion()));
  const y = out.addScaledVector(z, -out.dot(z)).normalize();
  const x = new THREE.Vector3().crossVectors(y, z);
  hand.root.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
  hand.root.position.copy(from).addScaledVector(z, -HAND_WRIST_OFFSET * scale);
  hand.root.scale.setScalar(HAND_SCALE * scale);
  // `attach` keeps the world transform.
  wrist.attach(hand.root);
  return hand;
}
