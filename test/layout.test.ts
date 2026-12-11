import { describe, expect, it } from 'vitest';
import { DEFAULT_LAYOUT, layout, present, withoutSlots } from '../src/core/layout.ts';

/** Laid out with the & lined up (off by default), unless `o` says otherwise. */
const lay = (s: string, o = {}) => layout(s, { ...DEFAULT_LAYOUT, align: true, ...o }).text;

/** Every character that is not a blank lands on the same character. */
function mapsExactly(src: string, o = {}) {
  const { text, at } = layout(src, { ...DEFAULT_LAYOUT, ...o });
  for (let i = 0; i < src.length; i++) if (!/\s/.test(src[i])) expect(text[at[i]]).toBe(src[i]);
  expect(at[src.length]).toBe(text.length);
  for (let i = 0; i < src.length; i++) expect(at[i]).toBeLessThanOrEqual(at[i + 1]);
}

describe('readable layout', () => {
  const block = String.raw`\begin{aligned}r^2+2r+5 & =0\\ r & =\frac{-2\pm\sqrt{4-20}}{2}\\  & =-2\pm\sqrt{x}\end{aligned}`;

  it('puts each row of a block on its own line, with the & lined up', () => {
    expect(lay(block)).toBe(
      [
        String.raw`\begin{aligned}`,
        String.raw`  r^2+2r+5 & = 0 \\`,
        String.raw`  r        & = \frac{-2\pm\sqrt{4-20}}{2} \\`,
        String.raw`           & = -2\pm\sqrt{x}`,
        String.raw`\end{aligned}`,
      ].join('\n'),
    );
    mapsExactly(block);
  });

  it('does not line up the & by default', () => {
    expect(layout(block, DEFAULT_LAYOUT).text.split('\n').slice(1, 4)).toEqual([
      String.raw`  r^2+2r+5 & = 0 \\`,
      String.raw`  r & = \frac{-2\pm\sqrt{4-20}}{2} \\`,
      String.raw`  & = -2\pm\sqrt{x}`,
    ]);
  });

  it('follows the options', () => {
    expect(lay(block, { readable: false })).toBe(block);
    expect(lay(block, { align: false, spaceRelations: false, indent: 4 }).split('\n')[2]).toBe(String.raw`    r & =\frac{-2\pm\sqrt{4-20}}{2} \\`);
  });

  it('lays out matrices inside a line', () => {
    const m = String.raw`A=\begin{pmatrix}1 & 2\\ 10 & 3\end{pmatrix}+B`;
    expect(lay(m)).toBe(['A = \\begin{pmatrix}', '  1  & 2 \\\\', '  10 & 3', '\\end{pmatrix}+B'].join('\n'));
    mapsExactly(m);
  });

  it('lays out matrices inside braces too', () => {
    const f = String.raw`\begin{aligned}A & =B\\ C & =\mathbf{\begin{pmatrix}1 & 2\\ 3 & 4\end{pmatrix}}^{T}\end{aligned}`;
    expect(lay(f, { align: false })).toBe(
      [
        '\\begin{aligned}',
        '  A & = B \\\\',
        '  C & = \\mathbf{\\begin{pmatrix}',
        '    1 & 2 \\\\',
        '    3 & 4',
        '  \\end{pmatrix}}^{T}',
        '\\end{aligned}',
      ].join('\n'),
    );
    mapsExactly(f);
  });

  it('leaves one-row environments, text and braces alone', () => {
    expect(lay(String.raw`\begin{pmatrix}a & b\end{pmatrix}`)).toBe(String.raw`\begin{pmatrix}a & b\end{pmatrix}`);
    expect(lay(String.raw`\text{a = b}x=1`)).toBe(String.raw`\text{a = b}x = 1`);
    expect(lay(String.raw`\sum_{i=1}^n a_i`)).toBe(String.raw`\sum_{i=1}^n a_i`);
    expect(lay(String.raw`f:=g\le h\to\infty`)).toBe(String.raw`f := g \le h \to \infty`);
    expect(lay(String.raw`a\ b`)).toBe(String.raw`a\ b`);
  });

  it('gives laid-out text back unchanged (the box feeds what it shows to the formula)', () => {
    for (const src of [block, String.raw`A=\begin{pmatrix}1 & 2\\ 10 & 3\end{pmatrix}+B`, String.raw`f:=g\le h`]) {
      const once = lay(src);
      expect(lay(once)).toBe(once);
    }
  });

  it('indents nested blocks, still lining up the columns before them', () => {
    const n = String.raw`\begin{aligned}f(x) & =\begin{cases}1 & x>0\\ 0 & x\le0\end{cases}\\ g & =2\end{aligned}`;
    expect(lay(n)).toBe(
      [
        '\\begin{aligned}',
        '  f(x) & = \\begin{cases}',
        '    1 & x > 0 \\\\',
        '    0 & x \\le 0',
        '  \\end{cases} \\\\',
        '  g    & = 2',
        '\\end{aligned}',
      ].join('\n'),
    );
    mapsExactly(n);
  });
});

describe('unfilled slots left out', () => {
  const drop = (s: string) => withoutSlots(s).text;

  it('leaves \\placeholder{} out, as copying does', () => {
    expect(drop(String.raw`\frac{\placeholder{}}{2}`)).toBe(String.raw`\frac{}{2}`);
    expect(drop(String.raw`x_{\placeholder{}}+\sqrt{\placeholder{}}`)).toBe(String.raw`x_{}+\sqrt{}`);
    expect(drop(String.raw`\begin{pmatrix}a & \placeholder{}\\ c & d\end{pmatrix}`)).toBe(String.raw`\begin{pmatrix}a & \\ c & d\end{pmatrix}`);
    expect(drop(String.raw`a+b`)).toBe('a+b');
  });

  it('keeps a command name and a following letter apart', () => {
    expect(drop(String.raw`\alpha\placeholder{}b`)).toBe(String.raw`\alpha b`);
    expect(drop(String.raw`\alpha\placeholder{}+b`)).toBe(String.raw`\alpha+b`);
  });

  it('maps every other character to where it went', () => {
    const src = String.raw`\frac{\placeholder{}}{x}`;
    const { text, at } = withoutSlots(src);
    const from = src.indexOf('\\placeholder');
    const to = from + '\\placeholder{}'.length;
    for (let i = 0; i < src.length; i++) if (i < from || i >= to) expect(text[at[i]]).toBe(src[i]);
    expect(at[src.length]).toBe(text.length);
  });

  it('lays out what is left, with one map for both', () => {
    const src = String.raw`\begin{aligned}a & =\placeholder{}\\ b & =\frac{\placeholder{}}{2}\end{aligned}`;
    const shown = present(src, DEFAULT_LAYOUT);
    expect(shown.text).toBe(['\\begin{aligned}', String.raw`  a & = \\`, String.raw`  b & = \frac{}{2}`, '\\end{aligned}'].join('\n'));
    expect(shown.text[shown.at[src.indexOf('b')]]).toBe('b');
    expect(present(shown.text, DEFAULT_LAYOUT).text).toBe(shown.text);
  });
});
