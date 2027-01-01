import { TICK_RATE } from '../../engine/sim/index.ts';
import { Tuning, WEAPONS } from '../sim/index.ts';
import type { GameOverview, Weapon } from '../sim/index.ts';

const WEAPON_NAMES: Record<Weapon, string> = {
  fists: 'BARE HANDS', katana: 'KATANA', nunchaku: 'NUNCHAKU', shuriken: 'SHURIKENS', staff: 'STAFF',
};
/** Line drawings of the weapons, 48 x 48 units. */
const WEAPON_ICONS: Record<Weapon, string> = {
  fists: '<path d="M11 17h24a5 5 0 0 1 5 5v9a11 11 0 0 1-11 11H19A10 10 0 0 1 9 32V19a2 2 0 0 1 2-2z"/>'
    + '<path d="M17 17v8M24 17v8M31 17v8"/><path d="M9 31h15a4 4 0 0 0 0-8h-4"/>',
  katana: '<path d="M43 5C36 17 26 27 17 33"/><path d="M13 29l8 8"/><path d="M15 35L6 44"/>',
  nunchaku: '<path d="M9 43L16 21" stroke-width="6"/><path d="M39 43L32 21" stroke-width="6"/>'
    + '<path d="M16 17q8-18 16 0" stroke-width="2.5" stroke-dasharray="1 4.5"/>',
  shuriken: '<path d="M24 4l5 15 15 5-15 5-5 15-5-15-15-5 15-5z"/><circle cx="24" cy="24" r="2.5"/>',
  staff: '<path d="M6 42L42 6" stroke-width="4"/><path d="M9 34l5 5M34 9l5 5" stroke-width="2.5"/>',
};
const STEALTH_ICON = '<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" '
  + 'stroke-linejoin="round" aria-hidden="true"><path d="M8 40V21a16 16 0 0 1 32 0v19"/><path d="M14 20q10-7 20 0v7q-10 5-20 0z"/>'
  + '<path d="M19 23.5h3M26 23.5h3"/></svg>';
/** Time that the name of a newly selected weapon stays in the middle of the screen, in seconds. */
const PICK_SECONDS = 1.4;
const TOAST_SECONDS = 1.8;
const NEW_WEAPON_SECONDS = 4;

function icon(weapon: Weapon): string {
  return `<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" `
    + `stroke-linejoin="round" aria-hidden="true">${WEAPON_ICONS[weapon]}</svg>`;
}

interface Slot {
  root: HTMLDivElement;
  key: HTMLSpanElement;
  count: HTMLSpanElement;
}

const minutes = (seconds: number): string => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;

function div(className: string, ...children: (Node | string)[]): HTMLDivElement {
  const node = document.createElement('div');
  node.className = className;
  node.append(...children);
  return node;
}

/** Texts that depend on the level and on the key settings. */
export interface HudTexts {
  /** Name of the level, shown at the top. */
  level: string;
  /** Shown before the first input of the player. */
  hint: string;
  /** True when a level follows this one. */
  hasNext: boolean;
  /** Key names for the messages. */
  restartKey: string;
  stealthKey: string;
  /** Key that selects each weapon. */
  weaponKeys: Record<Weapon, string>;
}

/**
 * DOM overlay: health, weapon bar (one slot per weapon, the selected one is lit), goal, crosshair, messages. A change of the
 * weapon shows the new weapon large for a moment. It only reads the game summary.
 */
export class Hud {
  private readonly root = document.createElement('div');
  private readonly hp = document.createElement('div');
  private readonly weapons = document.createElement('div');
  private readonly slots = {} as Record<Weapon, Slot>;
  private readonly pick = document.createElement('div');
  private readonly toastBox = document.createElement('div');
  private toastTime = 0;
  private shownWeapon: Weapon | undefined;
  private pickTime = 0;
  private readonly enemies = document.createElement('div');
  private readonly goal = document.createElement('div');
  private readonly level = document.createElement('div');
  private readonly message = document.createElement('div');
  private readonly flash = document.createElement('div');
  private readonly fade = document.createElement('div');
  private readonly scoreValue = document.createElement('span');
  private readonly score = div('hud-score', 'SCORE ', this.scoreValue);
  private shownScore = 0;
  private readonly stealthText = document.createElement('span');
  private readonly stealthFill = div('hud-stealth-fill');
  private readonly stealth = div('hud-stealth');
  private readonly shade = div('hud-shade');
  private readonly bossName = div('hud-boss-name');
  private readonly bossFill = div('hud-boss-fill');
  private readonly boss = div('hud-boss', this.bossName, div('hud-boss-bar', this.bossFill));
  /** Lines with the last points, newest first. */
  private readonly gains = div('hud-gains');
  private flashLevel = 0;
  private lastMessage = '';

