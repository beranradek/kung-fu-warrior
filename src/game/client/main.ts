import { FixedStepper, TICK_DT } from '../../engine/sim/index.ts';
import { createRenderer, loadCharacter, loadModel, simplifierReady } from '../../engine/view/index.ts';
import type { CharacterTemplate, ModelTemplate } from '../../engine/view/index.ts';
import { CPlayer, CTransform, Game, getLevel, WEAPONS } from '../sim/index.ts';
import type { LevelDef, ScoreReason, Weapon } from '../sim/index.ts';
import { createBridge } from './bridge.ts';
import type { GameBridge } from './bridge.ts';
import { getCharacterDef, propModels } from './characters.ts';
import { Bindings } from './bindings.ts';
import { HelpPanel } from './help.ts';
import { Hud } from './hud.ts';
import type { HudTexts } from './hud.ts';
import { PlayerInput } from './input.ts';
import { pixelRatio, QUALITIES, readQuality, saveQuality } from './quality.ts';
import { starBarrelModel } from './pickups.ts';
import { SceneView } from './sceneView.ts';
import { readSound, saveSound } from './sound/settings.ts';
import { GameSound } from './sound/sound.ts';
import { startSoundPage } from './sound/soundPage.ts';
import type { SoundPageBridge } from './sound/soundPage.ts';
import { createShurikenGeometry } from './viewModel.ts';
import { startViewer } from './viewer.ts';
import type { ViewerBridge } from './viewer.ts';
import { createFlora, FLORA } from './world/flora.ts';
import type { FloraKind } from './world/flora.ts';
import { createFurniture, FURNITURE } from './world/furniture.ts';
import type { FurnitureKind } from './world/furniture.ts';
import { modelNames } from './world/scenery.ts';
import { loadHeroHand } from './heroHand.ts';
import { startHandViewer } from './handViewer.ts';
import type { HandViewerBridge } from './handViewer.ts';

declare global {
  interface Window {
    __game?: GameBridge;
    __viewer?: ViewerBridge;
    __hands?: HandViewerBridge;
    __sounds?: SoundPageBridge;
    /** Set when start-up fails, so that automation gets the reason without a timeout. */
    __bootError?: string;
  }
}

/**
 * URL parameters:
 * - `level`, `seed` - which game to start
 * - `hp`, `stars`, `weapon`, `staff`, `score`, `hide` - state that the player brings from the level before (`hide`: ticks until
 *   the player can hide again)
 * - `harness=1` - no real-time loop; the simulation moves only through `window.__game` (deterministic)
 * - `quality=low|medium|high` - picture quality (without it: the choice of the player in the help panel, else medium)
 * - `gl=1` - force the WebGL2 backend
 * - `scene=viewer&character=guard` - asset viewer in place of the game
 * - `scene=hands` - hand viewer in place of the game
 * - `scene=sounds` - page to listen to each sound of the game
 */
/** Time between the end of a level and the load of the next one, in seconds. */
const NEXT_LEVEL_DELAY = 2.2;

function numberParam(params: URLSearchParams, name: string): number | undefined {
  const value = Number(params.get(name) ?? NaN);
  return Number.isFinite(value) && value > 0 ? value : undefined;
}

/** Weapons of the player: a list, or `all`. Without it the level says what the player has. */
function weaponsParam(params: URLSearchParams): readonly Weapon[] | undefined {
  const list = params.get('weapons')?.split(',');
  return list && WEAPONS.filter((w) => list.includes(w) || list.includes('all'));
}

/** The score can be below zero. */
function scoreParam(params: URLSearchParams): number {
  const value = Math.trunc(Number(params.get('score') ?? 0));
  return Number.isSafeInteger(value) ? value : 0;
}

const SCORE_TEXTS: Record<ScoreReason, (hits: number) => string> = {
  kill: (hits) => (hits === 1 ? 'ONE HIT' : `${hits} HITS`),
  'villager-hurt': () => 'VILLAGER HURT',
  'villager-killed': () => 'VILLAGER KILLED',
};

/** Loads the models that the level uses, from files or made in code. */
async function loadModels(level: LevelDef): Promise<Map<string, ModelTemplate>> {
  const models = new Map<string, ModelTemplate>();
  // The barrel with stars uses the file of the plain barrel.
  const files = new Map<string, Promise<ModelTemplate>>();
  const load = (name: string): Promise<ModelTemplate> => {
    const file = propModels[name]!;
    const known = files.get(name) ?? loadModel(file.url, file);
    files.set(name, known);
    return known;
  };
  await Promise.all([...modelNames(level)].map(async (name) => {
    if (propModels[name]) models.set(name, await load(name));
    else if ((FLORA as string[]).includes(name)) models.set(name, createFlora(name as FloraKind));
    else if ((FURNITURE as string[]).includes(name)) models.set(name, createFurniture(name as FurnitureKind));
    else if (name === 'star-barrel') models.set(name, starBarrelModel(await load('barrel'), createShurikenGeometry()));
  }));
  return models;
}

