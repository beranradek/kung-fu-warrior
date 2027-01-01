import * as THREE from 'three/webgpu';
import {
  cameraPosition, float, materialColor, mix, mrt, normalize, normalView, packNormalToRGB, positionWorld, vec2, vec3,
} from 'three/tsl';
import type { EnvironmentDef } from '../../../sim/index.ts';
import { skyColor } from '../sky.ts';

type Colour = THREE.Node<'vec3'>;

/** Way in metres after which two thirds of the light of a thing are lost in the air. */
const clearWay = (env: EnvironmentDef): number => Math.min(3200, Math.max(700, 5.5 / env.fog.density));

/** Part of the haze at a place (0..1) and its colour. */
function hazeOf(env: EnvironmentDef): { haze: THREE.Node<'float'>; air: Colour } {
  const way = positionWorld.sub(cameraPosition);
  return { haze: float(1).sub(way.length().div(-clearWay(env)).exp()), air: skyColor(env, normalize(vec3(way.x, 0, way.z))) };
}

/**
 * Haze over the sea: a far thing goes over into the colour of the sky at the horizon behind it. It replaces the fog of the level, whose
 * one colour and short range are for the streets.
 */
export function inHaze(env: EnvironmentDef, lit: Colour): Colour {
  const { haze, air } = hazeOf(env);
  return mix(lit, air, haze);
}

/** The same haze on a lit material of the level: less of its own colour, and the light of the air without shade. */
export function hazeOver(env: EnvironmentDef, material: THREE.MeshStandardNodeMaterial): void {
  const { haze, air } = hazeOf(env);
  material.fog = false;
  material.colorNode = vec3((material.colorNode ?? materialColor) as Colour).mul(float(1).sub(haze));
  material.emissiveNode = air.mul(haze);
}

/** Light of the level as plain colours, for things that carry their light in the vertex colours or have their own light model. */
export function daylight(env: EnvironmentDef): { sun: THREE.Color; air: THREE.Color; dir: THREE.Vector3 } {
  return {
    sun: new THREE.Color(env.key.color).multiplyScalar(env.key.intensity / Math.PI),
    air: new THREE.Color(env.ambient.sky).multiplyScalar(env.ambient.intensity / Math.PI)
      .add(new THREE.Color(env.sky.mid).multiplyScalar(0.22 * env.reflections)),
    dir: new THREE.Vector3(...env.key.pos).normalize(),
  };
}

/** No mirror of the scene on this surface: the reflections of the picture (`FramePipeline`) leave it out and cost nothing there. */
export function dull(material: THREE.NodeMaterial, normal: THREE.Node<'vec3'> = normalView): void {
  material.mrtNode = mrt({ normal: packNormalToRGB(normal), surface: vec2(0, 1) });
}

/** Material of far things: vertex colours with the light in them, and haze. */
export function farMaterial(env: EnvironmentDef, colour: Colour): THREE.MeshBasicNodeMaterial {
  const material = new THREE.MeshBasicNodeMaterial({ fog: false });
  material.colorNode = inHaze(env, colour);
  dull(material);
  return material;
}
