import * as THREE from 'three/webgpu';
import { keepOutOfSurfaceBuffers } from '../../engine/view/index.ts';

const BOX = 26;
const HEIGHT = 16;
const SPEED = 19;
const STREAK = 0.55;

/** Rain streaks as one line mesh in a box that follows the camera. View-only; positions come from a fixed seed. */
export class Rain {
  readonly object: THREE.LineSegments;
  private readonly base: Float32Array;
  private readonly positions: Float32Array;
  private readonly attribute: THREE.BufferAttribute;
  private fall = 0;

  constructor(count: number) {
    this.base = new Float32Array(count * 3);
    this.positions = new Float32Array(count * 6);
    let s = 12345;
    const rand = (): number => {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      return s / 4294967296;
    };
    for (let i = 0; i < count * 3; i += 3) {
      this.base[i] = (rand() - 0.5) * BOX;
      this.base[i + 1] = rand() * HEIGHT;
      this.base[i + 2] = (rand() - 0.5) * BOX;
    }
    const geometry = new THREE.BufferGeometry();
    this.attribute = new THREE.BufferAttribute(this.positions, 3);
    this.attribute.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('position', this.attribute);
    const material = new THREE.LineBasicNodeMaterial({
      color: 0xaebfe0, transparent: true, opacity: 0.32, depthWrite: false, fog: false,
    });
    keepOutOfSurfaceBuffers(material);
    this.object = new THREE.LineSegments(geometry, material);
    this.object.frustumCulled = false;
    this.object.visible = count > 0;
  }

  /** Part of the streaks that is drawn, 0..1. */
  setAmount(part: number): void {
    this.object.geometry.setDrawRange(0, Math.round((this.base.length / 3) * part) * 2);
  }

  advance(dt: number): void {
    this.fall = (this.fall + dt * SPEED) % HEIGHT;
  }

  /** Writes streak positions around the camera. The slight slant gives the feeling of wind. */
  update(camera: THREE.Vector3): void {
    const p = this.positions;
    const b = this.base;
    const wrap = (v: number, centre: number, size: number): number => centre + ((((v - centre) % size) + size * 1.5) % size) - size / 2;
    for (let i = 0, j = 0; i < b.length; i += 3, j += 6) {
      const x = wrap(b[i]!, camera.x, BOX);
      const z = wrap(b[i + 2]!, camera.z, BOX);
      const y = ((b[i + 1]! - this.fall + HEIGHT) % HEIGHT) + camera.y - 4;
      p[j] = x;
      p[j + 1] = y;
      p[j + 2] = z;
      p[j + 3] = x + 0.06;
      p[j + 4] = y + STREAK;
      p[j + 5] = z + 0.03;
    }
    this.attribute.needsUpdate = true;
  }
}
