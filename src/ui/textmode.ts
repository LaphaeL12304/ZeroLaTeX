// Text mode as a format, like a font: with a selection it converts the selection; without one it is MathLive's
// own switch, for what is typed next. Used by the toolbar switch, the " key and the right-click menu.
//
// MathLive's own switch converts a selection through its ascii-math output, which turns \text{a}b into "a" b and
// does not tell the page the formula changed.
import type { MathfieldElement } from 'mathlive';
import { selectedAtoms, type SelectedAtom } from './mlinternal.ts';

/** Characters that read the same as text and as math. (< and > print as ¡ ¿ in LaTeX's text mode.) */
const PLAIN = /^[A-Za-z0-9+\-=,.;:!?()[\]/*']$/;
const MATH_CHARS = new Set(['mord', 'mbin', 'mrel', 'mpunct', 'mopen', 'mclose']);
const plain = (a: SelectedAtom) => a.mode === 'math' && !a.styled && MATH_CHARS.has(a.type) && PLAIN.test(a.command);

const TEXT_ESCAPES: Record<string, string> = { '\\': '\\textbackslash{}', '^': '\\textasciicircum{}', '~': '\\textasciitilde{}' };
const MATH_ESCAPES: Record<string, string> = { '\\': '\\backslash ', '^': '\\hat{}', '~': '\\sim ' };
const textEsc = (s: string) => s.replace(/[\\{}#$%&_^~]/g, c => TEXT_ESCAPES[c] ?? `\\${c}`);
const mathEsc = (s: string) => s.replace(/\s/g, '').replace(/[\\{}#$%&_^~]/g, c => MATH_ESCAPES[c] ?? `\\${c}`);

/**
 * The switch's state. With a selection: on when all of it that can be text is text (text, and no plain math
 * characters left; Greek letters, fractions… never become text). Without one: the mode at the caret.
 */
export function isTextMode(mf: MathfieldElement): boolean {
  const sel = selectedAtoms(mf);
  if (!sel?.atoms.length) return mf.mode === 'text';
  return sel.atoms.some(a => a.mode === 'text') && !sel.atoms.some(plain);
}

/**
 * Flip text mode (see isTextMode for which way). To text: the selection's plain characters (letters, digits,
 * simple punctuation, and any text already in it) are joined into \text{…}, while Greek letters, operators like
 * ±, structures and styled characters stay math. To math: its text becomes math characters (spaces dropped).
 * The result stays selected, so flipping again undoes it.
 */
export function toggleTextMode(mf: MathfieldElement): void {
  mf.focus();
  const sel = selectedAtoms(mf);
  if (!sel?.atoms.length) {
    if (mf.selectionIsCollapsed) mf.executeCommand(['switchMode', mf.mode === 'text' ? 'math' : 'text']);
    return;
  }
  const toText = !isTextMode(mf);
  let out = '';
  let run = '';
  const flush = () => {
    if (run) out += `\\text{${textEsc(run)}}`;
    run = '';
  };
  for (const a of sel.atoms) {
    if (!toText) out += a.mode === 'text' ? mathEsc(a.value) : a.latex;
    else if (a.mode === 'text') run += a.value;
    else if (plain(a)) run += a.command;
    else {
      flush();
      out += a.latex;
    }
  }
  flush();
  if (out === sel.atoms.map(a => a.latex).join('')) return; // nothing that converts
  mf.selection = { ranges: [sel.range] };
  mf.insert(out, { format: 'latex', mode: 'math', selectionMode: 'item' });
}

/** " with a selection converts it (MathLive's own handling of the key would). */
export function setupTextModeKey(mf: MathfieldElement): void {
  mf.addEventListener(
    'keydown',
    e => {
      if (e.key !== '"' || e.ctrlKey || e.metaKey || e.altKey || mf.selectionIsCollapsed || !selectedAtoms(mf)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      toggleTextMode(mf);
    },
    { capture: true },
  );
}
