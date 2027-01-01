import type * as THREE from 'three/webgpu';
import { AudioMixer, Bed } from '../../../engine/audio/index.ts';
import { Layer } from '../../../engine/sim/index.ts';
import type { Entity, Vec3 } from '../../../engine/sim/index.ts';
import { CTransform } from '../../sim/index.ts';
import type { Game, GameEvent } from '../../sim/index.ts';
import { ambienceOf, bedsOf, indoors, seaLevel, waterPlaces } from './ambience.ts';
import type { AmbiencePlan, CallPlan } from './ambience.ts';
import { SOUND_IDS, soundDef } from './bank.ts';
import type { BedId, MadeBed, SoundId } from './bank.ts';
import { SoundDirector } from './director.ts';
import type { Cue } from './director.ts';
import type { KitchenOrder, KitchenResult } from './kitchen.worker.ts';
import { RECORDINGS } from './recordings.ts';
import type { BedName } from './recordings.ts';
import { masterGain, volumeGain } from './settings.ts';
import type { SoundSettings } from './settings.ts';

/** All buffers have this rate; the browser adapts the output. */
export const RATE = 48000;
/** Ambience: seconds between two looks at the place of the player, and the time constant of a change. */
const LOOK_EVERY = 0.25;
const BED_GLIDE = 0.7;
/** The surroundings come up slowly at the start of a level. */
const FIRST_GLIDE = 1.6;
/** Sources of one bed that sound at one time: the nearest ones. */
const NEAREST = 2;
/** Cues that the log keeps, for tests. */
const LOG = 4000;
/** Keys that are no sign of a user for the browser. */
const NO_GESTURE = new Set(['Escape']);
/** In this tab the player already used the game: the next level can try to start its sound at once. */
const AWAKE = 'kung-fu-warrior.sound-on';

export type SoundLog = { sound: SoundId; tick: number; played: boolean };

type Loop = { bed: BedId; buffer: AudioBuffer; loop: readonly [number, number] };

function toBuffer(channels: readonly Float32Array<ArrayBuffer>[]): AudioBuffer {
  const buffer = new AudioBuffer({ length: channels[0]!.length, sampleRate: RATE, numberOfChannels: channels.length });
  channels.forEach((x, c) => buffer.copyToChannel(x, c));
  return buffer;
}

/** Decodes a file without an `AudioContext`, which would ask for a user first. */
async function decode(url: string): Promise<AudioBuffer> {
  const response = await fetch(url);
  // The development server answers with the page when a file is missing.
  if (!response.ok || response.headers.get('content-type')?.includes('html')) throw new Error(`${url}: not found`);
  return new OfflineAudioContext(1, 1, RATE).decodeAudioData(await response.arrayBuffer());
}

/** Loads the recordings and makes all sounds in a worker. It can run while the game runs. */
export class SoundStore {
  readonly sounds = new Map<SoundId, AudioBuffer[]>();
  readonly beds = new Map<BedId, Loop>();
  /** Files that are missing or cannot be decoded, and errors of the worker. */
  readonly errors: string[] = [];
  ready = false;

  async load(beds: readonly BedId[], ids: readonly SoundId[] = SOUND_IDS): Promise<void> {
    const recorded = beds.filter((bed): bed is BedName => bed in RECORDINGS.beds);
    await Promise.all([
      this.cook(ids, beds.filter((bed): bed is MadeBed => !(bed in RECORDINGS.beds))),
      ...recorded.map((bed) => this.loadBed(bed)),
    ]);
    this.ready = true;
  }

  private async loadBed(bed: BedName): Promise<void> {
    const { url, from, to } = RECORDINGS.beds[bed];
    try {
      this.beds.set(bed, { bed, buffer: await decode(url), loop: [from, to] });
    } catch (error) {
      this.errors.push(`${bed}: ${String(error)}`);
    }
  }

  private async cook(ids: readonly SoundId[], beds: MadeBed[]): Promise<void> {
    let sheet: Float32Array<ArrayBuffer>;
    try {
      sheet = (await decode(RECORDINGS.url)).getChannelData(0).slice();
    } catch (error) {
      // An old browser without Ogg/Opus: the made sounds still play.
      this.errors.push(String(error));
      const last = Object.values(RECORDINGS.clips).at(-1)!.at(-1)!;
      sheet = new Float32Array(Math.ceil((last[0] + last[1]) * RATE) + 1);
    }
    const sounds = ids.map((id) => ({ id, variants: soundDef(id).variants, priority: soundDef(id).priority }))
      .sort((a, b) => b.priority - a.priority).map(({ id, variants }) => ({ id, variants }));
    const order: KitchenOrder = { sheet: { samples: sheet, rate: RATE }, sounds, beds, rate: RATE };
    const worker = new Worker(new URL('./kitchen.worker.ts', import.meta.url), { type: 'module' });
    await new Promise<void>((done) => {
      worker.onmessage = ({ data }: MessageEvent<KitchenResult>) => {
        if ('done' in data) done();
        else if ('bed' in data) {
          this.beds.set(data.bed, { bed: data.bed, buffer: toBuffer(data.channels), loop: [0, data.channels[0]!.length / RATE] });
        } else {
          const list = this.sounds.get(data.sound) ?? [];
          list.push(toBuffer(data.channels));
          this.sounds.set(data.sound, list);
        }
      };
      worker.onerror = (e) => {
        this.errors.push(`worker: ${e.message}`);
        done();
      };
      worker.postMessage(order, [sheet.buffer]);
    });
    worker.terminate();
  }
}