async function boot(): Promise<void> {
  const params = new URLSearchParams(location.search);
  const canvas = document.getElementById('game') as HTMLCanvasElement;
  const harness = params.get('harness') === '1';
  if (params.get('scene') === 'sounds') {
    window.__sounds = startSoundPage(document.body);
    return;
  }
  const handle = await createRenderer(canvas, {
    forceWebGL: params.get('gl') === '1', pixelRatio: harness ? 1 : undefined, antialias: params.has('scene'),
  });

  // The hands of the enemies are made in code and simplified.
  await simplifierReady;
  if (params.get('scene') === 'hands') {
    await loadHeroHand();
    window.__hands = startHandViewer(handle, canvas);
    return;
  }
  if (params.get('scene') === 'viewer') {
    window.__viewer = await startViewer(handle, canvas, params.get('character') ?? 'guard');
    return;
  }

  const game = await Game.create({
    level: getLevel(params.get('level') ?? 'courtyard'),
    // A new row of random numbers for each game, but the same one for the tools.
    seed: Number(params.get('seed') ?? (harness ? 1 : Math.floor(Math.random() * 2 ** 31))),
    player: {
      hp: numberParam(params, 'hp'), shurikens: numberParam(params, 'stars'), weapons: weaponsParam(params),
      score: scoreParam(params), stealthCooldown: numberParam(params, 'hide'),
    },
  });
  const templates = new Map<string, CharacterTemplate>();
  const loadTemplate = async (id: string): Promise<void> => {
    if (!templates.has(id)) templates.set(id, await loadCharacter(getCharacterDef(id)));
  };
  const people = [...game.level.enemies, ...(game.level.villagers ?? [])].map((c) => c.kind);
  const [models] = await Promise.all([loadModels(game.level), loadHeroHand(), ...[...new Set(['hero', ...people])].map(loadTemplate)]);
  const store = harness ? undefined : window.localStorage;
  let quality = readQuality(params.get('quality'), store);
  const view = new SceneView(handle, game, templates, models, QUALITIES[quality]);
  const hud = new Hud(document.body);
  let soundSettings = readSound(store);
  const sound = new GameSound(game, view.camera, soundSettings);
  view.sounds = sound;
  view.onPlayerDamage = () => hud.damageFlash();
  const owned = (): readonly Weapon[] => game.world.need(game.player, CPlayer).weapons;
  const known = new Set(owned());
  /** Set when the keyboard input exists: selects a weapon that the player took. */
  let selectWeapon: (weapon: Weapon) => void = () => undefined;
  view.onPickup = (kind, amount) => {
    if (kind === 'health' || kind === 'potion') hud.toast(`+${amount} HEALTH`, 'health');
    else {
      const weapon = kind === 'shurikens' ? 'shuriken' : kind;
      if (known.has(weapon)) hud.toast(`+${amount} SHURIKENS`, kind);
      else {
        known.add(weapon);
        hud.newWeapon(weapon, bindings.hint(weapon));
        // The stars stay in the bag: the player is often in the middle of a fight.
        if (weapon !== 'shuriken') selectWeapon(weapon);
      }
    }
  };
  view.onScore = (amount, reason, hits) => hud.points(amount, SCORE_TEXTS[reason](hits));
  view.onStealthReady = () => hud.toast('YOU CAN HIDE AGAIN', 'stealth');
  view.onRage = () => hud.toast('THE SHOGUN RAGES', 'rage');
  const resize = (): void => view.resize(
    canvas.clientWidth, canvas.clientHeight, pixelRatio(QUALITIES[quality], harness ? 1 : window.devicePixelRatio),
  );
  window.addEventListener('resize', resize);
  resize();
  view.trackPlayer();
  await view.precompile();

  const bindings = new Bindings(store);
  const next = game.level.exit?.next;
  const texts = (): HudTexts => ({
    level: game.level.name,
    hint: `${bindings.hint('help')} = HELP AND KEYS`,
    hasNext: next !== undefined,
    restartKey: bindings.hint('restart'),
    stealthKey: bindings.hint('stealth'),
    weaponKeys: {
      fists: bindings.hint('fists'), katana: bindings.hint('katana'), nunchaku: bindings.hint('nunchaku'),
      shuriken: bindings.hint('shuriken'), staff: bindings.hint('staff'),
    },
  });
  const help = new HelpPanel(document.body, bindings, quality, soundSettings);
  help.onSound = (settings, done) => {
    soundSettings = settings;
    saveSound(settings, store);
    sound.setSettings(settings);
    // A sample of the new volume.
    if (done) sound.play({ sound: 'block-wood' });
  };
  help.onClick = () => sound.play({ sound: 'click' });
  help.onQuality = (name) => {
    quality = name;
    saveQuality(name, store);
    // The new choice counts, not the one in the page address: it must also hold after a restart and in the next level.
    const query = new URLSearchParams(location.search);
    query.delete('quality');
    window.history.replaceState(null, '', `?${query}`);
    view.setQuality(QUALITIES[name]);
    resize();
  };

  const bridge = createBridge(game, view, handle.backend, {
    setVisible: (visible) => {
      hud.setVisible(visible);
      help.setVisible(visible);
    },
    loadCharacter: loadTemplate,
    refresh: () => {
      if (harness) hud.update(game.summary(), 0, texts(), false);
    },
  }, sound);
  sound.listenForUser();
  if (harness) {
    await bridge.render();
    window.__game = bridge;
    return;
  }

  const startWeapon = owned().find((w) => w === params.get('weapon')) ?? game.world.need(game.player, CPlayer).weapon;
  const input = new PlayerInput(canvas, bindings, game.world.need(game.player, CTransform).yaw, startWeapon);
  input.canUse = (weapon) => owned().includes(weapon);
  selectWeapon = (weapon) => input.select(weapon);
  help.onToggle = (open) => {
    input.paused = open;
    input.release();
    sound.play({ sound: open ? 'help-open' : 'help-close' });
  };
  /** Loads a level with a page load: all state of the old level goes away with the page. */
  const load = (level: string, carry: boolean): void => {
    const query = new URLSearchParams(location.search);
    query.set('level', level);
    for (const key of ['hp', 'stars', 'weapon', 'weapons', 'score', 'hide']) query.delete(key);
    if (carry) {
      const p = game.summary().player;
      query.set('hp', String(p.hp));
      // A new place gives a few stars back, so that the player never starts with an empty hand.
      if (p.weapons.includes('shuriken')) query.set('stars', String(Math.max(p.shurikens, 6)));
      query.set('weapon', input.currentWeapon);
      query.set('weapons', p.weapons.join(','));
      query.set('score', String(p.score));
      if (p.stealthCooldown > 0) query.set('hide', String(p.stealthCooldown));
    }
    location.search = query.toString();
  };
  input.onCommand = (command) => {
    if (command === 'help') help.toggle();
    if (command === 'mute') hud.toast(help.toggleMute() ? 'SOUND OFF' : 'SOUND ON', 'stealth');
    if (command === 'view') {
      view.setThirdPerson(!view.isThirdPerson);
      sound.play({ sound: 'view' });
    }
    // After the last level, a restart begins the game again from the first level.
    if (command === 'restart') {
      if (game.status === 'won' && next === undefined) load('courtyard', false);
      else location.reload();
    }
  };
  const stepper = new FixedStepper();
  let last = performance.now();
  let wonFor = 0;
  const frame = (now: number): void => {
    const dt = Math.min(0.25, (now - last) / 1000);
    last = now;
    // The game stands still while the help is open.
    const alpha = help.open ? 1 : stepper.advance(dt, () => {
      view.beforeStep();
      game.step(input.sample(TICK_DT));
      view.trackPlayer();
      view.afterStep();
    });
    if (!help.open) view.advance(dt);
    view.render(alpha);
    sound.update(dt);
    hud.update(game.overview(), dt, texts(), !input.touched);
    if (game.status === 'won' && next !== undefined) {
      wonFor += dt;
      if (wonFor > NEXT_LEVEL_DELAY - 1) {
        hud.fadeOut();
        sound.fadeOut();
      }
      if (wonFor > NEXT_LEVEL_DELAY) {
        load(next, true);
        return;
      }
    }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
  window.__game = bridge;
  // After the first picture: the level does not wait for its sounds.
  void sound.load();
}

boot().then(() => document.getElementById('loading')?.remove(), (error: unknown) => {
  window.__bootError = error instanceof Error ? `${error.message}\n${error.stack ?? ''}` : String(error);
  const text = document.getElementById('loading');
  if (text) text.textContent = 'THE GAME COULD NOT START - RELOAD THE PAGE';
  console.error(error);
});
