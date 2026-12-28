import * as THREE from 'three/webgpu';
import {
  Animator, createSkeletonHelpers, loadCharacter, measureGroundSpeed, readRenderStats,
} from '../../engine/view/index.ts';
import type { Backend, ClipName, RendererHandle } from '../../engine/view/index.ts';
import { getCharacterDef } from './characters.ts';

/** Automation API of the asset viewer on `window.__viewer`. */
export interface ViewerBridge {
  readonly backend: Backend;
  /** Bone, triangle and clip data of the character - numeric checks to go with the images. */
  info(): {
    character: string; bones: string[]; triangles: number; skeletonHeight: number; clips: Record<string, number>;
    /** Ground speed (m/s) that each clip is made for (of use for walk and run clips) - use it to set clip speed against foot sliding. */
    groundSpeed: Record<string, number>;
  };
  /** One instance in a given clip at a given time. */
  pose(clip: ClipName, seconds: number): void;
  /** Contact sheet: one row per clip, `columns` moments of each clip from start to end. */
  sheet(columns: number): { rows: string[]; columns: number };
  view(name: 'front' | 'side' | 'back' | 'top' | 'three-quarter'): void;
  skeleton(visible: boolean): void;
  render(): Promise<void>;
}

const nextFrame = (): Promise<void> => new Promise((resolve) => requestAnimationFrame(() => resolve()));

/**
 * Asset viewer: shows a character on a neutral stage with an orthographic camera.
 * It is the agent's tool to inspect rigs and animation clips without the game around them.
 */
