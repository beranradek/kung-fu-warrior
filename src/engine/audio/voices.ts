/** A sound that wants to play. */
export interface VoiceRequest {
  key: string;
  /** Who keeps its voice when all are in use: the higher one. */
  priority: number;
  /** Level at the ear, 0..1: of two with the same priority the louder one stays. */
  level: number;
  /** Most voices with this key at one time. */
  max: number;
  /** Seconds that it sounds. */
  seconds: number;
}

interface Held<T> extends VoiceRequest { start: number; end: number; voice: T }

/**
 * Decides which sounds play when there are more of them than voices. It knows no Web Audio: `voice` is what the owner gives to a
 * voice, and `stop` gets it back when another sound takes its place.
 */
export class VoiceTable<T> {
  private held: Held<T>[] = [];
  private readonly limit: number;
  private readonly stop: (voice: T) => void;

  constructor(limit: number, stop: (voice: T) => void) {
    this.limit = limit;
    this.stop = stop;
  }

  /** Voices that sound at the time `now`. */
  count(now: number): number {
    this.held = this.held.filter((v) => v.end > now);
    return this.held.length;
  }

  /** Starts a sound with `start`, or returns false: all voices have more important sounds. */
  play(request: VoiceRequest, now: number, start: () => T): boolean {
    this.count(now);
    const same = this.held.filter((v) => v.key === request.key);
    let victim: Held<T> | undefined;
    if (same.length >= request.max) {
      // A new blow is more important than the end of an old one, but not when it is far away and the old one is near.
      victim = same.reduce((a, b) => (b.start < a.start ? b : a));
      if (victim.level > request.level * 4) return false;
    } else if (this.held.length >= this.limit) {
      victim = this.held.reduce((a, b) => (b.priority < a.priority || (b.priority === a.priority && b.level < a.level) ? b : a));
      if (victim.priority > request.priority || (victim.priority === request.priority && victim.level > request.level)) return false;
    }
    if (victim) {
      this.held.splice(this.held.indexOf(victim), 1);
      this.stop(victim.voice);
    }
    this.held.push({ ...request, start: now, end: now + request.seconds, voice: start() });
    return true;
  }
}
