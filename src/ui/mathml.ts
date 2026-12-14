// MathML for copying. MathLive writes an unfilled slot as a bare "?" (not even inside an element) and leaves out
// the <math> element, so the slots are dropped from the LaTeX first, as Copy LaTeX does, and the result gets its
// <math> root, which Word and other editors need to take the text as a formula.
import { convertLatexToMathMl } from 'mathlive';
import { withoutSlots } from '../core/layout.ts';

export function mathml(latex: string): string {
  const body = convertLatexToMathMl(withoutSlots(latex).text);
  return body && `<math xmlns="http://www.w3.org/1998/Math/MathML" display="block">${body}</math>`;
}
