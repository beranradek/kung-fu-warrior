import { FixedStepper } from '../../engine/sim/index.ts';
import { createRenderer, loadCharacter, loadModel } from '../../engine/view/index.ts';
import type { CharacterTemplate, ModelTemplate } from '../../engine/view/index.ts';
import { CTransform, Game, getLevel } from '../sim/index.ts';
import { createBridge } from './bridge.ts';
import type { GameBridge } from './bridge.ts';
import { characters, propModels } from './characters.ts';
import { Hud } from './hud.ts';
import { PlayerInput } from './input.ts';
import { SceneView } from './sceneView.ts';
import { startViewer } from './viewer.ts';
import type { ViewerBridge } from './viewer.ts';
import { startHandViewer } from './handViewer.ts';
import type { HandViewerBridge } from './handViewer.ts';

declare global {
  interface Window {
    __game?: GameBridge;
    __viewer?: ViewerBridge;
    __hands?: HandViewerBridge;
    /** Set when start-up fails, so that automation gets the reason without a timeout. */
    __bootError?: string;
  }
}

/**
 * URL parameters:
 * - `level`, `seed` - which game to start
 * - `harness=1` - no real-time loop; the simulation moves only through `window.__game` (deterministic)
 * - `gl=1` - force the WebGL2 backend
 * - `scene=viewer&character=guard` - asset viewer in place of the game
 * - `scene=hands` - hand viewer in place of the game
 */
const HINT = 'CLICK TO PLAY - WASD MOVE, LMB KATANA, RMB SHURIKEN, SPACE JUMP, CTRL CROUCH, V VIEW';

async function boot(): Promise<void> {
  const params = new URLSearchParams(location.search);
  const canvas = document.getElementById('game') as HTMLCanvasElement;
  const harness = params.get('harness') === '1';
  const handle = await createRenderer(canvas, { forceWebGL: params.get('gl') === '1', pixelRatio: harness ? 1 : undefined });

  if (params.get('scene') === 'hands') {
    window.__hands = startHandViewer(handle, canvas);
    return;
  }
  if (params.get('scene') === 'viewer') {
    window.__viewer = await startViewer(handle, canvas, params.get('character') ?? 'guard');
    return;
  }

  const game = await Game.create({ level: getLevel(params.get('level') ?? 'courtyard'), seed: Number(params.get('seed') ?? 1) });
  const templates = new Map<string, CharacterTemplate>();
  for (const def of Object.values(characters)) templates.set(def.id, await loadCharacter(def));
  const models = new Map<string, ModelTemplate>();
  await Promise.all(Object.entries(propModels).map(async ([id, def]) => models.set(id, await loadModel(def.url, def))));
  const view = new SceneView(handle, game, templates, models);
  const hud = new Hud(document.body);
  view.onPlayerDamage = () => hud.damageFlash();
  const resize = (): void => view.resize(canvas.clientWidth, canvas.clientHeight);
  window.addEventListener('resize', resize);
  resize();
  view.trackPlayer();
  await view.precompile();

  const bridge = createBridge(game, view, handle.backend, {
    setVisible: (visible) => hud.setVisible(visible),
    refresh: () => {
      if (harness) hud.update(game.summary(), 0, '');
    },
  });
  if (harness) {
    await bridge.render();
    window.__game = bridge;
    return;
  }

  const input = new PlayerInput(canvas, game.world.need(game.player, CTransform).yaw);
  window.addEventListener('keydown', (e) => {
    if (e.code === 'KeyR') location.reload();
    if (e.code === 'KeyV' && !e.repeat) view.setThirdPerson(!view.isThirdPerson);
  });
  const stepper = new FixedStepper();
  let last = performance.now();
  const frame = (now: number): void => {
    const dt = Math.min(0.25, (now - last) / 1000);
    last = now;
    const alpha = stepper.advance(dt, () => {
      view.beforeStep();
      game.step(input.sample());
      view.trackPlayer();
      view.afterStep();
    });
    view.advance(dt);
    view.render(alpha);
    hud.update(game.summary(), dt, input.locked ? '' : HINT);
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
  window.__game = bridge;
}

boot().catch((error: unknown) => {
  window.__bootError = error instanceof Error ? `${error.message}\n${error.stack ?? ''}` : String(error);
  console.error(error);
});
