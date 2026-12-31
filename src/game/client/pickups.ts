import * as THREE from 'three/webgpu';
import { keepOutOfSurfaceBuffers } from '../../engine/view/index.ts';
import type { ModelTemplate } from '../../engine/view/index.ts';
import type { PickupKind } from '../sim/index.ts';
import { createWeapon } from './weapons.ts';

/** Colour of the light ring on the ground below each kind of thing. */
const RING_COLOR: Record<PickupKind, number> = { health: 0xff6a4a, potion: 0x6affa8, shurikens: 0x9fd0ff, staff: 0xffc86a };
/** Height of the things that float, and the size of their slow up-and-down motion, in metres. */
const FLOAT_HEIGHT = 0.42;
const FLOAT_WAVE = 0.05;

/** Place (parts of the height of the barrel), turn around the vertical and lean of each star. */
const STARS_IN_BARREL = [
  [0.02, 0.97, 0.1, 0.4, 1.25], [-0.13, 0.98, -0.08, 2.1, 1.35], [0.12, 0.97, -0.12, 4.0, 1.2],
  [0, 0.55, 0.35, 0, 0.3], [0.303, 0.62, -0.175, Math.PI * 2 / 3, -0.25], [-0.303, 0.5, -0.175, -Math.PI * 2 / 3, 0.2],
] as const;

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

/** Potion: a round bottle of jade glass with a long neck, a red cord and a cork. It is larger than the gourd and it glows. */
function createPotion(): THREE.Group {
  const glass = new THREE.MeshStandardMaterial({ color: 0x2f9e70, roughness: 0.12, emissive: 0x1c8a58, emissiveIntensity: 0.9 });
  const cord = new THREE.MeshStandardMaterial({ color: 0xc8261e, roughness: 0.7, emissive: 0x7a0c08, emissiveIntensity: 0.8 });
  const brass = new THREE.MeshStandardMaterial({ color: 0xc79a44, metalness: 0.6, roughness: 0.35 });
  const cork = new THREE.MeshStandardMaterial({ color: 0x8a6a48, roughness: 0.9 });
  const group = new THREE.Group();
  group.add(lathe([
    [0, -0.17], [0.075, -0.168], [0.085, -0.155], [0.125, -0.11], [0.142, -0.055], [0.135, 0.005], [0.1, 0.055], [0.055, 0.09],
    [0.04, 0.12], [0.037, 0.18], [0.052, 0.2], [0.052, 0.215], [0, 0.215],
  ], glass));
  const plug = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.026, 0.055, 12), cork);
  plug.position.y = 0.235;
  const ring = (radius: number, thick: number, y: number, material: THREE.Material): THREE.Mesh => {
    const m = new THREE.Mesh(new THREE.TorusGeometry(radius, thick, 8, 28), material);
    m.rotation.x = Math.PI / 2;
    m.position.y = y;
    return m;
  };
  const knot = new THREE.Mesh(new THREE.SphereGeometry(0.019, 10, 8), cord);
  knot.position.set(0, 0.11, 0.052);
  const tassel = new THREE.Mesh(new THREE.ConeGeometry(0.018, 0.1, 8), cord);
  tassel.position.set(0, 0.052, 0.098);
  tassel.rotation.x = -0.6;
  group.add(plug, ring(0.045, 0.011, 0.11, cord), ring(0.082, 0.009, -0.162, brass), knot, tassel);
  group.rotation.z = 0.16;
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
/** Barrel with a supply of stars: some of them are stuck in the lid and in the side, so that the player knows what is in it. */
export function starBarrelModel(barrel: ModelTemplate, geometry: THREE.BufferGeometry): ModelTemplate {
  const steel = new THREE.MeshStandardMaterial({
    color: 0xc8ced8, metalness: 0.7, roughness: 0.3, emissive: 0x2a4a70, emissiveIntensity: 0.6,
  });
  return {
    size: barrel.size,
    instantiate(fit) {
      const group = new THREE.Group().add(barrel.instantiate(fit));
      const height = typeof fit === 'number' ? fit : fit.y;
      for (const [x, y, z, turn, lean] of STARS_IN_BARREL) {
        const star = new THREE.Mesh(geometry, steel);
        star.castShadow = true;
        star.position.set(x * height, y * height, z * height);
        star.rotation.set(lean, turn, 0.3, 'YXZ');
        star.scale.setScalar(1.5);
        group.add(star);
      }
      return group;
    },
  };
}

export function createPickup(kind: PickupKind, shurikenGeometry: THREE.BufferGeometry): THREE.Group {
  const group = new THREE.Group();
  const make: Record<PickupKind, () => THREE.Group> = {
    health: createGourd, potion: createPotion, shurikens: () => createStars(shurikenGeometry), staff: () => createWeapon('staff'),
  };
  const item = make[kind]();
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
  // Above the paving of the levels, which is only for the eye.
  ring.position.y = 0.07;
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
