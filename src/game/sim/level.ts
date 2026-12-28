/** Level description as plain data. A build step can make it from glTF `extras` later; test levels are written in code. */
export interface BoxDef {
  /** Centre of the box. */
  pos: [number, number, number];
  size: [number, number, number];
  color: number;
  /** Material name for the view (for example 'stone', 'wood', 'paper'). */
  material?: string;
  yaw?: number;
  /** Hit points of a breakable prop (see `LevelDef.props` and `LevelDef.breakables`). One katana hit takes 50. */
  hp?: number;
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
  /** Tilt around the Z axis, applied after yaw. */
  roll?: number;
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

/** Look of the level: sky, light, weather and post-processing. The simulation does not read it. */
export interface EnvironmentDef {
  /** Sky gradient from the horizon to the zenith. */
  sky: { horizon: number; mid: number; zenith: number };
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

export interface LevelDef {
  id: string;
  name: string;
  playerStart: { pos: [number, number, number]; yaw: number };
  /** Static geometry. */
  boxes: BoxDef[];
  /** Physics-driven boxes that the player can push or hit. A box with `hp` breaks under the katana. */
  props: BoxDef[];
  /** Fixed wooden objects that break under the katana. Each needs `hp`; `material` names the model of the view. */
  breakables: BoxDef[];
  /** Invisible static colliders that keep characters inside the play area. */
  blockers: { pos: [number, number, number]; size: [number, number, number] }[];
  decor: DecorDef[];
  models: ModelDef[];
  lights: LightDef[];
  bounds: BoundsDef;
  enemies: { kind: string; pos: [number, number, number]; yaw: number; patrol?: [number, number][] }[];
  /** Hints for the view only. */
  environment: EnvironmentDef;
}
