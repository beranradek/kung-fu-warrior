import type { Weapon } from './actions.ts';
import type { Drop, PickupKind } from './components.ts';

/** Level description as plain data. A build step can make it from glTF `extras` later; test levels are written in code. */
export interface BoxDef {
  /** Centre of the box. */
  pos: [number, number, number];
  size: [number, number, number];
  color: number;
  /** Material name for the view (for example 'stone', 'wood', 'paper'). */
  material?: string;
  yaw?: number;
  /**
   * Tilt around the local X axis, applied after yaw (static boxes only). A positive value lowers the +Z end.
   * Use `ramp()` of the level kit to get a slope between two points.
   */
  pitch?: number;
  /** Hit points of a breakable prop (see `LevelDef.props` and `LevelDef.breakables`). One katana hit takes 50. */
  hp?: number;
  /** What a breakable thing leaves on the ground when it breaks. */
  drop?: Drop;
}

/** Rectangle on the ground: x and z of the lowest corner, then of the highest corner. */
export type Area = readonly [number, number, number, number];

/** A loose thing (as in `props`) at a random free place in one of the areas. The seed of the game selects the place. */
export interface ScatterDef {
  /** Only the height of `pos` counts. */
  box: BoxDef;
  areas: Area[];
}

/** View-only decoration without collision. Use `blockers` or `boxes` when the player must not walk through it. */
export interface DecorDef {
  shape: 'box' | 'cylinder' | 'cone' | 'sphere';
  /** Centre of the shape. */
  pos: [number, number, number];
  /** Full size on X, Y, Z. For round shapes X and Z are the diameter. */
  size: [number, number, number];
  color: number;
  material?: string;
  yaw?: number;
  /** Tilt around the X axis, applied after yaw (as for a box). */
  pitch?: number;
  /** Tilt around the Z axis, applied after yaw and pitch. */
  roll?: number;
}

/**
 * A flight of stairs. Characters walk on a smooth slope; the view draws the steps and puts the feet on them.
 * The floor at the two ends is not part of the flight: the level gives it.
 */
export interface StairsDef {
  /** Middle of the front edge of the first step, on the lower floor. */
  from: [number, number, number];
  /** Middle of the back edge of the last step, on the upper floor. */
  to: [number, number, number];
  width: number;
  /** Number of steps. Without it the steps are about 0.17 m high. */
  steps?: number;
  color: number;
  material?: string;
}

/** Invisible static collider. `yaw` and `pitch` work as for a box. */
export interface BlockerDef {
  pos: [number, number, number];
  size: [number, number, number];
  yaw?: number;
  pitch?: number;
}

/** View-only model from the prop catalogue of the client, for example a stone lantern. It has no collision of its own. */
export interface ModelDef {
  model: string;
  /** Bottom centre of the model. */
  pos: [number, number, number];
  /** Height in metres; the model keeps its proportions. */
  height: number;
  yaw?: number;
}

/** Point light of the level. The view can make it flicker like a flame. */
export interface LightDef {
  pos: [number, number, number];
  color: number;
  intensity: number;
  /** Distance in metres where the light ends. */
  range: number;
  /** 0 = steady, 1 = strong flame flicker. */
  flicker?: number;
}

/** Axis-aligned play area. An entity that leaves it is put back to a safe place - a safety net behind the blockers. */
export interface BoundsDef {
  min: [number, number, number];
  max: [number, number, number];
}

/** Visible beam of light from a window or a gap, from its upper end to its lower end. */
export interface ShaftDef {
  from: [number, number, number];
  to: [number, number, number];
  /** Width of the beam at the upper and at the lower end, in metres. */
  width: [number, number];
  color: number;
  /** 0..1 */
  strength: number;
}

/** Sky objects. The sun (or the moon) stands in the direction of the key light. */
export interface SkyDef {
  body: 'sun' | 'moon';
  /** Part of the sky with clouds, 0..1, and their two colours: lit side and shade. */
  clouds: number;
  cloudLight: number;
  cloudShade: number;
  /** Brightness of the stars, 0..1. */
  stars?: number;
  /** Flock of birds: number, height of the flight above the level and radius of its circle in metres. */
  birds?: { count: number; height: number; radius: number; color: number };
}

/** Look of a shallow ornamental pond. The level gives the hole in the ground and its floor. */
export interface PondDef {
  /** Middle of the water surface. */
  pos: [number, number, number];
  /** Size on X and Z. */
  size: [number, number];
  /** Depth of the water in metres. */
  depth: number;
  koi: number;
  lilies: number;
}

