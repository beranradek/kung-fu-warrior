import * as THREE from 'three/webgpu';
import { attribute, texture, vec2 } from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createTumbler, tumble } from '../../engine/view/index.ts';
import type { Surface, Tumbler } from '../../engine/view/index.ts';
import type { RayHit, Vec3 } from '../../engine/sim/index.ts';
import type { GameEvent } from '../sim/index.ts';
import type { HitEffects } from './effects.ts';
import { ModelShell } from './modelShell.ts';
import type { ShellHit } from './modelShell.ts';
import { getTexture } from './textures.ts';
import { breakUp, modelParts } from './woodParts.ts';
import type { PieceShape, WoodPart, WoodPiece } from './woodParts.ts';
import { FURNITURE, furnitureParts } from './world/furniture.ts';
import type { FurnitureKind } from './world/furniture.ts';
import { lcg, paintTexture } from './world/noise.ts';

/**
 * Wooden things under the strikes of the player. A strike that does not break the thing shakes it and leaves cracks and raised
 * splinters; the last one takes it apart into its real parts (`woodParts.ts`), which fly, turn, bounce and lie on the ground for some
 * time. View only.
 */
type PropHit = GameEvent & { type: 'prop-hit' };
/** Nearest solid thing on a line. */
type Cast = (from: Vec3, direction: Vec3, length: number) => RayHit | undefined;

/** Most pieces of each shape. The oldest piece goes away for a new one. */
const ROOM: Record<PieceShape, number> = {
  plank: 150, snapped: 110, cut: 90, rod: 24, snappedRod: 24, cutRod: 24, stave: 60, hoop: 20, half: 12, soft: 12,
};
/** A piece lies this long, then it sinks into the ground. */
const LIES_SECONDS = 11;
const SINK_SECONDS = 1.3;
const STEP = 1 / 90;
/** A piece looks for the ground and for walls each few frames. */
const LOOK_EVERY = 5;
const LOOK_ASLEEP = 45;
/** Height of the model for which `woodParts.ts` gives the sizes. Furniture has its own size. */
const MODEL_HEIGHT: Record<string, number> = { barrel: 1.05, 'star-barrel': 1.05, crate: 1, 'training-dummy': 1.85 };
/** Metres of wood in one repeat of the texture. */
const GRAIN_TILE = 1.6;
const FRESH = new THREE.Color(1.75, 1.6, 1.35);
const WHITE = new THREE.Color(1, 1, 1);
const DOWN = { x: 0, y: -1, z: 0 };
const Z = new THREE.Vector3(0, 0, 1);

const partsOf = (material: string): readonly WoodPart[] | undefined =>
  modelParts(material) ?? ((FURNITURE as string[]).includes(material) ? furnitureParts(material as FurnitureKind) : undefined);

/** Colour of each corner: `fresh` picks the corners that show the light wood inside. */
function tint(g: THREE.BufferGeometry, fresh?: (y: number, i: number) => boolean): THREE.BufferGeometry {
  const p = g.getAttribute('position');
  const colors = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) (fresh?.(p.getY(i), i) ? FRESH : WHITE).toArray(colors, i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return g;
}

/** The upper face shows the wood inside. */
function freshEnd(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const normal = g.getAttribute('normal');
  return tint(g, (_, i) => normal.getY(i) > 0.9);
}

/** Pulls the upper end of a unit shape into spikes along the grain. */
function snap(g: THREE.BufferGeometry, seed: number): THREE.BufferGeometry {
  const p = g.getAttribute('position');
  const rand = lcg(seed);
  const spikes = Array.from({ length: 16 }, (_, i) => (i % 2 === 0 ? 0.02 : -0.1) - rand() * 0.12);
  for (let i = 0; i < p.count; i++) {
    if (p.getY(i) < 0.49) continue;
    const column = Math.round((p.getX(i) + 0.5) * 8) + (p.getZ(i) > 0.01 ? 3 : 0);
    p.setY(i, 0.5 + spikes[column % spikes.length]!);
  }
  g.computeVertexNormals();
  return tint(g, (y) => y > 0.24);
}