  constructor(parent: HTMLElement) {
    this.root.className = 'hud';
    this.hp.className = 'hud-hp';
    this.weapons.className = 'hud-weapons';
    this.pick.className = 'hud-pick';
    this.toastBox.className = 'hud-toast';
    for (const weapon of WEAPONS) {
      const root = document.createElement('div');
      root.className = 'hud-slot';
      root.dataset.weapon = weapon;
      const key = document.createElement('span');
      key.className = 'hud-slot-key';
      const picture = document.createElement('span');
      picture.className = 'hud-slot-icon';
      picture.innerHTML = icon(weapon);
      const name = document.createElement('span');
      name.className = 'hud-slot-name';
      name.textContent = WEAPON_NAMES[weapon];
      const count = document.createElement('span');
      count.className = 'hud-slot-count';
      root.append(key, picture, name, count);
      this.weapons.append(root);
      this.slots[weapon] = { root, key, count };
    }
    this.stealth.innerHTML = STEALTH_ICON;
    this.stealth.append(this.stealthText, this.stealthFill);
    this.enemies.className = 'hud-enemies';
    this.goal.className = 'hud-goal';
    this.level.className = 'hud-level';
    this.message.className = 'hud-message';
    this.flash.className = 'hud-flash';
    this.fade.className = 'hud-fade';
    const crosshair = document.createElement('div');
    crosshair.className = 'hud-crosshair';
    this.root.append(
      this.shade, this.flash, crosshair, this.hp, this.stealth, this.weapons, this.pick, this.toastBox, this.enemies, this.score,
        this.gains,
      this.goal, this.level, this.boss, this.message, this.fade,
    );
    parent.append(this.root);
  }

  setVisible(visible: boolean): void {
    this.root.style.display = visible ? '' : 'none';
  }

  /** Red screen flash when the player takes damage. */
  damageFlash(): void {
    this.flashLevel = 0.45;
  }

  /** Short text above the weapon bar, for a thing that the player took. `kind` gives the colour. */
  toast(text: string, kind: string): void {
    // The notice of a new weapon stays until its time is over.
    if (this.toastBox.dataset.kind === 'weapon' && this.toastTime > 0 && kind !== 'weapon') return;
    this.toastBox.textContent = text;
    this.toastBox.dataset.kind = kind;
    this.toastTime = TOAST_SECONDS;
  }

  /** Notice of a weapon that the player did not have before. Its slot in the bar lights up. */
  newWeapon(weapon: Weapon, key: string): void {
    this.toast(`NEW WEAPON: ${WEAPON_NAMES[weapon]} - KEY ${key}`, 'weapon');
    this.toastTime = NEW_WEAPON_SECONDS;
    const { classList } = this.slots[weapon].root;
    classList.remove('new');
    requestAnimationFrame(() => classList.add('new'));
  }

  /** One line below the score for points that the player got or lost. The line goes away by itself (CSS animation). */
  points(amount: number, reason: string): void {
    const line = div(amount < 0 ? 'hud-gain loss' : 'hud-gain', `${amount > 0 ? '+' : ''}${amount}  ${reason}`);
    line.addEventListener('animationend', () => line.remove());
    this.gains.prepend(line);
    while (this.gains.childElementCount > 4) this.gains.lastElementChild!.remove();
  }

  private updateStealth(s: GameOverview, texts: HudTexts): void {
    const { stealth, stealthCooldown } = s.player;
    const state = stealth > 0 ? 'on' : stealthCooldown > 0 ? 'wait' : 'ready';
    this.stealth.dataset.state = state;
    const left = Math.ceil((state === 'on' ? stealth : stealthCooldown) / TICK_RATE);
    this.stealthText.textContent = state === 'on' ? `HIDDEN ${left} s` : state === 'wait'
      ? `HIDE IN ${minutes(left)}` : `HIDE  ${texts.stealthKey}`;
    const part = state === 'on' ? stealth / Tuning.stealth.duration : 1 - stealthCooldown / Tuning.stealth.cooldown;
    this.stealthFill.style.transform = `scaleX(${Math.max(0, Math.min(1, part)).toFixed(4)})`;
    // The last two seconds pulse: the enemies will see the player again.
    const pulse = state === 'on' && left <= 2 ? 0.55 + 0.45 * Math.cos((stealth / TICK_RATE) * Math.PI * 4) : 1;
    this.shade.style.opacity = state === 'on' ? String(pulse) : '0';
  }

