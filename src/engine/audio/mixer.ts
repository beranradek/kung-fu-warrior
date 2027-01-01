import * as THREE from 'three/webgpu';
import { VoiceTable } from './voices.ts';

export type Bus = 'effects' | 'ambience' | 'music';

/** A place in the world. An object that moves can be given too: the sound goes along. */
export interface Place { x: number; y: number; z: number }

export interface PlayOptions {
  key: string;
  bus: Bus;
  priority: number;
  max: number;
  /** Volume 0..1 and speed of the sound (1 = as it is). */
  level: number;
  rate: number;
  /** Seconds until it starts. */
  delay: number;
  /** Seconds of its start that are left out. */
  skip?: number;
  /** It ends early when this is false. */
  while?: () => boolean;
  /** Without a place it is at the ears of the player. */
  place?: Place;
  /** `place` moves. */
  follow?: boolean;
  /** Full level up to this distance; no sound beyond `reach` (metres). */
  near: number;
  reach: number;
}

/** Sounds at one time, without the beds. More than this is noise, not detail. */
export const VOICES = 28;
/** A voice that ends before its time fades in these seconds: no click. */
const CUT = 0.02;
/** Time constant for a change of a volume, and for the move to sleep and back. */
const GLIDE = 0.06;
/** Time constant for the way of the ears and of a moving sound from picture to picture. */
const MOVE = 0.02;
/** Air outside, heard through the walls of a house: highest frequency and level. */
const MUFFLED = { frequency: 650, level: 0.5 };
const OPEN = 20000;

const COMPRESSOR = { threshold: -14, knee: 8, ratio: 5, attack: 0.003, release: 0.14 };
/** The compressor of Web Audio makes all louder by this rule (specification: full range gain to the power of 0.6). This takes it back. */
const MAKEUP = 10 ** ((COMPRESSOR.threshold - COMPRESSOR.threshold / COMPRESSOR.ratio) * 0.6 / 20);

interface Voice { audio: THREE.Audio | THREE.PositionalAudio; place?: Place; end: number; while?: () => boolean }

/** The last limit before the loudspeaker: no change below 0.8, never more than 0.98. */
function ceiling(): Float32Array<ArrayBuffer> {
  const knee = 0.8;
  const top = 0.98;
  return Float32Array.from({ length: 4097 }, (_, i) => {
    const v = (i - 2048) / 2048;
    const a = Math.abs(v);
    return a <= knee ? v : Math.sign(v) * (knee + (top - knee) * Math.tanh((a - knee) / (top - knee)));
  });
}

/** Level of a sound at a distance: the rule of the panner (`inverse`, rolloff 1). */
export const distanceLevel = (distance: number, near: number): number => near / Math.max(near, distance);

/**
 * A bed: a loop without an end. It starts when its level comes up and stops when it is down for a while.
 */
export class Bed {
  private readonly mixer: AudioMixer;
  private readonly buffer: AudioBuffer;
  private readonly loop: readonly [number, number];
  private readonly place: Place | undefined;
  private readonly near: number;
  private audio: THREE.Audio | THREE.PositionalAudio | undefined;
  private target = 0;
  private quiet = 0;

  constructor(mixer: AudioMixer, buffer: AudioBuffer, loop: readonly [number, number], place?: Place, near = 3) {
    this.mixer = mixer;
    this.buffer = buffer;
    this.loop = loop;
    this.place = place;
    this.near = near;
  }

  /** `seconds` is the time constant of the change. */
  set(level: number, seconds: number): void {
    const { currentTime } = this.mixer.context;
    if (level < 0.001) {
      if (this.target > 0) this.quiet = currentTime + seconds * 6;
      else if (this.audio && currentTime > this.quiet) this.stop();
    } else if (!this.audio) this.start();
    if (this.audio && level !== this.target) this.audio.gain.gain.setTargetAtTime(level, currentTime, seconds);
    this.target = level;
  }

  get level(): number {
    return this.target;
  }

  private start(): void {
    const audio = this.mixer.create('ambience', this.place, this.near);
    audio.setBuffer(this.buffer).setLoop(true);
    [audio.loopStart, audio.loopEnd] = this.loop;
    // Two beds of one recording must not go together.
    audio.offset = this.loop[0] + Math.random() * (this.loop[1] - this.loop[0]);
    audio.gain.gain.value = 0;
    audio.play();
    this.audio = audio;
  }

  private stop(): void {
    this.audio?.stop();
    this.audio?.gain.disconnect();
    this.audio = undefined;
  }
}

