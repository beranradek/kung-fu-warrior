import * as THREE from 'three/webgpu';
import { reliefMap } from './relief.ts';
import type { Relief } from './relief.ts';

type Painter = (g: CanvasRenderingContext2D, size: number, rand: () => number) => void;

/** Small repeatable random generator for texture painting (view-only, not the simulation Rng). */
function lcg(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function speckle(g: CanvasRenderingContext2D, size: number, rand: () => number, count: number, strength: number): void {
  for (let i = 0; i < count; i++) {
    g.fillStyle = `rgba(${rand() < 0.5 ? '0,0,0' : '255,255,255'}, ${(0.4 + rand() * 0.6) * strength})`;
    g.fillRect(rand() * size, rand() * size, 1 + rand() * 2, 1 + rand() * 2);
  }
}

const grey = (v: number): string => `rgb(${v}, ${v}, ${v})`;

/**
 * Painters make light, almost grey images. Vertex or material colour gives the hue,
 * so one texture serves many colours. Each texture repeats without a visible seam.
 */
const PAINTERS: Record<string, Painter> = {
  /** Stone paving: 4 x 4 tiles in running bond. */
  ground(g, size, rand) {
    const tiles = 4;
    const cell = size / tiles;
    g.fillStyle = grey(120);
    g.fillRect(0, 0, size, size);
    for (let y = 0; y < tiles; y++) {
      for (let x = 0; x < tiles; x++) {
        g.fillStyle = grey(205 + Math.floor(rand() * 45));
        const offset = y % 2 === 0 ? 0 : cell / 2;
        for (const wrap of [0, -size]) g.fillRect(x * cell + offset + wrap + 3, y * cell + 3, cell - 6, cell - 6);
      }
    }
    speckle(g, size, rand, 3000, 0.08);
  },
  /** Lime plaster: soft stains and fine grain. */
  plaster(g, size, rand) {
    g.fillStyle = grey(236);
    g.fillRect(0, 0, size, size);
    for (let i = 0; i < 40; i++) {
      const r = 30 + rand() * 90;
      const x = rand() * size;
      const y = rand() * size;
      const blot = g.createRadialGradient(x, y, 0, x, y, r);
      blot.addColorStop(0, `rgba(0,0,0,${0.03 + rand() * 0.04})`);
      blot.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = blot;
      for (const dx of [0, size, -size]) for (const dy of [0, size, -size]) g.fillRect(x - r + dx, y - r + dy, r * 2, r * 2);
    }
    speckle(g, size, rand, 5000, 0.05);
  },
  /** Wooden planks along U, with grain lines. */
  wood(g, size, rand) {
    const planks = 4;
    const h = size / planks;
    for (let p = 0; p < planks; p++) {
      g.fillStyle = grey(200 + Math.floor(rand() * 40));
      g.fillRect(0, p * h, size, h);
      for (let i = 0; i < 26; i++) {
        g.fillStyle = `rgba(0,0,0,${0.03 + rand() * 0.07})`;
        g.fillRect(0, p * h + rand() * h, size, 1 + rand() * 1.5);
      }
      g.fillStyle = 'rgba(0,0,0,0.45)';
      g.fillRect(0, p * h, size, 3);
      const joint = rand() * size;
      g.fillRect(joint, p * h, 3, h);
    }
  },
  /** Gate door: vertical planks, iron bands and studs. */
  door(g, size, rand) {
    const planks = 4;
    const w = size / planks;
    for (let p = 0; p < planks; p++) {
      g.fillStyle = grey(190 + Math.floor(rand() * 40));
      g.fillRect(p * w, 0, w, size);
      for (let i = 0; i < 20; i++) {
        g.fillStyle = `rgba(0,0,0,${0.04 + rand() * 0.07})`;
        g.fillRect(p * w + rand() * w, 0, 1 + rand() * 1.5, size);
      }
      g.fillStyle = 'rgba(0,0,0,0.5)';
      g.fillRect(p * w, 0, 3, size);
    }
    for (const y of [size * 0.2, size * 0.7]) {
      g.fillStyle = grey(70);
      g.fillRect(0, y, size, size * 0.07);
      for (let x = w / 2; x < size; x += w) {
        g.fillStyle = grey(150);
        g.beginPath();
        g.arc(x, y + size * 0.035, size * 0.018, 0, Math.PI * 2);
        g.fill();
      }
    }
  },
  /** Roof tiles: rows of rounded tiles with a shadow below each row. */
  roof(g, size, rand) {
    const rows = 6;
    const cols = 8;
    const h = size / rows;
    const w = size / cols;
    g.fillStyle = grey(150);
    g.fillRect(0, 0, size, size);
    for (let r = 0; r < rows; r++) {
      for (let c = -1; c < cols; c++) {
        const x = c * w + (r % 2 ? w / 2 : 0);
        const shade = g.createLinearGradient(x, 0, x + w, 0);
        const v = 175 + Math.floor(rand() * 50);
        shade.addColorStop(0, grey(v - 70));
        shade.addColorStop(0.5, grey(v));
        shade.addColorStop(1, grey(v - 70));
        g.fillStyle = shade;
        g.fillRect(x + 1, r * h, w - 2, h);
      }
      g.fillStyle = 'rgba(0,0,0,0.45)';
      g.fillRect(0, r * h, size, 5);
    }
  },
  /** Cut stone blocks. */
  stone(g, size, rand) {
    const rows = 4;
    const h = size / rows;
    g.fillStyle = grey(110);
    g.fillRect(0, 0, size, size);
    for (let r = 0; r < rows; r++) {
      const w = size / 2;
      for (let c = -1; c < 2; c++) {
        g.fillStyle = grey(195 + Math.floor(rand() * 45));
        g.fillRect(c * w + (r % 2 ? w / 2 : 0) + 3, r * h + 3, w - 6, h - 6);
      }
    }
    speckle(g, size, rand, 6000, 0.1);
  },
  /** Granite wall: courses of cut blocks of different length, with lichen spots. */
  granite(g, size, rand) {
    const rows = 6;
    const h = size / rows;
    g.fillStyle = grey(105);
    g.fillRect(0, 0, size, size);
    for (let r = 0; r < rows; r++) {
      let x = -rand() * size * 0.2;
      const first = x;
      while (x < size) {
        const w = size * (0.14 + rand() * 0.2);
        const v = 180 + Math.floor(rand() * 60);
        g.fillStyle = grey(v);
        for (const wrap of [0, size]) g.fillRect(x + wrap + 2, r * h + 2, Math.min(w, size + first - x) - 4, h - 4);
        x += w;
      }
    }
    for (let i = 0; i < 30; i++) {
      const x = rand() * size;
      const y = rand() * size;
      const rad = 6 + rand() * 22;
      const blot = g.createRadialGradient(x, y, 0, x, y, rad);
      blot.addColorStop(0, `rgba(${rand() < 0.5 ? '255,250,200' : '40,50,30'},${0.1 + rand() * 0.12})`);
      blot.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = blot;
      g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
    }
    speckle(g, size, rand, 9000, 0.12);
  },
  /** Rough wall of field stones of all sizes with wide joints. */
  rubble(g, size, rand) {
    g.fillStyle = grey(112);
    g.fillRect(0, 0, size, size);
    const cells = 7;
    const cell = size / cells;
    const stones: { x: number; y: number; rx: number; ry: number; turn: number; v: number }[] = [];
    for (let y = 0; y < cells; y++) {
      for (let x = 0; x < cells; x++) {
        const wide = 0.44 + rand() * 0.2;
        stones.push({
          x: (x + 0.5 + (y % 2) * 0.5 + (rand() - 0.5) * 0.24) * cell, y: (y + 0.5 + (rand() - 0.5) * 0.2) * cell,
          rx: cell * wide, ry: cell * (0.36 + rand() * 0.14), turn: (rand() - 0.5) * 0.5, v: 165 + rand() * 78,
        });
      }
    }
    for (const s of stones) {
      for (const dx of [0, size, -size]) {
        for (const dy of [0, size, -size]) {
          g.save();
          g.translate(s.x + dx, s.y + dy);
          g.rotate(s.turn);
          g.beginPath();
          for (let k = 0; k <= 8; k++) {
            const a = (k / 8) * Math.PI * 2;
            // Between a round and a square shape.
            const q = 1 / Math.max(Math.abs(Math.cos(a)), Math.abs(Math.sin(a))) ** 0.45;
            g.lineTo(Math.cos(a) * s.rx * q * 0.92, Math.sin(a) * s.ry * q * 0.92);
          }
          const light = g.createLinearGradient(0, -s.ry, 0, s.ry);
          light.addColorStop(0, grey(Math.min(250, Math.round(s.v + 16))));
          light.addColorStop(1, grey(Math.round(s.v - 26)));
          g.fillStyle = light;
          g.fill();
          g.restore();
        }
      }
    }
    speckle(g, size, rand, 12000, 0.13);
  },
  /** Large, well cut blocks with fine joints, each a little different in tone. */
  ashlar(g, size, rand) {
    const rows = 4;
    const h = size / rows;
    g.fillStyle = grey(120);
    g.fillRect(0, 0, size, size);
    for (let r = 0; r < rows; r++) {
      const cuts = r % 2 === 0 ? [0, 0.36, 0.7] : [0.18, 0.52, 0.84];
      cuts.forEach((cut, i) => {
        const w = ((cuts[i + 1] ?? cuts[0]! + 1) - cut) * size;
        const v = 188 + Math.floor(rand() * 48);
        for (const wrap of [0, -size]) {
          const x = cut * size + wrap;
          g.fillStyle = grey(v);
          g.fillRect(x + 1.5, r * h + 1.5, w - 3, h - 3);
          // Cut edges catch the light from above.
          g.fillStyle = 'rgba(255,255,255,0.22)';
          g.fillRect(x + 1.5, r * h + 1.5, w - 3, 4);
          g.fillStyle = 'rgba(0,0,0,0.2)';
          g.fillRect(x + 1.5, r * h + h - 5.5, w - 3, 4);
        }
      });
    }
    speckle(g, size, rand, 14000, 0.1);
  },
  /** Street paving of rounded stones in rows. */
  cobble(g, size, rand) {
    const rows = 10;
    const h = size / rows;
    g.fillStyle = grey(85);
    g.fillRect(0, 0, size, size);
    for (let r = 0; r < rows; r++) {
      const cols = 8;
      const w = size / cols;
      for (let c = -1; c < cols; c++) {
        const x = c * w + (r % 2 ? w / 2 : 0) + w / 2;
        const y = r * h + h / 2;
        const v = 170 + Math.floor(rand() * 70);
        const stone = g.createRadialGradient(x - w * 0.1, y - h * 0.1, 1, x, y, w * 0.6);
        stone.addColorStop(0, grey(v));
        stone.addColorStop(1, grey(v - 60));
        g.fillStyle = stone;
        g.beginPath();
        g.ellipse(x, y, w * 0.45, h * 0.42, 0, 0, Math.PI * 2);
        g.fill();
      }
    }
    speckle(g, size, rand, 4000, 0.08);
  },
  /** Slate roof: rows of thin flat tiles with square ends. */
  slate(g, size, rand) {
    const rows = 8;
    const cols = 10;
    const h = size / rows;
    const w = size / cols;
    g.fillStyle = grey(120);
    g.fillRect(0, 0, size, size);
    for (let r = 0; r < rows; r++) {
      for (let c = -1; c < cols; c++) {
        const x = c * w + (r % 2 ? w / 2 : 0);
        const shade = g.createLinearGradient(0, r * h, 0, (r + 1) * h);
        const v = 165 + Math.floor(rand() * 60);
        shade.addColorStop(0, grey(v - 45));
        shade.addColorStop(1, grey(v));
        g.fillStyle = shade;
        g.fillRect(x + 1, r * h, w - 2, h);
      }
      g.fillStyle = 'rgba(0,0,0,0.5)';
      g.fillRect(0, r * h, size, 4);
    }
  },
  /** Half-timbered wall: light plaster between dark posts, rails and braces. One repeat is one bay of a house front. */
  timber(g, size, rand) {
    PAINTERS.plaster!(g, size, rand);
    g.fillStyle = grey(62);
    const beam = size * 0.045;
    for (const x of [0, size * 0.25, size * 0.5, size * 0.75]) g.fillRect(x - beam / 2, 0, beam, size);
    g.fillRect(size - beam / 2, 0, beam / 2, size);
    for (const y of [0, size * 0.5]) g.fillRect(0, y - beam / 2, size, beam);
    g.fillRect(0, size - beam / 2, size, beam / 2);
    g.lineWidth = beam * 0.85;
    g.strokeStyle = grey(62);
    g.beginPath();
    g.moveTo(0, size * 0.5);
    g.lineTo(size * 0.25, size);
    g.moveTo(size * 0.75, size);
    g.lineTo(size, size * 0.5);
    g.moveTo(size * 0.25, 0);
    g.lineTo(size * 0.5, size * 0.5);
    g.moveTo(size * 0.5, size * 0.5);
    g.lineTo(size * 0.75, 0);
    g.stroke();
    for (let i = 0; i < 60; i++) {
      g.fillStyle = `rgba(255,255,255,${0.03 + rand() * 0.05})`;
      g.fillRect(rand() * size, rand() * size, 1, 6 + rand() * 20);
    }
  },
  /** Grass: fine blades in two tones. */
  grass(g, size, rand) {
    g.fillStyle = grey(200);
    g.fillRect(0, 0, size, size);
    for (let i = 0; i < 9000; i++) {
      g.fillStyle = `rgba(${rand() < 0.5 ? '0,0,0' : '255,255,255'},${0.05 + rand() * 0.12})`;
      g.fillRect(rand() * size, rand() * size, 1.5, 3 + rand() * 6);
    }
  },
  /** Wet sand of the tidal flats: long soft ripples. */
  sand(g, size, rand) {
    g.fillStyle = grey(215);
    g.fillRect(0, 0, size, size);
    for (let i = 0; i < 28; i++) {
      const y = (i / 28) * size;
      g.strokeStyle = `rgba(0,0,0,${0.05 + rand() * 0.08})`;
      g.lineWidth = 2 + rand() * 4;
      g.beginPath();
      for (let x = 0; x <= size; x += 16) {
        const yy = y + Math.sin((x / size) * Math.PI * 2 * 3 + i) * 5;
        if (x === 0) g.moveTo(x, yy);
        else g.lineTo(x, yy);
      }
      g.stroke();
    }
    speckle(g, size, rand, 3000, 0.05);
  },
  /** Stained glass and leaded window: small diamond panes. Lit from behind as the paper screens. */
  glass(g, size) {
    g.fillStyle = grey(235);
    g.fillRect(0, 0, size, size);
    g.strokeStyle = grey(50);
    g.lineWidth = 5;
    const n = 6;
    const step = size / n;
    g.beginPath();
    for (let i = -n; i <= n * 2; i++) {
      g.moveTo(i * step, 0);
      g.lineTo(i * step + size, size);
      g.moveTo(i * step, 0);
      g.lineTo(i * step - size, size);
    }
    g.stroke();
  },
  /** Paper screen: wooden lattice over light paper. */
  paper(g, size) {
    g.fillStyle = grey(245);
    g.fillRect(0, 0, size, size);
    g.fillStyle = grey(70);
    const cells = 4;
    const step = size / cells;
    for (let i = 0; i < cells; i++) {
      g.fillRect(i * step - 4, 0, 8, size);
      g.fillRect(0, i * step - 4, size, 8);
    }
    g.fillRect(size - 4, 0, 4, size);
    g.fillRect(0, size - 4, size, 4);
  },
  /** Crate face: planks inside a frame with a diagonal brace. Uses the 0..1 UV of a box face. */
  crate(g, size, rand) {
    PAINTERS.wood!(g, size, rand);
    const f = size * 0.1;
    g.fillStyle = grey(165);
    g.fillRect(0, 0, size, f);
    g.fillRect(0, size - f, size, f);
    g.fillRect(0, 0, f, size);
    g.fillRect(size - f, 0, f, size);
    g.save();
    g.translate(size / 2, size / 2);
    g.rotate(Math.PI / 4);
    g.fillRect(-size * 0.62, -f / 2, size * 1.24, f);
    g.restore();
    g.strokeStyle = 'rgba(0,0,0,0.5)';
    g.lineWidth = 3;
    g.strokeRect(f, f, size - 2 * f, size - 2 * f);
    g.strokeRect(1, 1, size - 2, size - 2);
  },
  /** Roughness of wet ground: dark blots are smooth puddles, light areas are damp stone. */
  puddles(g, size, rand) {
    g.fillStyle = grey(150);
    g.fillRect(0, 0, size, size);
    for (let i = 0; i < 26; i++) {
      const r = 25 + rand() * 80;
      const x = rand() * size;
      const y = rand() * size;
      const blot = g.createRadialGradient(x, y, r * 0.35, x, y, r);
      blot.addColorStop(0, 'rgba(8,8,8,0.95)');
      blot.addColorStop(1, 'rgba(8,8,8,0)');
      g.fillStyle = blot;
      for (const dx of [0, size, -size]) for (const dy of [0, size, -size]) g.fillRect(x - r + dx, y - r + dy, r * 2, r * 2);
    }
  },
  /** Grip wrap of the katana: crossed cord with diamond openings. */
  wrap(g, size) {
    g.fillStyle = grey(235);
    g.fillRect(0, 0, size, size);
    const n = 4;
    const step = size / n;
    g.fillStyle = grey(40);
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) {
        g.save();
        g.translate(i * step + step / 2, j * step + step / 2);
        g.rotate(Math.PI / 4);
        g.fillRect(-step * 0.2, -step * 0.2, step * 0.4, step * 0.4);
        g.restore();
      }
    }
  },
};

