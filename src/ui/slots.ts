// Empty slots are MathLive placeholders, one kind of box. A slot emptied by editing (the last character of a
// numerator, a matrix cell or a script deleted) gets its placeholder back once the caret has left it, so every slot
// can be seen, clicked and reached with Tab, and typing replaces it. The slot holding the caret stays empty: the
// caret shows where it is, and text mode switched on there (textmode.ts) keeps it for what is typed next.
//
// While the field does not have the focus the placeholders are drawn as nothing (an invisible symbol of the same
// width as an empty branch), so the formula reads as its LaTeX will print; copied LaTeX leaves them out anyway.
import type { MathfieldElement } from 'mathlive';
import { ALIGNED } from '../core/align.ts';
import { emptyBranches, withoutUndo } from './mlinternal.ts';

const BOX = '▢';
const INVISIBLE = '​';

/**
 * The empty branches that are slots. Not slots: the right-aligned parts of an aligned block (columns 0, 2…), left
 * empty on purpose in a continuation line ("&= …") or a left-aligned one ("&x"); a line that is empty throughout
 * still gets a slot in its right part, which keeps it visible.
 */
function slots(mf: MathfieldElement, withCaret: boolean) {
  const [a, b] = mf.selection.ranges[0] ?? [mf.position, mf.position];
  return emptyBranches(mf).filter(e => {
    if (!withCaret && a === b && e.offset === a) return false;
    if (e.parentType === 'array' && ALIGNED.test(e.environment ?? '') && Array.isArray(e.branch)) return e.branch[1] % 2 === 1;
    return true;
  });
}

/** Put a placeholder in every empty slot (the caret's own too, with `withCaret`), keeping the selection. */
function fill(mf: MathfieldElement, withCaret = false): void {
  const todo = slots(mf, withCaret).map(e => e.offset);
  if (!todo.length) return;
  const [a, b] = mf.selection.ranges[0] ?? [mf.position, mf.position];
  // Each placeholder goes in right after its branch's start marker: positions further on move by one per slot.
  const moved = (p: number) => p + todo.filter(o => o < p).length;
  withoutUndo(mf, () => {
    for (const o of [...todo].reverse()) {
      mf.selection = { ranges: [[o, o]] };
      mf.insert('\\placeholder{}', { format: 'latex', mode: 'math', selectionMode: 'after' });
    }
  });
  mf.selection = { ranges: [[moved(a), moved(b)]] };
}

export function setupSlots(mf: MathfieldElement): void {
  let busy = false;
  const later = (withCaret = false) =>
    queueMicrotask(() => {
      if (busy) return;
      busy = true;
      try {
        fill(mf, withCaret);
      } finally {
        busy = false;
      }
    });
  mf.addEventListener('selection-change', () => later());
  mf.addEventListener('input', () => later());

  const show = (focused: boolean) => {
    const sym = focused ? BOX : INVISIBLE;
    if (mf.placeholderSymbol !== sym) mf.placeholderSymbol = sym;
  };
  mf.addEventListener('focus', () => show(true));
  mf.addEventListener('blur', () => {
    later(true);
    show(false);
  });
  show(document.activeElement === mf);
  later(true);
}
