import * as THREE from 'three/webgpu';
import { keepOutOfSurfaceBuffers } from '../../../engine/view/index.ts';
import type { LightDef, PetalsDef, ShaftDef } from '../../sim/index.ts';
import { lcg, paintTexture } from './noise.ts';

const PETAL_BOX = 30;
const PETAL_HEIGHT = 11;

/** Petals or leaves that fall slowly around the camera, turn in the air and drift with the wind. One draw call. */
export class Petals {
  readonly object: THREE.InstancedMesh;
  private readonly seeds: { x: number; y: number; z: number; fall: number; sway: number; spin: number; size: number }[] = [];
  private readonly matrix = new THREE.Matrix4();
  private readonly quat = new THREE.Quaternion();
  private readonly euler = new THREE.Euler();
  private readonly pos = new THREE.Vector3();
  private readonly scale = new THREE.Vector3();

  constructor(def: PetalsDef) {
    const rand = lcg(77);
    // A petal is a small bent leaf: four triangles around a raised middle line.
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute([
      0, 0, -0.5, 0.36, 0.1, 0, 0, 0, 0.05, -0.36, 0.1, 0, 0.14, 0.05, 0.5, -0.14, 0.05, 0.5,
    ], 3));
    geometry.setIndex([0, 2, 1, 0, 3, 2, 1, 2, 4, 3, 5, 2, 2, 5, 4]);
    geometry.computeVertexNormals();
    const material = new THREE.MeshStandardMaterial({
      color: 0xffffff, side: THREE.DoubleSide, roughness: 0.8, emissive: def.color, emissiveIntensity: 0.22,
    });
    this.object = new THREE.InstancedMesh(geometry, material, def.count);
    this.object.frustumCulled = false;
    const base = new THREE.Color(def.color);
    const tint = new THREE.Color();
    for (let i = 0; i < def.count; i++) {
      this.seeds.push({
        x: rand() * PETAL_BOX, y: rand() * PETAL_HEIGHT, z: rand() * PETAL_BOX, fall: 0.42 + rand() * 0.4, sway: rand() * 6.28,
        spin: 0.6 + rand() * 1.8, size: 0.045 + rand() * 0.04,
      });
      this.object.setColorAt(i, tint.copy(base).lerp(new THREE.Color(0xffffff), rand() * 0.5));
      this.object.setMatrixAt(i, this.matrix.makeScale(0, 0, 0));
    }
  }

  update(camera: THREE.Vector3, time: number): void {
    const wrap = (v: number, centre: number, size: number): number => centre + ((((v - centre) % size) + size * 1.5) % size) - size / 2;
    this.seeds.forEach((s, i) => {
      const sway = Math.sin(time * 0.9 + s.sway);
      const x = wrap(s.x + time * 0.55 + sway * 0.5, camera.x, PETAL_BOX);
      const z = wrap(s.z + time * 0.2 + Math.cos(time * 0.7 + s.sway) * 0.5, camera.z, PETAL_BOX);
      const y = wrap(s.y - time * s.fall, camera.y + 2, PETAL_HEIGHT);
      this.quat.setFromEuler(this.euler.set(time * s.spin + s.sway, s.sway + time * 0.5, sway * 0.9));
      this.object.setMatrixAt(i, this.matrix.compose(this.pos.set(x, y, z), this.quat, this.scale.setScalar(s.size)));
    });
    this.object.instanceMatrix.needsUpdate = true;
  }
}

/** Material of light in the air: it adds to the picture behind it and leaves the surface buffers alone. */
function lightMaterial(map: THREE.Texture): THREE.MeshBasicNodeMaterial {
  const material = new THREE.MeshBasicNodeMaterial({
    map, vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false,
  });
  keepOutOfSurfaceBuffers(material);
  return material;
}

/** Quads that turn to the camera each frame. One draw call for all. */
class Quads {
  readonly object: THREE.Mesh;
  private readonly position: THREE.BufferAttribute;
  private readonly color: THREE.BufferAttribute;

  constructor(count: number, map: THREE.Texture) {
    const geometry = new THREE.BufferGeometry();
    this.position = new THREE.BufferAttribute(new Float32Array(count * 12), 3).setUsage(THREE.DynamicDrawUsage);
    this.color = new THREE.BufferAttribute(new Float32Array(count * 12), 3).setUsage(THREE.DynamicDrawUsage);
    const uv = new Float32Array(count * 8);
    const index: number[] = [];
    for (let i = 0; i < count; i++) {
      uv.set([0, 0, 1, 0, 1, 1, 0, 1], i * 8);
      index.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3);
    }
    geometry.setAttribute('position', this.position);
    geometry.setAttribute('color', this.color);
    geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geometry.setIndex(index);
    this.object = new THREE.Mesh(geometry, lightMaterial(map));
    this.object.frustumCulled = false;
    this.object.renderOrder = 5;
  }

  /** Corner `k` (0..3) of the quad `i`. */
  corner(i: number, k: number, x: number, y: number, z: number, c: THREE.Color, strength: number): void {
    this.position.setXYZ(i * 4 + k, x, y, z);
    this.color.setXYZ(i * 4 + k, c.r * strength, c.g * strength, c.b * strength);
  }

  flush(): void {
    this.position.needsUpdate = true;
    this.color.needsUpdate = true;
  }
}

