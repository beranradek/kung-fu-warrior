import * as THREE from 'three/webgpu';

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
export const TILE_METRES: Record<string, number> = { ground: 4, plaster: 4, wood: 1.6, door: 2, roof: 2.4, stone: 2, paper: 1.8 };

const cache = new Map<string, THREE.CanvasTexture>();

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
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = name === 'puddles' ? THREE.NoColorSpace : THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 8;
  cache.set(name, texture);
  return texture;
}
