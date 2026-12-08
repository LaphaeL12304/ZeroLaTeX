// What the popup shows for a typed query, page by page: dictionary candidates plus the raw-input row.
import { rank } from './match.ts';
import type { Entry, Ranked } from './types.ts';

/** Id under which commits of the raw input are learned. */
export const RAW_ID = '⏎';

export type Candidate = ({ raw: false } & Ranked) | { raw: true; score: number };

export interface ListOptions {
  /** Learned bonus for (query, id); the raw row uses RAW_ID. */
  bonus?: (q: string, id: string) => number;
  /** Page 1 shows at least this many dictionary candidates (when there are that many)… */
  min?: number;
  /** …and never more than this many. */
  max?: number;
  /** Past `min`, a page-1 candidate is shown only if it is within this many points of the best one. */
  gap?: number;
  /** Score of the raw row for queries longer than one letter: weaker matches rank below it. */
  rawScore?: number;
  /** Rows per page from page 2 on. */
  pageSize?: number;
}

export const LIST_DEFAULTS = { min: 3, max: 6, gap: 20, rawScore: 85, pageSize: 6 };

/** \alpha → "alpha", \varPhi → "Phi"; other templates → "". */
const greekName = (latex: string): string => latex.match(/^\\(?:var)?([a-zA-Z]+)$/)?.[1] ?? '';

/** Letters a template actually puts into the formula: \mathbb{R} → "R", \mathrm{d}#0 → "d", \c{#0} → "". */
const literalLetters = (latex: string): string => latex.replace(/\\[a-zA-Z]+|#[0-9@?]/g, '').replace(/[^a-zA-Z]/g, '');

/**
 * All popup pages. Page 1 holds the best few candidates and the raw-input row; the pages after it list
 * everything else that matched, `pageSize` rows each.
 *
 * Option sets (entries with `children`) fold on page 1: an entry whose own match is no better than a matched
 * set's (juzhen: the 矩阵 set matches exactly, 方括号矩阵 only mid-word) is shown inside that set's row, which
 * ranks by the best of itself and what it took in. A more specific query (bmatrix, fangkuohaojuzhen) matches
 * the entry better than the set, so the entry gets its own row. From page 2 on, sets and entries are peers.
 */
export function pages(entries: Entry[], input: string, opts: ListOptions = {}): Candidate[][] {
  const { min, max, gap, rawScore, pageSize } = { ...LIST_DEFAULTS, ...opts };
  const bonus = opts.bonus ?? (() => 0);
  const ranked = rank(entries, input, { bonus });

  let first: Ranked[];
  let rawScoreNow = rawScore + bonus(input, RAW_ID);
  if (/^[a-zA-Z]$/.test(input)) {
    // A lone letter is usually a variable. Raw input comes first, then Greek letters whose command name starts
    // with it in the same case (a → α, e → ε ϵ η, G → Γ), then entries whose template contains that very letter
    // (R → ℝ, T → ᵀ), then entries that have the letter itself as a keyword (x → ×). Matches through longer
    // keywords (x → 希腊字母, j → 角度) wait for page 2.
    const greek = ranked.filter(r => r.entry.cat === 'greek' && greekName(r.entry.latex).startsWith(input));
    const literal = ranked.filter(
      r => r.base === 100 && !greek.includes(r) && literalLetters(r.entry.latex).includes(input),
    );
    const lower = input.toLowerCase();
    const keyword = ranked.filter(
      r =>
        r.base === 100 &&
        !greek.includes(r) &&
        !literal.includes(r) &&
        // an entry that prints the letter follows the same-case rule above (r does not bring ℝ)
        !literalLetters(r.entry.latex).toLowerCase().includes(lower) &&
        r.entry.keys.some(k => k.lang !== 'zh-Hans' && k.units.length === 1 && k.units[0] === lower),
    );
    first = cut([...greek, ...literal, ...keyword], min, max, gap);
    rawScoreNow = Infinity;
  } else {
    first = cut(foldSets(ranked), min, max, gap);
  }

  const page1: Candidate[] = first.map(r => ({ raw: false as const, ...r }));
  const raw = { raw: true as const, score: rawScoreNow };
  const at = page1.findIndex(c => c.score < raw.score);
  page1.splice(at < 0 ? page1.length : at, 0, raw);

  const onPage1 = new Set(first.map(r => r.entry.id));
  const rest = ranked.filter(r => !onPage1.has(r.entry.id)).map(r => ({ raw: false as const, ...r }));
  const out: Candidate[][] = [page1];
  for (let i = 0; i < rest.length; i += pageSize) out.push(rest.slice(i, i + pageSize));
  return out;
}

/** Page 1 only. */
export const candidates = (entries: Entry[], input: string, opts: ListOptions = {}): Candidate[] =>
  pages(entries, input, opts)[0];

function foldSets(ranked: Ranked[]): Ranked[] {
  const byId = new Map(ranked.map(r => [r.entry.id, r]));
  const absorbed = new Set<string>();
  const lifted = new Map<string, number>();
  for (const set of ranked) {
    if (!set.entry.children) continue;
    let best = set.score;
    for (const id of set.entry.children) {
      const child = byId.get(id);
      if (!child || child.base > set.base) continue;
      absorbed.add(id);
      best = Math.max(best, child.score);
    }
    lifted.set(set.entry.id, best);
  }
  return ranked
    .filter(r => !absorbed.has(r.entry.id))
    .map(r => (lifted.has(r.entry.id) ? { ...r, score: lifted.get(r.entry.id)! } : r))
    .sort((a, b) => b.score - a.score);
}

/** Keep the first `min`, then only those close enough to the best score, at most `max`. */
function cut(list: Ranked[], min: number, max: number, gap: number): Ranked[] {
  const best = Math.max(...list.map(r => r.score));
  return list.filter((r, i) => i < max && (i < min || best - r.score <= gap));
}
