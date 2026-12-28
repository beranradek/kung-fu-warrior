import type { ActionFrame } from '../sim/index.ts';

const SENSITIVITY = 0.0022;
const MAX_PITCH = Math.PI / 2 - 0.05;

/** Keyboard + mouse to ActionFrame. Uses `event.code`, so it does not depend on the keyboard layout. */
export class PlayerInput {
  private readonly keys = new Set<string>();
  private yaw: number;
  private pitch = 0;
  private melee = false;
  private throwing = false;

  private readonly element: HTMLElement;

  constructor(element: HTMLElement, startYaw: number) {
    this.element = element;
    this.yaw = startYaw;
    window.addEventListener('keydown', (e) => this.keys.add(e.code));
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());
    element.addEventListener('click', () => {
      if (document.pointerLockElement !== element) void element.requestPointerLock();
    });
    element.addEventListener('contextmenu', (e) => e.preventDefault());
    document.addEventListener('mousemove', (e) => {
      if (document.pointerLockElement !== element) return;
      this.yaw -= e.movementX * SENSITIVITY;
      this.pitch = Math.min(MAX_PITCH, Math.max(-MAX_PITCH, this.pitch - e.movementY * SENSITIVITY));
    });
    document.addEventListener('mousedown', (e) => this.setButton(e.button, true));
    document.addEventListener('mouseup', (e) => this.setButton(e.button, false));
  }

  get locked(): boolean {
    return document.pointerLockElement === this.element;
  }

  sample(): ActionFrame {
    const k = this.keys;
    const axis = (plus: string[], minus: string[]): number =>
      (plus.some((c) => k.has(c)) ? 1 : 0) - (minus.some((c) => k.has(c)) ? 1 : 0);
    return {
      moveX: axis(['KeyD', 'ArrowRight'], ['KeyA', 'ArrowLeft']),
      moveZ: axis(['KeyW', 'ArrowUp'], ['KeyS', 'ArrowDown']),
      yaw: this.yaw,
      pitch: this.pitch,
      jump: k.has('Space'),
      crouch: k.has('ControlLeft') || k.has('KeyC'),
      melee: this.melee || k.has('KeyF'),
      throwShuriken: this.throwing || k.has('KeyE'),
    };
  }

  private setButton(button: number, down: boolean): void {
    if (!this.locked && down) return;
    if (button === 0) this.melee = down;
    if (button === 2) this.throwing = down;
  }
}
