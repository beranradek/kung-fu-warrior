import * as THREE from 'three/webgpu';
import { uniform } from 'three/tsl';

/** Seconds of view time. `SceneView.advance` moves it, so that shader motion stops and steps with the game. */
export const viewClock = uniform(0);

/** Small repeatable random generator for the look of the world (view only, not the simulation Rng). */
export function lcg(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

const smooth = (t: number): number => t * t * (3 - 2 * t);

/** Smooth noise that repeats after `cells` cells. */
function valueNoise(cells: number, rand: () => number): (u: number, v: number) => number {
  const grid = Float32Array.from({ length: cells * cells }, rand);
  const at = (x: number, y: number): number => grid[(y % cells) * cells + (x % cells)]!;
  return (u, v) => {
    const x = u * cells;
    const y = v * cells;
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const fx = smooth(x - ix);
    const fy = smooth(y - iy);
    const top = at(ix, iy) + (at(ix + 1, iy) - at(ix, iy)) * fx;
    const low = at(ix, iy + 1) + (at(ix + 1, iy + 1) - at(ix, iy + 1)) * fx;
    return top + (low - top) * fy;
  };
}

let shared: THREE.DataTexture | undefined;

/**
 * Noise that repeats without a seam. Red: large soft shapes with fine detail (clouds, stains). Green: a second, independent
 * field. Blue and alpha: slope of the red field in U and V, 0.5 = level (small waves on water).
 */
export function noiseTexture(): THREE.DataTexture {
  if (shared) return shared;
  const size = 256;
  const field = (seed: number): Float32Array => {
    const rand = lcg(seed);
    const octaves = [4, 8, 16, 32, 64].map((cells) => valueNoise(cells, rand));
    const out = new Float32Array(size * size);
    let min = Infinity;
    let max = -Infinity;
    for (let i = 0; i < out.length; i++) {
      const u = (i % size) / size;
      const v = Math.floor(i / size) / size;
      let sum = 0;
      octaves.forEach((noise, k) => (sum += noise(u, v) / 2 ** k));
      out[i] = sum;
      min = Math.min(min, sum);
      max = Math.max(max, sum);
    }
    return out.map((value) => (value - min) / (max - min));
  };
  const red = field(7);
  const green = field(1234);
  const data = new Uint8Array(size * size * 4);
  const wrap = (x: number, y: number): number => red[((y + size) % size) * size + ((x + size) % size)]!;
  const byte = (value: number): number => Math.round(Math.min(1, Math.max(0, value)) * 255);
  for (let i = 0; i < red.length; i++) {
    const x = i % size;
    const y = Math.floor(i / size);
    data[i * 4] = byte(red[i]!);
    data[i * 4 + 1] = byte(green[i]!);
    data[i * 4 + 2] = byte(0.5 + (wrap(x + 1, y) - wrap(x - 1, y)) * 4);
    data[i * 4 + 3] = byte(0.5 + (wrap(x, y + 1) - wrap(x, y - 1)) * 4);
  }
  shared = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  shared.wrapS = shared.wrapT = THREE.RepeatWrapping;
  shared.magFilter = THREE.LinearFilter;
  shared.minFilter = THREE.LinearMipmapLinearFilter;
  shared.generateMipmaps = true;
  shared.anisotropy = 4;
  shared.needsUpdate = true;
  return shared;
}

/** Canvas texture in sRGB colours. */
export function paintTexture(width: number, height: number, paint: (g: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  paint(canvas.getContext('2d')!);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}
