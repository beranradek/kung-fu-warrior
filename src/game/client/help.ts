import { COMMANDS, keyLabel, RESERVED_KEYS } from './bindings.ts';
import type { Bindings, Command } from './bindings.ts';
import { QUALITY_NAMES } from './quality.ts';
import type { QualityName } from './quality.ts';
import type { SoundSettings, VolumeName } from './sound/settings.ts';

/** The sliders of the panel. The music has no sound yet. */
const VOLUMES: readonly [VolumeName, string][] = [['master', 'Volume'], ['effects', 'Effects'], ['ambience', 'Surroundings']];

const LICENSE = 'https://creativecommons.org/licenses/by/3.0/';

function link(text: string, url: string): HTMLAnchorElement {
  const a = document.createElement('a');
  a.textContent = text;
  a.href = url;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  return a;
}

/**
 * Help: a button in the top left corner and a panel with all keys. A click on a key cap, then a key press, changes the key.
 * The game calls `toggle()` for the help key. While the panel is open, the game is paused (`onToggle`).
 */
export class HelpPanel {
  onToggle: (open: boolean) => void = () => undefined;
  /** The player selected a picture quality. */
  onQuality: (name: QualityName) => void = () => undefined;
  /** The player moved a slider (`done`: and let it go) or changed the mute button. */
  onSound: (settings: SoundSettings, done: boolean) => void = () => undefined;
  /** The player used a button of the panel. */
  onClick: () => void = () => undefined;

  private readonly button = document.createElement('button');
  private readonly panel = document.createElement('div');
  private readonly rows = document.createElement('div');
  private readonly status = document.createElement('div');
  private readonly bindings: Bindings;
  private quality: QualityName;
  private sound: SoundSettings;
  private readonly soundRow = document.createElement('div');
  private readonly mute = document.createElement('button');
  private readonly sliders = new Map<VolumeName, { input: HTMLInputElement; value: HTMLElement }>();
  private waiting: { command: Command; slot: 0 | 1 } | undefined;
  private isOpen = false;

