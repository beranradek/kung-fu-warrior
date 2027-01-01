import type { TrackPart } from '../src/game/client/poseTrack.ts';
import type { ActionFrame, Weapon } from '../src/game/sim/index.ts';

/**
 * Check of smooth moves (`npm run game -- smooth`). The moves play with this many pictures per second: a fast strike makes
 * small steps then, and only a real jump of a pose stays large.
 */
export const TRACK_FPS = 240;

/** The body of the hero stays so near to its place while it walks (metres). */
const STAYS = 0.3;

type Held = Partial<ActionFrame>;

/** All moves of the hero with one weapon, and the changes between them at good and at bad moments. */
export function heroMoves(weapon: Weapon, others: readonly Weapon[]): TrackPart[] {
  const parts: TrackPart[] = [];
  const add = (label: string, ticks: number, action: Held = {}): void => void parts.push({ label, ticks, action: { weapon, ...action } });
  add('stand', 60);
  add('combo', 210, { attack: true });
  add('rest after a combo', 80);
  add('one strike', 4, { attack: true });
  add('rest after a strike', 50);
  add('strike', 4, { attack: true });
  add('walk out of a strike', 40, { moveZ: 1 });
  add('combo in a run', 150, { attack: true, moveZ: -1 });
  add('stop', 50);
  add('kicks', 200, { kick: true });
  add('kicks in a run', 70, { kick: true, moveZ: 1 });
  add('stop', 40);
  for (const gap of [30, 34]) {
    add('strike, then kick', 3, { attack: true });
    add('strike, then kick', gap);
    add('kick, then strike', 3, { kick: true });
    add('kick, then strike', gap);
  }
  for (const wait of [4, 9, 16]) {
    add('strike, then block', wait, { attack: true });
    add('block', 14, { block: true });
    add('end of a block', 12);
    add('short block, then strike', 3, { block: true });
    add('strike after a block', 30, { attack: true });
  }
  add('back', 50, { moveZ: -1 });
  add('run', 40, { moveZ: 1 });
  add('strike out of a run', 40, { moveZ: 1, attack: true });
  add('right', 30, { moveX: 1 });
  add('left', 30, { moveX: -1 });
  for (const action of [{ attack: true }, { kick: true }] as Held[]) {
    add('jump', 2, { jump: true });
    add('jump', 9);
    add('strike in a jump', 3, action);
    add('landing', 45);
  }
  add('crouch', 20, { crouch: true });
  add('strikes in a crouch', 40, { crouch: true, attack: true });
  add('sweep', 60, { crouch: true, kick: true });
  add('sweep, then block', 30);
  add('sweep, then block', 40);
  add('sweep, then block', 20, { crouch: true });
  add('sweep, then block', 12, { crouch: true, kick: true });
  add('sweep, then block', 30, { crouch: true, block: true });
  add('stand up', 30);
  add('crouch', 60, { crouch: true });
  for (const way of [{ moveX: 1 }, { moveZ: 1 }, { moveZ: -1 }]) {
    parts.push({ label: 'crouch walk', ticks: 70, action: { weapon, crouch: true, ...way }, stays: STAYS });
  }
  add('stand up', 60);
  parts.push({ label: 'long run', ticks: 70, action: { weapon, moveZ: -1 }, stays: STAYS });
  for (const other of others) {
    if (other === weapon) continue;
    parts.push({ label: `change to ${other}`, ticks: 30, action: { weapon: other } });
    parts.push({ label: `change from ${other}`, ticks: 30, action: { weapon } });
  }
  return parts;
}

/** A fight that brings an enemy (or a villager) into its states: strikes, guards, hits, search, fall. The hero takes hits. */
export function fightMoves(): TrackPart[] {
  const parts: TrackPart[] = [{ label: 'the enemy attacks', ticks: 260, action: { weapon: 'fists' } }];
  // A sweep of the legs: the enemy falls, takes a hit on the ground and gets up.
  for (const [label, ticks, action] of [
    ['before a sweep', 12, { crouch: true }], ['sweep', 12, { crouch: true, kick: true }], ['fall', 60, {}],
    ['hit on the ground', 4, { kick: true }], ['get up', 130, {}],
  ] as [string, number, Held][]) parts.push({ label, ticks, action: { weapon: 'fists', ...action } });
  for (let i = 0; i < 6; i++) {
    parts.push({ label: 'strikes', ticks: 4, action: { weapon: 'fists', attack: true } });
    parts.push({ label: 'after a strike', ticks: 26 - i * 3, action: { weapon: 'fists' } });
  }
  parts.push({ label: 'hide', ticks: 60, action: { weapon: 'fists', stealth: true, moveZ: -1 } });
  parts.push({ label: 'kicks', ticks: 100, action: { weapon: 'fists', kick: true } });
  return parts;
}
