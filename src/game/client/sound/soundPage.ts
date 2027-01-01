import * as THREE from 'three/webgpu';
import { decibels, loudness, peak } from '../../../engine/audio/dsp.ts';
import type { Samples } from '../../../engine/audio/dsp.ts';
import { AudioMixer, Bed, VOICES } from '../../../engine/audio/index.ts';
import { MADE_BEDS, SOUND_IDS, soundDef } from './bank.ts';
import type { BedId, SoundId } from './bank.ts';
import { RECORDINGS } from './recordings.ts';
import { RATE, SoundStore } from './sound.ts';

/** Result of the check of one finished sound, as the browser has it. */
export interface SoundCheck { id: string; seconds: number; peak: number; loudness: number }

/** Automation API on `window.__sounds` (`npm run game -- sounds`). */
export interface SoundPageBridge {
  ready: Promise<void>;
  errors(): string[];
  /** Measures all sounds and beds. */
  measure(): SoundCheck[];
  /** Highest level of the output when the loudest sounds all play at once, for 2 seconds. */
  crowd(): Promise<{ peak: number; voices: number }>;
  /** True when this sound plays in the real output. */
  play(id: SoundId): boolean;
}

const GROUP_TEXT: Record<string, string> = { Shogun: 'Shogun (last fight)', Birds: 'Birds (surroundings)' };

function element<K extends keyof HTMLElementTagNameMap>(tag: K, text = '', name = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  e.textContent = text;
  e.className = name;
  return e;
}

/** What a sound is made of, for the list. */
function sourceText(id: SoundId): string {
  const { parts } = soundDef(id);
  const clips = [...new Set(parts.flatMap((p) => ('clip' in p ? [p.clip] : [])))];
  const made = parts.some((p) => 'made' in p);
  return [...(made ? ['synthesis'] : []), ...(clips.length > 0 ? [`recording: ${clips.join(', ')}`] : [])].join(' + ');
}

const channelsOf = (buffer: AudioBuffer): Samples[] =>
  Array.from({ length: buffer.numberOfChannels }, (_, c) => buffer.getChannelData(c) as Samples);

