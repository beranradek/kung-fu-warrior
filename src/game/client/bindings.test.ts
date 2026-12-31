import { describe, expect, it } from 'vitest';
import { Bindings, COMMANDS, DEFAULT_BINDINGS, keyLabel } from './bindings.ts';
import type { BindingStore } from './bindings.ts';

function memoryStore(): BindingStore & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v), removeItem: (k) => void data.delete(k) };
}

describe('Key bindings', () => {
  it('lets the player do all things with the keyboard only, with the arrows to turn and Page Up / Page Down to step aside', () => {
    const b = new Bindings();
    expect(b.commandOf('ArrowLeft')).toBe('turnLeft');
    expect(b.commandOf('ArrowRight')).toBe('turnRight');
    expect(b.commandOf('PageUp')).toBe('strafeLeft');
    expect(b.commandOf('PageDown')).toBe('strafeRight');
    expect(b.commandOf('KeyH')).toBe('help');
    for (const { id } of COMMANDS) expect(b.keys(id).some((k) => k !== ''), id).toBe(true);
  });

  it('has no key that does two things', () => {
    const keys = Object.values(DEFAULT_BINDINGS).flat().filter((k) => k !== '');
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('saves a change and loads it again', () => {
    const store = memoryStore();
    new Bindings(store).set('jump', 1, 'KeyJ');
    const b = new Bindings(store);
    expect(b.commandOf('KeyJ')).toBe('jump');
    expect(b.commandOf('Space')).toBe('jump');
  });

  it('takes a key away from the command that had it', () => {
    const b = new Bindings(memoryStore());
    b.set('kick', 0, 'Space');
    expect(b.commandOf('Space')).toBe('kick');
    expect(b.keys('jump')).toEqual(['', '']);
  });

  it('does not bind Escape and goes back to the defaults on reset', () => {
    const store = memoryStore();
    const b = new Bindings(store);
    b.set('jump', 0, 'Escape');
    expect(b.keys('jump')[0]).toBe('Space');
    b.set('jump', 0, 'KeyJ');
    b.reset();
    expect(b.keys('jump')).toEqual(DEFAULT_BINDINGS.jump);
    expect(store.data.size).toBe(0);
  });

  it('keeps the defaults when the saved data is damaged', () => {
    const store = memoryStore();
    store.setItem('kung-fu-warrior.bindings.v1', '{"jump": 5, "kick": ["KeyK"');
    expect(new Bindings(store).keys('jump')).toEqual(DEFAULT_BINDINGS.jump);
  });

  it('gives a new command its default keys, but not a key that the player already uses', () => {
    const store = memoryStore();
    // Settings that were saved before the command `stealth` was in the game, with its default key on a different command.
    const old: Record<string, [string, string]> = { ...structuredClone(DEFAULT_BINDINGS), jump: ['KeyX', 'Space'] };
    delete old.stealth;
    store.setItem('kung-fu-warrior.bindings.v2', JSON.stringify(old));
    const b = new Bindings(store);
    expect(b.commandOf('KeyX')).toBe('jump');
    expect(b.commandOf('Numpad0')).toBe('stealth');
    expect(b.keys('stealth')).toEqual(['', 'Numpad0']);
  });

  it('gives the new camera key to saved settings that still have the old defaults, but keeps a choice of the player', () => {
    let store = memoryStore();
    const load = (change: Record<string, [string, string]>): Bindings => {
      store = memoryStore();
      store.setItem('kung-fu-warrior.bindings.v2', JSON.stringify({ ...structuredClone(DEFAULT_BINDINGS), ...change }));
      return new Bindings(store);
    };
    const old = load({ crouch: ['ControlLeft', 'KeyC'], view: ['KeyV', ''], jump: ['KeyJ', ''] });
    expect([old.commandOf('KeyC'), old.commandOf('Comma'), old.commandOf('KeyV'), old.commandOf('KeyJ')])
      .toEqual(['view', 'crouch', undefined, 'jump']);
    // The change comes one time only: the player can take the old keys again.
    old.set('view', 0, 'KeyV');
    old.set('crouch', 1, 'KeyC');
    expect([new Bindings(store).commandOf('KeyV'), new Bindings(store).commandOf('KeyC')]).toEqual(['view', 'crouch']);
    const chosen = load({ view: ['KeyV', ''] });
    expect([chosen.commandOf('KeyV'), chosen.commandOf('KeyC')]).toEqual(['view', undefined]);
  });

  it('gives readable key names', () => {
    expect(keyLabel('KeyW')).toBe('W');
    expect(keyLabel('PageUp')).toBe('Page Up');
    expect(keyLabel('')).toBe('-');
  });
});
