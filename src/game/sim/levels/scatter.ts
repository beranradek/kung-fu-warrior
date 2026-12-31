import type { Rng } from '../../../engine/sim/index.ts';
import type { Area, BoxDef, LevelDef } from '../level.ts';
import { depthAt, distanceToWay, levelSolids, plantLayers } from './plantCheck.ts';

/** Distance between the tested places, in metres. */
const GRID = 0.5;
/** Free distance to the start of the player, to a person and their walk, and to a thing on the ground. */
const START = 4;
const PEOPLE = 1.3;
const THINGS = 1;
const POND_BANK = 0.8;

/**
 * Gives a test for places in the level: true when an upright cylinder on the ground at (x, z) touches nothing - no wall, statue,
 * plant, pond, thing or person.
 */
export function placeTest(level: LevelDef, radius: number, height: number): (x: number, z: number) => boolean {
  const [startX, y0, startZ] = level.playerStart.pos;
  // Thin blockers and trunks are not things for a plant, but they are for a barrel. Half diagonal: a quick first test.
  const solids = [...levelSolids(level), ...level.blockers.map((b) => ({ ...b, name: 'blocker' }))]
    .map((s) => ({ s, far: radius + Math.hypot(...s.size) / 2 }));
  // Leaves above the thing are fine.
  const leaves = level.models.flatMap((m) => {
    const low = plantLayers(m)?.filter((l) => l.y0 < y0 + height && l.y1 > y0).map((l) => l.r) ?? [];
    return low.length > 0 ? [{ x: m.pos[0], z: m.pos[2], r: Math.max(...low) }] : [];
  });
  // The walk of a person is a ring: from the last point back to the first.
  const walks = [...level.enemies, ...(level.villagers ?? [])].map((p): [number, number][] => {
    const start: [number, number] = [p.pos[0], p.pos[2]];
    return [start, ...(p.patrol ?? [start]), p.patrol?.[0] ?? start];
  });
  return (x, z) => {
    if (Math.hypot(startX - x, startZ - z) < START) return false;
    if (leaves.some((l) => Math.hypot(l.x - x, l.z - z) < radius + l.r)) return false;
    if (walks.some((walk) => distanceToWay(walk, x, z) < PEOPLE + radius)) return false;
    if (level.pickups?.some((p) => Math.hypot(p.pos[0] - x, p.pos[2] - z) < THINGS + radius)) return false;
    const inPond = level.ponds?.some(({ pos, size }) => (
      Math.abs(x - pos[0]) < size[0] / 2 + radius + POND_BANK && Math.abs(z - pos[2]) < size[1] / 2 + radius + POND_BANK));
    if (inPond) return false;
    return !solids.some(({ s, far }) => {
      if (Math.hypot(s.pos[0] - x, s.pos[2] - z) > far) return false;
      // The first 15 cm are paving and kerbs.
      for (let h = 0.15; h <= height; h += 0.15) if (depthAt(s, x, y0 + h, z, radius) > 0) return true;
      return false;
    });
  };
}

/** Grid of the places in the areas; `placeTest` says which of them are free. */
export function placesIn(areas: readonly Area[]): [number, number][] {
  const places: [number, number][] = [];
  for (const [x0, z0, x1, z1] of areas) for (let x = x0; x <= x1; x += GRID) for (let z = z0; z <= z1; z += GRID) places.push([x, z]);
  return places;
}

/** Places the things of `LevelDef.scatter`: one free place for each, the same ones for the same state of `rng`. */
export function placeScatter(level: LevelDef, rng: Rng): BoxDef[] {
  const placed: BoxDef[] = [];
  for (const { box, areas } of level.scatter ?? []) {
    const [sx, sy, sz] = box.size;
    const free = placeTest({ ...level, props: [...level.props, ...placed] }, Math.hypot(sx, sz) / 2, sy);
    const places = placesIn(areas);
    let place: [number, number] | undefined;
    while (!place && places.length > 0) {
      const [next] = places.splice(rng.int(places.length), 1);
      if (free(...next!)) place = next;
    }
    if (!place) throw new Error(`No free place for a ${box.material ?? 'thing'} in the level "${level.id}"`);
    placed.push({ ...box, pos: [place[0], box.pos[1], place[1]], yaw: rng.range(0, Math.PI * 2) });
  }
  return placed;
}