  constructor(parent: HTMLElement, bindings: Bindings, quality: QualityName, sound: SoundSettings) {
    this.bindings = bindings;
    this.quality = quality;
    this.sound = sound;
    this.buildSoundRow();
    this.button.className = 'help-button';
    this.button.type = 'button';
    this.button.addEventListener('click', () => this.toggle());
    // The button must not keep the focus: Space and Enter are game keys.
    this.button.addEventListener('focus', () => this.button.blur());

    this.panel.className = 'help-panel';
    this.panel.hidden = true;
    const box = document.createElement('div');
    box.className = 'help-box';
    const title = document.createElement('h1');
    title.textContent = 'KUNG-FU WARRIOR - KEYS';
    const intro = document.createElement('p');
    intro.textContent = 'The whole game works with the keyboard. To change a key: click it, then press the new key '
      + '(Backspace removes it). The mouse is optional: click the scene to look around,'
      + ' left button attack, right button kick, wheel = weapon.';
    this.rows.className = 'help-rows';
    this.status.className = 'help-status';
    const footer = document.createElement('div');
    footer.className = 'help-footer';
    const reset = this.action('Default keys', () => {
      this.bindings.reset();
      this.waiting = undefined;
      this.render();
    });
    reset.dataset.action = 'reset';
    const close = this.action('Back to the game', () => this.toggle(false));
    close.dataset.action = 'close';
    footer.append(reset, close);
    const tips = document.createElement('p');
    tips.className = 'help-tips';
    tips.textContent = 'You start with bare hands. Fighters leave their weapons on the ground: walk over a weapon '
      + 'to take it. The first swordsman stands at the end of the first place; the nunchaku, the stars and the staff come later. '
      + 'The bar at the bottom shows what '
      + 'you have. Katana: strong cuts, each fourth is a heavy one in two hands. '
      + 'Nunchaku: fast, wide strikes, each fourth is a spin that hits all around. Shurikens: Attack throws. Staff: '
      + 'long reach, the third strike is a thrust, the sixth a full turn that hits all around. Attack out of a run (katana, '
      + 'staff): a strike that reaches far. Attack in a jump: a strong strike down. '
      + 'Block (hold): it takes a part of the damage from the front - most of it with the staff and the katana, less with bare hands. '
      + 'Block just before the strike lands: no damage, and a light enemy loses its balance. '
      + 'Only the katana, nunchaku and staff stop arrows. Dead enemies leave '
      + 'health, ninjas and archers also stars - walk over them. In the last garden, break the chests with the green bottle '
      + '(a potion: half of your health) and the barrels with stars in the wood; a rest of the potion or of the stars stays on the ground. '
      + 'Bare hands: hold Attack for a row - left fist, right fist, two palms, elbow; then backfist, right fist, hook, uppercut. '
      + 'Kick (with each weapon): front, roundhouse, side, crescent, axe '
      + 'and back kick in turn; in the air a flying kick. Crouch and kick: a low sweep that takes the legs away. The enemy falls, '
      + 'lies and gets up again - hit it on the ground (a kick goes down from above). The brute only staggers, the shogun stands, '
      + 'and who just got up stands firm for 4 seconds. A sweep that hits nobody makes you slow. '
      + 'Crouch to crawl below low beams. Hide: no enemy sees you for 15 seconds; you can do it again after 5 minutes. '
      + 'Brawlers block bare hands and some straight kicks - use round kicks or a weapon. Ninjas step aside and duck: a spin, a '
      + 'thrust, a strike out of a run, a sweep, an uppercut or a back kick catches them. '
      + 'Score: a kill gives more points when it takes fewer hits. Villagers are peaceful: each hit on them costs points, a dead '
      + 'villager costs many. When all enemies are down, a door opens - go through it to the next place.';
    const credits = document.createElement('p');
    credits.className = 'help-credits';
    credits.append('Motion data: Open Motion Project by ACCAD/The Ohio State University, ', link('CC BY 3.0', LICENSE),
      ', modified. Get-up motions: ',
      'CMU Graphics Lab Motion Capture Database (mocap.cs.cmu.edu), modified. Sound recordings (CC0): Joseph Sardin, BigSoundBank.com; ',
      'Kenney, kenney.nl. ');
    const list = link('Listen to all sounds', '?scene=sounds');
    credits.append(list, '.');
    box.append(title, intro, this.rows, this.status, tips, credits, footer);
    this.panel.append(box);
    this.panel.addEventListener('click', (e) => {
      if (e.target instanceof HTMLButtonElement) this.onClick();
    });
    this.panel.addEventListener('mousedown', (e) => {
      if (e.target === this.panel) this.toggle(false);
    });
    parent.append(this.button, this.panel);
    // Capture phase: a key that is being set must not reach the game.
    window.addEventListener('keydown', (e) => this.onKey(e), true);
    this.render();
  }

  get open(): boolean {
    return this.isOpen;
  }

  setVisible(visible: boolean): void {
    this.button.style.display = visible ? '' : 'none';
  }

  toggle(open = !this.isOpen): void {
    if (open === this.isOpen) return;
    this.isOpen = open;
    this.waiting = undefined;
    this.panel.hidden = !open;
    if (!open && document.activeElement instanceof HTMLElement) document.activeElement.blur();
    if (open && document.pointerLockElement) document.exitPointerLock();
    this.render();
    this.onToggle(open);
  }

  private action(text: string, run: () => void): HTMLButtonElement {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'help-action';
    b.textContent = text;
    b.addEventListener('click', run);
    return b;
  }

  /** Three sliders and a button. They are made one time: a new one in the middle of a pull would let the slider go. */
  private buildSoundRow(): void {
    this.soundRow.className = 'help-sound';
    for (const [name, text] of VOLUMES) {
      const label = document.createElement('label');
      const input = document.createElement('input');
      Object.assign(input, { type: 'range', min: '0', max: '100', step: '5' });
      input.dataset.volume = name;
      const value = document.createElement('output');
      const change = (done: boolean) => (): void => {
        // A pull at a slider also ends the mute: the player wants to hear it.
        this.sound = { ...this.sound, [name]: Number(input.value) / 100, muted: false };
        this.showSound();
        this.onSound(this.sound, done);
      };
      input.addEventListener('input', change(false));
      input.addEventListener('change', change(true));
      label.append(text, input, value);
      this.sliders.set(name, { input, value });
      this.soundRow.append(label);
    }
    this.mute.type = 'button';
    this.mute.className = 'help-key';
    this.mute.dataset.action = 'mute';
    this.mute.addEventListener('click', () => this.toggleMute());
    this.soundRow.append(this.mute);
    this.showSound();
  }

