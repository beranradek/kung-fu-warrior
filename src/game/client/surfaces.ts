/** What a strike, a fall or a step does to a material: dust, a mark that stays, sparks of steel. */
export interface Surface {
  /** Colour of the dust, and how much of it (0 = none). */
  dust: number;
  amount: number;
  /** Colour of the mark of a blade. Without it the blade leaves none. */
  mark?: number;
  sparks: boolean;
}

const wood: Surface = { dust: 0xa08a68, amount: 0.5, mark: 0x24160b, sparks: false };
const stone: Surface = { dust: 0xa8a49a, amount: 0.6, mark: 0xc9c5ba, sparks: true };
const none: Surface = { dust: 0, amount: 0, sparks: false };

const SURFACES: Record<string, Surface> = {
  wood, timber: wood, crate: wood, barrel: wood, 'star-barrel': wood, 'potion-chest': wood, 'training-dummy': wood,
  stone, granite: stone, slate: stone, cobble: stone, ground: stone, boulder: stone,
  // The leaves of the exit door move away: a mark would stay in the air.
  door: { ...wood, mark: undefined },
  roof: { ...stone, dust: 0x6f6a66 },
  plaster: { dust: 0xd9d2c4, amount: 1, mark: 0x6e6557, sparks: false },
  paper: { dust: 0xd9d2c4, amount: 0.2, mark: 0x1c1610, sparks: false },
  grass: { dust: 0x7d7450, amount: 0.7, sparks: false },
  sand: { dust: 0xcdb98f, amount: 1.4, sparks: false },
  glass: { dust: 0xd0dde0, amount: 0.2, sparks: true },
  sea: none, backdrop: none, glow: none,
};

/** Rain keeps the dust down: a strike or a fall throws up fine drops in its place. */
const WET_FROM = 0.3;
const SPRAY = 0xa9bac8;

export function surfaceOf(material: string | undefined, wetness: number): Surface {
  const surface = SURFACES[material ?? 'stone'] ?? stone;
  return wetness > WET_FROM && surface.amount > 0 ? { ...surface, dust: SPRAY, amount: Math.min(surface.amount, 0.7) * 0.8 } : surface;
}
