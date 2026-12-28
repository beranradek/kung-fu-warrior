/** Per-tick event buffer. Systems push events; the view reads them after the step. Cleared at the start of each tick. */
export class EventBuffer<E> {
  private items: E[] = [];

  push(event: E): void {
    this.items.push(event);
  }

  clear(): void {
    this.items.length = 0;
  }

  get all(): readonly E[] {
    return this.items;
  }
}
