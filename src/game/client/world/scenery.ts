import * as THREE from 'three/webgpu';
import type { ModelTemplate } from '../../../engine/view/index.ts';
import type { LevelDef, ModelDef } from '../../sim/index.ts';

/** Instances of one model that are near each other are one draw call; a part of the level out of view costs nothing. */
const CELL_METRES = 45;

/** Names of all models that a level needs: plants, statues, lanterns, and the models of the things that break. */
export function modelNames(level: LevelDef): Set<string> {
  const names = new Set(level.models.map((m) => m.model));
  const loose = level.scatter?.map((s) => s.box) ?? [];
  for (const box of [...level.props, ...level.breakables, ...loose]) if (box.material) names.add(box.material);
  return names;
}

/** Puts the models of the level definition into the scene, as instances per model and part of the level. */
export function buildScenery(defs: ModelDef[], models: Map<string, ModelTemplate>): THREE.Group {
  const root = new THREE.Group();
  const cells = new Map<string, ModelDef[]>();
  for (const def of defs) {
    const key = `${def.model}|${Math.round(def.pos[0] / CELL_METRES)}|${Math.round(def.pos[2] / CELL_METRES)}`;
    const list = cells.get(key);
    if (list) list.push(def);
    else cells.set(key, [def]);
  }
  for (const list of cells.values()) {
    const template = models.get(list[0]!.model);
    if (!template) throw new Error(`Prop model "${list[0]!.model}" is not loaded`);
    const placed = list.map((def) => {
      const object = template.instantiate(def.height);
      object.position.set(...def.pos);
      object.rotation.y = def.yaw ?? 0;
      object.updateMatrixWorld(true);
      return object;
    });
    if (placed.length === 1) {
      root.add(placed[0]!);
      continue;
    }
    const meshes = placed.map((object) => {
      const found: THREE.Mesh[] = [];
      object.traverse((o) => (o as THREE.Mesh).isMesh && found.push(o as THREE.Mesh));
      return found;
    });
    meshes[0]!.forEach((source, k) => {
      const instanced = new THREE.InstancedMesh(source.geometry, source.material, placed.length);
      meshes.forEach((parts, i) => instanced.setMatrixAt(i, parts[k]!.matrixWorld));
      instanced.castShadow = source.castShadow;
      instanced.receiveShadow = source.receiveShadow;
      instanced.computeBoundingSphere();
      root.add(instanced);
    });
  }
  return root;
}
