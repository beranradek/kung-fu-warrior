import * as THREE from 'three/webgpu';
import type { EnvironmentDef, SeaDef } from '../../../sim/index.ts';
import { Birds } from '../sky.ts';
import { hazeOver } from './air.ts';
import { createCoast, sandGeometry } from './coast.ts';
import { Ships } from './ships.ts';
import { SeaWater } from './water.ts';
import type { SeaDetail } from './water.ts';

/** How far the camera must see over the sea (metres). */
export const SEA_RANGE = 5000;

/** The bay around the rock: water, sand, islands, coast, boats and gulls. View only. */
export class Sea {
  readonly object = new THREE.Group();
  private readonly water: SeaWater;
  private readonly ships: Ships;
  private readonly gulls: Birds;

  /** `sand`: material of the flats and the size of its texture in metres. */
  constructor(def: SeaDef, env: EnvironmentDef, sand: { material: THREE.MeshStandardNodeMaterial; tile: number }, detail: SeaDetail) {
    this.water = new SeaWater(def, env, detail);
    this.ships = new Ships(def, env);
    hazeOver(env, sand.material);
    const flats = new THREE.Mesh(sandGeometry(def, sand.tile), sand.material);
    flats.position.y = def.y;
    flats.receiveShadow = true;
    flats.name = 'sand';
    // Gulls low over the water beside the rock.
    this.gulls = new Birds({ count: 9, height: def.y + 17, radius: 88, color: env.sky.horizon });
    const sky = new THREE.Group();
    sky.add(this.gulls.object);
    const coast = createCoast(def, env);
    // After the walls: most of the sea is behind them, and hidden pixels then cost nothing.
    flats.renderOrder = 1;
    for (const part of coast.children) part.renderOrder = 2;
    this.water.mesh.renderOrder = 3;
    this.object.add(flats, coast, this.water.mesh, this.ships.object, sky);
  }

  setDetail(detail: SeaDetail): void {
    this.water.setDetail(detail);
  }

  update(camera: THREE.Vector3, time: number): void {
    this.ships.update(time);
    // The flock keeps its points against the camera (`Birds`).
    this.gulls.object.position.copy(camera);
    this.gulls.update(camera, time);
  }
}
