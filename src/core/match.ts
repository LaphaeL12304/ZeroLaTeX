import { unpadded } from './affixes.ts';
import type { Entry, Key, Ranked } from './types.ts';

/** Points off a match found only after dropping an empty affix from the query (求和号 → 求和). */
const PADDED = 6;
/** Points off a whole name typed with a short tail after it (正弦值 → 正弦, zhengxianzhi → zhengxian). */
const TAILED = 14;

/**
 * The query without a short tail: one Chinese character, or up to three letters (about one pinyin syllable), as long
 * as what is left is still a real name (2 characters, 4 letters). Only an exact name match counts for these.
 */
export function untailed(q: string): string[] {
  if (CJK.test(q)) {
    const chars = [...q];
    return chars.length >= 3 ? [chars.slice(0, -1).join('')] : [];
  }
  const out: string[] = [];
  for (let t = 1; t <= 3 && q.length - t >= 4; t++) out.push(q.slice(0, -t));
  return out;
}

export const CJK = /[㐀-鿿]/;

interface UnitHit {
  /** Units typed in full. */
  full: number;
  /** Units touched by the query. */
  used: number;
}

/**
 * Match the query against units[start..] where every unit may be typed as any non-empty prefix:
 * pf, pingf, pfang, pingfang all match [ping, fang]. The whole query must be consumed.
 */
export function unitMatch(q: string, units: string[], start: number): UnitHit | null {
  const go = (p: number, i: number): UnitHit | null => {
    if (p === q.length) return { full: 0, used: i - start };
    if (i >= units.length) return null;
    const u = units[i];
    let best: UnitHit | null = null;
    for (let k = Math.min(u.length, q.length - p); k >= 1; k--) {
      if (!q.startsWith(u.slice(0, k), p)) continue;
      const r = go(p + k, i + 1);
      if (!r) continue;
      const c = { full: r.full + (k === u.length ? 1 : 0), used: r.used };
      if (!best || c.full > best.full) best = c;
    }
    return best;
  };
  return go(0, start);
}

export function isSubseq(q: string, s: string): boolean {
  let i = 0;
  for (const ch of s) if (ch === q[i]) i++;
  return i >= q.length;
}

/** Edit distance where swapping two neighbours costs 1 (sqtr → sqrt). */
export function osa(a: string, b: string): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array<number>(b.length).fill(0)]);
  for (let j = 0; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[a.length][b.length];
}

/** Score one key against a lower-cased query; 0 means no match, 100 is an exact match. */
export function scoreKey(q: string, key: Key): number {
  if (CJK.test(q)) {
    if (!key.zh) return 0;
    if (key.zh === q) return 100;
    if (key.zh.startsWith(q)) return 80 + (15 * q.length) / key.zh.length;
    if (key.zh.includes(q)) return 60 + (15 * q.length) / key.zh.length;
    if (q.length < 2) return 0;
    const cov = Math.min(1, q.length / key.zh.length);
    if (isSubseq(q, key.zh)) return 50 + 15 * cov; // characters in order with gaps: 大交集 → 大号交集
    const chars = [...key.zh];
    if ([...q].every(c => chars.includes(c))) return 45 + 15 * cov; // same characters, other order: 双左箭头 → 左双箭头
    return 0;
  }
  const units = key.units;
  const joined = units.join('');
  if (!joined) return 0;
  if (q === joined) return 100;
  const cov = Math.min(1, q.length / joined.length);
  // The larger the share of units the query touches, the better: pf touches 2/2 of [ping, fang] but 2/3 of [ping, fang, gen].
  const m0 = unitMatch(q, units, 0);
  // English phrases typed by their initials alone (abc → "angle brackets comma") are rarely meant: below raw input.
  if (m0 && key.lang === 'en' && units.length > 1 && q.length === m0.used) return 62 + (8 * m0.used) / units.length;
  if (m0) return 75 + 10 * cov + (8 * m0.used) / units.length + 2 * m0.full;
  for (let s = 1; s < units.length; s++) {
    const m = unitMatch(q, units, s);
    if (m) return 55 + 10 * cov + (8 * m.used) / units.length + 2 * m.full; // starts mid-word: fang → ping fang
  }
  // Chinese names shortened by one inner syllable: dyj → 大圆(圈)加. Every remaining syllable must be typed.
  if (key.lang === 'zh-Hans' && units.length >= 3 && q.length >= 2) {
    for (let k = 1; k < units.length - 1; k++) {
      const rest = units.filter((_, i) => i !== k);
      const m = unitMatch(q, rest, 0);
      if (m && m.used === rest.length) return 48 + 10 * cov + 2 * m.full;
    }
  }
  if (q.length >= 3 && q[0] === joined[0] && isSubseq(q, joined)) return 40 + 10 * cov; // skipped letters: sqt → sqrt
  if (
    q.length >= 4 &&
    ((Math.abs(q.length - joined.length) <= 1 && osa(q, joined) <= 1) || osa(q, joined.slice(0, q.length)) <= 1)
  )
    return 35 + 10 * cov; // one typo
  return 0;
}

/** True when the query covers the whole word: all its characters, or every syllable/word (fully or by initials). */
export function wholeWord(q: string, key: Key): boolean {
  if (CJK.test(q)) return key.zh === q;
  return unitMatch(q, key.units, 0)?.used === key.units.length;
}

export interface RankOptions {
  /** Extra score from learned usage (query → entry). */
  bonus?: (q: string, id: string) => number;
  limit?: number;
}

export function rank(entries: Entry[], input: string, opts: RankOptions = {}): Ranked[] {
  const q = input.toLowerCase();
  const upperQ = /^[A-Z]/.test(input);
  const bare = unpadded(q);
  const cut = untailed(q);
  const out: Ranked[] = [];
  for (const e of entries) {
    let base = 0;
    let keyBonus = 0;
    let hit: Key | null = null;
    for (const k of e.keys) {
      let s = scoreKey(q, k);
      for (const b of bare) {
        const t = scoreKey(b, k); // a long form typed out (qiuhehao, duishuhanshu): match it as its core, a bit lower
        if (t >= 75 && t - PADDED > s) s = t - PADDED;
      }
      if (s < 100 - TAILED && cut.length && cut.some(c => (CJK.test(c) ? k.zh === c : k.units.join('') === c))) s = 100 - TAILED;
      if (!s) continue;
      const b = k.boost && wholeWord(q, k) ? k.boost : 0;
      if (s + b > base + keyBonus) {
        base = s;
        keyBonus = b;
        hit = k;
      }
    }
    if (!hit) continue;
    let adj = keyBonus + e.prior * 1.5;
    // Gamma → \Gamma, gamma → \gamma (single letters are ordered in candidates.ts)
    if (e.caseHint === 'upper') adj += upperQ ? 8 : -8;
    else if (e.caseHint === 'lower' && upperQ) adj -= 4;
    if (opts.bonus) adj += opts.bonus(input, e.id); // learned per query as typed, so R and r stay apart
    out.push({ entry: e, hit: hit.label, base, score: base + adj });
  }
  out.sort((a, b) => b.score - a.score);
  return opts.limit ? out.slice(0, opts.limit) : out;
}
