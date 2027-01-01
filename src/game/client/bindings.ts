/** Things the player can do with a key. */
export type Command =
  | 'forward' | 'back' | 'turnLeft' | 'turnRight' | 'strafeLeft' | 'strafeRight' | 'lookUp' | 'lookDown' | 'lookCentre'
  | 'jump' | 'crouch' | 'attack' | 'kick' | 'block' | 'weapon' | 'weaponBack' | 'fists' | 'katana' | 'nunchaku' | 'shuriken' | 'staff'
  | 'stealth' | 'view' | 'mute' | 'restart' | 'help';

export interface CommandInfo {
  id: Command;
  label: string;
  group: 'Move' | 'Fight' | 'Game';
}

/** Order of the help table. */
export const COMMANDS: CommandInfo[] = [
  { id: 'forward', label: 'Go forward', group: 'Move' },
  { id: 'back', label: 'Go back', group: 'Move' },
  { id: 'turnLeft', label: 'Turn left', group: 'Move' },
  { id: 'turnRight', label: 'Turn right', group: 'Move' },
  { id: 'strafeLeft', label: 'Step left', group: 'Move' },
  { id: 'strafeRight', label: 'Step right', group: 'Move' },
  { id: 'jump', label: 'Jump', group: 'Move' },
  { id: 'crouch', label: 'Crouch (hold)', group: 'Move' },
  { id: 'lookUp', label: 'Look up', group: 'Move' },
  { id: 'lookDown', label: 'Look down', group: 'Move' },
  { id: 'lookCentre', label: 'Look straight', group: 'Move' },
  { id: 'attack', label: 'Attack / throw', group: 'Fight' },
  { id: 'kick', label: 'Kick', group: 'Fight' },
  { id: 'block', label: 'Block (hold)', group: 'Fight' },
  { id: 'weapon', label: 'Next weapon', group: 'Fight' },
  { id: 'weaponBack', label: 'Weapon before', group: 'Fight' },
  { id: 'fists', label: 'Bare hands', group: 'Fight' },
  { id: 'katana', label: 'Katana', group: 'Fight' },
  { id: 'nunchaku', label: 'Nunchaku', group: 'Fight' },
  { id: 'shuriken', label: 'Shurikens', group: 'Fight' },
  { id: 'staff', label: 'Staff (after you take one)', group: 'Fight' },
  { id: 'stealth', label: 'Hide from the enemies', group: 'Fight' },
  { id: 'view', label: 'Camera view', group: 'Game' },
  { id: 'mute', label: 'Sound on / off', group: 'Game' },
  { id: 'restart', label: 'Start the level again', group: 'Game' },
  { id: 'help', label: 'Help', group: 'Game' },
];

/** Two keys for each command (`KeyboardEvent.code`, so the keyboard layout has no effect). An empty string = no key. */
export type BindingMap = Record<Command, [string, string]>;

export const DEFAULT_BINDINGS: BindingMap = {
  forward: ['ArrowUp', 'KeyW'],
  back: ['ArrowDown', 'KeyS'],
  turnLeft: ['ArrowLeft', ''],
  turnRight: ['ArrowRight', ''],
  strafeLeft: ['PageUp', 'KeyA'],
  strafeRight: ['PageDown', 'KeyD'],
  lookUp: ['Home', ''],
  lookDown: ['End', ''],
  lookCentre: ['Delete', ''],
  jump: ['Space', ''],
  crouch: ['ControlLeft', 'Comma'],
  attack: ['Enter', 'KeyF'],
  kick: ['ShiftRight', 'KeyG'],
  block: ['Period', 'Insert'],
  weapon: ['Tab', 'KeyQ'],
  weaponBack: ['Backslash', 'KeyE'],
  fists: ['Digit1', 'Numpad1'],
  katana: ['Digit2', 'Numpad2'],
  nunchaku: ['Digit3', 'Numpad3'],
  shuriken: ['Digit4', 'Numpad4'],
  staff: ['Digit5', 'Numpad5'],
  stealth: ['KeyX', 'Numpad0'],
  view: ['KeyC', ''],
  // Not M: the browser extension Vimium takes it. F2 has the same name on each keyboard, and no browser uses it.
  mute: ['F2', 'Minus'],
  restart: ['KeyR', ''],
  help: ['KeyH', 'F1'],
};

/** Defaults of the past. Saved settings that still have all of them get the new ones: V belongs to a common browser extension. */
const OLD_DEFAULTS: Partial<BindingMap> = { crouch: ['ControlLeft', 'KeyC'], view: ['KeyV', ''] };