/** Unit shapes: the length of the part is along Y. */
function shapes(): Record<PieceShape, THREE.BufferGeometry> {
  const stave = new THREE.BoxGeometry(1, 1, 1, 1, 6, 1);
  const p = stave.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const t = (2 * p.getY(i)) ** 2;
    // Bowed (in thicknesses of the stave) and narrower at the ends.
    p.setZ(i, p.getZ(i) - 2.5 * t);
    p.setX(i, p.getX(i) * (1 - 0.2 * t));
  }
  stave.computeVertexNormals();
  const ring = new THREE.LatheGeometry([[0.47, -0.5], [0.5, -0.5], [0.5, 0.5], [0.47, 0.5], [0.47, -0.5]].map(([r, y]) => (
    new THREE.Vector2(r, y))), 28).rotateX(Math.PI / 2);
  const half = new THREE.CylinderGeometry(0.5, 0.5, 1, 16, 1, false, -Math.PI / 2, Math.PI).rotateX(-Math.PI / 2);
  half.computeBoundingBox();
  const { min, max } = half.boundingBox!;
  half.translate(0, -(min.y + max.y) / 2, 0).scale(1, 1 / (max.y - min.y), 1);
  const soft = new THREE.BoxGeometry(1, 1, 1, 6, 6, 4);
  const q = soft.getAttribute('position');
  const v = new THREE.Vector3();
  for (let i = 0; i < q.count; i++) {
    v.fromBufferAttribute(q, i).multiplyScalar(2);
    const k = (v.x ** 6 + v.y ** 6 + v.z ** 6) ** (-1 / 6);
    q.setXYZ(i, v.x * k * 0.5, v.y * k * 0.5, v.z * k * 0.5);
  }
  soft.computeVertexNormals();
  return {
    plank: tint(new THREE.BoxGeometry(1, 1, 1)),
    cut: freshEnd(new THREE.BoxGeometry(1, 1, 1)),
    cutRod: freshEnd(new THREE.CylinderGeometry(0.5, 0.5, 1, 12)),
    snapped: snap(new THREE.BoxGeometry(1, 1, 1, 8, 3, 1), 3),
    rod: tint(new THREE.CylinderGeometry(0.5, 0.5, 1, 12)),
    snappedRod: snap(new THREE.CylinderGeometry(0.5, 0.5, 1, 12, 3), 8),
    stave: tint(stave), hoop: tint(ring), half: tint(half), soft: tint(soft),
  };
}

interface Piece extends Tumbler {
  color: THREE.Color;
  /** Shift of the grain, so that two planks do not look the same. */
  grain: number;
  life: number;
  floor: Surface;
  wall?: Surface;
  /** Frames to the next look for surfaces. */
  look: number;
}

/** A piece hits the ground: its place, its speed in metres per second, what it is, and its longest side. */
export type PieceLands = (piece: Vec3, speed: number, kind: 'small' | 'board' | 'iron', size: number) => void;
/** A slower contact than this makes no sound (metres per second). */
const LOUD_SPEED = 1.1;

/** Pieces of one shape: one draw call, and none when there is no piece. */
class Pool {
  readonly mesh: THREE.InstancedMesh;
  readonly pieces: Piece[] = [];
  private readonly room: number;
  private readonly grain: THREE.InstancedBufferAttribute;
  private readonly matrix = new THREE.Matrix4();
  private readonly pos = new THREE.Vector3();
  private readonly quat = new THREE.Quaternion();
  private readonly scale = new THREE.Vector3();
  private dirty = false;

  constructor(geometry: THREE.BufferGeometry, material: THREE.Material, room: number) {
    this.room = room;
    this.grain = new THREE.InstancedBufferAttribute(new Float32Array(room * 3), 3);
    this.grain.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('grain', this.grain);
    this.mesh = new THREE.InstancedMesh(geometry, material, room);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.setColorAt(0, WHITE);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    // Room for all, so that the buffers are made once (`precompile` shows the mesh).
    this.mesh.setMatrixAt(0, this.matrix.makeScale(0, 0, 0));
    this.mesh.count = 1;
    this.mesh.visible = false;
  }

