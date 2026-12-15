import type { MathfieldElement } from 'mathlive';
import { LIST_DEFAULTS, pages, RAW_ID, type Candidate } from '../core/candidates.ts';
import { fillPreview, rawLatex, selectionContent, showCode, templateFor } from '../core/template.ts';
import type { Entry } from '../core/types.ts';
import type { Freq } from './freq.ts';
import { esc, md } from './html.ts';
import { nameOf, t, translate } from './i18n.ts';
import { imeInText } from './textmode.ts';
import { styledSlotSelected } from './mlinternal.ts';
import { cellAt, GRID, gridHtml, lastSize, shapeOf, type Shape } from './sizegrid.ts';

export { esc, md };

/** Short code shown in a row: environments as "pmatrix 2×2", the full template in the tooltip. */
function codeLabel(tpl: string): string {
  const m = tpl.match(/\\begin\{([a-zA-Z*]+)\}(?:\{[^}]*\})?([\s\S]*?)\\end\{\1\}/);
  if (!m) return showCode(tpl);
  const rows = m[2].split('\\\\');
  const cols = Math.max(...rows.map(r => r.split('&').length));
  return `${m[1]} ${rows.length}×${cols}`;
}
const isTall = (tpl: string) => /\\\\|\\begin\{/.test(tpl);

/** A list row's usual height, and the popup's own parts around the list (head, page bars), in px: estimates. */
const ROW = 50;
const CHROME = 100;

/** An open option-set submenu: which page row it belongs to, its entries, and the highlighted one. */
interface Sub {
  row: number;
  items: Entry[];
  hi: number;
}

/** An open size grid: the shape being sized, picked size, and the first digit typed (rows) if any. */
interface Grid {
  entry: Entry;
  shape: Shape;
  r: number;
  c: number;
  rowsTyped: number | null;
  /** Row element the grid sits beside. */
  anchor: () => Element | null;
}

/**
 * Candidate popup on top of a MathLive field. Letters typed in math mode go into a buffer instead of the
 * formula. Space or a row's number picks a row (the raw-input row too). An option set (rows marked ›) opens
 * its submenu and a plain matrix opens a size grid; picking again there inserts. Enter always inserts the
 * letters as typed. ↑↓ move (and turn pages at the ends), PgUp/PgDn turn pages, ←/Esc step back.
 * Any other key inserts the letters as typed and then does what it normally does.
 */
export class FuzzyInput {
  private buf = '';
  private pages: Candidate[][] = [];
  private page = 0;
  private hi = 0;
  private sub: Sub | null = null;
  private grid: Grid | null = null;
  private busy = false;
  /** An option set's list open on its own, without typed letters (the right-click menu's Insert matrix). */
  private solo = false;
  /**
   * The text the popup just took, and from which event. Some mobile keyboards (WeChat's, even in English) send
   * one keystroke twice, as a keydown and again as text, or let the text through to the field although it was
   * cancelled; within a moment, the same text again belongs to the same keystroke and is dropped.
   */
  private took: { text: string; from: 'keydown' | 'text'; at: number } | null = null;
  /** Where the pointer last was, and when and where each side panel last appeared (see settled). */
  private pointer = { x: -1, y: -1 };
  private shown = new Map<HTMLElement, { at: number; x: number; y: number }>();
  private tookAgain(text: string, from?: 'keydown'): boolean {
    const t = this.took;
    return !!t && t.text === text && (!from || t.from === from) && performance.now() - t.at < 150;
  }
  private pop: HTMLDivElement;
  private bufEl: HTMLElement;
  private selNote: HTMLElement;
  private upBar: HTMLButtonElement;
  private downBar: HTMLButtonElement;
  private list: HTMLOListElement;
  private subEl: HTMLDivElement;
  private subList: HTMLOListElement;
  private gridEl: HTMLDivElement;
  private mf: MathfieldElement;
  private all: Entry[] = [];
  private byId = new Map<string, Entry>();
  private freq: Freq;
  private onPick: () => void;

  constructor(mf: MathfieldElement, entries: Entry[], freq: Freq, onPick: () => void = () => {}) {
    this.mf = mf;
    this.entries = entries;
    this.freq = freq;
    this.onPick = onPick;
    this.pop = document.createElement('div');
    this.pop.className = 'pop';
    this.pop.hidden = true;
    this.pop.innerHTML = `
      <div class="pop-head"><span class="buf"></span><span class="pop-hint" data-i18n="popHint"></span></div>
      <div class="sel-note"></div>
      <button class="page-bar" data-p="-1"></button>
      <ol></ol>
      <button class="page-bar" data-p="1"></button>`;
    this.subEl = document.createElement('div');
    this.subEl.className = 'pop sub';
    this.subEl.hidden = true;
    this.subEl.innerHTML = '<ol></ol>';
    this.gridEl = document.createElement('div');
    this.gridEl.className = 'pop gridpop';
    this.gridEl.hidden = true;
    translate(this.pop);
    document.body.append(this.pop, this.subEl, this.gridEl);
    this.bufEl = this.pop.querySelector('.buf')!;
    this.selNote = this.pop.querySelector('.sel-note')!;
    [this.upBar, this.downBar] = [...this.pop.querySelectorAll<HTMLButtonElement>('.page-bar')];
    this.list = this.pop.querySelector('ol')!;
    this.subList = this.subEl.querySelector('ol')!;
    this.bind();
  }

  /** Entries the popup searches (main.ts swaps in the set for the chosen dictionary languages). */
  get entries(): Entry[] {
    return this.all;
  }
  set entries(list: Entry[]) {
    this.all = list;
    this.byId = new Map(list.map(e => [e.id, e]));
  }

  set showScores(on: boolean) {
    this.pop.classList.toggle('scores', on);
  }

  /** Off: letters go straight into the formula, as in plain MathLive (quicker for simple formulas). */
  get enabled(): boolean {
    return this.on;
  }
  set enabled(on: boolean) {
    if (!on && this.buf) this.commitRaw(true, false);
    this.on = on;
  }
  private on = true;

  /** Open the popup with some text already typed (used by the demo chips, which turn the popup on first). */
  startWith(text: string): void {
    this.mf.focus();
    this.buf = text;
    this.refresh();
  }

  /**
   * Open an option set's list on its own at the caret, as if picked in the popup: the right-click menu's
   * Insert matrix shows the same kinds and size grid as typing 矩阵 / matrix.
   */
  openSet(id: string): void {
    const set = this.byId.get(id);
    if (!set?.children) return;
    if (this.buf) this.commitRaw(true, false);
    this.close();
    this.mf.focus();
    this.solo = true;
    const items = this.kids(set);
    this.sub = { row: -1, items, hi: 0 };
    // The usual first pick (a plain matrix) shows its size grid right away.
    if (items[0] && shapeOf(items[0].latex)) this.openGrid(items[0], () => this.subList.querySelector('[data-i="0"]'));
    else this.paint();
  }

  private get items(): Candidate[] {
    return this.pages[this.page] ?? [];
  }

  private selectionLatex(): string {
    // A selected empty slot is not content to carry along, styled ones included (\bm{▢}): what goes in replaces it.
    if (this.mf.selectionIsCollapsed || styledSlotSelected(this.mf)) return '';
    return selectionContent(this.mf.getValue(this.mf.selection, 'latex'));
  }

  private refresh(): void {
    if (!this.buf) return this.close();
    // As many rows per page as fit on screen (the first page also has the raw-input row).
    const rows = Math.max(3, Math.min(LIST_DEFAULTS.max + 1, Math.floor((this.room() - CHROME) / ROW)));
    const { min, max, pageSize } = LIST_DEFAULTS;
    this.pages = pages(this.entries, this.buf, {
      bonus: this.freq.bonus,
      min: Math.min(min, rows - 1),
      max: Math.min(max, rows - 1),
      pageSize: Math.min(pageSize, rows),
    });
    this.page = 0;
    this.hi = 0;
    this.sub = null;
    this.grid = null;
    this.paint();
  }

  private kids(set: Entry): Entry[] {
    return set.children!.map(id => this.byId.get(id)!).filter(Boolean);
  }

  /** The submenu entry highlighted when a set opens: the one most picked for this query, else the first. */
  private defaultChild(set: Entry): Entry {
    const kids = this.kids(set);
    let best = kids[0];
    let score = 0;
    for (const k of kids) {
      const b = this.freq.bonus(this.buf, k.id);
      if (b > score) [best, score] = [k, b];
    }
    return best;
  }

  // ───────── painting ─────────

  private paint(): void {
    if (this.solo) {
      this.pop.hidden = true;
      this.paintSub();
      this.paintGrid();
      return;
    }
    const sel = this.selectionLatex();
    this.bufEl.textContent = this.buf;
    this.selNote.innerHTML = sel ? esc(t().onSelection) + md(sel) : '';
    const n = this.pages.length;
    this.upBar.hidden = this.downBar.hidden = n < 2;
    this.upBar.disabled = this.page === 0;
    this.downBar.disabled = this.page === n - 1;
    this.upBar.textContent = t().prevPage;
    this.downBar.textContent = t().nextPage(this.page + 1, n);
    this.list.innerHTML = this.items.map((it, i) => this.row(it, i, sel)).join('');
    this.pop.hidden = false;
    this.fit();
    this.list.querySelector('.on')?.scrollIntoView({ block: 'nearest' });
    this.place();
    this.paintSub(sel);
    this.paintGrid();
  }

  private row(it: Candidate, i: number, sel: string): string {
    const cls = `cand${i === this.hi ? ' on' : ''}`;
    const n = `<span class="n">${i + 1}</span>`;
    if (it.raw) {
      const sc = Number.isFinite(it.score) ? it.score.toFixed(0) : '';
      return `<li class="${cls} raw" data-i="${i}">${n}<span class="pv">${md(rawLatex(this.buf))}</span>
        <span class="meta"><b>${esc(t().asTyped)}</b></span><code class="badge">${esc(t().enterKey)}</code><span class="sc">${sc}</span></li>`;
    }
    const e = it.entry;
    const sc = `<span class="sc">${it.base.toFixed(0)}+${(it.score - it.base).toFixed(0)}</span>`;
    if (e.children) {
      const strip = this.kids(e)
        .slice(0, 3)
        .map(k => `<span>${md(fillPreview(templateFor(k.latex, sel), sel))}</span>`)
        .join('');
      const open = this.sub?.row === i ? ' open' : '';
      return `<li class="${cls} set${open}" data-i="${i}">${n}<span class="pv strip">${strip}</span>
        <span class="meta"><b>${esc(nameOf(e))}<span class="pill">${e.children.length}</span></b><small>${esc(it.hit)}</small></span>
        <code class="opens-code"><span class="chev">›</span></code>${sc}</li>`;
    }
    const tpl = templateFor(e.latex, sel);
    const pkg = !e.pkg ? '' : e.pkg === 'mathlive' ? ` · ${t().nonStandard}` : ` · ${e.pkg}`;
    const shape = shapeOf(e.latex);
    const grid = shape ? ' opens' : '';
    return `<li class="${cls}${grid}${this.grid?.entry === e && !this.sub ? ' open' : ''}" data-i="${i}">${n}
      <span class="pv${isTall(tpl) ? ' tall' : ''}">${md(fillPreview(tpl, sel))}</span>
      <span class="meta"><b>${esc(nameOf(e))}</b><small>${esc(it.hit + pkg)}</small></span>
      ${shape ? `<code class="opens-code" title="${esc(showCode(tpl))}">${esc(shape.label)}<span class="chev">›</span></code>` : `<code title="${esc(showCode(tpl))}">${esc(codeLabel(tpl))}</code>`}${sc}</li>`;
  }

  private paintSub(sel = this.selectionLatex()): void {
    if (!this.sub) {
      this.subEl.hidden = true;
      return;
    }
    this.subList.innerHTML = this.sub.items
      .map((e, i) => {
        const tpl = templateFor(e.latex, sel);
        const grid = shapeOf(e.latex) ? ' opens' : '';
        return `<li class="cand${i === this.sub!.hi ? ' on' : ''}${grid}${this.grid?.entry === e ? ' open' : ''}" data-i="${i}" title="${esc(showCode(tpl))}">
          <span class="n">${i + 1}</span><span class="pv${isTall(tpl) ? ' tall' : ''}">${md(fillPreview(tpl, sel))}</span>
          <span class="meta"><b>${esc(nameOf(e))}${grid ? ' ›' : ''}</b></span></li>`;
      })
      .join('');
    if (this.subEl.hidden) this.appeared(this.subEl);
    this.subEl.hidden = false;
    if (this.solo) this.below(this.subEl);
    else {
      const row = this.list.querySelector(`[data-i="${this.sub.row}"]`)?.getBoundingClientRect();
      this.beside(this.subEl, this.pop.getBoundingClientRect(), row?.top);
    }
    this.subList.querySelector('.on')?.scrollIntoView({ block: 'nearest' });
  }

  private paintGrid(): void {
    const g = this.grid;
    if (!g) {
      this.gridEl.hidden = true;
      return;
    }
    const digits = t().gridDigits[g.shape.kind];
    this.gridEl.innerHTML = `
      <div class="grid-head"><b>${esc(nameOf(g.entry))}</b><span>${g.shape.size(g.rowsTyped ?? g.r, g.rowsTyped ? null : g.c)}</span></div>
      ${gridHtml([g.r, g.c], undefined, g.shape.kind)}
      <div class="grid-hint">${esc(t().gridHint(digits))}</div>`;
    if (this.gridEl.hidden) this.appeared(this.gridEl);
    this.gridEl.hidden = false;
    const panel = (this.sub ? this.subEl : this.pop).getBoundingClientRect();
    this.beside(this.gridEl, panel, g.anchor()?.getBoundingClientRect().top);
  }

  private appeared(el: HTMLElement): void {
    this.shown.set(el, { at: performance.now(), ...this.pointer });
  }

  /**
   * Whether the pointer may act on a side panel: not while it is still where it was when the panel appeared under it
   * (a tap whose click lands on the submenu it opened, a narrow window where the submenu covers the list). Once it
   * moves, or a press comes a moment later, it does.
   */
  private settled(el: HTMLElement, e: MouseEvent): boolean {
    const s = this.shown.get(el);
    return !s || Math.hypot(e.clientX - s.x, e.clientY - s.y) > 6 || performance.now() - s.at > 500;
  }

  /** Put a side panel next to `of`, on whichever side has room, level with `top`. */
  private beside(el: HTMLElement, of: DOMRect, top = of.top): void {
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    let x = of.right + 6;
    if (x + w > innerWidth - 8) x = Math.max(8, of.left - w - 6);
    el.style.left = `${x}px`;
    el.style.top = `${Math.max(8, Math.min(top - 5, innerHeight - h - 8))}px`;
  }

  /** The room for the popup on screen: above or below the field, whichever is larger (phones: above the keyboard). */
  private room(): number {
    const vv = window.visualViewport;
    const top = vv?.offsetTop ?? 0;
    const bottom = top + (vv?.height ?? innerHeight);
    const fr = this.mf.getBoundingClientRect();
    return Math.max(bottom - fr.bottom, fr.top - top) - 20;
  }

  /**
   * Keep the page within the room: the list gets what the popup's other parts leave, and while the page is still
   * taller than that, its tall previews (matrices, column vectors) shrink, down to a readable size.
   */
  private fit(): void {
    this.list.style.maxHeight = '';
    const chrome = this.pop.offsetHeight - this.list.offsetHeight;
    this.list.style.maxHeight = `${Math.max(3 * ROW, this.room() - chrome)}px`;
    for (let pass = 0; pass < 5 && this.list.scrollHeight > this.list.clientHeight + 1; pass++) {
      const tall = [...this.list.querySelectorAll<HTMLElement>('.pv')].filter(p => p.offsetHeight > 36);
      const shrinkable = tall.filter(p => parseFloat(getComputedStyle(p).fontSize) > 9);
      if (!shrinkable.length) break;
      for (const p of shrinkable) p.style.fontSize = `${Math.max(9, parseFloat(getComputedStyle(p).fontSize) * 0.8)}px`;
    }
  }

  private place(): void {
    this.pop.hidden = false;
    this.below(this.pop);
  }

  /** Put a panel under the field (over it when there is no room below), starting at the caret. */
  private below(el: HTMLElement): void {
    const sr = this.mf.shadowRoot;
    const fr = this.mf.getBoundingClientRect();
    let left: number | undefined = sr?.querySelector('.ML__caret, .ML__text-caret, .ML__latex-caret')?.getBoundingClientRect().left;
    if (left === undefined) {
      const sel = [...(sr?.querySelectorAll('.ML__selected') ?? [])].map(e => e.getBoundingClientRect()).filter(b => b.width);
      if (sel.length) left = Math.min(...sel.map(b => b.left));
    }
    const pw = el.offsetWidth;
    const ph = el.offsetHeight;
    const x = Math.max(8, Math.min((left ?? fr.left) - 16, innerWidth - pw - 8));
    let y = fr.bottom + 6;
    if (y + ph > innerHeight - 8 && fr.top - ph - 6 > 8) y = fr.top - ph - 6;
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
  }

  private close(): void {
    this.buf = '';
    this.pages = [];
    this.sub = null;
    this.grid = null;
    this.solo = false;
    this.pop.hidden = this.subEl.hidden = this.gridEl.hidden = true;
  }

  // ───────── navigation ─────────

  /** Move the highlight; past the last row goes to the next page, before the first to the previous one. */
  private move(d: number): void {
    this.sub = null;
    this.grid = null;
    const next = this.hi + d;
    if (next >= this.items.length) {
      this.page = (this.page + 1) % this.pages.length;
      this.hi = 0;
    } else if (next < 0) {
      this.page = (this.page - 1 + this.pages.length) % this.pages.length;
      this.hi = this.items.length - 1;
    } else this.hi = next;
    this.paint();
  }

  private turn(d: number): void {
    const page = Math.max(0, Math.min(this.pages.length - 1, this.page + d));
    if (page === this.page) return;
    this.page = page;
    this.hi = 0;
    this.sub = null;
    this.grid = null;
    this.paint();
  }

  /** Space, a number or a click on a page row: a set opens its submenu, a plain matrix its size grid. */
  private activate(i: number): void {
    const it = this.items[i];
    if (!it) return;
    if (it.raw) return this.commit(null);
    if (it.entry.children) return this.openSub(i);
    if (shapeOf(it.entry.latex)) return this.openGrid(it.entry, () => this.list.querySelector(`[data-i="${i}"]`), i);
    this.commit(it.entry);
  }

  /** The same inside a submenu. */
  private activateChild(k: number): void {
    const e = this.sub?.items[k];
    if (!e) return;
    if (shapeOf(e.latex)) return this.openGrid(e, () => this.subList.querySelector(`[data-i="${k}"]`));
    this.commit(e);
  }

  private openSub(i: number): void {
    const it = this.items[i];
    if (!it || it.raw || !it.entry.children) return;
    if (this.sub?.row === i) return;
    const items = this.kids(it.entry);
    this.hi = i;
    this.grid = null;
    this.sub = { row: i, items, hi: Math.max(0, items.indexOf(this.defaultChild(it.entry))) };
    this.paint();
  }

  /** `row`: the page row to highlight when the grid opens from the main list. */
  private openGrid(entry: Entry, anchor: () => Element | null, row?: number): void {
    if (this.grid?.entry === entry) return;
    if (row !== undefined) {
      this.hi = row;
      this.sub = null;
    } else if (this.sub) this.sub.hi = this.sub.items.indexOf(entry);
    const shape = shapeOf(entry.latex)!;
    let [r, c] = shape.fit(...lastSize.get());
    // A vector of one element or an identity matrix of order 1 is never what is wanted: start from 3 (2).
    if (shape.kind === 'row' && c < 2) c = 3;
    if (shape.kind === 'col' && r < 2) r = 3;
    if (shape.kind === 'square' && r < 2) r = c = 2;
    this.grid = { entry, shape, r, c, rowsTyped: null, anchor };
    this.paint();
  }

  /** Esc / ←: close the innermost open panel. */
  private back(): void {
    if (this.grid) this.grid = null;
    else if (this.sub) this.sub = null;
    if (this.solo && !this.sub) return this.close();
    this.paint();
  }

  private insertGrid(r = this.grid!.r, c = this.grid!.c): void {
    const g = this.grid!;
    [r, c] = g.shape.fit(r, c);
    lastSize.set(r, c);
    this.commit(g.entry, true, true, g.shape.build(r, c));
  }

  /**
   * Insert an entry (null: the letters as typed) and learn the choice. `learn` is off when the letters are
   * only flushed (click elsewhere, focus lost), not chosen. `latex` overrides the entry's template.
   */
  private commit(target: Entry | null, refocus = true, learn = true, latex?: string): void {
    if (!this.buf && !this.solo) return this.close();
    const sel = this.selectionLatex();
    this.busy = true;
    try {
      const tpl = latex ?? (target ? templateFor(target.latex, sel) : rawLatex(this.buf));
      this.mf.insert(tpl, { format: 'latex', mode: 'math', selectionMode: 'placeholder' });
    } finally {
      this.busy = false;
    }
    // A lone letter always lists raw input first, so committing it as typed teaches nothing.
    if (learn && this.buf && !(!target && [...this.buf].length === 1)) this.freq.bump(this.buf, target ? target.id : RAW_ID);
    this.close();
    if (refocus) this.mf.focus();
    this.onPick();
  }

  private commitRaw(refocus = true, learn = true): void {
    this.commit(null, refocus, learn);
  }

  // ───────── input ─────────

  /** Keys while a size grid is open; true when handled. */
  private gridKey(e: KeyboardEvent, stop: (e: Event) => void): boolean {
    const g = this.grid!;
    const plain = !e.ctrlKey && !e.metaKey && !e.altKey;
    if (plain && /^[1-9]$/.test(e.key)) {
      stop(e);
      const d = Math.min(GRID, Number(e.key));
      // A vector or an identity matrix has one size: one digit inserts it.
      if (g.shape.kind === 'row') this.insertGrid(1, d);
      else if (g.shape.kind === 'col' || g.shape.kind === 'square') this.insertGrid(d, d);
      else if (g.rowsTyped === null) {
        g.rowsTyped = g.r = d;
        this.paintGrid();
      } else this.insertGrid(g.rowsTyped, d);
      return true;
    }
    const step = { ArrowDown: [1, 0], ArrowUp: [-1, 0], ArrowRight: [0, 1], ArrowLeft: [0, -1] }[e.key];
    if (step) {
      stop(e);
      // An identity matrix grows or shrinks with any arrow; vectors ignore the other direction.
      const d = g.shape.kind === 'square' ? [step[0] + step[1], step[0] + step[1]] : step;
      [g.r, g.c] = g.shape.fit(Math.max(1, Math.min(GRID, g.r + d[0])), Math.max(1, Math.min(GRID, g.c + d[1])));
      g.rowsTyped = null;
      this.paintGrid();
      return true;
    }
    if (e.key === ' ') {
      stop(e);
      this.insertGrid();
      return true;
    }
    if (e.key === 'Escape') {
      stop(e);
      this.back();
      return true;
    }
    this.grid = null; // anything else acts on the list below
    return false;
  }

  /** Keys while a submenu is open; true when handled. */
  private subKey(e: KeyboardEvent, stop: (e: Event) => void): boolean {
    const s = this.sub!;
    const n = s.items.length;
    const plain = !e.ctrlKey && !e.metaKey && !e.altKey;
    if (plain && /^[0-9]$/.test(e.key)) {
      stop(e); // inside a submenu numbers only pick
      this.activateChild(Number(e.key) - 1);
      return true;
    }
    switch (e.key) {
      case 'ArrowDown':
        stop(e);
        s.hi = (s.hi + 1) % n;
        this.paintSub();
        return true;
      case 'ArrowUp':
        stop(e);
        s.hi = (s.hi - 1 + n) % n;
        this.paintSub();
        return true;
      case ' ':
        stop(e);
        this.activateChild(s.hi);
        return true;
      case 'ArrowLeft':
      case 'Escape':
        stop(e);
        this.back();
        return true;
      case 'ArrowRight':
        stop(e);
        if (shapeOf(s.items[s.hi].latex)) this.activateChild(s.hi);
        return true;
    }
    this.sub = null; // anything else acts on the main list
    return false;
  }

  private bind(): void {
    const mf = this.mf;
    const stop = (e: Event) => {
      e.preventDefault();
      e.stopImmediatePropagation();
    };

    // Runs before MathLive sees the key (capture phase on the host element).
    mf.addEventListener('keydown', e => this.onKey(e, stop), { capture: true });

    // Text that arrives without a keydown (Chinese IME commits, mobile keyboards).
    mf.addEventListener(
      'beforeinput',
      e => {
        if (this.busy || !this.on || mf.mode !== 'math' || imeInText()) return; // text-mode IME input is not ours
        // MathLive announces its own edits (Ctrl+Enter adding a row, our inserts) with a beforeinput on the
        // host whose data is the input type ("insertText"); real typing comes from its inner textarea.
        if (e.composedPath()[0] === mf) return;
        if (e.data && this.tookAgain(e.data, 'keydown')) return stop(e); // the keydown already brought it
        // Keyboards that send every key as text (their keydown is "Unidentified", WeChat's on Chrome): while the
        // popup is open, Enter, Space and digits do what those keys do.
        const enter = /^insert(Paragraph|LineBreak)$/.test(e.inputType);
        const asKey = enter ? 'Enter' : e.inputType === 'insertText' && /^[ 0-9]$/.test(e.data ?? '') ? e.data : null;
        if (asKey && (this.buf || this.solo)) {
          const key = new KeyboardEvent('keydown', { key: asKey, cancelable: true });
          this.onKey(key, stop);
          if (key.defaultPrevented) stop(e); // taken; otherwise the text goes in too (a digit after the letters)
          return;
        }
        if (e.inputType !== 'insertText' || !e.data) return;
        if (/^([a-zA-Z]|[㐀-鿿])+$/.test(e.data)) {
          stop(e);
          this.buf += e.data;
          this.took = { text: e.data, from: 'text', at: performance.now() };
          this.refresh();
        } else if (this.buf) {
          this.commitRaw();
        }
      },
      { capture: true },
    );

    // Text that reached the field although its beforeinput was cancelled: the popup already has it.
    mf.addEventListener(
      'input',
      e => {
        const ie = e as InputEvent;
        if (e.composedPath()[0] === mf) return; // MathLive's report of its own edit (an insert of ours)
        if (ie.inputType !== 'insertText' || !ie.data || !this.tookAgain(ie.data)) return;
        e.stopImmediatePropagation(); // before MathLive's own handler puts it in the formula
        const sink = mf.shadowRoot?.querySelector('[part=keyboard-sink]');
        if (sink) sink.textContent = '';
        this.took = null;
      },
      { capture: true },
    );

    const leave = (refocus: boolean) => (this.buf ? this.commitRaw(refocus, false) : this.solo && this.close());
    mf.addEventListener('pointerdown', () => leave(true), { capture: true });
    mf.addEventListener('blur', () => leave(false));
    addEventListener('resize', () => (this.buf || this.solo) && this.paint());
    addEventListener('scroll', () => (this.buf || this.solo) && this.paint(), { passive: true });

    for (const el of [this.pop, this.subEl, this.gridEl]) el.addEventListener('mousedown', e => e.preventDefault()); // keep focus in the field
    for (const bar of [this.upBar, this.downBar]) bar.addEventListener('click', () => this.turn(Number(bar.dataset.p)));

    const track = (e: PointerEvent) => (this.pointer = { x: e.clientX, y: e.clientY });
    addEventListener('pointermove', track, { capture: true, passive: true });
    addEventListener('pointerdown', track, { capture: true, passive: true });
    // Hover is a mouse thing: after a tap the browser also reports a mouse move at the same spot, which would open
    // whatever just appeared under the finger.
    const mouse = (e: PointerEvent) => e.pointerType === 'mouse';

    // Hovering a set or a plain matrix opens its submenu / size grid; hovering another row closes it.
    this.list.addEventListener('pointermove', e => {
      if (!mouse(e)) return;
      const li = (e.target as Element).closest<HTMLElement>('.cand');
      if (!li) return;
      const i = Number(li.dataset.i);
      const it = this.items[i];
      if (it && !it.raw && it.entry.children) return this.openSub(i);
      if (it && !it.raw && shapeOf(it.entry.latex)) return this.openGrid(it.entry, () => this.list.querySelector(`[data-i="${i}"]`), i);
      if (i !== this.hi || this.sub || this.grid) {
        this.hi = i;
        this.sub = null;
        this.grid = null;
        this.paint();
      }
    });
    this.list.addEventListener('click', e => {
      const li = (e.target as Element).closest<HTMLElement>('.cand');
      if (li) this.activate(Number(li.dataset.i));
    });
    this.subList.addEventListener('pointermove', e => {
      const li = (e.target as Element).closest<HTMLElement>('.cand');
      if (!li || !this.sub || !mouse(e) || !this.settled(this.subEl, e)) return;
      const k = Number(li.dataset.i);
      const kid = this.sub.items[k];
      if (shapeOf(kid.latex)) return this.openGrid(kid, () => this.subList.querySelector(`[data-i="${k}"]`));
      if (k !== this.sub.hi || this.grid) {
        this.sub.hi = k;
        this.grid = null;
        this.paintSub();
        this.paintGrid();
      }
    });
    this.subList.addEventListener('click', e => {
      const li = (e.target as Element).closest<HTMLElement>('.cand');
      if (li && this.settled(this.subEl, e)) this.activateChild(Number(li.dataset.i));
    });
    this.gridEl.addEventListener('pointermove', e => {
      if (!mouse(e) || !this.settled(this.gridEl, e)) return;
      const at = cellAt(e);
      const fit = at && this.grid?.shape.fit(...at);
      if (fit && this.grid && (fit[0] !== this.grid.r || fit[1] !== this.grid.c)) {
        [this.grid.r, this.grid.c] = fit;
        this.grid.rowsTyped = null;
        this.paintGrid();
      }
    });
    this.gridEl.addEventListener('click', e => {
      const at = cellAt(e);
      if (at && this.grid && this.settled(this.gridEl, e)) this.insertGrid(at[0], at[1]);
    });
  }

  /** A key while the field has the focus: typed letters, picking, paging and the popup's other keys. */
  private onKey(e: KeyboardEvent, stop: (e: Event) => void): void {
    const mf = this.mf;
    // "Unidentified": a phone keyboard that tells only the text, which follows in an input event.
    if (e.isComposing || e.key === 'Process' || e.key === 'Unidentified') return;
    if (this.solo) {
      if (this.grid && this.gridKey(e, stop)) return;
      if (this.sub && this.subKey(e, stop)) return;
      this.close(); // anything else: the list goes away and the key does its usual thing
    }
    if (!this.on) return;
    if (mf.mode !== 'math') {
      if (this.buf) this.commitRaw(true, false);
      return; // text mode and \ source mode keep MathLive's own behaviour
    }
    const plain = !e.ctrlKey && !e.metaKey && !e.altKey;
    if (plain && e.key.length === 1 && /[a-zA-Z]/.test(e.key)) {
      stop(e);
      const ch = e.shiftKey ? e.key.toUpperCase() : e.key; // some synthetic events report shift+r as "r"
      this.buf += ch;
      this.took = { text: ch, from: 'keydown', at: performance.now() };
      this.refresh();
      return;
    }
    if (!this.buf) return;
    if (e.key === 'Enter') {
      if (plain && !e.shiftKey) stop(e);
      this.commitRaw(); // always the letters as typed; Shift/Ctrl+Enter then also starts a new line
      return;
    }
    if (this.grid && this.gridKey(e, stop)) return;
    if (this.sub && this.subKey(e, stop)) return;

    if (plain && /^[0-9]$/.test(e.key)) {
      const k = Number(e.key) - 1;
      if (k >= 0 && k < this.items.length) {
        stop(e);
        this.took = { text: e.key, from: 'keydown', at: performance.now() };
        this.activate(k);
        return;
      }
      this.commitRaw(); // 0 or past the last row: the letters go in, then the digit
      return;
    }
    switch (e.key) {
      case 'Backspace':
        stop(e);
        this.buf = [...this.buf].slice(0, -1).join('');
        this.refresh();
        return;
      case 'ArrowDown':
        stop(e);
        this.move(1);
        return;
      case 'ArrowUp':
        stop(e);
        this.move(-1);
        return;
      case 'PageDown':
        stop(e);
        this.turn(1);
        return;
      case 'PageUp':
        stop(e);
        this.turn(-1);
        return;
      case 'ArrowRight': {
        const it = this.items[this.hi];
        if (it && !it.raw && (it.entry.children || shapeOf(it.entry.latex))) {
          stop(e);
          this.activate(this.hi);
          return;
        }
        break;
      }
      case ' ':
        stop(e);
        this.took = { text: e.key, from: 'keydown', at: performance.now() };
        this.activate(this.hi);
        return;
      case 'Escape':
        stop(e);
        this.close();
        return;
      case 'Shift':
      case 'Control':
      case 'Alt':
      case 'Meta':
      case 'CapsLock':
        return;
    }
    this.commitRaw(); // anything else: letters go in as typed, then the key does its usual thing
  }
}
