import * as THREE from 'three/webgpu';
import { keepOutOfSurfaceBuffers } from '../../engine/view/index.ts';

const GRAVITY = 9.8;
const MAX_DROPS = 192;
const MAX_SPARKS = 64;
const MAX_STAINS = 256;
const MAX_MISTS = 24;
const MIST_SECONDS = 0.28;
const DUST_SECONDS = 0.85;
const MAX_MARKS = 64;
/** A mark lies this far in front of the surface (metres). */
const MARK_GAP = 0.004;
const BLOOD = 0x8a0d0a;
const MAX_DEBRIS = 320;
const DEBRIS_FADE_SECONDS = 0.7;

type Spot = Readonly<{ x: number; y: number; z: number }>;

interface Particle {
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  life: number;
  size: number;
  floorY: number;
}

interface Stain {
  x: number; y: number; z: number;
  spin: number;
  size: number;
  /** Seconds of growth that remain; a stain grows from `from` to full size. */
  grow: number;
  growTotal: number;
  from: number;
}

/** Soft cloud: it grows and fades in `seconds`. */
interface Mist {
  sprite: THREE.Sprite;
  life: number;
  seconds: number;
  size: number;
  opacity: number;
  vx: number; vy: number; vz: number;
}

/** Small repeatable random generator, so that screenshots of effects are the same each run (view-only). */
function lcg(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** Alpha texture of one blood splat: a centre blot with lobes and small satellite drops. */
function createSplatTexture(rand: () => number): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#fff';
  const blot = (x: number, y: number, r: number): void => {
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
  };
  const c = size / 2;
  blot(c, c, size * 0.2);
  for (let i = 0; i < 9; i++) {
    const a = rand() * Math.PI * 2;
    const d = size * (0.1 + rand() * 0.14);
    blot(c + Math.cos(a) * d, c + Math.sin(a) * d, size * (0.07 + rand() * 0.08));
  }
  for (let i = 0; i < 14; i++) {
    const a = rand() * Math.PI * 2;
    const d = size * (0.3 + rand() * 0.16);
    blot(c + Math.cos(a) * d, c + Math.sin(a) * d, size * (0.008 + rand() * 0.022));
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** Alpha texture of the mark of a blade: a long thin cut with rough edges, along the X axis. */
function createCutTexture(rand: () => number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 32;
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#fff';
  g.beginPath();
  const edge = (side: 1 | -1, i: number): void => {
    const u = i / 24;
    const half = Math.sin(u * Math.PI) ** 0.7 * (3.2 + rand() * 2.6) * (1.15 - u * 0.5);
    g.lineTo(2 + u * 124, 16 + side * half);
  };
  g.moveTo(2, 16);
  for (let i = 1; i < 24; i++) edge(-1, i);
  g.lineTo(126, 16);
  for (let i = 23; i > 0; i--) edge(1, i);
  g.fill();
  return new THREE.CanvasTexture(canvas);
}

function createMistTexture(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const g = canvas.getContext('2d')!;
  const gradient = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  gradient.addColorStop(0, 'rgba(255,255,255,0.9)');
  gradient.addColorStop(0.5, 'rgba(255,255,255,0.35)');
  gradient.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gradient;
  g.fillRect(0, 0, size, size);
  return new THREE.CanvasTexture(canvas);
}

/** Pool of small stretched particles that fly on a ballistic path. One draw call. */
class Burst {
  readonly mesh: THREE.InstancedMesh;
  readonly particles: Particle[] = [];
  private next = 0;
  private readonly matrix = new THREE.Matrix4();
  private readonly quat = new THREE.Quaternion();
  private readonly pos = new THREE.Vector3();
  private readonly scale = new THREE.Vector3();
  private readonly dir = new THREE.Vector3();
  private readonly forward = new THREE.Vector3(0, 0, 1);
  private readonly stretch: number;

  constructor(material: THREE.Material, count: number, stretch: number) {
    this.stretch = stretch;
    this.mesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), material, count);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    for (let i = 0; i < count; i++) {
      this.particles.push({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, life: 0, size: 0, floorY: 0 });
      this.mesh.setMatrixAt(i, this.matrix.makeScale(0, 0, 0));
    }
  }

  spawn(): Particle {
    const p = this.particles[this.next]!;
    this.next = (this.next + 1) % this.particles.length;
    return p;
  }

  /** Moves the particles. `onLand` gets each particle that reaches its floor. */
  advance(dt: number, onLand?: (p: Particle) => void): void {
    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i]!;
      if (p.life <= 0) continue;
      p.life -= dt;
      p.vy -= GRAVITY * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      if (p.y <= p.floorY) {
        p.life = 0;
        onLand?.(p);
      }
      this.write(i, p);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  write(i: number, p: Particle): void {
    if (p.life <= 0) {
      this.mesh.setMatrixAt(i, this.matrix.makeScale(0, 0, 0));
      return;
    }
    const speed = Math.hypot(p.vx, p.vy, p.vz);
    if (speed > 1e-4) this.quat.setFromUnitVectors(this.forward, this.dir.set(p.vx / speed, p.vy / speed, p.vz / speed));
    else this.quat.identity();
    this.scale.set(p.size, p.size, p.size * (1 + speed * this.stretch));
    this.mesh.setMatrixAt(i, this.matrix.compose(this.pos.set(p.x, p.y, p.z), this.quat, this.scale));
  }

  /** Writes all matrices now, so that a frame drawn before the next `advance` shows new particles. */
  flush(): void {
    for (let i = 0; i < this.particles.length; i++) this.write(i, this.particles[i]!);
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

interface Piece {
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  rx: number; ry: number; rz: number;
  wx: number; wy: number; wz: number;
  sx: number; sy: number; sz: number;
  life: number;
  floorY: number;
  resting: boolean;
}

/** Pool of small scraps (chips, shards, stones, paper): they fly, turn, bounce on the ground, lie there and then go away. */
class Debris {
  readonly mesh: THREE.InstancedMesh;
  private readonly pieces: Piece[] = [];
  private next = 0;
  private readonly matrix = new THREE.Matrix4();
  private readonly quat = new THREE.Quaternion();
  private readonly euler = new THREE.Euler();
  private readonly pos = new THREE.Vector3();
  private readonly scale = new THREE.Vector3();
  private readonly color = new THREE.Color();

  constructor() {
    const material = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85 });
    this.mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), material, MAX_DEBRIS);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    for (let i = 0; i < MAX_DEBRIS; i++) {
      this.pieces.push({
        x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, rx: 0, ry: 0, rz: 0, wx: 0, wy: 0, wz: 0, sx: 0, sy: 0, sz: 0,
        life: 0, floorY: 0, resting: true,
      });
      this.mesh.setMatrixAt(i, this.matrix.makeScale(0, 0, 0));
      this.mesh.setColorAt(i, this.color.set(0x8a5a30));
    }
  }

  /** `color` in place of the colours of wood. */
  spawn(shade: number, color?: number): Piece {
    const i = this.next;
    this.next = (this.next + 1) % MAX_DEBRIS;
    // Wood colours from dark to light.
    if (color === undefined) this.color.setRGB(0.3 + shade * 0.32, 0.17 + shade * 0.2, 0.08 + shade * 0.1);
    else this.color.setHex(color).multiplyScalar(0.8 + shade * 0.4);
    this.mesh.setColorAt(i, this.color);
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    const p = this.pieces[i]!;
    p.resting = false;
    return p;
  }

  advance(dt: number): void {
    let moved = false;
    for (let i = 0; i < MAX_DEBRIS; i++) {
      const p = this.pieces[i]!;
      if (p.life <= 0) continue;
      p.life -= dt;
      if (!p.resting) {
        p.vy -= GRAVITY * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.z += p.vz * dt;
        p.rx += p.wx * dt;
        p.ry += p.wy * dt;
        p.rz += p.wz * dt;
        const ground = p.floorY + Math.min(p.sx, p.sy, p.sz) * 0.5;
        if (p.y <= ground) {
          p.y = ground;
          if (Math.abs(p.vy) < 1.2) {
            // The piece comes to rest flat on the ground.
            p.resting = true;
            p.rx = Math.round(p.rx / Math.PI) * Math.PI;
            p.rz = Math.round(p.rz / Math.PI) * Math.PI + (p.sy > p.sx ? Math.PI / 2 : 0);
          } else {
            p.vy = -p.vy * 0.32;
            p.vx *= 0.6;
            p.vz *= 0.6;
            p.wx *= 0.5;
            p.wy *= 0.5;
            p.wz *= 0.5;
          }
        }
      } else if (p.life > DEBRIS_FADE_SECONDS) {
        continue;
      }
      this.write(i, p);
      moved = true;
    }
    if (moved) this.mesh.instanceMatrix.needsUpdate = true;
  }

  /** What lay on a thing that is gone, or flew to it, falls to `floorY`. */
  fall(x: number, z: number, reach: number, floorY: number): void {
    for (const p of this.pieces) {
      if (p.life <= 0 || p.floorY <= floorY + 0.02 || Math.hypot(p.x - x, p.z - z) > reach) continue;
      p.floorY = floorY;
      p.resting = false;
    }
  }

  write(i: number, p: Piece): void {
    if (p.life <= 0) {
      this.mesh.setMatrixAt(i, this.matrix.makeScale(0, 0, 0));
      return;
    }
    const k = Math.min(1, p.life / DEBRIS_FADE_SECONDS);
    this.quat.setFromEuler(this.euler.set(p.rx, p.ry, p.rz));
    this.mesh.setMatrixAt(i, this.matrix.compose(this.pos.set(p.x, p.y, p.z), this.quat, this.scale.set(p.sx * k, p.sy * k, p.sz * k)));
  }

  flush(): void {
    for (let i = 0; i < MAX_DEBRIS; i++) this.write(i, this.pieces[i]!);
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

const FACE = new THREE.Vector3(0, 0, 1);
const WAVE_SECONDS = 0.55;

/** Flat ring with a hot outer edge, 1 m in radius. */
function createWave(): THREE.Mesh {
  const geometry = new THREE.RingGeometry(0.62, 1, 64, 4).rotateX(-Math.PI / 2);
  const position = geometry.getAttribute('position');
  const colors = new Float32Array(position.count * 3);
  for (let i = 0; i < position.count; i++) {
    const k = ((Math.hypot(position.getX(i), position.getZ(i)) - 0.62) / 0.38) ** 2;
    colors.set([1.9 * k, 0.75 * k, 0.28 * k], i * 3);
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const material = new THREE.MeshBasicNodeMaterial({
    vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
  });
  keepOutOfSurfaceBuffers(material);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.visible = false;
  mesh.renderOrder = 4;
  return mesh;
}

/**
 * View-only hit effects: blood drops that fall and leave stains on the ground, a blood pool below a dead body,
 * a short red mist at the wound and sparks where steel hits a hard surface.
 */
export class HitEffects {
  readonly object = new THREE.Group();
  private readonly drops: Burst;
  private readonly sparks: Burst;
  private readonly debris = new Debris();
  private readonly stains: THREE.InstancedMesh;
  private readonly stainData: Stain[] = [];
  private nextStain = 0;
  private stainsDirty = false;
  private readonly marks: THREE.InstancedMesh;
  private nextMark = 0;
  private readonly mists: Mist[] = [];
  private nextMist = 0;
  private readonly wave = { mesh: createWave(), life: 0, radius: 1 };
  private readonly rand = lcg(20261228);
  private readonly matrix = new THREE.Matrix4();
  private readonly quat = new THREE.Quaternion();
  private readonly euler = new THREE.Euler();
  private readonly pos = new THREE.Vector3();
  private readonly scale = new THREE.Vector3();
  private readonly color = new THREE.Color();
  private readonly turn = new THREE.Quaternion();
  private readonly light: THREE.Color;

  /** `light` is the light on a white surface of the level: soft clouds have no shading of their own. */
  constructor(light: THREE.Color) {
    this.light = light;
    // Fresh blood is dark and glossy; on the wet ground it takes the reflections of the lanterns.
    this.drops = new Burst(new THREE.MeshStandardMaterial({ color: BLOOD, roughness: 0.2, metalness: 0 }), MAX_DROPS, 0.1);
    const sparkMaterial = new THREE.MeshBasicMaterial({ color: 0xffc870 });
    sparkMaterial.color.multiplyScalar(4);
    this.sparks = new Burst(sparkMaterial, MAX_SPARKS, 0.22);

    const plane = new THREE.PlaneGeometry(1, 1);
    plane.rotateX(-Math.PI / 2);
    const stainMaterial = new THREE.MeshStandardMaterial({
      color: 0x6a0807, roughness: 0.12, metalness: 0, alphaMap: createSplatTexture(this.rand), transparent: true, opacity: 0.94,
      depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    });
    this.stains = new THREE.InstancedMesh(plane, stainMaterial, MAX_STAINS);
    this.stains.frustumCulled = false;
    this.stains.castShadow = false;
    this.stains.receiveShadow = true;
    for (let i = 0; i < MAX_STAINS; i++) {
      this.stainData.push({ x: 0, y: 0, z: 0, spin: 0, size: 0, grow: 0, growTotal: 1, from: 0 });
      this.stains.setMatrixAt(i, this.matrix.makeScale(0, 0, 0));
    }

    const mistTexture = createMistTexture();
    for (let i = 0; i < MAX_MISTS; i++) {
      const material = new THREE.SpriteNodeMaterial({ map: mistTexture, color: 0x8a1410, transparent: true, depthWrite: false });
      keepOutOfSurfaceBuffers(material);
      const sprite = new THREE.Sprite(material);
      sprite.visible = false;
      this.mists.push({ sprite, life: 0, seconds: MIST_SECONDS, size: 0.3, opacity: 0.55, vx: 0, vy: 0, vz: 0 });
      this.object.add(sprite);
    }
    const markMaterial = new THREE.MeshStandardMaterial({
      roughness: 0.95, alphaMap: createCutTexture(this.rand), transparent: true, opacity: 0.9, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    });
    this.marks = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), markMaterial, MAX_MARKS);
    this.marks.frustumCulled = false;
    this.marks.receiveShadow = true;
    for (let i = 0; i < MAX_MARKS; i++) {
      this.marks.setMatrixAt(i, this.matrix.makeScale(0, 0, 0));
      this.marks.setColorAt(i, this.color.setHex(0xffffff));
    }
    this.object.add(this.drops.mesh, this.sparks.mesh, this.stains, this.marks, this.debris.mesh, this.wave.mesh);
  }

  /**
   * Blood from a wound at (x, y, z). The spray goes along (dx, dz), away from the attacker.
   * `floorY` is the height where the drops land; `strength` is 0..1 (1 = heavy cut).
   */
  blood(x: number, y: number, z: number, dx: number, dz: number, floorY: number, strength: number): void {
    const rand = this.rand;
    const count = Math.round(10 + strength * 18);
    for (let i = 0; i < count; i++) {
      const p = this.drops.spawn();
      const speed = 0.6 + rand() * (2.2 + strength * 2.4);
      const side = (rand() - 0.5) * 1.5;
      p.x = x + (rand() - 0.5) * 0.08;
      p.y = y + (rand() - 0.5) * 0.12;
      p.z = z + (rand() - 0.5) * 0.08;
      p.vx = (dx - dz * side) * speed;
      p.vz = (dz + dx * side) * speed;
      p.vy = 0.4 + rand() * (2 + strength * 1.6);
      p.life = 3;
      p.size = 0.007 + rand() * rand() * 0.02;
      p.floorY = floorY;
    }
    this.drops.flush();
    this.puff(x, y, z, 0x8a1410, 0.22 + strength * 0.22, 0.55);
  }

  /** Blood pool that grows slowly below a body at (x, z). */
  pool(x: number, floorY: number, z: number): void {
    this.addStain(x, floorY, z, 1.3 + this.rand() * 0.4, 5);
    for (let i = 0; i < 3; i++) {
      const a = this.rand() * Math.PI * 2;
      this.addStain(x + Math.cos(a) * 0.4, floorY, z + Math.sin(a) * 0.4, 0.35 + this.rand() * 0.3, 3.2);
    }
  }

  /**
   * Chips from a strike on a thing, along `dir` and to both sides of it, with a little dust. `force` 1 = one cut with the katana.
   * `pottery`: shards in place of wood.
   */
  chips(at: Spot, dir: Spot, floorY: number, count: number, force: number, pottery: boolean): void {
    const rand = this.rand;
    for (let i = 0; i < count; i++) {
      const p = this.debris.spawn(pottery ? rand() : 0.45 + rand() * 0.55, pottery ? 0x3d7488 : undefined);
      // They start on the side of the player and go around the thing.
      this.launch(p, at.x - dir.x * 0.06 + (rand() - 0.5) * 0.1, at.y + (rand() - 0.5) * 0.16, at.z - dir.z * 0.06 + (rand() - 0.5) * 0.1,
        floorY);
      const side = (rand() < 0.5 ? -1 : 1) * (0.5 + rand() * 1.5);
      const along = -0.3 + rand() * 2.6;
      const speed = 0.7 + force * 0.6;
      p.vx = (dir.x * along - dir.z * side) * speed;
      p.vz = (dir.z * along + dir.x * side) * speed;
      p.vy = (0.6 + rand() * 2.4) * speed;
      // Most are small; some are long splinters.
      const long = rand() < 0.3 && !pottery;
      p.sx = 0.008 + rand() * 0.016;
      p.sy = long ? 0.09 + rand() * 0.13 : 0.02 + rand() * 0.045;
      p.sz = 0.005 + rand() * 0.007;
      p.life = 4 + rand() * 4;
    }
    this.debris.flush();
    this.tinted(this.puff(at.x, at.y, at.z, 0xcdb28c, 0.35 + force * 0.25, 0.3));
  }

  /** A thing at (x, z) is gone: scraps that lay on it fall. */
  dropScraps(x: number, z: number, reach: number, floorY: number): void {
    this.debris.fall(x, z, reach, floorY);
  }

  /** Dust of a wooden thing that breaks: clouds from its middle that go with the strike and out over the ground. */
  woodDust(centre: Spot, size: readonly number[], dir: Spot, force: number): void {
    const rand = this.rand;
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 + rand();
      const [u, v] = [Math.cos(a), Math.sin(a)];
      const y = centre.y + (rand() - 0.6) * size[1]! * 0.5;
      const mist = this.tinted(this.puff(centre.x + u * size[0]! * 0.3, y, centre.z + v * size[2]! * 0.3, 0xc4aa86,
        0.7 + force * 0.35 + rand() * 0.3, 0.3));
      mist.life = mist.seconds = 0.7 + rand() * 0.5;
      mist.vx = u * 0.5 + dir.x * force * 0.9;
      mist.vy = 0.15;
      mist.vz = v * 0.5 + dir.z * force * 0.9;
    }
  }

  /** Bowls, jars and books that were on a shelf. */
  crockery(centre: Spot, size: readonly number[], dir: Spot, floorY: number): void {
    this.scraps(centre, size, dir, floorY, 34, [0x3e6a78, 0xa8452e, 0xd8c8a4, 0x55683c], (p, rand) => {
      const book = rand() < 0.25;
      p.sx = book ? 0.04 : 0.03 + rand() * 0.05;
      p.sy = book ? 0.2 : 0.03 + rand() * 0.05;
      p.sz = book ? 0.15 : 0.007;
    });
  }

  /** Torn paper of a folding screen. */
  paper(centre: Spot, size: readonly number[], dir: Spot, floorY: number): void {
    this.scraps(centre, size, dir, floorY, 24, [0xecdfc0, 0xe4d6b4, 0x8c9a98], (p, rand) => {
      p.sx = 0.08 + rand() * 0.2;
      p.sy = 0.1 + rand() * 0.26;
      p.sz = 0.002;
      p.vy *= 0.5;
    });
  }

  private scraps(
    centre: Spot, size: readonly number[], dir: Spot, floorY: number, count: number, colors: readonly number[],
    shape: (p: Piece, rand: () => number) => void,
  ): void {
    const rand = this.rand;
    for (let i = 0; i < count; i++) {
      const p = this.debris.spawn(rand(), colors[i % colors.length]!);
      this.launch(p, centre.x + (rand() - 0.5) * size[0]! * 0.8, centre.y + (rand() - 0.5) * size[1]! * 0.8, centre.z, floorY);
      const along = 0.3 + rand() * 1.9;
      p.vx = dir.x * along + (rand() - 0.5) * 1.6;
      p.vz = dir.z * along + (rand() - 0.5) * 1.6;
      p.vy = 0.3 + rand() * 1.6;
      p.life = 8 + rand() * 5;
      shape(p, rand);
    }
    this.debris.flush();
  }

  /** A cloud takes the light of the level. */
  private tinted(mist: Mist): Mist {
    (mist.sprite.material as THREE.SpriteMaterial).color.multiply(this.light);
    return mist;
  }

  /** A pot breaks into shards. */
  potBreak(centre: Spot, size: [number, number, number], dx: number, dz: number, floorY: number): void {
    const rand = this.rand;
    for (let i = 0; i < 34; i++) {
      const p = this.debris.spawn(rand(), i % 5 === 0 ? 0xe6d9b8 : 0x3d7488);
      const a = rand() * Math.PI * 2;
      const ox = Math.cos(a) * size[0] * 0.4;
      const oz = Math.sin(a) * size[2] * 0.4;
      this.launch(p, centre.x + ox, centre.y + (rand() - 0.5) * size[1] * 0.7, centre.z + oz, floorY);
      p.vx = Math.cos(a) * (0.5 + rand() * 1.6) + dx * (0.8 + rand() * 1.6);
      p.vz = Math.sin(a) * (0.5 + rand() * 1.6) + dz * (0.8 + rand() * 1.6);
      p.vy = 0.8 + rand() * 2.2;
      p.sx = 0.03 + rand() * 0.06;
      p.sy = 0.03 + rand() * 0.06;
      p.sz = 0.007;
      p.life = 7 + rand() * 5;
    }
    this.debris.flush();
    this.puff(centre.x, centre.y, centre.z, 0xc8c2b4, 0.6, 0.35);
  }

  /** A heavy strike on the ground: a ring of light runs out to the radius that hits, with dust and stones. */
  shockWave(x: number, y: number, z: number, radius: number): void {
    const rand = this.rand;
    this.wave.life = WAVE_SECONDS;
    this.wave.radius = radius;
    this.wave.mesh.position.set(x, y + 0.06, z);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + rand();
      const d = radius * (0.35 + rand() * 0.5);
      this.puff(x + Math.cos(a) * d, y + 0.3, z + Math.sin(a) * d, 0xb0a48e, 2.2, 0.4);
    }
    for (let i = 0; i < 26; i++) {
      const p = this.debris.spawn(rand(), 0x6d675c);
      const a = rand() * Math.PI * 2;
      const d = 0.4 + rand() * radius * 0.6;
      this.launch(p, x + Math.cos(a) * d, y + 0.05, z + Math.sin(a) * d, y);
      p.vx = Math.cos(a) * (1 + rand() * 3);
      p.vz = Math.sin(a) * (1 + rand() * 3);
      p.vy = 2 + rand() * 4;
      p.sx = p.sy = 0.03 + rand() * 0.07;
      p.sz = 0.03 + rand() * 0.05;
      p.life = 4 + rand() * 3;
    }
    this.debris.flush();
  }

  /** Common start state of a wooden piece. */
  private launch(p: Piece, x: number, y: number, z: number, floorY: number): void {
    const rand = this.rand;
    p.x = x;
    p.y = Math.max(y, floorY + 0.05);
    p.z = z;
    p.rx = rand() * 6.28;
    p.ry = rand() * 6.28;
    p.rz = rand() * 6.28;
    p.wx = (rand() - 0.5) * 16;
    p.wy = (rand() - 0.5) * 10;
    p.wz = (rand() - 0.5) * 16;
    p.floorY = floorY;
  }

  /** A guard takes a strike: a little dust from the sleeves, no blood. (dx, dz) goes from the enemy to the player. */
  guardHit(x: number, y: number, z: number, dx: number, dz: number): void {
    this.puff(x + dx * 0.4, y + 0.2, z + dz * 0.4, 0xb8b0a0, 0.5, 0.45);
  }

  /**
   * Dust from the ground or from a wall: soft clouds that go out from (x, y, z), rise a little and thin out.
   * (nx, ny, nz) is the normal of the surface, `amount` 0..1.5 the size and the density.
   */
  dust(x: number, y: number, z: number, nx: number, ny: number, nz: number, color: number, amount: number): void {
    if (amount <= 0) return;
    const rand = this.rand;
    const count = 3 + Math.round(amount * 3);
    const turn = rand() * Math.PI * 2;
    for (let i = 0; i < count; i++) {
      const a = turn + (i / count) * Math.PI * 2;
      // Two directions along the surface: for the ground X and Z, for a wall the level line and up.
      const u = Math.cos(a);
      const v = Math.sin(a);
      const flat = ny > 0.5;
      const ox = flat ? u : -nz * u;
      const oy = flat ? 0 : v;
      const oz = flat ? v : nx * u;
      const mist = this.puff(x + ox * 0.12 + nx * 0.08, y + oy * 0.12 + ny * 0.08, z + oz * 0.12 + nz * 0.08, color,
        (0.7 + rand() * 0.45) * (0.7 + amount * 0.5), 0.2 + amount * 0.22);
      this.tinted(mist);
      const speed = (0.35 + rand() * 0.5) * (0.6 + amount * 0.6);
      mist.life = mist.seconds = DUST_SECONDS * (0.75 + rand() * 0.5);
      mist.vx = ox * speed + nx * 0.25;
      mist.vy = oy * speed + ny * 0.2 + 0.08;
      mist.vz = oz * speed + nz * 0.25;
    }
  }

  /** Mark of a blade on a wall, a post or the ground. It stays until `MAX_MARKS` newer ones exist. */
  mark(point: { x: number; y: number; z: number }, normal: { x: number; y: number; z: number }, color: number, length: number): void {
    const i = this.nextMark;
    this.nextMark = (this.nextMark + 1) % MAX_MARKS;
    this.pos.set(normal.x, normal.y, normal.z);
    this.quat.setFromUnitVectors(FACE, this.pos);
    // Cuts go down at an angle, to the left and to the right.
    this.quat.multiply(this.turn.setFromAxisAngle(FACE, (0.35 + this.rand() * 0.6) * (i % 2 === 0 ? 1 : -1)));
    this.pos.multiplyScalar(MARK_GAP).add(point as THREE.Vector3);
    // Two strikes at one place do not leave one mark: a little to the side and up or down.
    this.pos.add(this.scale.set(this.rand() - 0.5, (this.rand() - 0.5) * 0.7, 0).multiplyScalar(length).applyQuaternion(this.quat));
    this.marks.setMatrixAt(i, this.matrix.compose(this.pos, this.quat, this.scale.set(length, length * 0.16, 1)));
    this.marks.setColorAt(i, this.color.setHex(color));
    this.marks.instanceMatrix.needsUpdate = true;
    if (this.marks.instanceColor) this.marks.instanceColor.needsUpdate = true;
  }

  /** Short soft cloud (blood mist, wood dust). */
  private puff(x: number, y: number, z: number, color: number, size: number, opacity: number): Mist {
    const mist = this.mists[this.nextMist]!;
    this.nextMist = (this.nextMist + 1) % this.mists.length;
    mist.life = mist.seconds = MIST_SECONDS;
    mist.vx = mist.vy = mist.vz = 0;
    mist.size = size;
    mist.opacity = opacity;
    mist.sprite.position.set(x, y, z);
    mist.sprite.scale.setScalar(size * 0.4);
    const material = mist.sprite.material as THREE.SpriteMaterial;
    material.color.setHex(color);
    material.opacity = opacity;
    mist.sprite.visible = true;
    return mist;
  }

  /** Sparks where a blade or a star hits a hard surface. (nx, ny, nz) is the surface normal. */
  sparkBurst(x: number, y: number, z: number, nx: number, ny: number, nz: number): void {
    const rand = this.rand;
    for (let i = 0; i < 9; i++) {
      const p = this.sparks.spawn();
      const speed = 1.2 + rand() * 3;
      p.x = x;
      p.y = y;
      p.z = z;
      p.vx = (nx + (rand() - 0.5) * 1.5) * speed;
      p.vy = (ny + (rand() - 0.2) * 1.2) * speed;
      p.vz = (nz + (rand() - 0.5) * 1.5) * speed;
      p.life = 0.14 + rand() * 0.22;
      p.size = 0.004 + rand() * 0.005;
      p.floorY = -1000;
    }
    this.sparks.flush();
  }

  advance(dt: number): void {
    this.wave.life = Math.max(0, this.wave.life - dt);
    const wave = 1 - this.wave.life / WAVE_SECONDS;
    this.wave.mesh.visible = this.wave.life > 0;
    this.wave.mesh.scale.setScalar(this.wave.radius * (0.15 + 0.85 * (1 - (1 - wave) ** 2)));
    (this.wave.mesh.material as THREE.MeshBasicNodeMaterial).opacity = (1 - wave) ** 1.3;
    this.debris.advance(dt);
    this.drops.advance(dt, (p) => this.addStain(p.x, p.floorY, p.z, p.size * (5 + this.rand() * 7), 0.12));
    this.sparks.advance(dt);
    for (let i = 0; i < MAX_STAINS; i++) {
      const s = this.stainData[i]!;
      if (s.grow <= 0) continue;
      s.grow = Math.max(0, s.grow - dt);
      this.writeStain(i, s);
    }
    if (this.stainsDirty) {
      this.stains.instanceMatrix.needsUpdate = true;
      this.stainsDirty = false;
    }
    for (const mist of this.mists) {
      if (mist.life <= 0) continue;
      mist.life -= dt;
      const k = Math.max(0, mist.life / mist.seconds);
      const { position } = mist.sprite;
      position.set(position.x + mist.vx * dt * k, position.y + mist.vy * dt, position.z + mist.vz * dt * k);
      mist.sprite.scale.setScalar(mist.size * (0.4 + (1 - k) * 0.6));
      (mist.sprite.material as THREE.SpriteMaterial).opacity = k * mist.opacity;
      mist.sprite.visible = mist.life > 0;
    }
  }

  private addStain(x: number, floorY: number, z: number, size: number, growSeconds: number): void {
    const i = this.nextStain;
    this.nextStain = (this.nextStain + 1) % MAX_STAINS;
    const s = this.stainData[i]!;
    s.x = x;
    // A small height step per stain stops flicker between stains that overlap.
    s.y = floorY + 0.006 + (i % 16) * 0.0004;
    s.z = z;
    s.spin = this.rand() * Math.PI * 2;
    s.size = size;
    s.grow = s.growTotal = growSeconds;
    s.from = growSeconds > 1 ? 0.12 : 0.5;
    this.writeStain(i, s);
  }

  private writeStain(i: number, s: Stain): void {
    const k = 1 - s.grow / s.growTotal;
    // Fast at the start, slow at the end, as a liquid that spreads.
    const size = s.size * (s.from + (1 - s.from) * (1 - (1 - k) * (1 - k)));
    this.quat.setFromEuler(this.euler.set(0, s.spin, 0));
    this.stains.setMatrixAt(i, this.matrix.compose(this.pos.set(s.x, s.y, s.z), this.quat, this.scale.set(size, 1, size)));
    this.stainsDirty = true;
  }
}