/** Soft glow in the air around each lamp and torch. It follows the flicker of the light. */
export class Halos {
  readonly object: THREE.Mesh;
  private readonly quads: Quads;
  private readonly lamps: { pos: THREE.Vector3; color: THREE.Color; size: number }[];
  private readonly right = new THREE.Vector3();
  private readonly up = new THREE.Vector3();
  private readonly at = new THREE.Vector3();

  constructor(lights: LightDef[]) {
    this.lamps = lights.map((l) => ({
      pos: new THREE.Vector3(...l.pos), color: new THREE.Color(l.color), size: 0.75 + Math.min(1.2, l.intensity * 0.028),
    }));
    this.quads = new Quads(this.lamps.length, paintTexture(64, 64, (g) => {
      const glow = g.createRadialGradient(32, 32, 0, 32, 32, 32);
      for (const [at, v] of [[0, 1], [0.12, 0.55], [0.3, 0.22], [0.6, 0.06], [1, 0]] as const) {
        glow.addColorStop(at, `rgba(255,255,255,${v})`);
      }
      g.fillStyle = glow;
      g.fillRect(0, 0, 64, 64);
    }));
    this.object = this.quads.object;
    this.object.visible = lights.length > 0;
  }

  /** `level(i)` is the brightness of the light `i` now against its normal value. */
  update(camera: THREE.Camera, level: (i: number) => number): void {
    this.right.setFromMatrixColumn(camera.matrixWorld, 0);
    this.up.setFromMatrixColumn(camera.matrixWorld, 1);
    this.lamps.forEach((lamp, i) => {
      // A little nearer to the camera than the lamp, so that the lamp itself does not cut the glow.
      this.at.setFromMatrixPosition(camera.matrixWorld).sub(lamp.pos);
      const distance = this.at.length();
      this.at.multiplyScalar(Math.min(0.45, distance * 0.3) / (distance || 1)).add(lamp.pos);
      const strength = 0.34 * level(i) * Math.min(1, distance / 2.5);
      const s = lamp.size;
      for (const [k, sx, sy] of [[0, -1, -1], [1, 1, -1], [2, 1, 1], [3, -1, 1]] as const) {
        this.quads.corner(
          i, k, this.at.x + (this.right.x * sx + this.up.x * sy) * s, this.at.y + (this.right.y * sx + this.up.y * sy) * s,
          this.at.z + (this.right.z * sx + this.up.z * sy) * s, lamp.color, strength,
        );
      }
    });
    this.quads.flush();
  }
}

/** Beams of light in the air, for example below a church window. Each beam turns around its own line to the camera. */
export class Shafts {
  readonly object: THREE.Mesh;
  private readonly quads: Quads;
  private readonly beams: { from: THREE.Vector3; to: THREE.Vector3; axis: THREE.Vector3; width: [number, number]; color: THREE.Color;
    strength: number }[];
  private readonly side = new THREE.Vector3();
  private readonly look = new THREE.Vector3();

  constructor(shafts: ShaftDef[]) {
    this.beams = shafts.map((s) => {
      const from = new THREE.Vector3(...s.from);
      const to = new THREE.Vector3(...s.to);
      return { from, to, axis: to.clone().sub(from).normalize(), width: s.width, color: new THREE.Color(s.color), strength: s.strength };
    });
    this.quads = new Quads(this.beams.length, paintTexture(64, 128, (g) => {
      const image = g.createImageData(64, 128);
      for (let y = 0; y < 128; y++) {
        for (let x = 0; x < 64; x++) {
          // Soft at the two sides, fades from the window down to the floor.
          const across = Math.sin((x / 63) * Math.PI) ** 2;
          const along = Math.min(1, y / 10) * (1 - y / 127) ** 0.8;
          image.data.set([255, 255, 255, Math.round(255 * across * along)], (y * 64 + x) * 4);
        }
      }
      g.putImageData(image, 0, 0);
    }));
    this.object = this.quads.object;
    this.object.visible = shafts.length > 0;
  }

  update(camera: THREE.Vector3, time: number): void {
    this.beams.forEach((b, i) => {
      this.look.copy(b.from).add(b.to).multiplyScalar(0.5).sub(camera);
      this.side.crossVectors(b.axis, this.look).normalize();
      // Dust in the air: the light breathes slowly.
      const strength = b.strength * (0.88 + 0.12 * Math.sin(time * 0.5 + i * 1.9));
      const corners = [[0, b.to, -b.width[1]], [1, b.to, b.width[1]], [2, b.from, b.width[0]], [3, b.from, -b.width[0]]] as const;
      for (const [k, end, w] of corners) {
        const half = w / 2;
        const { x, y, z } = this.side;
        this.quads.corner(i, k, end.x + x * half, end.y + y * half, end.z + z * half, b.color, strength);
      }
    });
    this.quads.flush();
  }
}