/** Leaves or petals that fall slowly around the camera. */
export interface PetalsDef {
  count: number;
  color: number;
}

/** Look of the level: sky, light, weather and post-processing. The simulation does not read it. */
export interface EnvironmentDef {
  /** Sky gradient from the horizon to the zenith. */
  sky: { horizon: number; mid: number; zenith: number };
  heaven?: SkyDef;
  petals?: PetalsDef;
  fog: { color: number; density: number };
  /** Main directional light (sun or moon). `pos` is the direction the light comes from. */
  key: { pos: [number, number, number]; color: number; intensity: number };
  ambient: { sky: number; ground: number; intensity: number };
  /** Strength of reflections from the sky. */
  reflections: number;
  /** Colour of the warm band in reflections (the common glow of the level lights). */
  glowColor: number;
  /** 0 = dry, 1 = soaked: lower roughness and puddles on the ground. */
  wetness: number;
  /** Number of rain streaks around the camera; 0 = no rain. */
  rain: number;
  exposure: number;
  bloom: { strength: number; radius: number; threshold: number };
  /** Screen-space reflections of the scene on smooth surfaces: 0 = off, 1 = full. */
  screenReflections: number;
  /** Ambient occlusion strength in the view: 0 = off, 1 = full. */
  ambientOcclusion: number;
}

/** Way out of a level. The door is solid until all enemies are dead; the level ends when the player is in the zone. */
export interface ExitDef {
  door: BoxDef;
  /** Box that the player must enter. */
  zone: { pos: [number, number, number]; size: [number, number, number] };
  /** Level that follows. Without it the game ends here. */
  next?: string;
  /** Points (x, z) that the test bot walks through, in this order, on its way to the zone. */
  approach?: [number, number][];
}

export interface EnemyPlaceDef {
  kind: string;
  pos: [number, number, number];
  yaw: number;
  patrol?: [number, number][];
  /** Always left on the ground at its death, in place of the random health. */
  drop?: PickupKind;
  /** While other enemies live, this one sees the player only from this near, in metres. A hit wakes it at once. */
  waits?: number;
}

/** The bay around the rock. The view makes sand, water, islands and boats from it; the same bay in each level. */
export interface SeaDef {
  /** Height of the sand near the rock. */
  y: number;
  /** Size of the sand flats in metres: large at low tide, small at high tide. */
  flats: number;
  /** A footbridge goes from this place to the mainland in the south (the part outside of the level). */
  bridge?: [number, number, number];
}

export interface LevelDef {
  id: string;
  name: string;
  /**
   * Weapons of a player who starts here directly (`?level=`): the same as after the levels before. Bare hands are always there.
   * Without this list (test grounds) the player has all weapons.
   */
  weapons?: readonly Weapon[];
  playerStart: { pos: [number, number, number]; yaw: number };
  /** Static geometry. */
  boxes: BoxDef[];
  /** Physics-driven boxes that the player can push or hit. A box with `hp` breaks under the katana. */
  props: BoxDef[];
  /** Fixed wooden objects that break under the katana. Each needs `hp`; `material` names the model of the view. */
  breakables: BoxDef[];
  /** Things with another place in each run. */
  scatter?: ScatterDef[];
  /** Invisible static colliders that keep characters inside the play area. */
  blockers: BlockerDef[];
  /** Flights of stairs. */
  stairs?: StairsDef[];
  decor: DecorDef[];
  sea?: SeaDef;
  models: ModelDef[];
  lights: LightDef[];
  bounds: BoundsDef;
  enemies: EnemyPlaceDef[];
  /** Peaceful people. They do not count for the end of the level. */
  villagers?: { kind: string; pos: [number, number, number]; yaw: number; patrol?: [number, number][] }[];
  /** Things on the ground from the start. */
  pickups?: { kind: PickupKind; pos: [number, number, number] }[];
  /** Ornamental ponds with fish (view only). */
  ponds?: PondDef[];
  /** Water of a fountain: `pos` and `height` of its model `dragon-fountain` (view only). */
  fountains?: { pos: [number, number, number]; height: number; yaw?: number }[];
  /** Beams of light in the air, for example below a window (view only). */
  shafts?: ShaftDef[];
  /** Without an exit the level ends when all enemies are dead. */
  exit?: ExitDef;
  /** Hints for the view only. */
  environment: EnvironmentDef;
}
