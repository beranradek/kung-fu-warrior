import type { GameSummary } from '../sim/index.ts';

/** DOM overlay: health, ammunition, crosshair, messages. It only reads the game summary. */
export class Hud {
  private readonly root = document.createElement('div');
  private readonly hp = document.createElement('div');
  private readonly ammo = document.createElement('div');
  private readonly enemies = document.createElement('div');
  private readonly message = document.createElement('div');
  private readonly flash = document.createElement('div');
  private flashLevel = 0;

  constructor(parent: HTMLElement) {
    this.root.className = 'hud';
    this.hp.className = 'hud-hp';
    this.ammo.className = 'hud-ammo';
    this.enemies.className = 'hud-enemies';
    this.message.className = 'hud-message';
    this.flash.className = 'hud-flash';
    const crosshair = document.createElement('div');
    crosshair.className = 'hud-crosshair';
    this.root.append(this.flash, crosshair, this.hp, this.ammo, this.enemies, this.message);
    parent.append(this.root);
  }

  setVisible(visible: boolean): void {
    this.root.style.display = visible ? '' : 'none';
  }

  /** Red screen flash when the player takes damage. */
  damageFlash(): void {
    this.flashLevel = 0.45;
  }

  update(s: GameSummary, dt: number, hint: string): void {
    this.hp.textContent = `HEALTH ${s.player.hp}`;
    this.hp.classList.toggle('low', s.player.hp <= 30);
    this.ammo.textContent = `SHURIKEN ${s.player.shurikens}`;
    const alive = s.enemies.filter((e) => e.state !== 'dead').length;
    this.enemies.textContent = `ENEMIES ${alive}`;
    this.message.textContent = s.status === 'won' ? 'COURTYARD CLEARED' : s.status === 'dead' ? 'YOU FELL - PRESS R' : hint;
    this.flashLevel = Math.max(0, this.flashLevel - dt * 1.5);
    this.flash.style.opacity = String(this.flashLevel);
  }
}