  add(piece: Piece): void {
    if (this.pieces.length >= this.room) this.pieces.shift();
    this.pieces.push(piece);
    this.dirty = true;
  }

  advance(dt: number, cast: Cast, onLand: (piece: Piece, speed: number) => void): void {
    const { pieces } = this;
    if (pieces.length === 0) return;
    for (let i = pieces.length - 1; i >= 0; i--) {
      const p = pieces[i]!;
      p.life -= dt;
      if (p.life <= 0) {
        pieces.splice(i, 1);
        this.dirty = true;
      } else if (!p.asleep) {
        if (--p.look <= 0) lookAround(p, cast, dt);
        const steps = Math.min(5, Math.max(1, Math.ceil(dt / STEP - 0.01)));
        const fall = -p.vy;
        for (let k = 0; k < steps; k++) tumble(p, Math.min(dt / steps, STEP), p.floor, p.wall);
        // The ground took most of the speed.
        if (fall > LOUD_SPEED && -p.vy < fall * 0.5) onLand(p, fall);
        this.dirty = true;
      } else if (p.life < SINK_SECONDS) this.dirty = true;
      else if (--p.look <= 0) {
        // It lies on something: the player can push that away.
        p.look = LOOK_ASLEEP;
        const ground = cast({ x: p.x, y: p.y + 0.15, z: p.z }, DOWN, 6);
        if (!ground || p.y - ground.point.y > 0.3) wakeUp(p);
      }
    }
    if (this.dirty) this.write();
  }

  private write(): void {
    const { mesh, pieces, grain } = this;
    for (const [i, p] of pieces.entries()) {
      const sunk = p.life < SINK_SECONDS ? (1 - p.life / SINK_SECONDS) ** 2 : 0;
      // A piece lies flat, leans or stands: this much of it is above the ground at the most.
      const tall = Math.min(0.3, 2 * Math.max(p.hz, Math.min(p.hx, p.hy) * 0.3) + 0.02);
      this.quat.set(p.qx, p.qy, p.qz, p.qw);
      this.scale.set(p.hx * 2, p.hy * 2, p.hz * 2).multiplyScalar(1 - 0.5 * sunk);
      mesh.setMatrixAt(i, this.matrix.compose(this.pos.set(p.x, p.y - tall * sunk, p.z), this.quat, this.scale));
      mesh.setColorAt(i, p.color);
      grain.setXYZ(i, (p.hx * 2) / GRAIN_TILE, (p.hy * 2) / GRAIN_TILE, p.grain);
    }
    mesh.count = Math.max(1, pieces.length);
    mesh.visible = pieces.length > 0;
    mesh.instanceMatrix.needsUpdate = true;
    mesh.instanceColor!.needsUpdate = true;
    grain.needsUpdate = true;
    this.dirty = false;
  }

  /** Pieces near a place may have lost what they lay on. */
  wake(x: number, z: number, reach: number): void {
    for (const p of this.pieces) {
      if (!p.asleep || p.life < SINK_SECONDS || Math.hypot(p.x - x, p.z - z) > reach) continue;
      wakeUp(p);
    }
  }
}

function wakeUp(p: Piece): void {
  p.asleep = false;
  p.still = 0;
  p.look = 0;
}

/** Finds the ground below a piece and a wall in its way. */
function lookAround(p: Piece, cast: Cast, dt: number): void {
  p.look = LOOK_EVERY;
  const ground = cast({ x: p.x, y: p.y + 0.15, z: p.z }, DOWN, 6);
  // No ground below: over the edge of a cliff the piece falls on.
  if (!ground) Object.assign(p.floor, { y: p.y - 100, nx: 0, ny: 1, nz: 0 });
  else if (ground.normal.y > 0.4) set(p.floor, ground);
  p.wall = undefined;
  const speed = Math.hypot(p.vx, p.vz);
  if (speed < 0.4) return;
  const ahead = { x: p.vx / speed, y: 0, z: p.vz / speed };
  const wall = cast({ x: p.x, y: p.y, z: p.z }, ahead, speed * dt * (LOOK_EVERY + 1) + Math.max(p.hx, p.hy));
  // A ray that starts inside a thing gives a normal of zero: that is no wall.
  if (wall && Math.hypot(wall.normal.x, wall.normal.z) > 0.8) p.wall = set({ x: 0, y: 0, z: 0, nx: 0, ny: 0, nz: 0 }, wall);
}

