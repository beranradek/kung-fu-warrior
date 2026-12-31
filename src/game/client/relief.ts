/**
 * Relief of the level materials: makes a normal and roughness map from a painted texture. Pure functions on pixels (no
 * canvas, no three.js). The result holds the normal in red and green and the roughness in blue, so that the material
 * reads one texture only. The painted textures repeat, so all steps wrap around the edges.
 */
export interface Relief {
  /**
   * Brightness (0..255) that divides the stones (lighter) from their joints (darker). Without it the brightness itself is the
   * height, for textures that are painted with light and shade (roof tiles).
   */
  joint?: number;
  /** Height of a stone over its joint in pixels; negative when the dark part stands out (beams in plaster). */
  depth: number;
  /** Width of the rounded edge in pixels. A large value makes round stones. */
  edge?: number;
  /** Largest slope of a whole stone: no two stones lie exactly flat. */
  tilt?: number;
  /** Fine height from the brightness, in pixels between black and white. */
  grain?: number;
  /** Soft waves of the whole surface (hand-made plaster), in pixels. */
  waves?: number;
  /** Roughness, relative to the roughness of the material: of the joints, and the variation from stone to stone. */
  jointRough?: number;
  vary?: number;
}

const clamp = (v: number, min: number, max: number): number => Math.min(max, Math.max(min, v));

/** Repeatable value 0..1 for a number. */
function hash(n: number): number {
  let h = Math.imul(n + 1, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
}

/** Box blur of a repeating image, in two directions. */
export function blurWrapped(source: Float32Array, size: number, radius: number): Float32Array {
  if (radius < 1) return source;
  let from = source;
  for (const [step, line] of [[1, size], [size, 1]] as const) {
    const to = new Float32Array(from.length);
    for (let row = 0; row < size; row++) {
      const start = row * line;
      let sum = 0;
      for (let k = -radius; k <= radius; k++) sum += from[start + ((k + size) % size) * step]!;
      for (let i = 0; i < size; i++) {
        to[start + i * step] = sum / (radius * 2 + 1);
        sum += from[start + ((i + radius + 1) % size) * step]! - from[start + ((i - radius + size) % size) * step]!;
      }
    }
    from = to;
  }
  return from;
}

/** Distance of each pixel to the nearest pixel outside of `inside`, at most `limit` (pixels, wraps around the edges). */
export function edgeDistance(inside: Uint8Array, size: number, limit: number): Float32Array {
  const d = Float32Array.from(inside, (v) => (v ? limit : 0));
  // Two rounds of a forward and a backward sweep, so that a distance also goes over the edge of the texture.
  for (let round = 0; round < 2; round++) {
    for (const s of [1, -1]) {
      for (let j = 0; j < size; j++) {
        const y = s > 0 ? j : size - 1 - j;
        const row = y * size;
        const before = ((y - s + size) % size) * size;
        for (let i = 0; i < size; i++) {
          const x = s > 0 ? i : size - 1 - i;
          const own = d[row + x]!;
          if (own === 0) continue;
          const back = x === 0 && s > 0 ? size - 1 : x === size - 1 && s < 0 ? 0 : x - s;
          const next = x === size - 1 && s > 0 ? 0 : x === 0 && s < 0 ? size - 1 : x + s;
          d[row + x] = Math.min(own, d[row + back]! + 1, d[before + x]! + 1, d[before + back]! + 1.414, d[before + next]! + 1.414);
        }
      }
    }
  }
  return d;
}

/** Number of the stone that each pixel belongs to (from 1), 0 for joints. A stone goes over the edge of the texture. */
export function labelStones(inside: Uint8Array, size: number): Int32Array {
  const label = new Int32Array(inside.length);
  const stack: number[] = [];
  let count = 0;
  for (let start = 0; start < inside.length; start++) {
    if (!inside[start] || label[start]) continue;
    label[start] = ++count;
    stack.push(start);
    while (stack.length > 0) {
      const k = stack.pop()!;
      const x = k % size;
      const y = (k - x) / size;
      const row = y * size;
      for (const n of [
        row + ((x + 1) % size), row + ((x + size - 1) % size), ((y + 1) % size) * size + x, ((y + size - 1) % size) * size + x,
      ]) {
        if (inside[n] && !label[n]) {
          label[n] = count;
          stack.push(n);
        }
      }
    }
  }
  return label;
}

/** Normal (red, green) and roughness (blue) of a painted, repeating texture. `rgba` and the result have 4 bytes per pixel. */
export function reliefMap(rgba: Uint8ClampedArray, size: number, relief: Relief): Uint8ClampedArray {
  const count = size * size;
  const light = new Float32Array(count);
  for (let i = 0; i < count; i++) light[i] = (rgba[i * 4]! * 0.3 + rgba[i * 4 + 1]! * 0.59 + rgba[i * 4 + 2]! * 0.11) / 255;
  const height = new Float32Array(count);
  const slope = new Float32Array(count * 2);
  const rough = new Float32Array(count).fill(1);
  const { joint, depth, edge = 4, tilt = 0, grain = 0, waves = 0, jointRough = 1, vary = 0 } = relief;

  if (joint === undefined) {
    const soft = blurWrapped(light, size, 1);
    for (let i = 0; i < count; i++) height[i] = soft[i]! * depth;
  } else {
    // A light blur first: single dark specks on a stone are not joints.
    const soft = blurWrapped(light, size, 1);
    const inside = Uint8Array.from(soft, (v) => (v * 255 > joint ? 1 : 0));
    const distance = edgeDistance(inside, size, edge);
    const label = labelStones(inside, size);
    for (let i = 0; i < count; i++) {
      const k = distance[i]! / edge;
      height[i] = Math.sqrt(1 - (1 - k) * (1 - k)) * depth;
      const stone = label[i]!;
      if (stone === 0) {
        rough[i] = jointRough;
        continue;
      }
      // The tilt is a slope and not a height: a stone that goes over the edge of the texture has no step in it.
      slope[i * 2] = (hash(stone * 3) - 0.5) * 2 * tilt * k;
      slope[i * 2 + 1] = (hash(stone * 3 + 1) - 0.5) * 2 * tilt * k;
      rough[i] = 1 + (hash(stone * 3 + 2) - 0.5) * 2 * vary;
    }
  }
  if (waves > 0) {
    const noise = blurWrapped(blurWrapped(Float32Array.from({ length: count }, (_, i) => hash(i)), size, 9), size, 9);
    // Two box blurs of random values leave a small range around one half.
    for (let i = 0; i < count; i++) height[i]! += (noise[i]! - 0.5) * 30 * waves;
  }
  if (grain > 0) for (let i = 0; i < count; i++) height[i]! += light[i]! * grain;

  const out = new Uint8ClampedArray(count * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      const row = y * size;
      const dx = (height[row + ((x + 1) % size)]! - height[row + ((x + size - 1) % size)]!) / 2 + slope[i * 2]!;
      const dy = (height[((y + 1) % size) * size + x]! - height[((y + size - 1) % size) * size + x]!) / 2 + slope[i * 2 + 1]!;
      const length = Math.sqrt(dx * dx + dy * dy + 1);
      // The rows of an image go down, V goes up.
      out[i * 4] = (-dx / length) * 127 + 128;
      out[i * 4 + 1] = (dy / length) * 127 + 128;
      // 1 is in the middle of the range: a joint can be rougher than the material says.
      out[i * 4 + 2] = clamp(rough[i]! * 128, 0, 255);
      out[i * 4 + 3] = 255;
    }
  }
  return out;
}
