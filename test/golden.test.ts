// Golden queries: inputs whose top candidates must not regress when the dictionary or scoring changes.
// Run after `npm run dict:build`. Expectations match the inserted template, so they survive id changes.
// Positions count popup rows as shown, the raw-input row included; an option set's row shows as (set:id).
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { candidates, LIST_DEFAULTS, pages } from '../src/core/candidates.ts';
import type { Entry } from '../src/core/types.ts';

const file = new URL('../dict/dist/dict.json', import.meta.url);
const dict: Entry[] = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : [];

// [query, template pattern, must be within the first N rows]
const GOLDEN: [string, RegExp, number][] = [
  ['genhao', /^\\sqrt\{#0\}$/, 1],
  ['gh', /^\\sqrt\{#0\}$/, 1],
  ['kaifang', /^\\sqrt\{#0\}$/, 3],
  ['sqrt', /^\\sqrt\{#0\}$/, 1],
  ['sqtr', /^\\sqrt\{#0\}$/, 3],
  ['根号', /^\\sqrt\{#0\}$/, 1],
  ['pf', /^#@\^\{?2\}?$/, 1],
  ['pingfang', /^#@\^\{?2\}?$/, 1],
  ['square', /^#@\^\{?2\}?$/, 3],
  ['fs', /^\\frac\{#0\}\{#\?\}$/, 1],
  ['fenshu', /^\\frac\{#0\}\{#\?\}$/, 1],
  ['a', /^\\alpha$/, 2],
  ['alpha', /^\\alpha$/, 1],
  ['G', /^\\Gamma$/, 2],
  ['g', /^\\gamma$/, 2],
  ['n', /^\\nu$/, 2],
  ['d', /^\\delta$/, 2],
  ['R', /^\\mathbb\{R\}$/, 2], // standard form, not MathLive's \R
  ['N', /^\\mathbb\{N\}$/, 3],
  ['shishuji', /^\\mathbb\{R\}$/, 1],
  ['jifen', /^\\int$/, 1],
  ['jf', /^\\int$/, 3],
  ['qiuhe', /^\\sum/, 1],
  ['qh', /^\\sum/, 3],
  ['wuqiong', /^\\infty$/, 1],
  ['infty', /^\\infty$/, 1],
  ['leq', /^\\leq$/, 1],
  ['le', /^\\leq$/, 1],
  ['xydy', /^\\leq$/, 1],
  ['小于等于', /^\\leq$/, 1],
  ['ne', /^\\neq$/, 1],
  ['budengyu', /^\\neq$/, 1],
  ['pd', /^\\partial$/, 3],
  ['nabla', /^\\nabla$/, 1],
  ['jixian', /^\\lim/, 1],
  ['juzhen', /^\(set:g:matrix\)$/, 1],
  ['bmatrix', /^\\begin\{bmatrix\}/, 1],
  ['fangkuohaojuzhen', /^\\begin\{bmatrix\}/, 1],
  ['kuohao', /^\(set:g:brackets\)$/, 1],
  ['yuankuohao', /^\\left\(/, 1],
  ['jueduizhi', /^\\left\|/, 3],
  ['xiangliang', /^\\(vec|mathbf|boldsymbol|overrightarrow)\{#0\}$/, 3],
];

describe.skipIf(!dict.length)('golden queries', () => {
  for (const [q, pattern, within] of GOLDEN) {
    it(`${q} → ${pattern.source} in top ${within}`, () => {
      const top = rows(q).slice(0, within);
      expect(top.some(t => pattern.test(t)), `got ${JSON.stringify(top)}`).toBe(true);
    });
  }
});

const label = (c: ReturnType<typeof candidates>[number]) => (c.raw ? RAW : c.entry.children ? `(set:${c.entry.id})` : c.entry.latex);
const rows = (q: string) => candidates(dict, q).map(label);
const RAW = '(raw)';

describe.skipIf(!dict.length)('popup rows', () => {
  it('a lone letter lists raw input first', () => {
    for (const q of ['x', 'a', 'R', 'w']) expect(rows(q)[0], q).toBe(RAW);
  });
  it('a lone letter shows same-case Greek and literal matches only', () => {
    expect(rows('x')).toContain('\\xi');
    expect(rows('g')).not.toContain('\\Gamma');
    expect(rows('r')).not.toContain('\\mathbb{R}');
    expect(rows('T').some(t => t.includes('\\mathrm{T}'))).toBe(true);
  });
  it('a lone letter also shows entries that have it as a keyword, in either case', () => {
    expect(rows('x')).toContain('\\times');
    expect(rows('X')).toContain('\\times');
  });
  it('raw input outranks weak matches', () => {
    expect(rows('abc')[0]).toBe(RAW);
  });
  it('page 1 shows at most `max` dictionary rows', () => {
    for (const q of ['s', 'jt', 'jiantou', 'arrow']) expect(rows(q).filter(r => r !== RAW).length).toBeLessThanOrEqual(LIST_DEFAULTS.max);
  });
  it('later pages hold the rest, pageSize rows each, without repeating page-1 rows', () => {
    const all = pages(dict, 'jiantou');
    expect(all.length).toBeGreaterThan(2);
    for (const p of all.slice(1, -1)) expect(p.length).toBe(LIST_DEFAULTS.pageSize);
    const ids = all.flat().flatMap(c => (c.raw ? [] : [c.entry.id]));
    expect(new Set(ids).size).toBe(ids.length);
  });
});