function set(s: Surface, { point, normal }: RayHit): Surface {
  return Object.assign(s, { x: point.x, y: point.y, z: point.z, nx: normal.x, ny: normal.y, nz: normal.z });
}

/** Cracks (`blade` = a long cut) with light wood at their edges. The grain of the wood goes up. */
function damageTexture(blade: boolean): THREE.CanvasTexture {
  return paintTexture(256, 256, (g) => {
    const rand = lcg(blade ? 5 : 21);
    g.clearRect(0, 0, 256, 256);
    g.lineCap = g.lineJoin = 'round';
    const line = (points: readonly (readonly [number, number])[], width: number, color: string): void => {
      for (let i = 1; i < points.length; i++) {
        const t = (i - 0.5) / (points.length - 1);
        g.strokeStyle = color;
        g.lineWidth = Math.max(0.6, width * Math.sin(Math.PI * Math.min(1, t * 0.94 + 0.03)) ** 0.8);
        g.beginPath();
        g.moveTo(...points[i - 1]!);
        g.lineTo(...points[i]!);
        g.stroke();
      }
    };
    const crack = (x: number, y: number, length: number, width: number, lean = 0): void => {
      const points: [number, number][] = [];
      for (let i = 0; i <= 12; i++) {
        points.push([x + lean * (i / 12 - 0.5) * length + (rand() - 0.5) * 7, y + (i / 12 - 0.5) * length]);
      }
      line(points.map(([a, b]) => [a + 1.5, b] as const), width * 1.9, 'rgba(196,150,98,0.85)');
      line(points, width, 'rgba(24,13,7,0.96)');
    };
    if (blade) {
      crack(128, 128, 232, 11, 0.5);
      for (let i = 0; i < 7; i++) crack(74 + i * 18 + rand() * 8, 70 + i * 20, 34 + rand() * 34, 2.5);
      return;
    }
    // The dent: crushed light fibres, dark in the middle.
    for (let i = 0; i < 46; i++) {
      const [a, d] = [rand() * 6.28, rand() ** 0.7 * 44];
      const [x, y] = [128 + Math.cos(a) * d * 0.8, 128 + Math.sin(a) * d];
      line([[x, y - 8 - rand() * 16], [x + rand() * 3, y], [x, y + 8 + rand() * 16]], 1.5 + rand() * 4,
        rand() < 0.45 ? 'rgba(44,26,15,0.8)' : `rgba(${165 + rand() * 45},${118 + rand() * 36},${72 + rand() * 26},0.75)`);
    }
    for (let i = 0; i < 8; i++) crack(62 + i * 18 + rand() * 8, 128 + (rand() - 0.5) * 50, 100 + rand() * 130, 4 + rand() * 7);
  });
}

/** Splinters that a strike raised: thin slivers that stand out of the wood around the point, along +Z. */
function raisedSplinters(seed: number): THREE.BufferGeometry {
  const rand = lcg(seed);
  const slivers: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 9; i++) {
    const length = 0.05 + rand() * 0.1;
    const g = new THREE.ConeGeometry(0.006 + rand() * 0.009, length, 4).scale(1, 1, 0.4).translate(0, length / 2, 0);
    // They follow the grain (up or down) and bend out.
    g.rotateX(0.35 + rand() * 0.6).rotateZ((rand() - 0.5) * 0.5);
    if (i % 2 === 1) g.rotateZ(Math.PI);
    slivers.push(g.translate((rand() - 0.5) * 0.1, (rand() - 0.5) * 0.09, -0.004));
  }
  return mergeGeometries(slivers)!;
}

