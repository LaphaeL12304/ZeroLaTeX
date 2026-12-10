// Matrix settings: a small button at a matrix's top-right corner (while the mouse is near it or the caret is in
// it) opening a menu to add / delete rows and columns, change the brackets and resize. Multi-line blocks
// (aligned, gathered…) get the same button with row actions and a choice of alignment.
import type { MathfieldElement } from 'mathlive';
import { linesLatex, MULTILINE, type Alignment } from '../core/align.ts';
import { esc, md } from './html.ts';
import { t } from './i18n.ts';
import { addLine } from './lines.ts';
import { arrayRange, arrayRect, arraysIn, caretArray, caretToCell, cellLatex, shapeOf, type ArrayAtom } from './mlinternal.ts';
import { cellAt, gridHtml, sizeLabel } from './sizegrid.ts';

type Command = 'addRowBefore' | 'addRowAfter' | 'addColumnBefore' | 'addColumnAfter' | 'removeRow' | 'removeColumn';

interface Action {
  label: string;
  keys?: string;
  run: (a: ArrayAtom) => void;
  /** Column actions are hidden for cases / aligned, whose column count is fixed. */
  columns?: boolean;
  /** Bracket actions only apply to matrix environments. */
  bracket?: string;
  /** Ellipsis to insert into the caret's cell; needs the caret in this matrix. */
  dots?: string;
  /** Re-lay a multi-line block out with this alignment. */
  align?: Alignment;
}

const ALIGNMENTS: Alignment[] = ['relation', 'left', 'center'];

/** How a multi-line block is laid out now. */
function alignmentOf(mf: MathfieldElement, a: ArrayAtom): Alignment {
  if (/^(gathered|gather\*?|lines|displaylines|multline\*?)$/.test(a.environmentName)) return 'center';
  const [rows] = shapeOf(a);
  return Array.from({ length: rows }, (_, r) => cellLatex(mf, a, r, 0).trim()).every(c => !c) ? 'left' : 'relation';
}

const DOTS = ['\\cdots', '\\vdots', '\\ddots', '\\ldots'];

const BRACKETS: [env: string, preview: string][] = [
  ['pmatrix', '\\begin{pmatrix}\\,\\end{pmatrix}'],
  ['bmatrix', '\\begin{bmatrix}\\,\\end{bmatrix}'],
  ['Bmatrix', '\\begin{Bmatrix}\\,\\end{Bmatrix}'],
  ['vmatrix', '\\begin{vmatrix}\\,\\end{vmatrix}'],
  ['Vmatrix', '\\begin{Vmatrix}\\,\\end{Vmatrix}'],
  ['matrix', '\\square'],
];
/** cases, dcases, rcases: a system of equations, counted in rows. */
const isCases = (env: string) => /cases$/.test(env);
const isMatrixEnv = (env: string) => /^[pbBvV]?matrix$/.test(env);
const hasColumns = (a: ArrayAtom) => (a.maxColumns ?? 2) > (a.minColumns ?? 1) && !/cases$/.test(a.environmentName);

type Node = { parent?: Node };
const GRID_ICON =
  '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M2 2h12v12H2zM2 6.5h12M2 10h12M6.5 2v12M10 2v12" fill="none" stroke="currentColor" stroke-width="1.4"/></svg>';
const LINES_ICON =
  '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M2 3.5h12M2 8h12M2 12.5h12M7 1.5v13" fill="none" stroke="currentColor" stroke-width="1.4"/></svg>';

/** The multi-line block an array sits in (the nearest one around it), or null. */
function blockAround(a: ArrayAtom): ArrayAtom | null {
  for (let p = (a as unknown as Node).parent; p; p = p.parent) {
    const env = (p as { type?: string; environmentName?: string });
    if (env.type === 'array' && MULTILINE.test(env.environmentName ?? '')) return p as unknown as ArrayAtom;
  }
  return null;
}

/** `inner` is `outer` or sits somewhere inside it. */
function within(inner: ArrayAtom, outer: ArrayAtom): boolean {
  for (let a: Node | undefined = inner as unknown as Node; a; a = a.parent) if (a === (outer as unknown as Node)) return true;
  return false;
}
/** How deeply an array is nested (the root of the formula: 0). */
function depth(a: ArrayAtom): number {
  let d = 0;
  for (let p = (a as unknown as Node).parent; p; p = p.parent) d++;
  return d;
}

