import * as THREE from 'three/webgpu';
import { keepOutOfSurfaceBuffers } from '../../engine/view/index.ts';
import type { PickupKind } from '../sim/index.ts';
import { createWeapon } from './weapons.ts';

/** Colour of the light ring on the ground below each kind of thing. */
const RING_COLOR: Record<PickupKind, number> = { health: 0xff6a4a, shurikens: 0x9fd0ff, staff: 0xffc86a };
/** Height of the things that float, and the size of their slow up-and-down motion, in metres. */
const FLOAT_HEIGHT = 0.42;
const FLOAT_WAVE = 0.05;

let ringGeometry: THREE.BufferGeometry | undefined;

function lathe(points: [number, number][], material: THREE.Material): THREE.Mesh {
  return new THREE.Mesh(new THREE.LatheGeometry(points.map(([r, y]) => new THREE.Vector2(r, y)), 20), material);
}

/** Health: a small gourd bottle with a cork and a red cord. */
function createGourd(): THREE.Group {
  const shell = new THREE.MeshStandardMaterial({ color: 0xc9772e, roughness: 0.35, emissive: 0x5a1c08, emissiveIntensity: 0.7 });
  const cord = new THREE.MeshStandardMaterial({ color: 0xc8261e, roughness: 0.7, emissive: 0x7a0c08, emissiveIntensity: 0.8 });
  const cork = new THREE.MeshStandardMaterial({ color: 0x8a6a48, roughness: 0.9 });
  const group = new THREE.Group();
  // Outline of the gourd from the bottom to the mouth: radius and height.
  group.add(lathe([
    [0, -0.13], [0.06, -0.125], [0.094, -0.09], [0.104, -0.045], [0.094, 0], [0.062, 0.035], [0.047, 0.055], [0.058, 0.08],
    [0.066, 0.105], [0.056, 0.135], [0.03, 0.155], [0.022, 0.175], [0.026, 0.19], [0, 0.19],
  ], shell));
  const plug = new THREE.Mesh(new THREE.CylinderGeometry(0.019, 0.015, 0.035, 10), cork);
  plug.position.y = 0.2;
  const band = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.008, 6, 20), cord);
  band.rotation.x = Math.PI / 2;
  band.position.y = 0.055;
  const knot = new THREE.Mesh(new THREE.SphereGeometry(0.014, 8, 6), cord);
  knot.position.set(0, 0.05, 0.055);
  const tassel = new THREE.Mesh(new THREE.ConeGeometry(0.014, 0.07, 6), cord);
  tassel.position.set(0, 0.008, 0.058);
  group.add(plug, band, knot, tassel);
  group.rotation.z = 0.22;
  return group;
}

/** Stars: three throwing stars as a fan. */
function createStars(geometry: THREE.BufferGeometry): THREE.Group {
  const steel = new THREE.MeshStandardMaterial({
    color: 0xc8ced8, metalness: 0.7, roughness: 0.3, emissive: 0x2a4a70, emissiveIntensity: 0.9,
  });
  const group = new THREE.Group();
  for (let i = 0; i < 3; i++) {
    const star = new THREE.Mesh(geometry, steel);
    // The star lies in the XZ plane: stand it up and turn each one a little.
    star.rotation.set(Math.PI / 2, 0, i * 0.5);
    star.position.set((i - 1) * 0.07, (i === 1 ? 0.03 : 0), (i - 1) * 0.03);
    star.rotation.y = (i - 1) * 0.5;
    group.add(star);
  }
  return group;
}

/**
 * A thing that a dead enemy left. Health and stars float and turn; the staff lies on the ground.
 * A ring of light on the ground shows where it is. Origin = the place on the ground.
 */
export function createPickup(kind: PickupKind, shurikenGeometry: THREE.BufferGeometry): THREE.Group {
  const group = new THREE.Group();
  const item = kind === 'health' ? createGourd() : kind === 'shurikens' ? createStars(shurikenGeometry) : createWeapon('staff');
  const holder = new THREE.Group().add(item);
  if (kind === 'staff') {
    // The staff is 1.8 m long, from -1.15 to 0.65 along Z: put its middle at the origin.
    item.position.set(0, 0.03, 0.25);
  }
  item.traverse((o) => (o.castShadow = true));
  ringGeometry ??= new THREE.RingGeometry(0.3, 0.36, 40).rotateX(-Math.PI / 2);
  const glow = new THREE.MeshBasicNodeMaterial({
    color: RING_COLOR[kind], transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
  });
  keepOutOfSurfaceBuffers(glow);
  const ring = new THREE.Mesh(ringGeometry, glow);
  ring.position.y = 0.03;
  group.add(holder, ring);
  group.userData = { holder, ring, glow, floats: kind !== 'staff' };
  return group;
}

/** Motion of a thing at view time `time` (seconds). `yaw` is the direction that the simulation gave it. */
export function animatePickup(object: THREE.Object3D, time: number, yaw: number): void {
  const { holder, ring, glow, floats } = object.userData as {
    holder: THREE.Group; ring: THREE.Mesh; glow: THREE.MeshBasicNodeMaterial; floats: boolean;
  };
  const pulse = 0.5 + 0.5 * Math.sin(time * 3.2 + yaw * 5);
  if (floats) {
    holder.position.y = FLOAT_HEIGHT + Math.sin(time * 2.1 + yaw * 3) * FLOAT_WAVE;
    holder.rotation.y = yaw + time * 1.4;
  } else {
    holder.rotation.y = yaw;
  }
  glow.opacity = 0.3 + 0.35 * pulse;
  ring.scale.setScalar(1 + 0.08 * pulse);
}