/** Page with a button for each sound of the game and for each bed, to judge them one by one. */
export function startSoundPage(parent: HTMLElement): SoundPageBridge {
  const store = new SoundStore();
  const bedIds: BedId[] = [...MADE_BEDS, ...Object.keys(RECORDINGS.beds) as BedId[]];
  const page = element('div', '', 'sounds');
  const status = element('span', 'Loading ...');
  const volume = element('input');
  Object.assign(volume, { type: 'range', min: '0', max: '100', value: '80' });
  const place = element('select');
  for (const [value, text] of [
    ['', 'at the player'], ['-4,0', '4 m to the left'], ['4,0', '4 m to the right'], ['0,4', '4 m behind'], ['0,-15', '15 m ahead'],
  ]) place.append(new Option(text, value));
  const natural = element('input');
  Object.assign(natural, { type: 'checkbox', checked: true });
  const bar = element('div', '', 'sounds-bar');
  const labelled = (text: string, control: HTMLElement): HTMLLabelElement => {
    const label = element('label', text);
    label.append(control);
    return label;
  };
  const back = element('a', 'Back to the game');
  back.href = '/';
  back.style.color = 'inherit';
  bar.append(labelled('Volume', volume), labelled('Place', place), labelled('Small random changes as in the game', natural), status, back);

  let mixer: AudioMixer | undefined;
  /** Needs a click, as in the game. */
  const output = (): AudioMixer => {
    mixer ??= new AudioMixer(new AudioContext({ sampleRate: RATE }), new THREE.Object3D());
    if (!mixer.running) void mixer.context.resume();
    mixer.setVolume('master', (Number(volume.value) / 100) ** 2);
    return mixer;
  };
  volume.addEventListener('input', () => void output());

  const playOn = (out: AudioMixer, id: SoundId, take: number): boolean => {
    const buffer = store.sounds.get(id)?.[take];
    if (!buffer) return false;
    const { near, priority, vary, ambient } = soundDef(id);
    const [x, z] = place.value.split(',').map(Number);
    return out.play(buffer, {
      key: id, bus: ambient ? 'ambience' : 'effects', priority, max: 8, level: 1, delay: 0, near, reach: 1000,
      rate: natural.checked ? 1 + (Math.random() * 2 - 1) * vary : 1, place: place.value === '' ? undefined : { x: x!, y: 0, z: z! },
    });
  };
  const play = async (id: SoundId, take: number): Promise<void> => {
    const out = output();
    if (!out.running) await out.context.resume();
    playOn(out, id, take);
    status.textContent = `${id} ${take + 1}`;
  };

  page.append(
    element('h1', 'SOUNDS OF THE GAME'),
    element('p', 'Click a name to hear the sound; each click plays the next variant. The numbers play one variant. '
      + 'The levels are the same as in the game, so you can compare them. Surroundings run until you click again.'),
    bar,
  );
  const groups = new Map<string, HTMLElement>();
  const listOf = (name: string): HTMLElement => {
    let list = groups.get(name);
    if (!list) {
      list = element('div', '', 'sounds-list');
      groups.set(name, list);
      page.append(element('h2', (GROUP_TEXT[name] ?? name).toUpperCase()), list);
    }
    return list;
  };
  for (const id of SOUND_IDS) {
    const { group, variants } = soundDef(id);
    const row = element('div', '', 'sounds-row');
    const button = element('button', id);
    button.dataset.sound = id;
    let next = 0;
    button.addEventListener('click', () => void play(id, next++ % variants));
    const takes = element('span', '', 'takes');
    for (let v = 0; v < variants && variants > 1; v++) {
      const one = element('button', String(v + 1));
      one.addEventListener('click', () => void play(id, v));
      takes.append(one);
    }
    row.append(button, takes, element('small', sourceText(id)));
    listOf(group).append(row);
  }
  for (const id of bedIds) {
    const row = element('div', '', 'sounds-row');
    const button = element('button', id);
    button.dataset.bed = id;
    let bed: Bed | undefined;
    button.addEventListener('click', () => {
      const loop = store.beds.get(id);
      if (!loop) return;
      const on = button.classList.toggle('on');
      bed ??= new Bed(output(), loop.buffer, loop.loop);
      bed.set(on ? 1 : 0, 0.3);
      status.textContent = on ? id : '';
    });
    row.append(button, element('span'), element('small', id in RECORDINGS.beds ? 'recording' : 'synthesis'));
    listOf('Surroundings (loops)').append(row);
  }
  // The list must be there before the sounds: a slow computer needs some seconds for them.
  parent.append(page);

  const ready = store.load(bedIds).then(() => {
    status.textContent = store.errors.length > 0 ? `Errors: ${store.errors.join('; ')}` : 'Ready';
  });
  return {
    ready,
    errors: () => store.errors,
    measure: () => {
      const check = (id: string, buffer: AudioBuffer): SoundCheck => {
        const channels = channelsOf(buffer);
        return {
          id, seconds: buffer.duration, peak: decibels(Math.max(...channels.map(peak))), loudness: loudness(channels, buffer.sampleRate),
        };
      };
      return [
        ...[...store.sounds].flatMap(([id, takes]) => takes.map((b, i) => check(`${id} ${i + 1}`, b))),
        ...[...store.beds].map(([id, { buffer }]) => check(`bed ${id}`, buffer)),
      ];
    },
    crowd: async () => {
      // The same mixer on a context that renders into memory.
      const offline = new OfflineAudioContext(2, RATE * 2, RATE);
      Object.defineProperty(offline, 'state', { get: () => 'running' });
      const all = new AudioMixer(offline as unknown as AudioContext, new THREE.Object3D());
      all.setVolume('master', 1);
      const loudest = SOUND_IDS.toSorted((a, b) => soundDef(b).loud - soundDef(a).loud).slice(0, VOICES);
      for (const id of loudest) {
        const buffer = store.sounds.get(id)![0]!;
        all.play(buffer, { key: id, bus: 'effects', priority: 5, max: 1, level: 1, delay: 0.2, rate: 1, near: 3, reach: 100 });
      }
      const voices = all.voiceCount;
      const result = await offline.startRendering();
      return { peak: Math.max(...channelsOf(result).map(peak)), voices };
    },
    play: (id) => playOn(output(), id, 0),
  };
}
