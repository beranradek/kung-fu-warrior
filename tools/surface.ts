/**
 * Surface maps from a colour texture: normal, roughness and metalness. Generated models have a colour texture only, but that
 * texture shows the weave, seams, folds and embossed plates as light and dark. The local contrast of it is used as a height.
 * Everything stays inside one UV island (`labelIslands`), or the border between two islands would become an edge on the model.
 */

/** What a character wears or a thing is made of. It selects the classes that the colours are sorted into. */
export type Outfit = 'cloth' | 'armour' | 'stone' | 'wood' | 'bronze';

export interface SurfaceMaps {
  /** RGB, tangent space, green up (glTF). */
  normal: Uint8Array;
  /** RGB as in glTF: green = roughness, blue = metalness, red is not used. */
  surface: Uint8Array;
}

export interface SurfaceOptions {
  outfit: Outfit;
  /** Height of the relief. 1 = normal. */
  relief?: number;
  /** Small pits that the colour texture does not show, for example in stone. 0 = none (default), 1 = coarse stone. */
  grain?: number;
}

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const step = (a: number, b: number, v: number): number => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

/** 1 for each texel that a triangle uses. `uv` has two numbers for each corner; `index` has three corners for each triangle. */
export function islandMask(uv: ArrayLike<number>, index: ArrayLike<number>, size: number): Uint8Array {
  const mask = new Uint8Array(size * size);
  for (let t = 0; t + 2 < index.length; t += 3) {
    const [a, b, c] = [index[t]! * 2, index[t + 1]! * 2, index[t + 2]! * 2];
    const [ax, ay, bx, by, cx, cy] = [uv[a]!, uv[a + 1]!, uv[b]!, uv[b + 1]!, uv[c]!, uv[c + 1]!].map((v) => v * size - 0.5) as
      [number, number, number, number, number, number];
    const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    if (area === 0) continue;
    const [x0, x1] = [Math.max(0, Math.floor(Math.min(ax, bx, cx))), Math.min(size - 1, Math.ceil(Math.max(ax, bx, cx)))];
    const [y0, y1] = [Math.max(0, Math.floor(Math.min(ay, by, cy))), Math.min(size - 1, Math.ceil(Math.max(ay, by, cy)))];
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const u = ((bx - x) * (cy - y) - (by - y) * (cx - x)) / area;
        const v = ((cx - x) * (ay - y) - (cy - y) * (ax - x)) / area;
        if (u >= -0.001 && v >= -0.001 && u + v <= 1.001) mask[y * size + x] = 1;
      }
    }
  }
  return mask;
}

/** Number of the UV island of each texel (from 1), 0 for empty space. */
export function labelIslands(mask: Uint8Array, size: number): Int32Array {
  const label = new Int32Array(mask.length);
  const stack: number[] = [];
  let count = 0;
  for (let start = 0; start < mask.length; start++) {
    if (!mask[start] || label[start]) continue;
    label[start] = ++count;
    stack.push(start);
    while (stack.length > 0) {
      const i = stack.pop()!;
      const x = i % size;
      for (const n of [x > 0 ? i - 1 : -1, x < size - 1 ? i + 1 : -1, i - size, i + size]) {
        if (n < 0 || n >= mask.length || !mask[n] || label[n]) continue;
        label[n] = count;
        stack.push(n);
      }
    }
  }
  return label;
}

/** Mean of the texels of the same island within `radius` (two passes of a box, which is near to a soft blur). */
function blur(source: Float32Array, island: Int32Array, size: number, radius: number): Float32Array {
  let values = source;
  // One running sum for each island: a line can cross many of them.
  const islands = island.reduce((a, b) => Math.max(a, b), 0) + 1;
  const sum = new Float64Array(islands);
  const count = new Int32Array(islands);
  for (let pass = 0; pass < 2; pass++) {
    for (const [along, across] of [[1, size], [size, 1]] as const) {
      const out = new Float32Array(values.length);
      for (let line = 0; line < size; line++) {
        sum.fill(0);
        count.fill(0);
        const at = (i: number): number => line * across + i * along;
        for (let i = -radius; i < size; i++) {
          const next = i + radius;
          if (next < size) {
            sum[island[at(next)]!]! += values[at(next)]!;
            count[island[at(next)]!]!++;
          }
          const old = i - radius - 1;
          if (old >= 0) {
            sum[island[at(old)]!]! -= values[at(old)]!;
            count[island[at(old)]!]!--;
          }
          if (i >= 0 && island[at(i)]) out[at(i)] = sum[island[at(i)]!]! / count[island[at(i)]!]!;
        }
      }
      values = out;
    }
  }
  return values;
}

/** Hue in degrees, saturation and value 0..1. */
function hsv(r: number, g: number, b: number): [number, number, number] {
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  if (d === 0) return [0, 0, max];
  const h = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, d / max, max];
}

const MOSS: [number, number] = [0.95, 0];

