import * as THREE from 'three/webgpu';

const GRAVITY = 9.8;
const MAX_DROPS = 192;
const MAX_SPARKS = 64;
const MAX_STAINS = 256;
const MAX_MISTS = 8;
const MIST_SECONDS = 0.28;
const BLOOD = 0x8a0d0a;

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

/**
 * View-only hit effects: blood drops that fall and leave stains on the ground, a blood pool below a dead body,
 * a short red mist at the wound and sparks where steel hits a hard surface.
 */
export class HitEffects {
  readonly object = new THREE.Group();
  private readonly drops: Burst;
  private readonly sparks: Burst;
  private readonly stains: THREE.InstancedMesh;
  private readonly stainData: Stain[] = [];
  private nextStain = 0;
  private stainsDirty = false;
  private readonly mists: { sprite: THREE.Sprite; life: number; size: number }[] = [];
  private nextMist = 0;
  private readonly rand = lcg(20261228);
  private readonly matrix = new THREE.Matrix4();
  private readonly quat = new THREE.Quaternion();
  private readonly euler = new THREE.Euler();
  private readonly pos = new THREE.Vector3();
  private readonly scale = new THREE.Vector3();

  constructor() {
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
      const material = new THREE.SpriteMaterial({ map: mistTexture, color: 0x8a1410, transparent: true, depthWrite: false });
      const sprite = new THREE.Sprite(material);
      sprite.visible = false;
      this.mists.push({ sprite, life: 0, size: 0.3 });
      this.object.add(sprite);
    }
    this.object.add(this.drops.mesh, this.sparks.mesh, this.stains);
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
    const mist = this.mists[this.nextMist]!;
    this.nextMist = (this.nextMist + 1) % this.mists.length;
    mist.life = MIST_SECONDS;
    mist.size = 0.22 + strength * 0.22;
    mist.sprite.position.set(x, y, z);
    mist.sprite.scale.setScalar(mist.size * 0.4);
    (mist.sprite.material as THREE.SpriteMaterial).opacity = 0.55;
    mist.sprite.visible = true;
  }

  /** Blood pool that grows slowly below a body at (x, z). */
  pool(x: number, floorY: number, z: number): void {
    this.addStain(x, floorY, z, 1.3 + this.rand() * 0.4, 5);
    for (let i = 0; i < 3; i++) {
      const a = this.rand() * Math.PI * 2;
      this.addStain(x + Math.cos(a) * 0.4, floorY, z + Math.sin(a) * 0.4, 0.35 + this.rand() * 0.3, 3.2);
    }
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
      const k = Math.max(0, mist.life / MIST_SECONDS);
      mist.sprite.scale.setScalar(mist.size * (0.4 + (1 - k) * 0.6));
      (mist.sprite.material as THREE.SpriteMaterial).opacity = k * 0.55;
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