const STORAGE_KEY = 'kung-fu-warrior.bindings.v3';
/** Settings from before the change of the defaults. They are read one time and go to the new place. */
const OLD_STORAGE_KEY = 'kung-fu-warrior.bindings.v2';

/** Keys that cannot be given to a command: Escape closes the help. */
export const RESERVED_KEYS = ['Escape'];

const KEY_NAMES: Record<string, string> = {
  ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right', PageUp: 'Page Up', PageDown: 'Page Down',
  ControlLeft: 'Left Ctrl', ControlRight: 'Right Ctrl', ShiftLeft: 'Left Shift', ShiftRight: 'Right Shift', AltLeft: 'Left Alt',
  AltRight: 'Right Alt', Backslash: '\\', Slash: '/', Period: '.', Comma: 'Comma', Semicolon: ';', Quote: '\'', BracketLeft: '[',
  BracketRight: ']', Minus: 'Minus', Equal: '=', Backquote: '`', NumpadEnter: 'Num Enter', Insert: 'Insert', Delete: 'Delete',
};

/** Text for a key cap, for example `KeyW` -> `W`. */
export function keyLabel(code: string): string {
  if (code === '') return '-';
  if (KEY_NAMES[code]) return KEY_NAMES[code];
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  if (code.startsWith('Numpad')) return `Num ${code.slice(6)}`;
  return code;
}

/** Minimal storage interface, so that the class works in tests without a browser. */
export interface BindingStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** Key settings of the player. Changes are saved at once. */
export class Bindings {
  private map: BindingMap = structuredClone(DEFAULT_BINDINGS);
  private byKey = new Map<string, Command>();
  private readonly store: BindingStore | undefined;

  constructor(store?: BindingStore) {
    this.store = store;
    try {
      const present = store?.getItem(STORAGE_KEY);
      const past = present ? null : store?.getItem(OLD_STORAGE_KEY);
      const saved = JSON.parse(present ?? past ?? 'null') as Partial<Record<Command, unknown>> | null;
      const old = Object.entries(OLD_DEFAULTS) as [Command, [string, string]][];
      if (saved && past && old.every(([id, keys]) => JSON.stringify(saved[id]) === JSON.stringify(keys))) {
        for (const [id] of old) delete saved[id];
      }
      const known = new Set<Command>();
      for (const { id } of COMMANDS) {
        const keys = saved?.[id];
        if (Array.isArray(keys) && keys.length === 2 && keys.every((k) => typeof k === 'string')) {
          this.map[id] = [keys[0] as string, keys[1] as string];
          known.add(id);
        }
      }
      // A command that is newer than the saved settings has its default keys, but it takes no key that the player uses.
      const used = new Set(COMMANDS.filter((c) => known.has(c.id)).flatMap((c) => this.map[c.id]));
      for (const { id } of COMMANDS) {
        if (saved && !known.has(id)) this.map[id] = this.map[id].map((k) => (used.has(k) ? '' : k)) as [string, string];
      }
      if (past) {
        store?.removeItem(OLD_STORAGE_KEY);
        this.save();
      }
    } catch {
      // Damaged settings: keep the defaults.
    }
    this.index();
  }

  keys(command: Command): readonly [string, string] {
    return this.map[command];
  }

  commandOf(code: string): Command | undefined {
    return this.byKey.get(code);
  }

  /** Gives a key to a command. The key is taken away from the command that had it, so one key does one thing. */
  set(command: Command, slot: 0 | 1, code: string): void {
    if (RESERVED_KEYS.includes(code)) return;
    if (code !== '') {
      for (const { id } of COMMANDS) {
        this.map[id] = this.map[id].map((k) => (k === code ? '' : k)) as [string, string];
      }
    }
    this.map[command][slot] = code;
    this.save();
  }

  reset(): void {
    this.map = structuredClone(DEFAULT_BINDINGS);
    this.store?.removeItem(STORAGE_KEY);
    this.index();
  }

  /** Short text of the main keys, for the hint line. */
  hint(command: Command): string {
    return keyLabel(this.map[command].find((k) => k !== '') ?? '');
  }

  private save(): void {
    this.index();
    this.store?.setItem(STORAGE_KEY, JSON.stringify(this.map));
  }

  private index(): void {
    this.byKey = new Map();
    for (const { id } of COMMANDS) for (const key of this.map[id]) if (key !== '') this.byKey.set(key, id);
  }
}
