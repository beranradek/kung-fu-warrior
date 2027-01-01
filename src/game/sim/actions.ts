/**
 * Input of the simulation for one tick. Look angles are absolute, so a recorded list of frames replays exactly.
 * `moveX` is strafe (+1 = right), `moveZ` is forward (+1 = forward).
 */
/**
 * The player holds one weapon at a time. `fists` is no weapon; `shuriken` makes the attack a throw.
 * The player has only the weapons of `Player.weapons`. The game starts with bare hands; the others come from defeated fighters.
 */
export const WEAPONS = ['fists', 'katana', 'nunchaku', 'shuriken', 'staff'] as const;
export type Weapon = (typeof WEAPONS)[number];

export interface ActionFrame {
  moveX: number;
  moveZ: number;
  yaw: number;
  pitch: number;
  jump: boolean;
  /** Held: the player goes down to a crouch and stays there. */
  crouch: boolean;
  /** Attack with the selected weapon: a hand strike, a katana cut, a nunchaku or staff strike or a shuriken throw. */
  attack: boolean;
  /** Kick. It works with each weapon. */
  kick: boolean;
  /** Held: the player holds the weapon (or the forearms) in the way of a strike. No attack is possible at the same time. */
  block: boolean;
  /** Hide from the enemies for some seconds (`Tuning.stealth`). */
  stealth: boolean;
  /** Selected weapon. Absolute like the look angles. */
  weapon: Weapon;
}

export const idleAction = (yaw = 0, pitch = 0): ActionFrame => ({
  moveX: 0, moveZ: 0, yaw, pitch, jump: false, crouch: false, attack: false, kick: false, block: false, stealth: false,
  weapon: 'katana',
});
