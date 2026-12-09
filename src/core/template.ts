// Turning dictionary templates into what gets inserted into MathLive.
// #0 = the selection (an empty slot if nothing is selected)
// #@ = the selection, or the item just before the caret if nothing is selected
// #? = an empty slot

/** One symbol, maybe with a subscript: x, 12, \alpha, \mathbf{A} or \hat{x} (a font or accent on one symbol), x_1. */
const SYMBOL = new RegExp(
  String.raw`^(?:\d+(?:\.\d+)?|(?:[a-zA-Z]|\\[a-zA-Z]+(?:\{(?:[a-zA-Z0-9]|\\[a-zA-Z]+)\})?)(?:_(?:\{[^{}]*\}|[a-zA-Z0-9]))?)$`,
);
/** One matrix that brings its own brackets: its \end is the first \end of that environment. */
const MATRIX = /^\\begin\{([pbBvV]matrix\*?)\}(?:(?!\\end\{\1\})[\s\S])*\\end\{\1\}$/;

/** One \left … \right group around everything: the \right that closes the first \left ends the selection. */
function oneGroup(t: string): boolean {
  if (!/^\\left(?![a-zA-Z])/.test(t)) return false;
  let depth = 0;
  const re = /\\(left|right)(?![a-zA-Z])/g;
  for (let m = re.exec(t); m; m = re.exec(t)) {
    depth += m[1] === 'left' ? 1 : -1;
    if (depth === 0) return /^(?:\\[a-zA-Z]+|\\.|.)$/.test(t.slice(re.lastIndex)); // only the closing delimiter left
  }
  return false;
}

/**
 * Selections that can take a superscript without parentheses: x, 12, \alpha, \mathbf{A}, x_1, (a+b), a matrix
 * in brackets. Anything else gets parentheses first: (a+b)^2, (x^2)^T, (A+B)^T.
 */
export const isAtom = (s: string): boolean => {
  const t = s.trim();
  return SYMBOL.test(t) || MATRIX.test(t) || oneGroup(t);
};

/**
 * LaTeX of a selection, or '' when it holds only empty slots: a clicked placeholder is selected, and whatever is
 * inserted should replace it rather than carry it along (\infty\placeholder{}).
 */
export const selectionContent = (latex: string): string => (latex.replace(/\\placeholder\{[^{}]*\}|\s/g, '') ? latex : '');

export function templateFor(latex: string, selection: string): string {
  let t = latex;
  if (selection) {
    if (!/#0|#@/.test(t)) t += '#0'; // \int, \sum: put the selection after the symbol
    else if (t.includes('#@') && !isAtom(selection)) t = t.replace('#@', '\\left(#@\\right)'); // (a+b)^2
  }
  return t;
}

/** Empty-slot marker for static previews (\placeholder renders as nothing outside a mathfield). */
export const BOX = '{\\color{#9a9aa3}\\square}';

export const fillPreview = (t: string, selection: string): string =>
  t.replace(/#0|#@/g, selection || BOX).replace(/#\?/g, BOX);

/** Template as shown to the user, with □ for slots. */
export const showCode = (t: string): string => t.replace(/#[0@?]/g, '□');

/** Typed text inserted as-is: Latin letters stay variables, Chinese goes into \text{}. */
export const rawLatex = (s: string): string => s.replace(/[㐀-鿿]+/g, m => `\\text{${m}}`);

/** Template filled with sample content, for validating that it parses. */
export const sampleFill = (t: string): string => t.replace(/#0/g, 'x').replace(/#@/g, 'a').replace(/#\?/g, 'y');