/** Size of one texture repeat in metres, for world-space UVs of static geometry. */
export const TILE_METRES: Record<string, number> = {
  ground: 4, plaster: 4, wood: 1.6, door: 2, roof: 2.4, stone: 2, paper: 1.8, granite: 3, rubble: 2.6, ashlar: 3.6, cobble: 2,
  slate: 2.4, timber: 2.8, grass: 3, sand: 12, glass: 1.2,
};

/** Relief of the level materials. `joint` lies between the brightness of the joints and of the stones of the painter above. */
const RELIEFS: Record<string, Relief> = {
  ground: { joint: 162, depth: 2.6, edge: 5, tilt: 0.05, grain: 2.6, waves: 2, vary: 0.22, jointRough: 1.4 },
  stone: { joint: 152, depth: 3.4, edge: 6, tilt: 0.06, grain: 3, waves: 2, vary: 0.15, jointRough: 1.2 },
  granite: { joint: 142, depth: 3.6, edge: 7, tilt: 0.12, grain: 3.4, waves: 2, vary: 0.15, jointRough: 1.2 },
  rubble: { joint: 126, depth: 7, edge: 20, tilt: 0.14, grain: 3.4, waves: 2, vary: 0.15, jointRough: 1.2 },
  ashlar: { joint: 136, depth: 2.6, edge: 5, tilt: 0.06, grain: 4.5, waves: 1.2, vary: 0.15, jointRough: 1.2 },
  cobble: { joint: 98, depth: 7, edge: 18, tilt: 0.12, grain: 2.5, waves: 1, vary: 0.25, jointRough: 1.4 },
  // Beams stand out of the plaster.
  timber: { joint: 130, depth: -3, edge: 5, grain: 2, waves: 2.5 },
  plaster: { depth: 3, waves: 2 },
  wood: { joint: 135, depth: 2.4, edge: 4, tilt: 0.05, grain: 3.5, vary: 0.2, jointRough: 1.3 },
  door: { depth: 4 },
  roof: { depth: 22 },
  slate: { depth: 14 },
  sand: { depth: 10 },
};

