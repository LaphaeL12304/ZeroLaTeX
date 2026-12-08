// Empty slots (a matrix cell, a numerator, a root's body…) render as nothing in MathLive, so you can neither see
// nor aim at them. Draw them like MathLive's placeholders but gray, in the rendering only: the LaTeX stays as it is.
//
// MathLive renders an empty branch as a single classless, childless <span data-atom-id> (the branch's start
// marker) with no siblings. While the caret is in that branch the caret is its sibling, so the box gives way
// to the caret. If a future MathLive renders this differently, the boxes simply do not appear.
import type { MathfieldElement } from 'mathlive';
import { ALIGNED } from '../core/align.ts';
import { arraysIn, cellAtoms } from './mlinternal.ts';

// The same glyph and font MathLive draws a placeholder with in the field (▢ in KaTeX_Main, 1em wide), in the
// page's muted gray (custom properties reach into the shadow root).
// In aligned blocks (tables with a right-aligned column) a part left empty is usually empty on purpose: the left
// part of a continuation line ("&= …"), or the left part of a left-aligned line ("&x"). So no box there, except
// when a whole line is empty: then its right part is marked (.fz-row-slot) to keep the line visible.
// Coloring a selection that starts at a branch's beginning wraps the branch's start marker in its own color span,
// where it is alone and empty too: that is not a slot either.
const RULE = `
span[data-atom-id]:not([class]):empty:only-child::before,
span.fz-row-slot:empty:only-child::before {
  content: '\\25A2';
  font-family: KaTeX_Main;
  color: var(--muted, rgb(128 128 128));
}
.ML__mtable:has(> .col-align-r) > [class^="col-align"] > .ML__vlist-t > .ML__vlist-r > .ML__vlist > span > span
  > span[data-atom-id]:not([class]):empty:only-child::before,
span[style*="color"] > span[data-atom-id]:not([class]):empty:only-child::before { content: none; }`;

export function showEmptySlots(mf: MathfieldElement): void {
  const root = mf.shadowRoot;
  if (!root) return;
  try {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(RULE);
    root.adoptedStyleSheets = [...root.adoptedStyleSheets, sheet];
  } catch {
    const style = document.createElement('style');
    style.textContent = RULE;
    root.append(style);
  }
  // MathLive re-renders by replacing elements, which drops our marks: mark again after every render.
  new MutationObserver(() => markEmptyRows(mf)).observe(root, { childList: true, subtree: true });
}

/** Mark the right part of every fully empty line of an aligned block. */
function markEmptyRows(mf: MathfieldElement): void {
  for (const a of arraysIn(mf)) {
    if (!ALIGNED.test(a.environmentName)) continue;
    a.rows.forEach((cells, r) => {
      if (cells.length < 2 || cells.some((_, c) => cellAtoms(a, r, c).length > 1)) return; // only start markers: empty
      const id = cellAtoms(a, r, 1)[0]?.id;
      const el = id ? mf.shadowRoot?.querySelector(`[data-atom-id="${CSS.escape(id)}"]`) : null;
      if (el && !el.classList.contains('fz-row-slot')) el.classList.add('fz-row-slot');
    });
  }
}
