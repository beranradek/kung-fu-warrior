import { cubeTexture, Fn } from 'three/tsl';
import * as THREE from 'three/webgpu';
import type { Lamp, LampShadow } from '../../engine/view/index.ts';

/** Objects in this layer cast shadows in the light of the lanterns. The shadow cameras see only this layer. */
const CASTERS = 2;
/** The light is inside the lantern: things that are nearer than this do not block it (half side of a cube, metres). */
const LANTERN_SHELL = 0.55;
/** A shadow goes to a different lantern when that one is this much nearer, so that it does not go to and fro. */
const KEEP = 1.5;
/** A shadow fades in or out in this time (seconds). */
const FADE = 0.35;

export interface LanternShadowOptions {
  /** Number of lanterns with shadows at the same time. */
  count: number;
  /** Side of a shadow map in pixels; each lantern has six. */
  size: number;
  /** One lantern gets new maps in each `every` frames. */
  every: number;
  /** True = five reads of the map for each pixel, false = one. */
  soft: boolean;
}

interface ShadowRead {
  depthTexture: THREE.CubeTexture;
  bd3D: THREE.Node<'vec3'>;
  dp: THREE.Node<'float'>;
}

/** One read of the shadow map for each pixel. */
const oneRead = Fn((read: unknown) => {
  const { depthTexture, bd3D, dp } = read as ShadowRead;
  return cubeTexture(depthTexture, bd3D).compare(dp);
});

/** Marks the meshes that cast shadows in the light of the lanterns. */
export function markLanternCasters(root: THREE.Object3D): void {
  root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh && o.castShadow) o.layers.enable(CASTERS);
  });
}

/**
 * Picks the lanterns that get a shadow: the nearest ones. A shadow keeps its lantern while that is nearly as near as a free one.
 * `held` has the lantern of each shadow (-1 = none), the result has the wanted ones.
 */
export function pickLamps(distances: readonly number[], held: readonly number[]): number[] {
  const cost = (i: number): number => distances[i]! - (held.includes(i) ? KEEP : 0);
  const best = distances.map((_, i) => i).sort((a, b) => cost(a) - cost(b)).slice(0, held.length);
  const free = best.filter((i) => !held.includes(i));
  return held.map((lamp) => (best.includes(lamp) ? lamp : free.shift() ?? -1));
}

/**
 * Shadows in the light of the lanterns near the player. A shadow map for each lantern costs too much, so a few maps go from lantern
 * to lantern: the shadow fades out at the old one and in at the new one. The maps are drawn in turns, not in each frame.
 */
export class LanternShadows {
  readonly shadows: LampShadow[];
  private readonly lamps: readonly Lamp[];
  private readonly every: number;
  private frame = 0;
  private turn = 0;

  constructor(lamps: readonly Lamp[], options: LanternShadowOptions) {
    this.lamps = lamps;
    this.every = options.every;
    this.shadows = Array.from({ length: Math.min(options.count, lamps.length) }, () => {
      const carrier = new THREE.PointLight();
      carrier.castShadow = true;
      const { shadow } = carrier;
      shadow.mapSize.set(options.size, options.size);
      shadow.camera.near = LANTERN_SHELL;
      shadow.camera.layers.set(CASTERS);
      shadow.autoUpdate = false;
      shadow.needsUpdate = true;
      shadow.bias = -0.004;
      shadow.normalBias = 0.04;
      shadow.radius = 2;
      if (!options.soft) shadow.filterNode = oneRead as unknown as THREE.LightShadow['filterNode'];
      return { carrier, lamp: -1, weight: 0 };
    });
  }

  /** Call it before each frame. `focus` is the place of the player. */
  update(focus: THREE.Vector3, dt: number): void {
    if (this.shadows.length === 0) return;
    const wanted = pickLamps(this.lamps.map((l) => l.position.distanceTo(focus)), this.shadows.map((s) => s.lamp));
    this.shadows.forEach((s, i) => {
      const stays = s.lamp === wanted[i];
      s.weight = Math.min(1, Math.max(0, s.weight + (stays ? dt : -dt) / FADE));
      if (!stays && s.weight === 0) this.moveTo(s, wanted[i]!);
    });
    if (this.frame++ % this.every === 0) {
      this.turn = (this.turn + 1) % this.shadows.length;
      this.shadows[this.turn]!.carrier.shadow.needsUpdate = true;
    }
  }

  private moveTo(s: LampShadow, index: number): void {
    s.lamp = index;
    const lamp = this.lamps[index];
    if (!lamp) return;
    s.carrier.position.copy(lamp.position);
    s.carrier.distance = lamp.range;
    s.carrier.updateMatrixWorld();
    s.carrier.shadow.needsUpdate = true;
  }
}