  /** Sound off or on again. Returns true when it is off now. */
  toggleMute(): boolean {
    this.sound = { ...this.sound, muted: !this.sound.muted };
    this.showSound();
    this.onSound(this.sound, true);
    return this.sound.muted;
  }

  private showSound(): void {
    for (const [name, { input, value }] of this.sliders) {
      const percent = String(Math.round(this.sound[name] * 100));
      input.value = percent;
      value.textContent = `${percent} %`;
    }
    this.mute.textContent = this.sound.muted ? 'Sound is off' : 'Sound is on';
    this.mute.classList.toggle('selected', !this.sound.muted);
    this.mute.setAttribute('aria-pressed', String(!this.sound.muted));
    this.soundRow.classList.toggle('muted', this.sound.muted);
  }

  /** Last row of the group "game": one button for each picture quality. */
  private qualityRow(): HTMLDivElement {
    const row = document.createElement('div');
    row.className = 'help-row help-quality';
    const label = document.createElement('span');
    label.className = 'help-label';
    label.textContent = 'Picture quality';
    row.append(label);
    for (const name of QUALITY_NAMES) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'help-key';
      b.dataset.quality = name;
      b.classList.toggle('selected', name === this.quality);
      b.setAttribute('aria-pressed', String(name === this.quality));
      b.textContent = name[0]!.toUpperCase() + name.slice(1);
      b.addEventListener('click', () => {
        if (name === this.quality) return;
        this.quality = name;
        this.render();
        this.onQuality(name);
      });
      row.append(b);
    }
    return row;
  }

  private onKey(e: KeyboardEvent): void {
    if (!this.isOpen) return;
    if (this.waiting) {
      e.preventDefault();
      e.stopPropagation();
      // The Enter that selected the button is still down.
      if (e.repeat) return;
      const { command, slot } = this.waiting;
      this.waiting = undefined;
      if (e.code === 'Backspace') this.bindings.set(command, slot, '');
      else if (!RESERVED_KEYS.includes(e.code)) this.bindings.set(command, slot, e.code);
      this.render();
      return;
    }
    if (e.code === 'Escape') {
      e.preventDefault();
      this.toggle(false);
    }
  }

  private render(): void {
    this.button.textContent = `${this.bindings.hint('help')}  HELP`;
    this.button.title = 'Keys and settings';
    this.rows.replaceChildren();
    let group = '';
    for (const info of COMMANDS) {
      if (info.group !== group) {
        group = info.group;
        const head = document.createElement('div');
        head.className = 'help-group';
        head.textContent = group.toUpperCase();
        this.rows.append(head);
      }
      const row = document.createElement('div');
      row.className = 'help-row';
      const label = document.createElement('span');
      label.className = 'help-label';
      label.textContent = info.label;
      row.append(label);
      const keys = this.bindings.keys(info.id);
      for (const slot of [0, 1] as const) {
        const cap = document.createElement('button');
        cap.type = 'button';
        cap.className = 'help-key';
        cap.dataset.command = info.id;
        cap.dataset.slot = String(slot);
        const waiting = this.waiting?.command === info.id && this.waiting.slot === slot;
        cap.classList.toggle('waiting', waiting);
        cap.classList.toggle('empty', keys[slot] === '');
        cap.textContent = waiting ? 'press a key' : keyLabel(keys[slot]);
        cap.addEventListener('click', () => {
          this.waiting = waiting ? undefined : { command: info.id, slot };
          this.render();
        });
        row.append(cap);
      }
      this.rows.append(row);
    }
    this.rows.append(this.qualityRow());
    const head = document.createElement('div');
    head.className = 'help-group';
    head.textContent = 'SOUND';
    this.rows.append(head, this.soundRow);
    const missing = COMMANDS.filter((c) => this.bindings.keys(c.id).every((k) => k === ''));
    this.status.textContent = this.waiting
      ? 'Press the new key. Escape = no change, Backspace = remove the key.'
      : missing.length > 0 ? `No key: ${missing.map((c) => c.label).join(', ')}` : '';
    this.status.classList.toggle('warn', !this.waiting && missing.length > 0);
  }
}