export async function startViewer(handle: RendererHandle, canvas: HTMLCanvasElement, characterId: string): Promise<ViewerBridge> {
  const template = await loadCharacter(getCharacterDef(characterId));
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x2a2d34);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x555560, 1.6));
  const key = new THREE.DirectionalLight(0xffffff, 2.5);
  key.position.set(3, 6, 5);
  scene.add(key);
  const grid = new THREE.GridHelper(40, 40, 0x6f7480, 0x454952);
  scene.add(grid);

  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 100);
  const stage = new THREE.Group();
  scene.add(stage);
  let animators: Animator[] = [];
  let helpers: THREE.SkeletonHelper[] = [];
  let showSkeleton = false;
  let viewName: Parameters<ViewerBridge['view']>[0] = 'three-quarter';
  const labels = document.createElement('div');
  labels.style.cssText = 'position:fixed;inset:0;pointer-events:none;font:600 12px monospace;color:#fff';
  document.body.append(labels);

  const clear = (): void => {
    for (const a of animators) {
      stage.remove(a.root);
      a.dispose();
    }
    animators = [];
    labels.replaceChildren();
  };

  const refreshHelpers = (): void => {
    for (const h of helpers) scene.remove(h);
    helpers = showSkeleton ? createSkeletonHelpers(stage) : [];
    for (const h of helpers) scene.add(h);
  };

  const VIEW_DIRS = { front: [0, 0, 1], back: [0, 0, -1], side: [1, 0, 0], top: [0, 1, 0.001], 'three-quarter': [0.55, 0.3, 1] } as const;

  /** Points the camera along the selected direction and returns its screen-right and screen-up vectors in world space. */
  const aim = (): { right: THREE.Vector3; up: THREE.Vector3 } => {
    camera.position.copy(new THREE.Vector3(...VIEW_DIRS[viewName]).normalize().multiplyScalar(40));
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld(true);
    return {
      right: new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0),
      up: new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1),
    };
  };

  /** Fits the orthographic camera to all instances. Each instance is taken as a 1.4 x 2.1 x 1.4 m box on its root. */
  const frame = (): void => {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    handle.renderer.setSize(w, h, false);
    const { right, up } = aim();
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    const corner = new THREE.Vector3();
    for (const a of animators) {
      for (let i = 0; i < 8; i++) {
        corner.set(i & 1 ? 0.7 : -0.7, i & 2 ? 2.1 : -0.25, i & 4 ? 0.7 : -0.7).add(a.root.position);
        const x = corner.dot(right);
        const y = corner.dot(up);
        minX = Math.min(minX, x);
        maxX = Math.max(maxX, x);
        minY = Math.min(minY, y);
        maxY = Math.max(maxY, y);
      }
    }
    camera.position.addScaledVector(right, (minX + maxX) / 2).addScaledVector(up, (minY + maxY) / 2);
    const aspect = w / Math.max(1, h);
    const half = Math.max((maxY - minY) / 2, (maxX - minX) / 2 / aspect) * 1.04;
    camera.left = -half * aspect;
    camera.right = half * aspect;
    camera.top = half;
    camera.bottom = -half;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld(true);
  };

  const label = (text: string, worldPos: THREE.Vector3): void => {
    const p = worldPos.clone().project(camera);
    const el = document.createElement('div');
    el.textContent = text;
    el.style.cssText = `position:absolute;left:${((p.x + 1) / 2) * 100}%;top:${((1 - p.y) / 2) * 100}%;transform:translate(-50%,0);` +
      'background:rgba(0,0,0,.6);padding:2px 6px;white-space:nowrap';
    labels.append(el);
  };

  const add = (clip: ClipName, seconds: number, x: number, z: number): Animator => {
    const a = new Animator(template);
    a.root.position.set(x, 0, z);
    stage.add(a.root);
    a.freeze(clip, seconds);
    animators.push(a);
    return a;
  };

  const bridge: ViewerBridge = {
    backend: handle.backend,
    info() {
      const probe = template.instantiate();
      const bones: string[] = [];
      let triangles = 0;
      probe.traverse((o) => {
        if ((o as THREE.Bone).isBone) bones.push(o.name);
        const mesh = o as THREE.Mesh;
        if (mesh.isMesh) triangles += (mesh.geometry.index?.count ?? mesh.geometry.getAttribute('position').count) / 3;
      });
      // Height from bone positions: the bounding box of a skinned mesh does not include the armature transform.
      probe.updateMatrixWorld(true);
      let minY = Infinity;
      let maxY = -Infinity;
      const p = new THREE.Vector3();
      probe.traverse((o) => {
        if (!(o as THREE.Bone).isBone) return;
        const y = o.getWorldPosition(p).y;
        minY = Math.min(minY, y);
        maxY = Math.max(maxY, y);
      });
      const height = Math.round((maxY - minY) * 1000) / 1000;
      const clips = Object.fromEntries(Object.entries(template.clips).map(([n, c]) => [n, Math.round(c.duration * 1000) / 1000]));
      const feet = bones.filter((b) => /(Left|Right)Foot$/.test(b));
      const footBones = feet.length === 2 ? feet : bones.filter((b) => /(Left|Right)Leg$/.test(b));
      const groundSpeed = Object.fromEntries(
        (Object.keys(template.clips) as ClipName[]).map((n) => [n, measureGroundSpeed(template, n, footBones)]),
      );
      return { character: characterId, bones, triangles, skeletonHeight: height, clips, groundSpeed };
    },
    pose(clip, seconds) {
      clear();
      add(clip, seconds, 0, 0);
      refreshHelpers();
      frame();
      label(`${clip} @ ${seconds.toFixed(2)} s`, new THREE.Vector3(0, 0, 0));
    },
    sheet(columns) {
      clear();
      const rows = Object.keys(template.clips) as ClipName[];
      // The grid lies in the screen plane of the selected view, so rows and columns stay straight for all views.
      const { right, up } = aim();
      const cell = (r: number, c: number): THREE.Vector3 =>
        new THREE.Vector3().addScaledVector(right, c * 1.7).addScaledVector(up, -r * 2.75);
      const timeAt = (clip: ClipName, c: number): number => (template.clips[clip]!.duration * c) / Math.max(1, columns - 1);
      rows.forEach((clip, r) => {
        for (let c = 0; c < columns; c++) add(clip, timeAt(clip, c), 0, 0).root.position.copy(cell(r, c));
      });
      grid.visible = false;
      refreshHelpers();
      frame();
      rows.forEach((clip, r) => {
        for (let c = 0; c < columns; c++) label(`${clip} ${timeAt(clip, c).toFixed(2)}s`, cell(r, c).addScaledVector(up, -0.22));
      });
      return { rows, columns };
    },
    view(name) {
      viewName = name;
      frame();
    },
    skeleton(visible) {
      showSkeleton = visible;
      refreshHelpers();
    },
    async render() {
      handle.renderer.render(scene, camera);
      readRenderStats(handle.renderer);
      await nextFrame();
      await nextFrame();
    },
  };
  bridge.pose('idle', 0);
  await bridge.render();
  return bridge;
}