/**
 * Sound output: listener and panners of three.js, a volume for each bus, a limit of the voices, and a limiter at the end.
 * Create it after the first key or click of the player, or the browser does not let it play.
 */
export class AudioMixer {
  readonly context: AudioContext;
  /** Child of the camera: the ears. */
  readonly listener: THREE.AudioListener;
  private readonly buses: Record<Bus, GainNode>;
  private readonly air: BiquadFilterNode;
  private readonly airLevel: GainNode;
  private readonly output: AudioNode;
  private readonly playing = new Set<Voice>();
  private readonly voices = new VoiceTable<Voice>(VOICES, (voice) => this.cut(voice));
  private readonly ear = new THREE.Vector3();
  private readonly ahead = new THREE.Vector3();
  private readonly up = new THREE.Vector3();
  private master = 1;
  private left = false;

  constructor(context: AudioContext, ears: THREE.Object3D) {
    this.context = context;
    THREE.AudioContext.setContext(context as unknown as AudioContext);
    this.listener = new THREE.AudioListener();
    // three.js plans the next move of the ears with the time since the last one. After a hidden tab this is a jump in the far future.
    // `update` moves the ears.
    this.listener.updateMatrixWorld = THREE.Object3D.prototype.updateMatrixWorld;
    ears.add(this.listener);
    const gain = (to: AudioNode): GainNode => {
      const node = context.createGain();
      node.connect(to);
      return node;
    };
    // Silent until the first `setVolume`: who muted the game must not hear a start.
    this.listener.gain.gain.value = 0;
    const compressor = new DynamicsCompressorNode(context, COMPRESSOR);
    const back = context.createGain();
    back.gain.value = MAKEUP;
    const top = new WaveShaperNode(context, { curve: ceiling() });
    const input = this.listener.getInput();
    input.disconnect();
    input.connect(compressor).connect(back).connect(top).connect(context.destination);
    this.output = top;
    this.air = new BiquadFilterNode(context, { type: 'lowpass', frequency: OPEN, Q: 0.5 });
    this.buses = { effects: gain(input), ambience: gain(input), music: gain(input) };
    this.airLevel = gain(this.buses.ambience);
    this.air.connect(this.airLevel);
  }

  /** True when the sounds really play now. */
  get running(): boolean {
    return this.context.state === 'running';
  }

  private meter: AnalyserNode | undefined;

  /** Level of the output at this moment (0..1, mean of 43 ms). For checks only: the first call adds a node. */
  get outputLevel(): number {
    if (!this.meter) {
      this.meter = new AnalyserNode(this.context, { fftSize: 2048 });
      this.output.connect(this.meter);
    }
    const data = new Float32Array(this.meter.fftSize);
    this.meter.getFloatTimeDomainData(data);
    return Math.sqrt(data.reduce((sum, v) => sum + v * v, 0) / data.length);
  }

  get voiceCount(): number {
    return this.voices.count(this.context.currentTime);
  }

  /** Volume 0..1 of a bus or of all. */
  setVolume(bus: Bus | 'master', volume: number): void {
    const node = bus === 'master' ? this.listener.gain : this.buses[bus];
    if (bus === 'master') {
      this.master = volume;
      if (this.left) return;
    }
    node.gain.setTargetAtTime(volume, this.context.currentTime, GLIDE / 3);
  }

  /** Takes all sound away for good. `seconds` is the time constant. */
  fadeOut(seconds: number): void {
    this.left = true;
    this.listener.gain.gain.setTargetAtTime(0, this.context.currentTime, seconds);
  }

  /** 0 = outside, 1 = inside a house: the surroundings are dull. */
  setMuffle(k: number, seconds: number): void {
    const now = this.context.currentTime;
    this.air.frequency.setTargetAtTime(OPEN * (MUFFLED.frequency / OPEN) ** k, now, seconds);
    this.airLevel.gain.setTargetAtTime(1 + (MUFFLED.level - 1) * k, now, seconds);
  }

  /** Nodes of one sound, at a place or at the ears. */
  create(bus: Bus, place: Place | undefined, near: number): THREE.Audio | THREE.PositionalAudio {
    const audio = place ? new THREE.PositionalAudio(this.listener) : new THREE.Audio(this.listener);
    audio.gain.disconnect();
    audio.gain.connect(bus === 'ambience' ? this.air : this.buses[bus]);
    if (place) {
      const { panner } = audio as THREE.PositionalAudio;
      panner.refDistance = near;
      panner.positionX.value = place.x;
      panner.positionY.value = place.y;
      panner.positionZ.value = place.z;
    }
    return audio;
  }