/** Damage of a thing that still stands: a spring shakes its model, and it leans a little more after each strike. */
interface Wear {
  object: THREE.Object3D;
  model: THREE.Object3D;
  shell: ModelShell;
  /** From the space of the thing to the space of its model at rest. */
  toModel: THREE.Matrix4;
  home: THREE.Vector3;
  /** Shake: deflection and its speed, along X and Z of the thing. */
  x: number; z: number; vx: number; vz: number;
  leanX: number; leanZ: number;
  marks: number;
  /** Shapes of the marks, made for this thing only. */
  decals: THREE.BufferGeometry[];
}

/** More marks than this on one thing do not add anything to the picture. */
const MAX_MARKS = 7;
const SHAKE_STIFF = 1500;
const SHAKE_DAMP = 15;

export class Woodwork {
  readonly root = new THREE.Group();
  private readonly pools: Record<PieceShape, Pool>;
  private readonly effects: HitEffects;
  private readonly cast: Cast;
  private readonly groundUnder: (place: Vec3, fallback: number) => number;
  private readonly onLand: PieceLands | undefined;
  private readonly worn = new Map<THREE.Object3D, Wear>();
  private readonly rand = lcg(4242);
  private readonly marks: Record<'blade' | 'blunt', THREE.Material>;
  private readonly splinters = [raisedSplinters(2), raisedSplinters(9), raisedSplinters(31)];
  private readonly splinterMaterial = new THREE.MeshStandardMaterial({ color: 0xa87a4c, roughness: 0.9 });
  /** Triangles of the things, by kind and size. */
  private readonly shells = new Map<string, ModelShell>();
  private readonly dir = new THREE.Vector3();
  private readonly point = new THREE.Vector3();
  private readonly quat = new THREE.Quaternion();

