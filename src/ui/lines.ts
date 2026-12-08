// Multi-line editing.
//
// Shift+Enter (or Ctrl/Cmd+Enter) starts a new line:
// - in a matrix: a new row below (MathLive's own);
// - in a multi-line block or cases: a new row shaped like the caret's row (see addLine), so a derivation gets
//   "= ▢" and a system of equations (cases) "▢ = ▢" again;
// - right after a multi-line block that is the whole formula: a new row at its end;
// - anywhere else: the formula is split at the caret (after the top-level item holding it) into an `aligned`
//   block, each line aligned at its first relation. `aligned` works inside any math delimiters, unlike
//   align* / gather.
// In a block aligned at relations, typing a line's first relation moves the line's & in front of it.
// Backspace on an empty line of a multi-line block or cases removes that line (the caret goes to the end of the
// line above), the reverse of Shift+Enter.
//
// The key handler is registered after the candidate popup's: that one first puts any typed letters in.
import type { MathfieldElement } from 'mathlive';
import { ALIGNED, firstRelation, leadingRelation, linesLatex, MULTILINE, newCell, relationAt } from '../core/align.ts';
import { selectionContent } from '../core/template.ts';
import {
  atomAt,
  caretArray,
  caretCell,
  caretToCell,
  cellAtoms,
  cellLatex,
  offsetOfAtom,
  selectCell,
  setCell,
  shapeOf,
  soleTopArray,
  topLevelStops,
  withoutUndo,
  type ArrayAtom,
} from './mlinternal.ts';

/** Blocks whose new rows are shaped after the row they continue (matrices just get empty slots). */
const SHAPED = /^(aligned|alignedat|align\*?|alignat\*?|flalign\*?|split|eqnarray\*?|gathered|gather\*?|multline\*?|lines|cases|dcases|rcases)$/;

const PLACEHOLDER = '\\placeholder{}';
/** A cell's LaTeX, with a lone unfilled slot counting as empty. */
const content = (mf: MathfieldElement, a: ArrayAtom, r: number, c: number) => {
  const t = cellLatex(mf, a, r, c).trim();
  return t === PLACEHOLDER ? '' : t;
};

/** Our own edits fire input events too; those must not trigger re-alignment. */
let busy = false;
function quietly(edit: () => void): void {
  busy = true;
  try {
    edit();
  } finally {
    busy = false;
  }
}

