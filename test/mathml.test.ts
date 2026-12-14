import { describe, expect, it } from 'vitest';
import { mathml } from '../src/ui/mathml.ts';

describe('copied MathML', () => {
  it('leaves unfilled slots out instead of writing "?"', () => {
    for (const src of [
      String.raw`\frac{\placeholder{}}{2}`,
      String.raw`x^{\placeholder{}}+\sqrt{\placeholder{}}`,
      String.raw`\begin{pmatrix}a & \placeholder{}\\ c & d\end{pmatrix}`,
      String.raw`a+\placeholder{}`,
    ])
      expect(mathml(src)).not.toContain('?');
  });

  it('comes inside a <math> element', () => {
    expect(mathml(String.raw`\frac{a}{2}`)).toBe(
      '<math xmlns="http://www.w3.org/1998/Math/MathML" display="block"><mfrac><mi>a</mi><mn>2</mn></mfrac></math>',
    );
  });

  it('gives nothing for an empty formula', () => {
    expect(mathml('')).toBe('');
    expect(mathml(String.raw`\placeholder{}`)).toBe('');
  });
});
