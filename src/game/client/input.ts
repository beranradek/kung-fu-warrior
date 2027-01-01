import { WEAPONS } from '../sim/index.ts';
import type { ActionFrame, Weapon } from '../sim/index.ts';
import type { Bindings, Command } from './bindings.ts';

const SENSITIVITY = 0.0022;
const MAX_PITCH = Math.PI / 2 - 0.05;
/** Keyboard turn: starts slow for a fine aim and gets to the full rate in `TURN_RAMP` seconds. Radians per second. */
const TURN_RATE_MIN = 1.1;
const TURN_RATE_MAX = 3.1;
const TURN_RAMP = 0.3;
const LOOK_RATE = 1.5;

/**
 * Keyboard (and optional mouse) to ActionFrame. The whole game can be played with the keyboard only.
 * Keys come from `Bindings`; they use `event.code`, so they do not depend on the keyboard layout.
 */
export class PlayerInput {
  /** Commands that are not part of the simulation input: `view`, `mute`, `restart`, `help`. Called once per key press. */
  onCommand: (command: Command) => void = () => undefined;
  /** False for a weapon that the player does not have yet. */
  canUse: (weapon: Weapon) => boolean = () => true;
  /** When true, the keys do nothing in the game (the help is open). */
  paused = false;

  private readonly held = new Set<Command>();
  private yaw: number;
  private pitch = 0;
  private turnTime = 0;
  private weapon: Weapon = 'katana';
  private mouseAttack = false;
  private mouseKick = false;
  private used = false;

  private readonly element: HTMLElement;
  private readonly bindings: Bindings;

  constructor(element: HTMLElement, bindings: Bindings, startYaw: number, weapon: Weapon = 'katana') {
    this.element = element;
    this.bindings = bindings;
    this.yaw = startYaw;
    this.weapon = weapon;
    window.addEventListener('keydown', (e) => this.onKey(e, true));
    window.addEventListener('keyup', (e) => this.onKey(e, false));
    window.addEventListener('blur', () => this.release());
    element.addEventListener('click', () => {
      if (!this.paused && document.pointerLockElement !== element) void element.requestPointerLock();
    });
    element.addEventListener('contextmenu', (e) => e.preventDefault());
    document.addEventListener('mousemove', (e) => {
      if (!this.locked || this.paused) return;
      this.yaw -= e.movementX * SENSITIVITY;
      this.pitch = Math.min(MAX_PITCH, Math.max(-MAX_PITCH, this.pitch - e.movementY * SENSITIVITY));
    });
    document.addEventListener('mousedown', (e) => this.setButton(e.button, true));
    document.addEventListener('mouseup', (e) => this.setButton(e.button, false));
    element.addEventListener('wheel', (e) => {
      e.preventDefault();
      if (this.locked && !this.paused) this.cycle(e.deltaY > 0 ? 1 : -1);
    }, { passive: false });
  }

  get locked(): boolean {
    return document.pointerLockElement === this.element;
  }

  /** True after the first key or mouse input of the player. */
  get touched(): boolean {
    return this.used;
  }

  get currentWeapon(): Weapon {
    return this.weapon;
  }

  /** Selects a weapon, if the player has it. */
  select(weapon: Weapon): void {
    if (this.canUse(weapon)) this.weapon = weapon;
  }

  /** Lets go of all keys, for example when the help opens. */
  release(): void {
    this.held.clear();
    this.mouseAttack = false;
    this.mouseKick = false;
  }

  /** Input of one simulation tick of `dt` seconds. */
  sample(dt: number): ActionFrame {
    const h = this.paused ? new Set<Command>() : this.held;
    const axis = (plus: Command, minus: Command): number => (h.has(plus) ? 1 : 0) - (h.has(minus) ? 1 : 0);
    const turn = axis('turnLeft', 'turnRight');
    this.turnTime = turn === 0 ? 0 : this.turnTime + dt;
    const rate = TURN_RATE_MIN + (TURN_RATE_MAX - TURN_RATE_MIN) * Math.min(1, this.turnTime / TURN_RAMP);
    this.yaw += turn * rate * dt;
    const look = axis('lookUp', 'lookDown');
    if (h.has('lookCentre')) this.pitch *= Math.max(0, 1 - 10 * dt);
    this.pitch = Math.min(MAX_PITCH, Math.max(-MAX_PITCH, this.pitch + look * LOOK_RATE * dt));
    return {
      moveX: axis('strafeRight', 'strafeLeft'),
      moveZ: axis('forward', 'back'),
      yaw: this.yaw,
      pitch: this.pitch,
      jump: h.has('jump'),
      crouch: h.has('crouch'),
      attack: h.has('attack') || (this.mouseAttack && !this.paused),
      kick: h.has('kick') || (this.mouseKick && !this.paused),
      block: h.has('block'),
      stealth: h.has('stealth'),
      weapon: this.weapon,
    };
  }

  private onKey(e: KeyboardEvent, down: boolean): void {
    const command = this.bindings.commandOf(e.code);
    if (!command) return;
    // The help panel has its keys as in each page: Tab and Enter for the buttons, arrows for the sliders and to scroll.
    if (this.paused && command !== 'help' && command !== 'mute') {
      this.held.delete(command);
      return;
    }
    // Game keys must not scroll the page, move the focus or open the browser help.
    if (!e.ctrlKey || command === 'crouch') e.preventDefault();
    if (!down) {
      this.held.delete(command);
      return;
    }
    if (e.repeat) return;
    this.used = true;
    if (command === 'help' || command === 'mute' || command === 'view' || command === 'restart') {
      if (command === 'help' || command === 'mute' || !this.paused) this.onCommand(command);
      return;
    }
    if (this.paused) return;
    if (command === 'weapon') this.cycle(1);
    else if (command === 'weaponBack') this.cycle(-1);
    else if ((WEAPONS as readonly string[]).includes(command)) this.select(command as Weapon);
    else this.held.add(command);
  }

  private setButton(button: number, down: boolean): void {
    if (!this.locked && down) return;
    if (down) this.used = true;
    if (button === 0) this.mouseAttack = down;
    if (button === 2) this.mouseKick = down;
  }

  /** Selects the next weapon (`step` 1) or the weapon before (`step` -1), around the row of `WEAPONS`. */
  private cycle(step: number): void {
    const n = WEAPONS.length;
    let index = WEAPONS.indexOf(this.weapon);
    // Weapons that the player does not have are not in the row.
    do index = (index + step + n) % n; while (!this.canUse(WEAPONS[index]!) && WEAPONS[index] !== this.weapon);
    this.weapon = WEAPONS[index]!;
  }
}
