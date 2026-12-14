// Learned ranking. For every query as typed (case kept: R and r are different queries) we keep a decayed pick
// count per candidate, the raw-input row included. The bonus is a smoothed share of those picks:
//
//   bonus = MAX_BONUS · n / (N + PSEUDO)      n: picks of this candidate, N: all picks for this query
//
// PSEUDO keeps a single pick from deciding everything (one pick → a quarter of MAX_BONUS), and DECAY lets recent
// picks outweigh old ones: every new pick for a query first scales that query's older counts down.
// A change to what is stored gets a new key, so an old layout is never read as the new one.
const KEY = 'zerolatex-freq-v1';
const MAX_BONUS = 20;
const PSEUDO = 3;
const DECAY = 0.85;
const PRUNE = 0.05;

export class Freq {
  private data: Record<string, Record<string, number>> = {};

  constructor() {
    try {
      this.data = valid(JSON.parse(localStorage.getItem(KEY) ?? '{}'));
    } catch {
      this.data = {};
    }
  }

  bonus = (q: string, id: string): number => {
    const picks = this.data[q];
    const n = picks?.[id];
    if (!n) return 0;
    let total = 0;
    for (const v of Object.values(picks)) total += v;
    return (MAX_BONUS * n) / (total + PSEUDO);
  };

  bump(q: string, id: string): void {
    const picks = (this.data[q] ??= {});
    for (const [k, v] of Object.entries(picks)) {
      if (v * DECAY < PRUNE) delete picks[k];
      else picks[k] = v * DECAY;
    }
    picks[id] = (picks[id] ?? 0) + 1;
    this.save();
  }

  clear(): void {
    this.data = {};
    this.save();
  }

  /** Number of remembered query → candidate pairs. */
  get size(): number {
    return Object.values(this.data).reduce((n, picks) => n + Object.keys(picks).length, 0);
  }

  private save(): void {
    try {
      localStorage.setItem(KEY, JSON.stringify(this.data));
    } catch {
      /* storage unavailable: keep in memory only */
    }
  }
}

/** What was stored, if it has the shape we write (query → candidate → count); anything else counts as nothing
 * learned, so a damaged value cannot break picking a candidate. */
function valid(v: unknown): Record<string, Record<string, number>> {
  const isObject = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
  if (!isObject(v)) return {};
  for (const picks of Object.values(v))
    if (!isObject(picks) || !Object.values(picks).every(n => typeof n === 'number' && Number.isFinite(n))) return {};
  return v as Record<string, Record<string, number>>;
}
