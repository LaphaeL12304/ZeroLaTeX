import { convertLatexToMarkup } from 'mathlive';

/** Static math markup for previews; falls back to the source when MathLive cannot parse it. */
export const md = (latex: string): string => {
  try {
    return convertLatexToMarkup(latex);
  } catch {
    return latex;
  }
};

export const esc = (s: string): string =>
  s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