export function setupLines(mf: MathfieldElement): void {
  mf.addEventListener(
    'keydown',
    e => {
      if (e.key !== 'Enter' || e.altKey || !(e.shiftKey || e.ctrlKey || e.metaKey) || mf.mode !== 'math') return;
      e.preventDefault();
      e.stopImmediatePropagation();
      breakLine(mf);
    },
    { capture: true },
  );
  mf.addEventListener(
    'keydown',
    e => {
      if (e.key !== 'Backspace' || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || mf.mode !== 'math') return;
      if (!removeEmptyLine(mf)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
    },
    { capture: true },
  );
  mf.addEventListener('input', () => busy || realignTyped(mf));
}

/**
 * A cell nobody has typed into: empty, an unfilled slot, or the "= ▢" a new line starts with (a relation followed
 * by an unfilled slot; a relation typed by hand has no slot after it).
 */
function untouched(latex: string): boolean {
  const t = latex.trim();
  const bare = t.replace(/\\placeholder\{\}/g, '').trim();
  if (!bare) return true;
  const rel = leadingRelation(bare);
  return !!rel && bare === rel && t.endsWith(PLACEHOLDER);
}

/** Remove the caret's line when nobody has typed into it (see untouched). True when removed. */
function removeEmptyLine(mf: MathfieldElement): boolean {
  const a = caretArray(mf);
  if (!a || !SHAPED.test(a.environmentName)) return false;
  const [rows, cols] = shapeOf(a);
  const at = caretCell(mf, a);
  if (rows < 2 || !at) return false;
  if (!mf.selectionIsCollapsed && selectionContent(mf.getValue(mf.selection, 'latex'))) return false;
  const [r] = at;
  if (!Array.from({ length: cols }, (_, c) => cellLatex(mf, a, r, c)).every(untouched)) return false;
  quietly(() => {
    mf.executeCommand('removeRow');
    const above = Math.max(0, r - 1);
    const last = Math.max(0, (a.rows[above]?.length ?? 1) - 1);
    caretToCell(mf, a, above, last);
  });
  return true;
}

export function breakLine(mf: MathfieldElement): void {
  const inside = caretArray(mf);
  if (inside) return addLine(mf, inside, 'after');
  const block = soleTopArray(mf);
  if (block && MULTILINE.test(block.environmentName)) {
    const [rows, cols] = shapeOf(block);
    caretToCell(mf, block, rows - 1, cols - 1);
    return addLine(mf, block, 'after');
  }
  const [a, b] = mf.selection.ranges[0] ?? [mf.position, mf.position];
  const caret = Math.max(a, b);
  const end = mf.lastOffset;
  const at = topLevelStops(mf).find(s => s >= caret) ?? end;
  const before = mf.getValue(0, at, 'latex').trim();
  const after = mf.getValue(at, end, 'latex').trim();
  // A new empty line continues the first one: "= ▢" under its relation when it has one.
  const rel = firstRelation(before);
  const next = after || (rel >= 0 ? `${relationAt(before, rel)}#?` : '#?');
  quietly(() => {
    mf.executeCommand('selectAll');
    mf.insert(linesLatex([before || '#?', next], 'relation'), { format: 'latex', selectionMode: 'after' });
    const lines = soleTopArray(mf);
    if (!lines) return;
    if (after) selectCell(mf, lines, 1, 0);
    else selectSlot(mf, lines, 1, true);
  });
}

/**
 * Add a row above or below the caret's row. In multi-line blocks and cases the new row copies that row's shape:
 * a cell starting with a relation gets the relation and an empty slot, an empty cell stays empty, any other
 * cell gets a slot. The caret then goes to the slot after the relation (in cases: the first slot).
 */
export function addLine(mf: MathfieldElement, a: ArrayAtom, where: 'before' | 'after'): void {
  const command = where === 'after' ? 'addRowAfter' : 'addRowBefore';
  if (!SHAPED.test(a.environmentName)) {
    mf.executeCommand(command);
    return;
  }
  const [rows, cols] = shapeOf(a);
  const ref = caretCell(mf, a)?.[0] ?? rows - 1;
  const shape = Array.from({ length: cols }, (_, c) => newCell(cellLatex(mf, a, ref, c)));
  // In an aligned block a line continuing at a relation ("&= ▢") leaves its left part empty.
  if (ALIGNED.test(a.environmentName) && cols > 1 && leadingRelation(cellLatex(mf, a, ref, 1))) shape[0] = '';
  quietly(() => {
    mf.executeCommand(command);
    const row = caretCell(mf, a)?.[0] ?? (where === 'after' ? ref + 1 : ref);
    withoutUndo(mf, () => shape.forEach((latex, c) => setCell(mf, a, row, c, latex)));
    selectSlot(mf, a, row, !/cases$/.test(a.environmentName));
  });
}

/** Select an empty slot of this row: preferably one right after a relation, else the first one. */
function selectSlot(mf: MathfieldElement, a: ArrayAtom, row: number, afterRelation: boolean): void {
  const atoms = a.rows[row].flatMap((_, c) => cellAtoms(a, row, c));
  const slots = atoms.filter(x => x.type === 'placeholder');
  const pick = (afterRelation && slots.find(x => atoms[atoms.indexOf(x) - 1]?.type === 'mrel')) || slots[0];
  if (!pick) return void selectCell(mf, a, row, 0);
  const end = offsetOfAtom(mf, pick);
  mf.selection = { ranges: [[end - 1, end]] };
}

/**
 * In a block aligned at relations, a line's first relation was just typed (the caret sits right after it) but
 * the line's & is elsewhere: move the & in front of it, keeping the caret after the relation. Left-aligned
 * blocks (every left part empty) are left alone, and so is a line whose right part already starts with a
 * relation while the new one went left of the &.
 */
function realignTyped(mf: MathfieldElement): void {
  const a = caretArray(mf);
  if (!a || !ALIGNED.test(a.environmentName)) return;
  const typed = atomAt(mf, mf.position);
  if (typed?.type !== 'mrel' || typed.parent !== a) return;
  const [r] = typed.parentBranch as [number, number];
  if (a.rows[r].length < 2) return;
  const [rows] = shapeOf(a);
  if (Array.from({ length: rows }, (_, i) => cellLatex(mf, a, i, 0).trim()).every(t => !t)) return; // left-aligned
  const left = cellAtoms(a, r, 0);
  const right = cellAtoms(a, r, 1);
  if ([...left, ...right].find(x => x.type === 'mrel') !== typed) return; // not the line's first relation
  const inRight = right.includes(typed);
  if (inRight && right[1] === typed) return; // already right after the &
  if (!inRight && right[1]?.type === 'mrel') return;
  const off = (x: unknown) => offsetOfAtom(mf, x);
  const rel = off(typed) - 1;
  const part = (from: number, to: number) => (from < to ? mf.getValue(from, to, 'latex') : '');
  const [l, rt] = inRight
    ? [content(mf, a, r, 0) + part(off(right[0]), rel), part(rel, off(right[right.length - 1]))]
    : [part(off(left[0]), rel), part(rel, off(left[left.length - 1])) + content(mf, a, r, 1)];
  quietly(() => {
    withoutUndo(mf, () => {
      setCell(mf, a, r, 0, l);
      setCell(mf, a, r, 1, rt);
    });
    const moved = cellAtoms(a, r, 1);
    if (moved[1]) mf.position = off(moved[1]);
  });
}