const cache = new Map<string, THREE.CanvasTexture>();

/** Normal (red, green) and roughness (blue, 128 = 1) of a material, or undefined for a material without relief. */
export function getRelief(name: string): THREE.CanvasTexture | undefined {
  const key = `${name}:relief`;
  const cached = cache.get(key);
  if (cached) return cached;
  const relief = RELIEFS[name];
  const source = getTexture(name)?.image as HTMLCanvasElement | undefined;
  if (!relief || !source) return undefined;
  const size = source.width;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const image = source.getContext('2d')!.getImageData(0, 0, size, size);
  image.data.set(reliefMap(image.data, size, relief));
  canvas.getContext('2d')!.putImageData(image, 0, 0);
  const texture = repeating(canvas, THREE.NoColorSpace);
  cache.set(key, texture);
  return texture;
}

function repeating(canvas: HTMLCanvasElement, colorSpace: string): THREE.CanvasTexture {
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = colorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 8;
  return texture;
}


/** Procedural texture by material name, or undefined for materials without a texture. Textures are cached. */
export function getTexture(name: string): THREE.CanvasTexture | undefined {
  const cached = cache.get(name);
  if (cached) return cached;
  const painter = PAINTERS[name];
  if (!painter) return undefined;
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  painter(canvas.getContext('2d')!, size, lcg(name.length * 7919 + name.charCodeAt(0)));
  const texture = repeating(canvas, name === 'puddles' ? THREE.NoColorSpace : THREE.SRGBColorSpace);
  cache.set(name, texture);
  return texture;
}