/** Pointer distance (px) around a matrix that still counts as "near it". */
const NEAR = 14;

export class MatrixTools {
  private mf: MathfieldElement;
  private btn: HTMLButtonElement;
  private menu: HTMLDivElement;
  /** Matrix the button belongs to: the hovered one, else the one holding the caret. */
  private target: ArrayAtom | null = null;
  /**
   * The multi-line block around the target, with a button of its own at the block's top-left corner: the target's
   * button (top-right) would otherwise be the only one, and a matrix in the block's first line covers the block's
   * own corner, so the block's menu was out of reach.
   */
  private block: ArrayAtom | null = null;
  private blockBtn: HTMLButtonElement;
  private hovered: ArrayAtom | null = null;
  private open = false;
  /** Index of the keyboard-highlighted action while the menu was opened from the keyboard; -1 otherwise. */
  private kbd = -1;
  private actions: Action[] = [];
  private pick: [number, number] | null = null;
  private closeTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(mf: MathfieldElement) {
    this.mf = mf;
    this.btn = document.createElement('button');
    this.btn.className = 'mx-btn';
    this.btn.title = t().matrixButton;
    this.btn.dataset.i18nAttr = 'title:matrixButton';
    this.btn.hidden = true;
    this.btn.innerHTML = GRID_ICON;
    this.blockBtn = document.createElement('button');
    this.blockBtn.className = 'mx-btn';
    this.blockBtn.title = t().linesButton;
    this.blockBtn.dataset.i18nAttr = 'title:linesButton';
    this.blockBtn.hidden = true;
    this.blockBtn.innerHTML = LINES_ICON;
    this.menu = document.createElement('div');
    this.menu.className = 'pop mx-menu';
    this.menu.hidden = true;
    document.body.append(this.btn, this.blockBtn, this.menu);
    this.bind();
  }

