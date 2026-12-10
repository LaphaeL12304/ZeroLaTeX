// Text mode as a format, like a font: with a selection it converts the selection; without one it is MathLive's
// own switch, for what is typed next. Used by the toolbar switch, the " key and the right-click menu.
//
// MathLive's own switch converts a selection through its ascii-math output, which turns \text{a}b into "a" b and
// does not tell the page the formula changed.
import type { MathfieldElement } from 'mathlive';
import { atomAt, selectedAtoms, withoutUndo, type SelectedAtom } from './mlinternal.ts';

/** Characters that read the same as text and as math. (< and > print as ¡ ¿ in LaTeX's text mode.) */
const PLAIN = /^[A-Za-z0-9+\-=,.;:!?()[\]/*']$/;
const MATH_CHARS = new Set(['mord', 'mbin', 'mrel', 'mpunct', 'mopen', 'mclose']);
const onlySlots = (atoms: SelectedAtom[]) => atoms.every(a => a.type === 'placeholder');
const plain = (a: SelectedAtom) => a.mode === 'math' && !a.styled && MATH_CHARS.has(a.type) && PLAIN.test(a.command);

const TEXT_ESCAPES: Record<string, string> = { '\\': '\\textbackslash{}', '^': '\\textasciicircum{}', '~': '\\textasciitilde{}' };
const MATH_ESCAPES: Record<string, string> = { '\\': '\\backslash ', '^': '\\hat{}', '~': '\\sim ' };
const textEsc = (s: string) => s.replace(/[\\{}#$%&_^~]/g, c => TEXT_ESCAPES[c] ?? `\\${c}`);
const mathEsc = (s: string) => s.replace(/\s/g, '').replace(/[\\{}#$%&_^~]/g, c => MATH_ESCAPES[c] ?? `\\${c}`);

/**
 * The switch's state. With a selection: on when all of it that can be text is text (text, and no plain math
 * characters left; Greek letters, fractions… never become text). Without one, or with only empty slots: the mode
 * at the caret.
 */
export function isTextMode(mf: MathfieldElement): boolean {
  if (imeInText()) return true; // MathLive shows math while the input method composes; it is text (keepTextModeThroughIme)
  const sel = selectedAtoms(mf);
  if (!sel?.atoms.length || onlySlots(sel.atoms)) return mf.mode === 'text';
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
  // Only empty slots selected (the one an insert left selected): they make way, and what is typed next goes there.
  // MathLive's own switch would convert the selection and leave it spanning the structure around the slot (the
  // next character then replaced the whole root), and deleting the slot takes its structure along; a character
  // put in and taken out leaves the slot empty with the caret in it.
  if (sel?.atoms.length && onlySlots(sel.atoms)) {
    withoutUndo(mf, () => {
      mf.insert('x', { format: 'latex', mode: 'math', selectionMode: 'after' });
      mf.executeCommand('deleteBackward');
    });
  }
  // Nothing (left) selected: MathLive's own switch, for what is typed next.
  if (mf.selectionIsCollapsed) {
    mf.executeCommand(['switchMode', mf.mode === 'text' ? 'math' : 'text']);
    return;
  }
  if (!sel?.atoms.length) return;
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

/** " with a selection converts it (MathLive's own handling of the key would turn it into quoted text). */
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

/** Where a composition that started in text mode began (see keepTextModeThroughIme), else null. */
let imeFrom: number | null = null;
/** An input method is composing text that belongs to text mode: the candidate popup leaves it alone. */
export const imeInText = (): boolean => imeFrom !== null;

/**
 * Text mode switched on with nothing typed yet is a mode MathLive keeps only until the caret moves, and an input
 * method's composition moves it: MathLive puts the text being composed in as an atom in the mode of the atom before
 * the caret, so Chinese typed right after switching came out as math and text mode went off. Remember text mode
 * through the composition, and once MathLive has put the result in, make it text: the caret then sits after text,
 * which keeps text mode on for what follows.
 */
export function keepTextModeThroughIme(mf: MathfieldElement): void {
  // Capture phase on the field: before MathLive's own handlers on its inner input element.
  mf.addEventListener('compositionstart', () => (imeFrom = mf.mode === 'text' ? Math.min(...mf.selection.ranges[0]) : null), { capture: true });
  mf.addEventListener(
    'compositionend',
    e => {
      if (imeFrom === null) return;
      const from = imeFrom;
      const text = (e as CompositionEvent).data;
      setTimeout(() => {
        imeFrom = null;
        const to = mf.position;
        if (!text || to <= from) mf.executeCommand(['switchMode', 'text']); // cancelled: still text mode
        else if (atomAt(mf, to)?.mode !== 'text') {
          mf.selection = { ranges: [[from, to]] };
          mf.insert(`\\text{${textEsc(text)}}`, { format: 'latex', mode: 'math', selectionMode: 'after' });
        }
        mf.dispatchEvent(new Event('mode-change')); // the toolbar's switch shows the mode again
      });
    },
    { capture: true },
  );
}