  /** `cast` finds the ground, walls and other things; `groundUnder` only the ground of the level. */
  constructor(effects: HitEffects, cast: Cast, groundUnder: (place: Vec3, fallback: number) => number, onLand?: PieceLands) {
    this.effects = effects;
    this.cast = cast;
    this.groundUnder = groundUnder;
    this.onLand = onLand;
    const map = getTexture('wood');
    const wood = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.78 });
    if (map) {
      // The grain keeps its size on a piece of any length.
      const { x, y, z } = attribute<'vec3'>('grain', 'vec3');
      const uv = attribute<'vec2'>('uv', 'vec2');
      wood.colorNode = texture(map, uv.mul(vec2(x.max(0.05), y)).add(z));
    }
    const iron = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.5 });
    const cloth = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 });
    const geometry = shapes();
    const pool = (shape: PieceShape): Pool => (
      new Pool(geometry[shape], shape === 'hoop' ? iron : shape === 'soft' ? cloth : wood, ROOM[shape]));
    this.pools = {
      plank: pool('plank'), snapped: pool('snapped'), cut: pool('cut'),
      rod: pool('rod'), snappedRod: pool('snappedRod'), cutRod: pool('cutRod'),
      stave: pool('stave'), hoop: pool('hoop'), half: pool('half'), soft: pool('soft'),
    };
    const mark = (blade: boolean): THREE.Material => new THREE.MeshStandardMaterial({
      map: damageTexture(blade), transparent: true, depthWrite: false, roughness: 0.95,
      polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
    });
    this.marks = { blade: mark(true), blunt: mark(false) };
    for (const { mesh } of Object.values(this.pools)) this.root.add(mesh);
    // One of each mark, never visible: `precompile` builds their programs before the first strike.
    const plane = new THREE.PlaneGeometry(0.01, 0.01);
    for (const m of [this.marks.blade, this.marks.blunt, this.splinterMaterial]) {
      const sample = new THREE.Mesh(plane, m);
      sample.receiveShadow = true;
      sample.visible = false;
      this.root.add(sample);
    }
  }

  /** Makes the data of a kind of thing before the first strike: call it while the level loads. */
  prepare(material: string, size: readonly number[], model: THREE.Object3D): ModelShell {
    const kind = `${material} ${size.join(' ')}`;
    const shell = this.shells.get(kind) ?? new ModelShell(model);
    this.shells.set(kind, shell);
    partsOf(material);
    return shell;
  }

  /** `object` is the thing in the scene: a group with the model as its first child. */
  hit(event: PropHit, object: THREE.Object3D | undefined): void {
    this.dir.set(event.dir.x, event.dir.y, event.dir.z).normalize();
    const force = THREE.MathUtils.clamp(event.damage / 50, 0.35, 1.9);
    const { point, centre, material } = event;
    const bottom = centre.y - event.size[1] / 2;
    const floor = this.groundUnder({ x: centre.x, y: bottom, z: centre.z }, bottom);
    const pottery = material === 'vase';
    if (!event.broken) {
      this.effects.chips(point, this.dir, floor, Math.round(7 + force * 8), force, pottery);
      if (object) this.wear(event, object, force, pottery);
      return;
    }
    if (object) this.forget(object);
    this.effects.dropScraps(centre.x, centre.z, Math.max(...event.size) + 2.5, floor);
    if (pottery) {
      this.effects.potBreak(centre, event.size, this.dir.x, this.dir.z, floor);
      return;
    }
    this.effects.chips(point, this.dir, floor, event.by === 'blade' ? 16 : 30, force, false);
    this.effects.chips(centre, this.dir, floor, 12, force * 0.7, false);
    this.effects.woodDust(centre, event.size, this.dir, force);
    for (const pool of Object.values(this.pools)) pool.wake(centre.x, centre.z, Math.max(...event.size) + 0.6);
    this.takeApart(event, object, force, floor);
    if (material === 'shelf') this.effects.crockery(centre, event.size, this.dir, floor);
    if (material === 'screen') this.effects.paper(centre, event.size, this.dir, floor);
  }

  advance(dt: number): void {
    for (const [shape, pool] of Object.entries(this.pools)) {
      pool.advance(dt, this.cast, (piece, speed) => {
        // Cloth falls without a sound.
        if (shape === 'soft') return;
        const size = 2 * Math.max(piece.hx, piece.hy);
        this.onLand?.(piece, speed, shape === 'hoop' ? 'iron' : size > 0.5 ? 'board' : 'small', size);
      });
    }
    for (const [object, w] of this.worn) {
      if (!object.parent) {
        this.forget(object);
        continue;
      }
      if (w.x === w.leanX && w.z === w.leanZ && w.vx === 0 && w.vz === 0) continue;
      const steps = Math.min(6, Math.max(1, Math.ceil(dt / STEP)));
      for (let i = 0; i < steps; i++) {
        const h = Math.min(dt / steps, STEP);
        w.vx += ((w.leanX - w.x) * SHAKE_STIFF - w.vx * SHAKE_DAMP) * h;
        w.vz += ((w.leanZ - w.z) * SHAKE_STIFF - w.vz * SHAKE_DAMP) * h;
        w.x += w.vx * h;
        w.z += w.vz * h;
      }
      if (Math.abs(w.vx) + Math.abs(w.vz) < 0.004 && Math.abs(w.x - w.leanX) + Math.abs(w.z - w.leanZ) < 0.0004) {
        w.x = w.leanX;
        w.z = w.leanZ;
        w.vx = w.vz = 0;
      }
      // The foot of the thing stays on the ground, its top moves.
      w.model.rotation.set(w.z, 0, -w.x);
      w.model.position.set(w.home.x + w.x * 0.12, w.home.y, w.home.z + w.z * 0.12);
    }
  }

  private wear(event: PropHit, object: THREE.Object3D, force: number, pottery: boolean): void {
    const model = object.children[0];
    if (!model) return;
    let w = this.worn.get(object);
    if (!w) {
      const shell = this.prepare(event.material, event.size, model);
      model.updateMatrix();
      w = {
        object, model, shell, toModel: model.matrix.clone().invert(), home: model.position.clone(),
        x: 0, z: 0, vx: 0, vz: 0, leanX: 0, leanZ: 0, marks: 0, decals: [],
      };
      this.worn.set(object, w);
    }
    const local = this.point.copy(this.dir).applyQuaternion(this.quat.copy(object.quaternion).invert());
    // A tall or wide thing moves less.
    const loose = THREE.MathUtils.clamp(0.8 / Math.max(...event.size), 0.5, 1.3);
    w.vx += local.x * force * loose * 2.2;
    w.vz += local.z * force * loose * 2.2;
    const lean = 0.035 * (1 - event.left) * loose;
    w.leanX = local.x * lean + (this.rand() - 0.5) * 0.3 * lean;
    w.leanZ = local.z * lean + (this.rand() - 0.5) * 0.3 * lean;
    if (!pottery && w.marks < MAX_MARKS && this.mark(event, w, force)) w.marks++;
  }

  /** Cracks on the visible surface where the strike came, and splinters that stand out. False: the strike found no surface. */
  private mark(event: PropHit, w: Wear, force: number): boolean {
    const { rand, dir } = this;
    const { size } = event;
    const back = this.quat.copy(w.object.quaternion).invert();
    const point = new THREE.Vector3().copy(event.point as THREE.Vector3).sub(w.object.position).applyQuaternion(back);
    // The wood of a bed is its frame, not the cover.
    if (event.material === 'bed') point.y = -0.13;
    const toward = new THREE.Vector3(dir.x, dir.y * 0.5, dir.z).normalize().applyQuaternion(back);
    const from = new THREE.Vector3();
    let hit: ShellHit | undefined;
    // A table or a stool is mostly air: look a little to the side and up and down.
    for (let i = 0; i < 9 && !hit; i++) {
      const k = i / 9;
      const y = THREE.MathUtils.lerp(point.y + (rand() - 0.5) * 0.24, (rand() - 0.5) * size[1] * 0.9, k);
      const side = (rand() - 0.5) * (0.18 + k * 0.5);
      from.set(point.x - toward.z * side, Math.min(y, size[1] * 0.45), point.z + toward.x * side).addScaledVector(toward, -0.7);
      hit = w.shell.cast(from, toward, 2);
    }
    if (!hit) return false;
    const turned = new THREE.Quaternion().setFromUnitVectors(Z, hit.normal);
    const grow = 1 + (1 - event.left) * 0.6;
    const wide = (event.by === 'blade' ? 0.34 : 0.26) * (0.75 + force * 0.25) * grow;
    const spin = new THREE.Quaternion().setFromAxisAngle(Z, (rand() - 0.5) * (event.by === 'blade' ? 1.4 : 0.3));
    const decal = w.shell.decal(hit.point, turned.clone().multiply(spin), wide, wide * 1.25, 0.12);
    if (decal.getAttribute('position').count > 0) {
      w.decals.push(decal);
      this.attach(w, new THREE.Mesh(decal.applyMatrix4(w.toModel), this.marks[event.by]));
    }
    const splinters = new THREE.Mesh(this.splinters[Math.floor(rand() * 3)]!, this.splinterMaterial);
    splinters.applyMatrix4(w.toModel.clone().multiply(new THREE.Matrix4().compose(
      hit.point, turned, new THREE.Vector3().setScalar((0.75 + rand() * 0.35) * grow * (0.7 + force * 0.3)),
    )));
    this.attach(w, splinters);
    return true;
  }

  /** The thing is gone: the GPU memory of its marks gets free. */
  private forget(object: THREE.Object3D): void {
    for (const decal of this.worn.get(object)?.decals ?? []) decal.dispose();
    this.worn.delete(object);
  }

  private attach(w: Wear, mesh: THREE.Mesh): void {
    mesh.receiveShadow = true;
    w.model.add(mesh);
  }

  private takeApart(event: PropHit, object: THREE.Object3D | undefined, force: number, floor: number): void {
    const parts = partsOf(event.material);
    if (!parts) return;
    const { rand, dir } = this;
    const k = event.size[1] / (MODEL_HEIGHT[event.material] ?? event.size[1]);
    // A crate fills its box, whatever its sides; the other things keep their proportions.
    const scale = event.material === 'crate' ? new THREE.Vector3(...event.size) : new THREE.Vector3(k, k, k);
    const turn = object?.quaternion ?? new THREE.Quaternion();
    const base = new THREE.Vector3(0, -event.size[1] / 2, 0).applyQuaternion(turn).add(event.centre as THREE.Vector3);
    const strike = this.point.copy(event.point as THREE.Vector3).sub(base)
      .applyQuaternion(this.quat.copy(turn).invert()).divide(scale);
    const at = new THREE.Vector3();
    const out = new THREE.Vector3();
    const arm = new THREE.Vector3();
    const spin = new THREE.Vector3();
    const centre = event.centre as THREE.Vector3;
    const hitPoint = event.point as THREE.Vector3;
    for (const piece of breakUp(parts, { point: strike, by: event.by, force }, rand)) {
      const p = this.launch(piece, scale);
      at.set(...piece.at).multiply(scale).applyQuaternion(turn).add(base);
      const quat = this.quat.copy(turn).multiply(piece.quat);
      Object.assign(p, { x: at.x, y: at.y, z: at.z, qx: quat.x, qy: quat.y, qz: quat.z, qw: quat.w });
      p.floor.y = floor;
      // Near the strike a piece gets the most of it; the rest falls apart to the sides. Large pieces are slower.
      const near = Math.exp(-at.distanceToSquared(hitPoint) / (0.16 + 0.14 * force));
      const light = piece.heavy ? 0.12 : THREE.MathUtils.clamp(0.1 / Math.cbrt(p.hx * p.hy * p.hz * 8), 0.62, 1.25);
      out.subVectors(at, centre).setY(0);
      const away = (1.2 + rand() * 2) * (0.5 + force * 0.5);
      const along = (1.5 + near * 3.6 + rand() * 1.6) * (0.25 + force * 0.75);
      p.vx = (dir.x * along + out.x * away * 2.2 + (rand() - 0.5) * 1.2) * light;
      p.vz = (dir.z * along + out.z * away * 2.2 + (rand() - 0.5) * 1.2) * light;
      p.vy = (dir.y * along * 0.6 + (0.9 + near * 2.1 + rand() * 1.9) * (0.45 + force * 0.55)) * light;
      // A push beside the middle of a piece turns it.
      arm.subVectors(at, hitPoint);
      spin.set(arm.y * p.vz - arm.z * p.vy, arm.z * p.vx - arm.x * p.vz, arm.x * p.vy - arm.y * p.vx).multiplyScalar(2.2);
      p.wx = spin.x + (rand() - 0.5) * 9 * light;
      p.wy = spin.y + (rand() - 0.5) * 9 * light;
      p.wz = spin.z + (rand() - 0.5) * 9 * light;
    }
    for (const pool of Object.values(this.pools)) pool.advance(0.0001, this.cast, () => undefined);
  }

  private launch(piece: WoodPiece, scale: THREE.Vector3): Piece {
    const { rand } = this;
    /** Half size along an own axis of the piece. */
    const half = (size: number, x: number, y: number, z: number): number =>
      new THREE.Vector3(x, y, z).applyQuaternion(piece.quat).multiply(scale).length() * size / 2;
    const p: Piece = {
      ...createTumbler(), color: new THREE.Color(piece.color).multiplyScalar(0.85 + rand() * 0.3), grain: rand() * 3,
      life: LIES_SECONDS + rand() * 4, floor: { x: 0, y: 0, z: 0, nx: 0, ny: 1, nz: 0 }, look: Math.floor(rand() * LOOK_EVERY),
    };
    const [width, length, thick] = piece.size;
    p.hx = half(width, 1, 0, 0);
    p.hy = half(length, 0, 1, 0);
    // Some millimetres more or less: two planks on each other do not share a plane.
    p.hz = half(thick, 0, 0, 1) + rand() * 0.003;
    p.round = piece.shape === 'hoop';
    this.pools[piece.shape].add(p);
    return p;
  }
}
