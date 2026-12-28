/**
 * Input of the simulation for one tick. Look angles are absolute, so a recorded list of frames replays exactly.
 * `moveX` is strafe (+1 = right), `moveZ` is forward (+1 = forward).
 */
export interface ActionFrame {
  moveX: number;
  moveZ: number;
  yaw: number;
  pitch: number;
  jump: boolean;
  /** Held: the player goes down to a crouch and stays there. */
  crouch: boolean;
  melee: boolean;
  throwShuriken: boolean;
}

export const idleAction = (yaw = 0, pitch = 0): ActionFrame => ({
  moveX: 0, moveZ: 0, yaw, pitch, jump: false, crouch: false, melee: false, throwShuriken: false,
});
