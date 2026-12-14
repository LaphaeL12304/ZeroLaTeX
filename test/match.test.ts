import { describe, expect, it } from 'vitest';
import { osa, rank, scoreKey, unitMatch, withinOneEdit } from '../src/core/match.ts';
import { templateFor } from '../src/core/template.ts';
import type { Entry, Key } from '../src/core/types.ts';

const py = (word: string, units: string): Key => ({ label: word, lang: 'zh-Hans', zh: word, units: units.split(' ') });
const enKey = (phrase: string): Key => ({ label: phrase, lang: 'en', units: phrase.split(' ') });

describe('unitMatch', () => {
  it('accepts any prefix of each syllable', () => {
    for (const q of ['pf', 'pingf', 'pfang', 'pingfang']) expect(unitMatch(q, ['ping', 'fang'], 0)).not.toBeNull();
    expect(unitMatch('pingfang', ['ping', 'fang'], 0)).toEqual({ full: 2, used: 2 });
    expect(unitMatch('pf', ['ping', 'fang', 'gen'], 0)).toEqual({ full: 0, used: 2 });
  });
  it('must consume the whole query', () => {
    expect(unitMatch('pfx', ['ping', 'fang'], 0)).toBeNull();
  });
  it('can start mid-word', () => {
    expect(unitMatch('fang', ['ping', 'fang'], 1)).toEqual({ full: 1, used: 1 });
  });
});

describe('scoreKey', () => {
  it('ranks exact > initials > mid-word > typo', () => {
    const k = py('平方', 'ping fang');
    const exact = scoreKey('pingfang', k);
    const abbr = scoreKey('pf', k);
    const mid = scoreKey('fang', k);
    expect(exact).toBe(100);
    expect(abbr).toBeLessThan(exact);
    expect(mid).toBeLessThan(abbr);
    expect(scoreKey('sqtr', enKey('sqrt'))).toBeGreaterThan(0);
    expect(scoreKey('sqtr', enKey('sqrt'))).toBeLessThan(mid);
  });
  it('matches typed Chinese against the word', () => {
    expect(scoreKey('根号', py('根号', 'gen hao'))).toBe(100);
    expect(scoreKey('根', py('根号', 'gen hao'))).toBeGreaterThan(80);
    expect(scoreKey('根号', enKey('root'))).toBe(0);
  });
  it('prefers a key whose syllables are all touched', () => {
    expect(scoreKey('pf', py('平方', 'ping fang'))).toBeGreaterThan(scoreKey('pf', py('平方根', 'ping fang gen')));
  });
});

describe('osa', () => {
  it('counts a swap as one edit', () => {
    expect(osa('sqtr', 'sqrt')).toBe(1);
    expect(osa('abc', 'abc')).toBe(0);
  });
});

describe('rank', () => {
  const entry = (id: string, cmd: string, caseHint?: Entry['caseHint']): Entry => ({
    id,
    latex: `\\${cmd}`,
    cat: 'greek',
    prior: 3,
    caseHint,
    names: { en: cmd },
    keys: [{ label: `\\${cmd}`, lang: 'cmd', units: [cmd.toLowerCase()] }],
  });
  const dict = [entry('gamma', 'gamma', 'lower'), entry('Gamma', 'Gamma', 'upper')];
  it('uses the case of the first letter for case pairs', () => {
    expect(rank(dict, 'g')[0].entry.id).toBe('gamma');
    expect(rank(dict, 'G')[0].entry.id).toBe('Gamma');
  });
  it('applies the learned bonus', () => {
    expect(rank(dict, 'g', { bonus: (_q, id) => (id === 'Gamma' ? 50 : 0) })[0].entry.id).toBe('Gamma');
  });
});

describe('templateFor', () => {
  it('wraps a non-atomic selection in parentheses for postfix templates', () => {
    expect(templateFor('#@^{2}', 'a+b')).toBe('\\left(#@\\right)^{2}');
    expect(templateFor('#@^{2}', 'x')).toBe('#@^{2}');
    expect(templateFor('\\int', 'f')).toBe('\\int#0');
    expect(templateFor('\\sqrt{#0}', '')).toBe('\\sqrt{#0}');
  });
  it('leaves things that are already one piece alone', () => {
    const T = '#@^{\\mathrm{T}}';
    for (const sel of [
      '\\begin{pmatrix}1&2\\\\3&4\\end{pmatrix}',
      '\\begin{bmatrix}a\\\\b\\end{bmatrix}',
      '\\left[\\begin{array}{cc|c}1&2&3\\end{array}\\right]',
      '\\mathbf{A}',
      '\\hat{x}',
      'A_1',
      'x_{ij}',
      '\\alpha',
      '12',
    ])
      expect(templateFor(T, sel)).toBe(T);
  });
  it('still groups what is not one piece', () => {
    expect(templateFor('#@^{-1}', 'AB')).toBe('\\left(#@\\right)^{-1}');
    expect(templateFor('#@^{2}', 'x^2')).toBe('\\left(#@\\right)^{2}');
    expect(templateFor('#@^{2}', '\\frac{a}{b}')).toBe('\\left(#@\\right)^{2}');
    expect(templateFor('#@^{2}', '\\begin{matrix}1&2\\end{matrix}')).toBe('\\left(#@\\right)^{2}');
    const AB = '\\begin{pmatrix}1\\end{pmatrix}+\\begin{pmatrix}2\\end{pmatrix}';
    expect(templateFor('#@^{\\mathrm{T}}', AB)).toBe('\\left(#@\\right)^{\\mathrm{T}}');
    expect(templateFor('#@^{2}', '\\left(a\\right)+\\left(b\\right)')).toBe('\\left(#@\\right)^{2}');
    expect(templateFor('#@^{2}', '\\left(a+\\left(b\\right)\\right)')).toBe('#@^{2}');
  });
});

describe('withinOneEdit', () => {
  it('agrees with the edit distance table on every pair of short strings', () => {
    // All strings of length 0–4 over a 3-letter alphabet: every kind of edit, at every position, with repeats.
    const words = [''];
    for (let n = 1; n <= 4; n++) for (const w of words.filter(x => x.length === n - 1)) for (const c of 'abc') words.push(w + c);
    for (const a of words) for (const b of words) expect(withinOneEdit(a, b), `${a} / ${b}`).toBe(osa(a, b) <= 1);
  });
});