/** What the scene tells the sound: facts that only the picture knows. */
export interface SceneSounds {
  event(event: GameEvent): void;
  /** After all events of a tick. */
  tick(): void;
  step(entity: Entity, at: Vec3): void;
  bodyLands(at: Vec3): void;
  pieceLands(at: Vec3, speed: number, kind: 'small' | 'board' | 'iron', size: number): void;
}

/**
 * Sound of the game. It starts asleep: `listenForUser` waits for the first key or click. Before that, and while the tab is hidden, all
 * cues are dropped, so no old sound comes late.
 */
export class GameSound implements SceneSounds {
  readonly store = new SoundStore();
  readonly log: SoundLog[] = [];
  private readonly game: Game;
  private readonly ears: THREE.Object3D;
  private readonly director: SoundDirector;
  private readonly plan: AmbiencePlan;
  private readonly water: Vec3[];
  private settings: SoundSettings;
  private mixer: AudioMixer | undefined;
  private readonly beds = new Map<BedId, Bed>();
  private readonly sources: { bed: Bed | undefined; plan: AmbiencePlan['sources'][number] }[];
  private readonly calls: { plan: CallPlan; left: number }[];
  private look = 0;
  private time = 0;
  private started = false;
  private leaving = false;
  private inside = 0;
  private readonly turns = new Map<SoundId, number>();

  constructor(game: Game, ears: THREE.Object3D, settings: SoundSettings) {
    this.game = game;
    this.ears = ears;
    this.settings = settings;
    this.director = new SoundDirector(game, (cue) => this.play(cue));
    this.plan = ambienceOf(game.level);
    this.water = waterPlaces(game.level);
    this.sources = this.plan.sources.map((plan) => ({ plan, bed: undefined }));
    // The first call comes soon: the player hears where he is.
    this.calls = this.plan.calls.map((plan) => ({ plan, left: 2 + Math.random() * plan.every[0] }));
  }

  /** Loads all sounds of the level. */
  load(): Promise<void> {
    return this.store.load(bedsOf(this.plan));
  }

  /** Starts the sound at the first key or click, or at once in a later level of the same tab if the browser allows it. */
  listenForUser(): void {
    const session = window.sessionStorage;
    if (session.getItem(AWAKE)) this.wake();
    const onUser = (e: Event): void => {
      if (e instanceof KeyboardEvent && NO_GESTURE.has(e.code)) return;
      session.setItem(AWAKE, '1');
      this.wake();
    };
    // Capture phase: the help panel keeps some keys for itself. The listeners stay, because a browser can stop the sound later.
    for (const type of ['keydown', 'pointerdown', 'touchend']) window.addEventListener(type, onUser, { capture: true, passive: true });
    document.addEventListener('visibilitychange', () => void this.mixer?.sleep(document.hidden));
  }

  /** Makes the sound output, or wakes it up. Needs a user action. */
  wake(context?: AudioContext): void {
    if (this.mixer) {
      if (!this.mixer.running && !document.hidden) void this.mixer.sleep(false);
      return;
    }
    try {
      this.mixer = new AudioMixer(context ?? new AudioContext({ sampleRate: RATE, latencyHint: 'interactive' }), this.ears);
    } catch {
      // No sound device: the game goes on without sound.
      return;
    }
    this.applyVolumes();
  }

  get output(): AudioMixer | undefined {
    return this.mixer;
  }

  /** True when sounds really play. */
  get awake(): boolean {
    return this.mixer?.running === true;
  }

  setSettings(settings: SoundSettings): void {
    this.settings = settings;
    this.applyVolumes();
  }

  /** The level ends: all gets quiet before the page goes away. */
  fadeOut(): void {
    if (!this.leaving) this.mixer?.fadeOut(0.3);
    this.leaving = true;
  }

  private applyVolumes(): void {
    const { mixer, settings } = this;
    if (!mixer) return;
    mixer.setVolume('master', masterGain(settings));
    for (const bus of ['effects', 'ambience', 'music'] as const) mixer.setVolume(bus, volumeGain(settings[bus]));
  }

  event(event: GameEvent): void {
    this.director.event(event);
  }

  tick(): void {
    this.director.tick();
  }

  step(entity: Entity, at: Vec3): void {
    this.director.step(entity, at);
  }

  bodyLands(at: Vec3): void {
    this.director.bodyLands(at);
  }

  pieceLands(at: Vec3, speed: number, kind: 'small' | 'board' | 'iron', size: number): void {
    this.director.pieceLands(at, speed, kind, size);
  }

