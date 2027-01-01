import { TICK_DT } from '../../engine/sim/index.ts';
import type { Backend, RenderStats } from '../../engine/view/index.ts';
import { botAction, CPlayer, CTransform, idleAction } from '../sim/index.ts';
import type { ActionFrame, Game, GameEvent, GameSummary } from '../sim/index.ts';
import { trackPoses } from './poseTrack.ts';
import type { TrackJump, TrackPart } from './poseTrack.ts';
import type { CameraOverride, DebugFlags, SceneView } from './sceneView.ts';
import type { GameSound, SoundLog } from './sound/sound.ts';

/** Automation API on `window.__game`. The CLI in `tools/game.ts` and browser tests use it. Do not use it in game code. */
export interface GameBridge {
  readonly backend: Backend;
  /** Runs `n` simulation ticks with the given held action, then draws one frame. */
  step(n?: number, action?: Partial<ActionFrame>): Promise<GameSummary>;
  /** Runs `n` ticks with the built-in bot as the player. */
  bot(n: number): Promise<GameSummary>;
  state(): GameSummary;
  /** Events of the last `step`/`bot` call, with the tick number. */
  events(): (GameEvent & { tick: number })[];
  /** Draws one frame and waits until the browser shows it. */
  render(): Promise<RenderStats>;
  camera(override: CameraOverride | null): void;
  teleport(x: number, y: number, z: number): GameSummary;
  /** Puts an enemy or a villager (`villager-...`) into the level. */
  spawn(kind: string, x: number, y: number, z: number, yaw?: number): Promise<number>;
  debug(flags: Partial<DebugFlags>): DebugFlags;
  /**
   * Plays inputs with the loop of the real game, `fps` pictures per second without a draw, and gives the largest steps of
   * bones, hands and weapons between two pictures (`trackPoses`).
   */
  track(parts: TrackPart[], fps: number, top?: number, minimum?: number): TrackJump[];
  hud(visible: boolean): void;
  /** `third` = camera behind the player, `first` = first person. */
  view(mode: 'first' | 'third'): void;
  viewMode(): 'first' | 'third';
  /** Sounds since the start (`played`: really, not only asked for), and the state of the output and of the files. */
  sound(): { log: SoundLog[]; report: Record<string, unknown> };
  /** Loads the sounds in harness mode, where the game does not do it by itself. Press a key first: a browser needs it. */
  loadSound(): Promise<void>;
  /** Measures `frames` simulation steps and renders. Times are in milliseconds per frame. */
  /** `poseMs` is the part of `stepMs` that puts characters and the camera in their place (feet on the ground, hero pose). */
  perf(frames: number): Promise<{ stepMs: number; poseMs: number; renderMs: number; stats: RenderStats; backend: Backend }>;
}

const nextFrame = (): Promise<void> => new Promise((resolve) => requestAnimationFrame(() => resolve()));

/** Hooks of the client: the bridge keeps the HUD in step with the simulation when there is no real-time loop. */
export interface ClientHooks {
  setVisible(visible: boolean): void;
  refresh(): void;
  /** Loads the model of a character that is not in the level. */
  loadCharacter(id: string): Promise<void>;
}

export function createBridge(game: Game, view: SceneView, backend: Backend, client: ClientHooks, sound: GameSound): GameBridge {
  let log: (GameEvent & { tick: number })[] = [];

  const stepOnce = (action: ActionFrame): void => {
    view.beforeStep();
    game.step(action);
    view.trackPlayer();
    view.afterStep();
    view.advance(TICK_DT);
    view.pose(1);
    sound.update(TICK_DT);
    for (const e of game.events.all) log.push({ ...e, tick: game.tick });
  };

  const present = async (): Promise<RenderStats> => {
    client.refresh();
    const stats = view.render(1);
    // Two frames: one to submit, one to be sure the compositor shows the result before a screenshot.
    await nextFrame();
    await nextFrame();
    return stats;
  };

  const held = (action: Partial<ActionFrame> = {}): ActionFrame => {
    const t = game.world.need(game.player, CTransform);
    return { ...idleAction(t.yaw, t.pitch), weapon: game.world.need(game.player, CPlayer).weapon, ...action };
  };

  return {
    backend,
    async step(n = 1, action) {
      log = [];
      const a = held(action);
      for (let i = 0; i < n; i++) stepOnce(a);
      await present();
      return game.summary();
    },
    async bot(n) {
      log = [];
      for (let i = 0; i < n && game.status === 'playing'; i++) stepOnce(botAction(game));
      await present();
      return game.summary();
    },
    state: () => game.summary(),
    events: () => log,
    render: present,
    camera: (override) => view.setCamera(override ?? undefined),
    teleport(x, y, z) {
      game.teleportPlayer(x, y, z);
      view.trackPlayer();
      view.trackPlayer();
      return game.summary();
    },
    async spawn(kind, x, y, z, yaw = 0) {
      await client.loadCharacter(kind);
      return kind.startsWith('villager-') ? game.spawnVillager(kind, x, y, z, yaw) : game.spawnEnemy(kind, x, y, z, yaw);
    },
    debug: (flags) => view.setDebug(flags),
    track: (parts, fps, top, minimum) => trackPoses(parts, 1 / fps, {
      step: (action) => {
        view.beforeStep();
        game.step(held(action));
        view.trackPlayer();
        view.afterStep();
      },
      frame: (dt, alpha) => {
        view.advance(dt);
        view.pose(alpha);
      },
      points: (out) => view.points(out),
    }, top, minimum),
    hud: (visible) => client.setVisible(visible),
    view: (mode) => view.setThirdPerson(mode === 'third'),
    viewMode: () => (view.isThirdPerson ? 'third' : 'first'),
    sound: () => ({ log: sound.log, report: sound.report() }),
    loadSound: () => sound.load(),
    async perf(frames) {
      let stepMs = 0;
      let renderMs = 0;
      let poseMs = 0;
      let stats = view.render(1);
      for (let i = 0; i < frames; i++) {
        const t0 = performance.now();
        stepOnce(botAction(game));
        const t1 = performance.now();
        view.pose(1);
        const t1b = performance.now();
        stats = view.render(1);
        const t2 = performance.now();
        stepMs += t1 - t0;
        poseMs += t1b - t1;
        renderMs += t2 - t1b;
        await nextFrame();
      }
      return { stepMs: stepMs / frames, poseMs: poseMs / frames, renderMs: renderMs / frames, stats, backend };
    },
  };
}
