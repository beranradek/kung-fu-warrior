import * as THREE from 'three/webgpu';
import type { Backend, RendererHandle } from '../../engine/view/index.ts';
import { Hand, HAND_POSES, KATANA_IN_HAND, STAR_IN_HAND } from './hand.ts';
import type { HandPoseName } from './hand.ts';
import { createKatana, createShurikenGeometry } from './viewModel.ts';

/** Automation API of the hand viewer on `window.__hands`. */
export interface HandViewerBridge {
  readonly backend: Backend;
  /** Shows one hand in a pose. `prop` puts the katana (right hand) or a star (left hand) in it. */
  show(pose: string, left: boolean, prop: boolean): void;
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
    show(pose, left, prop) {
      stage.clear();
      const hand = new Hand(left ? -1 : 1);
      const def = HAND_POSES[pose as HandPoseName];
      if (!def) throw new Error(`Unknown hand pose "${pose}". Known: ${Object.keys(HAND_POSES).join(', ')}`);
      hand.pose(def);
      stage.add(hand.root);
      if (!prop) return;
      if (left) {
        const steel = new THREE.MeshStandardMaterial({ color: 0xb8bec8, metalness: 0.8, roughness: 0.3 });
        const star = new THREE.Mesh(createShurikenGeometry(0.06), steel);
        star.position.copy(STAR_IN_HAND.position);
        star.quaternion.copy(STAR_IN_HAND.quaternion);
        hand.root.add(star);
      } else {
        const katana = createKatana().group;
        katana.position.copy(KATANA_IN_HAND.position);
        katana.quaternion.copy(KATANA_IN_HAND.quaternion);
        hand.root.add(katana);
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
  bridge.show('relaxed', false, false);
  bridge.view(30, 30);
  return bridge;
}