  private bind(): void {
    const mf = this.mf;
    for (const el of [this.btn, this.blockBtn, this.menu]) el.addEventListener('mousedown', e => e.preventDefault()); // keep focus in the field
    // Hovering opens the menu, for a mouse only: a tap also reports the pointer entering, and its click would then
    // close the menu it just opened.
    this.btn.addEventListener('pointerenter', e => e.pointerType === 'mouse' && this.show(false));
    this.btn.addEventListener('click', () => (this.open ? this.hide() : this.show(false)));
    // The block's button: its menu then belongs to the block, and the main button takes the block's corner.
    const openBlock = () => {
      if (!this.block) return;
      this.target = this.block;
      this.show(false);
    };
    this.blockBtn.addEventListener('pointerenter', e => e.pointerType === 'mouse' && openBlock());
    this.blockBtn.addEventListener('click', openBlock);

    document.addEventListener('mousemove', e => this.onPointer(e.clientX, e.clientY), { passive: true });
    // MathLive re-renders on the next animation frame; measure after that.
    const later = () => requestAnimationFrame(() => requestAnimationFrame(() => this.refresh()));
    mf.addEventListener('selection-change', later);
    mf.addEventListener('input', later);
    mf.addEventListener('focusout', later);

    addEventListener('resize', () => this.refresh());
    addEventListener('scroll', () => this.refresh(), { passive: true });

    this.menu.addEventListener('click', e => {
      const t = e.target as Element;
      const size = cellAt(e);
      if (size && this.target) return this.resize(this.target, size[0], size[1]);
      const i = t.closest<HTMLElement>('[data-a]')?.dataset.a;
      if (i !== undefined) this.run(Number(i));
    });
    this.menu.addEventListener('mousemove', e => {
      const size = cellAt(e);
      if (String(size) !== String(this.pick)) {
        this.pick = size;
        this.paint();
      }
    });
    // A press anywhere but the menu or its button closes the menu, inside the matrix too.
    document.addEventListener(
      'pointerdown',
      e => {
        const path = e.composedPath();
        if (this.open && !path.includes(this.menu) && !path.includes(this.btn)) this.hide();
      },
      { capture: true },
    );
    this.menu.addEventListener('mouseleave', () => {
      this.pick = null;
      this.paint();
    });

    // Keyboard: the menu key or Shift+F10 opens the menu while the caret is in a matrix (MathLive would open its
    // context menu). Registered before the candidate popup's listener, so it sees keys first.
    mf.addEventListener(
      'keydown',
      e => {
        const menuKey = e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey);
        if (!this.open && menuKey && caretArray(mf)) {
          e.preventDefault();
          e.stopImmediatePropagation();
          this.target = caretArray(mf);
          this.show(true);
          return;
        }
        if (!this.open) return;
        const take = () => {
          e.preventDefault();
          e.stopImmediatePropagation();
        };
        if (e.key === 'Escape') {
          take();
          return this.hide();
        }
        if (this.kbd < 0) return; // opened with the mouse: keys go to the field
        const n = this.actions.length;
        switch (e.key) {
          case 'ArrowDown':
            take();
            this.kbd = (this.kbd + 1) % n;
            return this.paint();
          case 'ArrowUp':
            take();
            this.kbd = (this.kbd - 1 + n) % n;
            return this.paint();
          case 'Enter':
          case ' ':
            take();
            return this.run(this.kbd);
        }
        this.hide(); // anything else: close and let the key through
      },
      { capture: true },
    );
  }

  /** Re-evaluate which matrix (if any) gets the button, and where. */
  private refresh(): void {
    if (this.open && this.target && !arraysIn(this.mf).includes(this.target)) this.hide();
    if (!this.open) {
      // The array holding the caret comes first: a matrix inside a multi-line block keeps the button while the
      // pointer is anywhere over the block around it. An array elsewhere that the pointer is over takes it.
      // What has the focus, rather than mf.hasFocus(), which can still say yes while the LaTeX box has it.
      const caret = document.activeElement === this.mf ? caretArray(this.mf) : null;
      const h = this.hovered;
      this.target = caret && (!h || within(caret, h)) ? caret : (h ?? caret);
    }
    this.block = !this.open && this.target && !MULTILINE.test(this.target.environmentName) ? blockAround(this.target) : null;
    this.place();
    if (this.open) this.paint();
  }

  private onPointer(x: number, y: number): void {
    const near = (r: DOMRect | null, pad: number) =>
      !!r && x >= r.left - pad && x <= r.right + pad && y >= r.top - pad && y <= r.bottom + pad;
    const fr = this.mf.getBoundingClientRect();
    let hovered: ArrayAtom | null = null;
    // The innermost array near the pointer (MathLive lists nested arrays before the block around them).
    if (near(fr, NEAR))
      for (const a of arraysIn(this.mf)) if (near(arrayRect(this.mf, a), NEAR) && (!hovered || depth(a) > depth(hovered))) hovered = a;
    const overUi = near(this.btn.hidden ? null : this.btn.getBoundingClientRect(), 4) ||
      near(this.blockBtn.hidden ? null : this.blockBtn.getBoundingClientRect(), 4) ||
      near(this.menu.hidden ? null : this.menu.getBoundingClientRect(), 4);
    if (this.open) {
      const keep = overUi || (this.target && near(arrayRect(this.mf, this.target), NEAR)) || this.kbd >= 0;
      clearTimeout(this.closeTimer);
      if (!keep) this.closeTimer = setTimeout(() => this.hide(), 300);
      return;
    }
    if (hovered !== this.hovered && !overUi) {
      this.hovered = hovered;
      this.refresh();
    }
  }

  /**
   * Where an array's button goes: a matrix's at its top-right corner (top-left when that is past the field's edge),
   * a multi-line block's at its top-left corner, clear of the matrices in its lines.
   */
  private corner(a: ArrayAtom, r: DOMRect): [number, number] {
    const fr = this.mf.getBoundingClientRect();
    const left = MULTILINE.test(a.environmentName) || r.right + 16 > fr.right;
    return [left ? r.left - 14 : r.right - 6, r.top - 12];
  }

  private place(): void {
    const r = this.target && arrayRect(this.mf, this.target);
    const br = !this.open && this.block ? arrayRect(this.mf, this.block) : null;
    this.blockBtn.hidden = !br;
    if (br && this.block) [this.blockBtn.style.left, this.blockBtn.style.top] = this.corner(this.block, br).map(v => `${v}px`);
    if (!r || !this.target) {
      this.btn.hidden = true;
      return;
    }
    this.btn.hidden = false;
    const multi = MULTILINE.test(this.target.environmentName);
    this.btn.innerHTML = multi ? LINES_ICON : GRID_ICON;
    const title = multi ? 'linesButton' : isCases(this.target.environmentName) ? 'casesButton' : 'matrixButton';
    this.btn.dataset.i18nAttr = `title:${title}`;
    this.btn.title = t()[title];
    [this.btn.style.left, this.btn.style.top] = this.corner(this.target, r).map(v => `${v}px`);
    if (this.open) {
      const b = this.btn.getBoundingClientRect();
      const w = this.menu.offsetWidth;
      const h = this.menu.offsetHeight;
      this.menu.style.left = `${Math.max(8, Math.min(b.left, innerWidth - w - 8))}px`;
      this.menu.style.top = `${b.bottom + 4 + h > innerHeight - 8 ? Math.max(8, b.top - h - 4) : b.bottom + 4}px`;
    }
  }

  private show(fromKeyboard: boolean): void {
    if (!this.target) return;
    clearTimeout(this.closeTimer);
    this.open = true;
    this.kbd = fromKeyboard ? 0 : -1;
    this.menu.hidden = false;
    this.paint();
  }

  private hide(): void {
    clearTimeout(this.closeTimer);
    this.open = false;
    this.kbd = -1;
    this.pick = null;
    this.menu.hidden = true;
    this.refresh();
  }

  private paint(): void {
    const a = this.target;
    if (!a) return this.hide();
    const cmd = (c: Command) => () => this.mf.executeCommand(c);
    const multi = MULTILINE.test(a.environmentName);
    const all: Action[] = [
      { label: t().rowAbove, keys: 'Shift+Alt+Enter', run: () => addLine(this.mf, a, 'before') },
      { label: t().rowBelow, keys: 'Shift+Enter', run: () => addLine(this.mf, a, 'after') },
      { label: t().colLeft, keys: 'Shift+Ctrl+,', run: cmd('addColumnBefore'), columns: true },
      { label: t().colRight, keys: 'Ctrl+,', run: cmd('addColumnAfter'), columns: true },
      { label: t().deleteRow, run: cmd('removeRow') },
      { label: t().deleteColumn, run: cmd('removeColumn'), columns: true },
      ...DOTS.map(latex => ({
        label: t().dots[latex],
        dots: latex,
        run: () => this.mf.insert(latex, { format: 'latex', mode: 'math', selectionMode: 'after' }),
      })),
      ...BRACKETS.map(([env]) => ({
        label: env,
        bracket: env,
        run: () => this.mf.executeCommand(['setEnvironment', env as 'pmatrix']),
      })),
      ...ALIGNMENTS.map(mode => ({ label: t().alignments[mode], align: mode, run: () => this.realign(a, mode) })),
    ];
    this.actions = all.filter(
      x =>
        (!x.columns || (hasColumns(a) && !multi)) &&
        (!x.bracket || isMatrixEnv(a.environmentName)) &&
        (!x.dots || !multi) &&
        (!x.align || multi),
    );
    const [rows, cols] = shapeOf(a);
    const item = (x: Action, i: number) =>
      `<button class="mx-item${i === this.kbd ? ' on' : ''}" data-a="${i}"><span>${esc(x.label)}</span>${x.keys ? `<kbd>${esc(x.keys)}</kbd>` : ''}</button>`;
    const brackets = this.actions
      .map((x, i) => [x, i] as const)
      .filter(([x]) => x.bracket)
      .map(
        ([x, i]) =>
          `<button class="mx-br${i === this.kbd ? ' on' : ''}${x.bracket === a.environmentName ? ' cur' : ''}" data-a="${i}" title="${esc(x.bracket!)}">${md(BRACKETS.find(b => b[0] === x.bracket)![1])}</button>`,
      )
      .join('');
    const inCell = caretArray(this.mf) === a;
    const dots = this.actions
      .map((x, i) => [x, i] as const)
      .filter(([x]) => x.dots)
      .map(
        ([x, i]) =>
          `<button class="mx-br${i === this.kbd ? ' on' : ''}" data-a="${i}"${inCell ? '' : ' disabled'} title="${esc(`${x.label} ${x.dots}`)}">${md(x.dots!)}</button>`,
      )
      .join('');
    const now = multi ? alignmentOf(this.mf, a) : null;
    const aligns = this.actions
      .map((x, i) => [x, i] as const)
      .filter(([x]) => x.align)
      .map(([x, i]) => `<button class="mx-br text${i === this.kbd ? ' on' : ''}${x.align === now ? ' cur' : ''}" data-a="${i}">${esc(x.label)}</button>`)
      .join('');
    const pick = this.pick ?? [rows, cols];
    this.menu.innerHTML = `
      <div class="mx-head">${
        multi
          ? esc(t().multiHead(a.environmentName, rows))
          : isCases(a.environmentName)
            ? esc(t().casesHead(a.environmentName, rows))
            : t().matrixHead(esc(a.environmentName), sizeLabel(rows, cols))
      }</div>
      ${this.actions.map((x, i) => (x.bracket || x.dots || x.align ? '' : item(x, i))).join('')}
      ${dots ? `<div class="mx-sec">${esc(t().dotsSection)} <span>${esc(inCell ? t().dotsInCell : t().dotsNoCell)}</span></div><div class="mx-brs">${dots}</div>` : ''}
      ${aligns ? `<div class="mx-sec">${esc(t().alignSection)}</div><div class="mx-brs">${aligns}</div>` : ''}
      ${brackets ? `<div class="mx-sec">${esc(t().bracketSection)}</div><div class="mx-brs">${brackets}</div>` : ''}
      ${hasColumns(a) && !multi ? `<div class="mx-sec">${esc(t().sizeSection)} <span>${this.pick ? t().resizeTo(sizeLabel(pick[0], pick[1])) : esc(t().clickToResize)}</span></div>${gridHtml(pick, [rows, cols])}` : ''}`;
    this.place();
  }

  /** Run an action on the target matrix: commands act on the caret's cell, so put the caret in it first. */
  private run(i: number): void {
    const a = this.target;
    const x = this.actions[i];
    if (!a || !x) return;
    if (x.dots && caretArray(this.mf) !== a) return; // no cell to put it in
    this.mf.focus();
    if (caretArray(this.mf) !== a) {
      const [rows, cols] = shapeOf(a);
      caretToCell(this.mf, a, rows - 1, cols - 1); // outside the matrix: act on its last row / column
    }
    x.run(a);
    this.refresh();
  }

  /** Write a multi-line block out again with another alignment; the menu stays on the new block. */
  private realign(a: ArrayAtom, mode: Alignment): void {
    const [rows, cols] = shapeOf(a);
    const lines = Array.from({ length: rows }, (_, r) =>
      Array.from({ length: cols }, (_, c) => cellLatex(this.mf, a, r, c)).join('').trim(),
    );
    const range = arrayRange(this.mf, a);
    if (!range) return;
    this.mf.selection = { ranges: [range] };
    // Math mode spelled out (here and in every insert of ours): the caret may have been sitting in a \text{}, at
    // the end of the last cell, and an insert in text mode would put the LaTeX in as literal text.
    this.mf.insert(linesLatex(lines, mode), { format: 'latex', mode: 'math', selectionMode: 'after' });
    const end = this.mf.position;
    this.target = arraysIn(this.mf).find(x => arrayRange(this.mf, x)?.[1] === end) ?? null;
  }

  /** Grow or shrink at the bottom / right edge to rows × cols. */
  private resize(a: ArrayAtom, rows: number, cols: number): void {
    this.mf.focus();
    for (let guard = 0; guard < 64; guard++) {
      const [r, c] = shapeOf(a);
      if (r < rows && caretToCell(this.mf, a, r - 1, 0)) this.mf.executeCommand('addRowAfter');
      else if (r > rows && caretToCell(this.mf, a, r - 1, 0)) this.mf.executeCommand('removeRow');
      else if (c < cols && caretToCell(this.mf, a, 0, c - 1)) this.mf.executeCommand('addColumnAfter');
      else if (c > cols && caretToCell(this.mf, a, 0, c - 1)) this.mf.executeCommand('removeColumn');
      else break;
    }
    this.pick = null;
    this.refresh();
  }
}
