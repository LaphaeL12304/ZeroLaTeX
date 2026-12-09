import { describe, expect, it } from 'vitest';
import { alignLine, firstRelation, leadingRelation, linesLatex, newCell } from '../src/core/align.ts';

describe('firstRelation', () => {
  it('finds the first top-level relation', () => {
    expect(firstRelation('a=b=c')).toBe(1);
    expect(firstRelation('x\\le 1')).toBe(1);
    expect(firstRelation('f\\to g')).toBe(1);
    expect(firstRelation('x:=1')).toBe(1); // the colon, so ":=" stays together
  });
  it('ignores relations inside braces, \\left…\\right and environments', () => {
    expect(firstRelation('\\frac{a=b}{c}+d')).toBe(-1);
    expect(firstRelation('\\left(a=b\\right)=c')).toBe('\\left(a=b\\right)'.length);
    expect(firstRelation('\\begin{cases}x=1\\end{cases}')).toBe(-1);
    expect(firstRelation('a\\\\b')).toBe(-1); // a row break is not a relation
  });
});

describe('alignLine / linesLatex', () => {
  it('puts the alignment point before the relation, or at the start', () => {
    expect(alignLine('a=b')).toBe('a&=b');
    expect(alignLine('=c')).toBe('&=c');
    expect(alignLine('+c')).toBe('&+c');
  });
  it('writes a block in each alignment', () => {
    expect(linesLatex(['a=b', '=c'], 'relation')).toBe('\\begin{aligned}a&=b\\\\&=c\\end{aligned}');
    expect(linesLatex(['a=b', 'c'], 'left')).toBe('\\begin{aligned}&a=b\\\\&c\\end{aligned}');
    expect(linesLatex(['a=b', 'c'], 'center')).toBe('\\begin{gathered}a=b\\\\c\\end{gathered}');
  });
});

describe('new rows', () => {
  it('reads the relation a cell starts with', () => {
    expect(leadingRelation('=b')).toBe('=');
    expect(leadingRelation(' \\le 2')).toBe('\\le');
    expect(leadingRelation(':=1')).toBe(':=');
    expect(leadingRelation('x>0')).toBeNull();
    expect(leadingRelation('')).toBeNull();
  });
  it('shapes a new cell after the one it continues', () => {
    expect(newCell('=b')).toBe('#?'); // no relation carried over
    expect(newCell('\\placeholder{}')).toBe('#?');
    expect(newCell('x+y')).toBe('#?');
    expect(newCell('')).toBe('');
  });
});
