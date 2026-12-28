export type Entity = number;

/** Typed key of a component store. Create with `defineComponent`. */
export interface ComponentType<T> {
  readonly name: string;
  /** Phantom field - carries the data type only. */
  readonly __type?: T;
}

export function defineComponent<T>(name: string): ComponentType<T> {
  return { name };
}

/**
 * Small entity-component store. Component data are plain serialisable objects.
 * Iteration order is creation order, thus it is deterministic.
 * Entity removal is deferred to `flush()` so that systems can remove entities during iteration.
 */
export class World {
  private nextId = 1;
  private readonly alive = new Set<Entity>();
  private readonly stores = new Map<string, Map<Entity, unknown>>();
  private readonly removed: Entity[] = [];

  create(): Entity {
    const e = this.nextId++;
    this.alive.add(e);
    return e;
  }

  isAlive(e: Entity): boolean {
    return this.alive.has(e);
  }

  /** Marks the entity for removal at the next `flush()`. */
  destroy(e: Entity): void {
    if (this.alive.has(e) && !this.removed.includes(e)) this.removed.push(e);
  }

  /** Applies deferred removals. Returns the removed entities. */
  flush(): Entity[] {
    if (this.removed.length === 0) return [];
    const out = this.removed.splice(0);
    for (const e of out) {
      this.alive.delete(e);
      for (const store of this.stores.values()) store.delete(e);
    }
    return out;
  }

  add<T>(e: Entity, type: ComponentType<T>, data: T): T {
    this.store(type).set(e, data);
    return data;
  }

  remove<T>(e: Entity, type: ComponentType<T>): void {
    this.store(type).delete(e);
  }

  get<T>(e: Entity, type: ComponentType<T>): T | undefined {
    return this.store(type).get(e);
  }

  /** Same as `get`, but throws if the component is absent. */
  need<T>(e: Entity, type: ComponentType<T>): T {
    const c = this.store(type).get(e);
    if (c === undefined) throw new Error(`Entity ${e} has no component ${type.name}`);
    return c;
  }

  has<T>(e: Entity, type: ComponentType<T>): boolean {
    return this.store(type).has(e);
  }

  /** Entities that have the component, with the data. Do not add this component type during iteration. */
  each<T>(type: ComponentType<T>): IterableIterator<[Entity, T]> {
    return this.store(type).entries();
  }

  count<T>(type: ComponentType<T>): number {
    return this.store(type).size;
  }

  /** First entity that has the component, or undefined. */
  first<T>(type: ComponentType<T>): [Entity, T] | undefined {
    for (const entry of this.store(type)) return entry;
    return undefined;
  }

  /** Serialisable copy of all component data, in a stable order. */
  snapshot(): Record<string, Record<string, unknown>> {
    const out: Record<string, Record<string, unknown>> = {};
    for (const name of [...this.stores.keys()].sort()) {
      const entries: Record<string, unknown> = {};
      for (const [e, data] of this.stores.get(name)!) entries[e] = data;
      out[name] = entries;
    }
    return out;
  }

  private store<T>(type: ComponentType<T>): Map<Entity, T> {
    let s = this.stores.get(type.name);
    if (!s) {
      s = new Map();
      this.stores.set(type.name, s);
    }
    return s as Map<Entity, T>;
  }
}