  /** Fades the screen to black, for the change of the level. */
  fadeOut(): void {
    this.fade.style.opacity = '1';
  }

  update(s: GameOverview, dt: number, texts: HudTexts, showHint: boolean): void {
    this.hp.textContent = `HEALTH ${s.player.hp}`;
    this.hp.classList.toggle('low', s.player.hp <= 30);
    this.updateStealth(s, texts);
    // The number runs to its new value.
    const gap = s.player.score - this.shownScore;
    this.shownScore = dt <= 0 || Math.abs(gap) < 1 ? s.player.score : this.shownScore + gap * Math.min(1, dt * 9);
    this.scoreValue.textContent = String(Math.round(this.shownScore));
    this.score.classList.toggle('loss', s.player.score < 0);
    this.boss.style.display = s.boss && s.status === 'playing' ? '' : 'none';
    if (s.boss) {
      this.bossName.textContent = s.boss.name;
      this.bossFill.style.transform = `scaleX(${s.boss.hp / s.boss.max})`;
    }
    const selected = s.player.weapon as Weapon;
    for (const weapon of WEAPONS) {
      const slot = this.slots[weapon];
      // Only the weapons that the player has.
      slot.root.hidden = !s.player.weapons.includes(weapon);
      slot.root.classList.toggle('selected', weapon === selected);
      slot.key.textContent = texts.weaponKeys[weapon];
    }
    this.slots.shuriken.count.textContent = String(s.player.shurikens);
    this.slots.shuriken.root.classList.toggle('empty', s.player.shurikens <= 0);
    this.toastTime = Math.max(0, this.toastTime - dt);
    this.toastBox.style.opacity = String(Math.min(1, this.toastTime / 0.4));
    if (selected !== this.shownWeapon) {
      // No large name for the weapon that the level starts with.
      if (this.shownWeapon !== undefined) {
        this.pickTime = PICK_SECONDS;
        this.pick.innerHTML = icon(selected);
        this.pick.append(WEAPON_NAMES[selected]);
        this.pick.dataset.weapon = selected;
      }
      this.shownWeapon = selected;
    }
    this.pickTime = Math.max(0, this.pickTime - dt);
    this.pick.style.opacity = String(Math.min(1, this.pickTime / 0.35));
    const alive = s.enemies.filter((e) => e.state !== 'dead').length;
    this.enemies.textContent = `ENEMIES ${alive}`;
    this.level.textContent = texts.level.toUpperCase();
    const open = s.exitOpen && s.status === 'playing';
    this.goal.style.display = open ? '' : 'none';
    const left = s.pickups.map((p) => p.kind).find((k) => k === 'katana' || k === 'nunchaku' || k === 'staff');
    this.goal.textContent = left ? `THE DOOR IS OPEN - FIRST TAKE THE ${WEAPON_NAMES[left]}` : 'THE DOOR IS OPEN - GO THROUGH IT';

    let main = '';
    let sub = '';
    if (s.status === 'won') {
      main = texts.hasNext ? `${texts.level.toUpperCase()} IS CLEAR` : 'THE BLACK SHOGUN FELL - YOU WON';
      sub = texts.hasNext ? `Score ${s.player.score} - the way goes on...`
        : `Your score: ${s.player.score}. Press ${texts.restartKey} to play again from the start`;
    } else if (s.status === 'dead') {
      main = 'YOU FELL';
      sub = `Press ${texts.restartKey} to try again`;
    } else if (showHint) {
      main = texts.hint;
    }
    const text = `${main}|${sub}`;
    if (text !== this.lastMessage) {
      this.lastMessage = text;
      this.message.textContent = main;
      if (sub !== '') {
        const small = document.createElement('small');
        small.textContent = sub;
        this.message.append(small);
      }
    }
    this.flashLevel = Math.max(0, this.flashLevel - dt * 1.5);
    this.flash.style.opacity = String(this.flashLevel);
  }
}