  /** A panner goes to its new place without a step. */
  move(audio: THREE.PositionalAudio, { x, y, z }: Place): void {
    const { panner } = audio;
    const now = this.context.currentTime;
    panner.positionX.setTargetAtTime(x, now, MOVE);
    panner.positionY.setTargetAtTime(y, now, MOVE);
    panner.positionZ.setTargetAtTime(z, now, MOVE);
  }

  /** The ears are where the camera was in the last picture. */
  private moveEars(now: number): void {
    const { ear, ahead, up } = this;
    const { matrixWorld } = this.listener;
    ear.setFromMatrixPosition(matrixWorld);
    ahead.set(0, 0, -1).transformDirection(matrixWorld);
    up.set(0, 1, 0).transformDirection(matrixWorld);
    const ears = this.context.listener;
    // Firefox has only the old functions.
    if (!('positionX' in ears)) {
      const old = ears as AudioListener;
      old.setPosition(ear.x, ear.y, ear.z);
      old.setOrientation(ahead.x, ahead.y, ahead.z, up.x, up.y, up.z);
      return;
    }
    const to = (param: AudioParam, value: number): void => void param.setTargetAtTime(value, now, MOVE);
    to(ears.positionX, ear.x);
    to(ears.positionY, ear.y);
    to(ears.positionZ, ear.z);
    to(ears.forwardX, ahead.x);
    to(ears.forwardY, ahead.y);
    to(ears.forwardZ, ahead.z);
    to(ears.upX, up.x);
    to(ears.upY, up.y);
    to(ears.upZ, up.z);
  }

  /** Plays a sound one time. False: too far away, no voice is free, or the sound is asleep. */
  play(buffer: AudioBuffer, o: PlayOptions): boolean {
    if (!this.running) return false;
    let level = o.level;
    if (o.place) {
      const distance = this.listener.getWorldPosition(this.ear).distanceTo(o.place as THREE.Vector3);
      if (distance > o.reach) return false;
      level *= distanceLevel(distance, o.near);
    }
    const now = this.context.currentTime;
    const { skip = 0 } = o;
    const seconds = o.delay + (buffer.duration - skip) / o.rate;
    return this.voices.play({ key: o.key, priority: o.priority, max: o.max, level, seconds }, now, () => {
      const audio = this.create(o.bus, o.place, o.near);
      audio.setBuffer(buffer);
      audio.offset = skip;
      audio.gain.gain.value = skip > 0 ? 0 : o.level;
      if (skip > 0) audio.gain.gain.setTargetAtTime(o.level, now + o.delay, CUT / 4);
      audio.play(o.delay);
      // `play` lets the speed glide from 1 to its value: here it has it from the start.
      const speed = (audio.source as AudioBufferSourceNode).playbackRate;
      speed.cancelScheduledValues(0);
      speed.value = o.rate;
      const voice: Voice = { audio, place: o.follow ? o.place : undefined, end: now + seconds, while: o.while };
      this.playing.add(voice);
      return voice;
    });
  }

  /** Call one time for each picture: moves the ears and the sounds of moving things, and frees what is over. */
  update(): void {
    const now = this.context.currentTime;
    this.moveEars(now);
    for (const voice of this.playing) {
      if (now > voice.end + 0.05) {
        voice.audio.gain.disconnect();
        this.playing.delete(voice);
      } else if (voice.while?.() === false) this.cut(voice);
      else if (voice.place) this.move(voice.audio as THREE.PositionalAudio, voice.place);
    }
  }

  /** Ends the sounds that still run, for example at the start of a new round of a test. */
  silence(): void {
    for (const voice of this.playing) this.cut(voice);
  }

  /** Stops all sound (the tab is hidden), or goes on. Short ramps: no click. */
  async sleep(asleep: boolean): Promise<void> {
    const { gain } = this.listener.gain;
    if (asleep) {
      gain.setTargetAtTime(0, this.context.currentTime, GLIDE / 4);
      await new Promise((done) => setTimeout(done, GLIDE * 1000));
      // The tab can be back already.
      if (document.hidden) await this.context.suspend();
    } else {
      await this.context.resume();
      if (!this.left) gain.setTargetAtTime(this.master, this.context.currentTime, GLIDE);
    }
  }

  private cut(voice: Voice): void {
    const now = this.context.currentTime;
    if (voice.end <= now) return;
    const { gain } = voice.audio.gain;
    gain.setTargetAtTime(0, now, CUT / 4);
    voice.audio.stop(CUT);
    voice.end = now + CUT;
  }
}
