// Per-item results of a model step. Batches are only for throughput: each item's answer is kept under its own key,
// so adding entries later sends only the new items and never re-judges old ones in a different batch. A step's
// `version` names its prompt; changing the prompt means bumping the version, which re-runs the step for every item.
import fs from 'node:fs';
import path from 'node:path';
import { chunk, pMap } from './deepseek.ts';

export class Store<T> {
  private items: Record<string, T>;
  readonly file: string;
  readonly version: string;
  constructor(file: string, version: string) {
    this.file = file;
    this.version = version;
    const raw = fs.existsSync(file) ? (JSON.parse(fs.readFileSync(file, 'utf8')) as { version?: string; items?: Record<string, T> }) : {};
    this.items = raw.version === version ? (raw.items ?? {}) : {};
  }
  get(key: string): T | undefined {
    return this.items[key];
  }
  has(key: string): boolean {
    return key in this.items;
  }
  set(key: string, value: T) {
    this.items[key] = value;
  }
  delete(key: string) {
    delete this.items[key];
  }
  keys(): string[] {
    return Object.keys(this.items);
  }
  save() {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const items = Object.fromEntries(Object.entries(this.items).sort(([a], [b]) => a.localeCompare(b)));
    fs.writeFileSync(this.file, JSON.stringify({ version: this.version, items }, null, 1) + '\n');
  }
}

/**
 * Ask the model about every item the store lacks, `size` items per request. `ask` returns the answers it got, by
 * key; items it skipped stay missing and are asked again next run. Returns how many items were answered.
 */
export async function fillStore<I, T>(
  store: Store<T>,
  items: I[],
  key: (item: I) => string,
  size: number,
  ask: (batch: I[]) => Promise<Map<string, T>>,
): Promise<{ asked: number; answered: number }> {
  const todo = items.filter(i => !store.has(key(i)));
  let answered = 0;
  if (!todo.length) return { asked: 0, answered };
  const results = await pMap(chunk(todo, size), async b => {
    const got = await ask(b);
    for (const i of b) {
      const k = key(i);
      if (got.has(k)) {
        store.set(k, got.get(k)!);
        answered++;
      }
    }
  });
  for (const r of results) if (r instanceof Error) console.error(`  ${r.message}`);
  store.save();
  return { asked: todo.length, answered };
}

/**
 * Forget the answers about entries that changed since they were asked (a new template or display name), so they are
 * asked again. `fingerprints` maps each entry id to a string describing what the answer depended on; the last seen
 * fingerprints are kept next to the store. Entries seen for the first time are taken as current.
 */
export function forgetChanged<T>(store: Store<T>, fingerprints: Map<string, string>, keyOf: (id: string) => string[] = id => [id]): string[] {
  const file = store.file.replace(/\.json$/, '.fingerprints.json');
  const seen = fs.existsSync(file) ? (JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, string>) : {};
  const changed: string[] = [];
  for (const [id, fp] of fingerprints) {
    if (seen[id] !== undefined && seen[id] !== fp) {
      for (const k of keyOf(id)) store.delete(k);
      changed.push(id);
    }
    seen[id] = fp;
  }
  if (changed.length) store.save(); // forget first, so a failed run cannot leave old answers behind new fingerprints
  fs.writeFileSync(file, JSON.stringify(seen, null, 1) + '\n');
  return changed;
}