  /** Plays one sound, if the output is awake and the sound is loaded. */
  play(cue: Cue): boolean {
    const played = this.start(cue);
    if (this.log.length >= LOG) this.log.splice(0, LOG / 2);
    this.log.push({ sound: cue.sound, tick: this.game.tick, played });
    return played;
  }

  private start({ sound, at, follow, level = 0, rate = 1, delay = 0, skip, while: goesOn }: Cue): boolean {
    const { mixer } = this;
    const takes = this.store.sounds.get(sound);
    if (!mixer?.running || !takes) return false;
    const def = soundDef(sound);
    // The variants come in turn, each time with another pitch and level: a row of steps does not sound like a machine.
    const turn = (this.turns.get(sound) ?? Math.floor(Math.random() * takes.length)) + 1;
    this.turns.set(sound, turn);
    const moves = follow === undefined ? undefined : this.game.world.get(follow, CTransform);
    return mixer.play(takes[turn % takes.length]!, {
      key: sound, bus: def.ambient ? 'ambience' : 'effects', priority: def.priority, max: def.max, near: def.near, reach: def.reach,
      level: 10 ** ((level + (def.vary > 0 ? (Math.random() * 2 - 1) * 1.5 : 0)) / 20),
      rate: rate * (1 + (Math.random() * 2 - 1) * def.vary),
      delay, skip, while: goesOn, place: moves ?? at, follow: moves !== undefined,
    });
  }

  /** Call one time for each picture, with the time of the real clock. */
  update(dt: number): void {
    const { mixer } = this;
    if (!mixer?.running) return;
    mixer.update();
    if (!this.started && this.store.sounds.has('level-start')) {
      this.started = true;
      this.play({ sound: 'level-start' });
    }
    this.time += dt;
    for (const c of this.calls) {
      c.left -= dt;
      if (c.left > 0) continue;
      const [from, to] = c.plan.every;
      c.left = from + Math.random() * (to - from);
      this.playCall(c.plan);
    }
    this.look -= dt;
    if (this.look > 0) return;
    this.look = LOOK_EVERY;
    this.updatePlace(mixer);
  }

  private playCall({ sound, away, up }: CallPlan): void {
    const t = this.game.world.need(this.game.player, CTransform);
    const angle = Math.random() * Math.PI * 2;
    const distance = away[0] + Math.random() * (away[1] - away[0]);
    this.play({ sound, at: { x: t.x + Math.sin(angle) * distance, y: t.y + up, z: t.z + Math.cos(angle) * distance } });
  }

  private updatePlace(mixer: AudioMixer): void {
    const { x, y, z } = this.game.world.need(this.game.player, CTransform);
    const head = { x, y: y + 1.5, z };
    this.inside = indoors((dx, dy, dz, length) => this.game.physics.raycast(head, { x: dx, y: dy, z: dz }, length, this.game.player,
      Layer.World) !== undefined);
    mixer.setMuffle(this.inside, 0.35);
    const glide = this.time < 4 ? FIRST_GLIDE : BED_GLIDE;
    const sea = this.water.length > 0 ? seaLevel(head, this.water) : 0;
    for (const { bed, level, by } of this.plan.beds) {
      const loop = this.store.beds.get(bed);
      if (!loop) continue;
      let sound = this.beds.get(bed);
      if (!sound) this.beds.set(bed, sound = new Bed(mixer, loop.buffer, loop.loop));
      sound.set(level * (by === 'sea' ? sea : 1), glide);
    }
    const distance = (s: Vec3): number => Math.hypot(s.x - head.x, s.y - head.y, s.z - head.z);
    const used = new Map<BedId, number>();
    for (const source of this.sources.map((s) => ({ s, d: distance(s.plan) })).sort((a, b) => a.d - b.d)) {
      const { s: { plan }, d } = source;
      const loop = this.store.beds.get(plan.bed);
      if (!loop) continue;
      const order = used.get(plan.bed) ?? 0;
      used.set(plan.bed, order + 1);
      const on = order < NEAREST && d < plan.reach;
      if (!on && !source.s.bed) continue;
      source.s.bed ??= new Bed(mixer, loop.buffer, loop.loop, plan, plan.near);
      source.s.bed.set(on ? plan.level : 0, glide);
    }
  }

  /** State for the checks of the running game. */
  report(): Record<string, unknown> {
    const { mixer, store } = this;
    return {
      context: mixer?.context.state ?? 'none',
      ready: store.ready,
      errors: [...store.errors],
      missing: SOUND_IDS.filter((id) => (store.sounds.get(id)?.length ?? 0) < soundDef(id).variants),
      missingBeds: bedsOf(this.plan).filter((id) => !store.beds.has(id)),
      voices: mixer?.voiceCount ?? 0,
      level: mixer?.outputLevel ?? 0,
      beds: Object.fromEntries([...this.beds].map(([id, bed]) => [id, Math.round(bed.level * 100) / 100])),
      sources: this.sources.filter((s) => (s.bed?.level ?? 0) > 0).map((s) => s.plan.bed),
      inside: this.inside,
    };
  }
}
