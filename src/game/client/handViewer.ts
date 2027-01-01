import * as THREE from 'three/webgpu';
import type { Backend, RendererHandle } from '../../engine/view/index.ts';
import { codeHand, Hand, HAND_POSES, KATANA_IN_HAND, mirrorTurn, STAR_IN_HAND } from './hand.ts';
import type { HandPose } from './hand.ts';
import { HERO_POSES, heroHand, heroHold } from './heroHand.ts';
import { Nunchaku } from './nunchaku.ts';
import { createWeapon } from './weapons.ts';
import { createKatana } from './katana.ts';
import { createShurikenGeometry } from './viewModel.ts';

/** Automation API of the hand viewer on `window.__hands`. */
export interface HandViewerBridge {
  readonly backend: Backend;
  /**
   * Shows one hand in a pose: the hand of the hero, or with `plain` the one of the enemies.
   * `prop` puts the weapon of the pose in it (`pinch`: a star in the left hand).
   */
  show(pose: string, left: boolean, prop: boolean, plain: boolean): void;
  /** Camera direction in degrees: `around` the hand (0 = from the fingertips), `above` the palm plane. */
  view(around: number, above: number): void;
  render(): Promise<void>;
}

const nextFrame = (): Promise<void> => new Promise((resolve) => requestAnimationFrame(() => resolve()));

/** Hand viewer: one hand close up on a neutral stage. The agent's tool to check hand poses and grips. */
export function startHandViewer(handle: RendererHandle, canvas: HTMLCanvasElement): HandViewerBridge {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x3a3d44);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x777780, 1.5));
  const key = new THREE.DirectionalLight(0xffffff, 2.2);
  key.position.set(2, 5, 3);
  scene.add(key);
  const fill = new THREE.DirectionalLight(0xffffff, 1.6);
  fill.position.set(-2, -5, -3);
  scene.add(fill);
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.01, 10);
  const stage = new THREE.Group();
  scene.add(stage);
  const centre = new THREE.Vector3(0, -0.01, -0.07);
  const bridge: HandViewerBridge = {
    backend: handle.backend,
    show(pose, left, prop, plain) {
      stage.clear();
      const side = left ? -1 : 1;
      const hand = new Hand(side, plain ? codeHand(side) : heroHand(side));
      const poses: Record<string, HandPose> = plain ? HAND_POSES : HERO_POSES;
      const def = poses[pose];
      if (!def) throw new Error(`Unknown hand pose "${pose}". Known: ${Object.keys(poses).join(', ')}`);
      hand.pose(def);
      stage.add(hand.root);
      if (!prop) return;
      if (pose === 'pinch') {
        const steel = new THREE.MeshStandardMaterial({ color: 0xb8bec8, metalness: 0.8, roughness: 0.3 });
        const star = new THREE.Mesh(createShurikenGeometry(0.06), steel);
        // The star is for the left hand, the handles are for the right hand: the other hand gets the mirror.
        star.position.copy(STAR_IN_HAND.position).setX(STAR_IN_HAND.position.x * -side);
        mirrorTurn(star.quaternion.copy(STAR_IN_HAND.quaternion), left ? 1 : -1);
        hand.root.add(star);
      } else {
        const weapon = pose === 'nunchaku' ? new Nunchaku().held : pose === 'staff' ? createWeapon('staff') : createKatana().group;
        weapon.position.copy(KATANA_IN_HAND.position).setX(KATANA_IN_HAND.position.x * side);
        weapon.position.y -= plain ? 0 : heroHold(pose).room;
        mirrorTurn(weapon.quaternion.copy(KATANA_IN_HAND.quaternion), side);
        hand.root.add(weapon);
      }
    },
    view(around, above) {
      const a = THREE.MathUtils.degToRad(around);
      const b = THREE.MathUtils.degToRad(above);
      camera.position.set(Math.sin(a) * Math.cos(b), Math.sin(b), -Math.cos(a) * Math.cos(b)).multiplyScalar(2).add(centre);
      camera.up.set(0, 1, 0.001);
      camera.lookAt(centre);
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      handle.renderer.setSize(w, h, false);
      const half = 0.105;
      camera.left = -half * (w / h);
      camera.right = half * (w / h);
      camera.top = half;
      camera.bottom = -half;
      camera.updateProjectionMatrix();
    },
    async render() {
      handle.renderer.render(scene, camera);
      await nextFrame();
      await nextFrame();
    },
  };
  bridge.show('relaxed', false, false, false);
  bridge.view(30, 30);
  return bridge;
}