/** Roughness and metalness of a colour. Dark brown is leather, light orange-pink is skin, the rest is cloth or plate. */
export function classify(r: number, g: number, b: number, outfit: Outfit): [roughness: number, metalness: number] {
  const [h, s, v] = hsv(r, g, b);
  const warm = h >= 8 && h <= 50;
  if (outfit === 'armour') {
    if (warm && s > 0.3 && v > 0.25) return [0.34, 0.9];
    // Red cords and cloth between the plates.
    if (s > 0.55 && (h < 8 || h > 340) && v > 0.2) return [0.8, 0];
    return [0.36, 0.45];
  }
  if (outfit === 'stone') return h >= 50 && h <= 160 && s > 0.35 ? MOSS : [0.6, 0];
  if (outfit === 'wood') {
    // Hoops and straps of iron are painted blue-grey; rope and straw are light.
    if (h >= 170 && h <= 260 && s > 0.12) return [0.36, 0.8];
    return warm && v > 0.7 ? [0.9, 0] : [0.56, 0];
  }
  // Green patina is dull, the bare metal shines.
  if (outfit === 'bronze') return h >= 140 && h <= 210 && s > 0.3 ? [0.52, 0.4] : [0.38, 0.6];
  if (warm && s > 0.22 && s < 0.7 && v > 0.5) return [0.56, 0];
  if (warm && s > 0.35 && v <= 0.5) return [0.6, 0];
  return [0.86, 0];
}

/** `rgb` has three bytes for each texel of a square image. */
export function surfaceMaps(rgb: Uint8Array, mask: Uint8Array, size: number, options: SurfaceOptions): SurfaceMaps {
  const count = size * size;
  const island = labelIslands(mask, size);
  const [red, green, blue] = [0, 1, 2].map((k) => Float32Array.from({ length: count }, (_, i) => rgb[i * 3 + k]! / 255)) as
    [Float32Array, Float32Array, Float32Array];
  const light = Float32Array.from({ length: count }, (_, i) => 0.3 * red[i]! + 0.59 * green[i]! + 0.11 * blue[i]!);
  const [near, mid, wide] = [1, 4, 14].map((r) => blur(light, island, size, r)) as [Float32Array, Float32Array, Float32Array];
  // Contrast against the surroundings: dark cloth has the same relief as light cloth.
  const height = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    if (!mask[i]) continue;
    const base = wide[i]! + 0.1;
    height[i] = clamp(((light[i]! - near[i]!) * 0.5 + (near[i]! - mid[i]!) + (mid[i]! - wide[i]!) * 1.6) / base, -0.6, 0.6);
  }

  if (options.grain) {
    // Seeded noise in two sizes. It has no mean, so the relief of the texture stays.
    let seed = 12345;
    const noise = Float32Array.from({ length: count }, () => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 2 ** 32 - 0.5);
    const [fine, coarse] = [blur(noise, island, size, 1), blur(noise, island, size, 3)];
    for (let i = 0; i < count; i++) if (mask[i]) height[i]! += (fine[i]! * 0.35 + coarse[i]! * 0.9) * options.grain;
  }

  const relief = (options.relief ?? 1) * 3.2;
  const smooth = [red, green, blue].map((c) => blur(c, island, size, 2)) as [Float32Array, Float32Array, Float32Array];
  const rough = new Float32Array(count);
  const metal = new Float32Array(count);
  const normal = new Uint8Array(count * 3);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      normal.set([128, 128, 255], i * 3);
      if (!mask[i]) continue;
      const at = (nx: number, ny: number): number => {
        const j = ny * size + nx;
        return nx >= 0 && ny >= 0 && nx < size && ny < size && island[j] === island[i] ? height[j]! : height[i]!;
      };
      const dx = clamp((at(x + 1, y) - at(x - 1, y)) * relief, -0.9, 0.9);
      const dy = clamp((at(x, y + 1) - at(x, y - 1)) * relief, -0.9, 0.9);
      const length = Math.hypot(dx, dy, 1);
      normal.set([-dx, dy, 1].map((v) => Math.round((v / length) * 127.5 + 127.5)), i * 3);
      const [r, m] = classify(smooth[0][i]!, smooth[1][i]!, smooth[2][i]!, options.outfit);
      // Raised parts are worn smooth, gaps and folds are dull.
      rough[i] = clamp(r - height[i]! * 0.35, 0.22, 1);
      metal[i] = m * (1 - step(0.05, 0.4, -height[i]!));
    }
  }
  const [softRough, softMetal] = [blur(rough, island, size, 1), blur(metal, island, size, 1)];
  const surface = new Uint8Array(count * 3);
  for (let i = 0; i < count; i++) {
    surface.set(mask[i] ? [255, Math.round(softRough[i]! * 255), Math.round(softMetal[i]! * 255)] : [255, 220, 0], i * 3);
  }
  spread(normal, mask, size, 4);
  spread(surface, mask, size, 4);
  return { normal, surface };
}

/** Copies the border of each island outward, so that smaller mip levels do not mix it with the empty space. */
function spread(rgb: Uint8Array, mask: Uint8Array, size: number, rings: number): void {
  let filled = mask;
  for (let ring = 0; ring < rings; ring++) {
    const next = filled.slice();
    for (let i = 0; i < filled.length; i++) {
      if (filled[i]) continue;
      const x = i % size;
      const from = [x > 0 ? i - 1 : -1, x < size - 1 ? i + 1 : -1, i - size, i + size].find((j) => j >= 0 && filled[j]);
      if (from === undefined) continue;
      rgb.copyWithin(i * 3, from * 3, from * 3 + 3);
      next[i] = 1;
    }
    filled = next;
  }
}
