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
/** The wrap of the model on the forearm: how far from the wrist, and how far from the axis (parts of the length of the forearm). */
const CUFF = { length: 0.6, radius: 0.36 };
/** The lining closes the sleeve behind the cut: a cone to this part of the forearm. */
const LINING = { depth: 0.85, color: 0x131a2b };

export interface HandFit {
  /** Multiplies the skin colour of the hands, to match the skin of the model. */
  tint?: THREE.Color;
  /** Colour of the cloth wrap around the palm. */
  cloth?: number;
  /** Size of the hands relative to the body. */
  size?: number;
  /** Other hands than those made in code. They have their own colours. */
  model?: (side: 1 | -1) => HandModel;
  /** Takes the forearm below the sleeve out of the model too: the hands bring their own (`arm` of `HandModel`). */
  forearm?: boolean;
}

/** The model without hands, and the lining of its sleeves. */
interface Cut {
  geometry: THREE.BufferGeometry;
  lining?: THREE.BufferGeometry;
}
const cutCache = new WeakMap<THREE.BufferGeometry, Cut>();
let liningMaterial: THREE.MeshStandardMaterial | undefined;

/**
 * Meshy models have hands without finger bones. This takes the hand triangles out of the model and puts hands
 * with fingers (`Hand`) on the wrist bones. The hands can then hold a weapon with a real grip.
 * The model must be in its rest pose, with `updateMatrixWorld` done.
 */
export function fitHands(root: THREE.Object3D, fit: HandFit = {}): { right: Hand; left: Hand } {
  const bone = (name: string): THREE.Object3D => findBone(root, `mixamorig:${name}`);
  root.updateMatrixWorld(true);
  const arms = fit.forearm ? [[bone('RightHand'), bone('RightForeArm')], [bone('LeftHand'), bone('LeftForeArm')]] : [];
  removeHandMesh(root, [bone('RightHand'), bone('LeftHand')], arms);
  const right = attachHand(root, 1, bone('RightHand'), bone('RightHandMiddle4'), fit);
  const left = attachHand(root, -1, bone('LeftHand'), bone('LeftHandMiddle4'), fit);
  for (const hand of [right, left]) hand.root.traverse((o) => (o.castShadow = o.receiveShadow = true));
  return { right, left };
}

/** Drops the triangles of the hands, and of the forearms (wrist, elbow) inside the sleeves. Instances of one model share the result. */
function removeHandMesh(root: THREE.Object3D, hands: THREE.Object3D[], arms: THREE.Object3D[][]): void {
  const meshes: THREE.SkinnedMesh[] = [];
  root.traverse((o) => {
    if ((o as THREE.SkinnedMesh).isSkinnedMesh) meshes.push(o as THREE.SkinnedMesh);
  });
  for (const mesh of meshes) {
    const source = mesh.geometry;
    const index = source.getIndex();
    if (!index) continue;
    let result = cutCache.get(source);
    if (!result) {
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
      // Wrist and elbow in the space of the geometry at rest.
      const at = (b: THREE.Object3D): THREE.Vector3 => {
        const i = mesh.skeleton.bones.findIndex((s) => s.name === b.name);
        return new THREE.Vector3().applyMatrix4(mesh.bindMatrix.clone().premultiply(mesh.skeleton.boneInverses[i]!).invert());
      };
      const lines = arms.map(([wrist, elbow]) => new THREE.Line3(at(wrist!), at(elbow!)));
      const position = source.getAttribute('position');
      const p = new THREE.Vector3();
      const q = new THREE.Vector3();
      const cut = (v: number): boolean => inHand(v) || lines.some((line) => {
        const along = line.closestPointToPointParameter(p.fromBufferAttribute(position, v), false);
        return Math.abs(along) < CUFF.length && line.at(along, q).distanceTo(p) < CUFF.radius * line.distance();
      });
      const kept: number[] = [];
      const dropped: number[] = [];
      for (let i = 0; i < index.count; i += 3) {
        const a = index.getX(i);
        const b = index.getX(i + 1);
        const c = index.getX(i + 2);
        (cut(a) && cut(b) && cut(c) ? dropped : kept).push(a, b, c);
      }
      // Same attribute buffers, own index.
      const geometry = new THREE.BufferGeometry();
      for (const [name, attribute] of Object.entries(source.attributes)) geometry.setAttribute(name, attribute);
      geometry.setIndex(kept);
      geometry.boundingBox = source.boundingBox;
      geometry.boundingSphere = source.boundingSphere;
      const ends = lines.map((line) => line.at(LINING.depth, new THREE.Vector3()));
      result = { geometry, lining: ends.length > 0 ? sleeveLining(source, kept, dropped, ends) : undefined };
      cutCache.set(source, result);
    }
    mesh.geometry = result.geometry;
    if (result.lining) {
      liningMaterial ??= new THREE.MeshStandardMaterial({ color: LINING.color, roughness: 1, side: THREE.DoubleSide });
      const lining = new THREE.SkinnedMesh(result.lining, liningMaterial);
      lining.boundingSphere = mesh.boundingSphere;
      lining.receiveShadow = true;
      lining.frustumCulled = mesh.frustumCulled;
      mesh.add(lining);
      lining.updateMatrixWorld(true);
      lining.bind(mesh.skeleton, mesh.bindMatrix);
    }
  }
}

/** Cones from the edge of the cut (between `kept` and `dropped` triangles) to the nearest of the points `ends`. */
function sleeveLining(source: THREE.BufferGeometry, kept: number[], dropped: number[], ends: THREE.Vector3[]): THREE.BufferGeometry {
  const position = source.getAttribute('position');
  // The surface has double points at the seams of its texture: compare places, not numbers.
  const places = new Map<string, number>();
  const place = (v: number): number => {
    const key = `${position.getX(v)},${position.getY(v)},${position.getZ(v)}`;
    if (!places.has(key)) places.set(key, places.size);
    return places.get(key)!;
  };
  const edges = (list: number[], visit: (key: string, a: number, b: number) => void): void => {
    for (let i = 0; i < list.length; i += 3) {
      for (let k = 0; k < 3; k++) {
        const a = list[i + k]!;
        const b = list[i + (k + 1) % 3]!;
        const [pa, pb] = [place(a), place(b)];
        visit(pa < pb ? `${pa}:${pb}` : `${pb}:${pa}`, a, b);
      }
    }
  };
  const open = new Set<string>();
  edges(kept, (key) => open.add(key));
  const points: number[] = [];
  const skinIndex: number[] = [];
  const skinWeight: number[] = [];
  const endOf = new Map<THREE.Vector3, number>();
  const p = new THREE.Vector3();
  const add = (v: number, at: THREE.Vector3): void => {
    points.push(at.x, at.y, at.z);
    for (let k = 0; k < 4; k++) {
      skinIndex.push(source.getAttribute('skinIndex').getComponent(v, k));
      skinWeight.push(source.getAttribute('skinWeight').getComponent(v, k));
    }
  };
  edges(dropped, (key, a, b) => {
    if (!open.has(key)) return;
    p.fromBufferAttribute(position, a);
    const end = ends.reduce((best, e) => (e.distanceToSquared(p) < best.distanceToSquared(p) ? e : best));
    // One set of weights for the end of a cone: without it there are cracks between its triangles.
    if (!endOf.has(end)) endOf.set(end, b);
    add(a, p);
    add(b, p.fromBufferAttribute(position, b));
    add(endOf.get(end)!, end);
  });
  const lining = new THREE.BufferGeometry();
  lining.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  lining.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndex, 4));
  lining.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeight, 4));
  lining.computeVertexNormals();
  return lining;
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
