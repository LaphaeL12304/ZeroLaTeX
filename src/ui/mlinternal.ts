// The few MathLive internals we rely on, kept in one place. MathLive 0.111 has no public API for "which matrix is
// the caret in", "where is this matrix on screen" or "put the caret in cell (r, c)"; its own context menu reads the
// same fields. Every helper degrades to null / [] / false if a future version renames them.
import type { MathfieldElement } from 'mathlive';

export interface ArrayAtom {
  id: string;
  type: 'array';
  environmentName: string;
  rows: unknown[][];
  minColumns?: number;
  maxColumns?: number;
  getCell(row: number, col: number): unknown[] | undefined;
}

interface Atom {
  type: string;
  children?: Atom[];
  body?: Atom[];
  leftSibling?: Atom;
  constructor: unknown;
}

interface Model {
  root: Atom;
  parentEnvironment?: { type?: string };
  offsetOf(atom: unknown): number;
  at(offset: number): AtomRef | undefined;
}

/** An atom as seen from outside: its type ("mrel" for relations, "placeholder"…) and where it sits. */
export interface AtomRef {
  id?: string;
  type: string;
  parent?: unknown;
  /** [row, column] for an atom directly in an array cell. */
  parentBranch?: unknown;
}

interface Field {
  stopRecording(): void;
  startRecording(): void;
}

function modelOf(mf: MathfieldElement): Model | null {
  try {
    return (mf as unknown as { _mathfield?: { model?: Model } })._mathfield?.model ?? null;
  } catch {
    return null;
  }
}

/** Every array (matrix, cases, aligned…) in the formula. */
export function arraysIn(mf: MathfieldElement): ArrayAtom[] {
  const m = modelOf(mf);
  if (!m) return [];
  const seen = new Set<Atom>();
  const out: ArrayAtom[] = [];
  const walk = (a: Atom) => {
    if (seen.has(a)) return;
    seen.add(a);
    if (a.type === 'array') out.push(a as unknown as ArrayAtom);
    for (const c of a.children ?? []) walk(c);
  };
  try {
    walk(m.root);
  } catch {
    return [];
  }
  return out;
}

/** The array whose cell holds the caret, if any. */
export function caretArray(mf: MathfieldElement): ArrayAtom | null {
  try {
    const env = modelOf(mf)?.parentEnvironment;
    return env?.type === 'array' ? (env as unknown as ArrayAtom) : null;
  } catch {
    return null;
  }
}

/**
 * Screen box of an array (its delimiters included). The tagged nodes alone are not enough: without delimiters
 * only the inner table carries the id, and its box is shorter than the rows it shows. So the visible leaf
 * elements inside count too.
 */
export function arrayRect(mf: MathfieldElement, a: ArrayAtom): DOMRect | null {
  const nodes = [...(mf.shadowRoot?.querySelectorAll(`[data-atom-id="${CSS.escape(a.id)}"]`) ?? [])];
  const els = nodes.flatMap(n => [n, ...[...n.querySelectorAll('*')].filter(e => !e.children.length)]);
  const rs = els.map(n => n.getBoundingClientRect()).filter(r => r.width && r.height);
  if (!rs.length) return null;
  const left = Math.min(...rs.map(r => r.left));
  const top = Math.min(...rs.map(r => r.top));
  return new DOMRect(left, top, Math.max(...rs.map(r => r.right)) - left, Math.max(...rs.map(r => r.bottom)) - top);
}

export function shapeOf(a: ArrayAtom): [rows: number, cols: number] {
  return [a.rows.length, Math.max(0, ...a.rows.map(r => r.length))];
}

/** Put the caret at the end of cell (row, col). */
export function caretToCell(mf: MathfieldElement, a: ArrayAtom, row: number, col: number): boolean {
  const m = modelOf(mf);
  try {
    const cell = a.getCell(row, col);
    if (!m || !cell?.length) return false;
    mf.position = m.offsetOf(cell[cell.length - 1]);
    return true;
  } catch {
    return false;
  }
}

/** Caret offsets between the formula's top-level items: 0, then the end of each item. */
export function topLevelStops(mf: MathfieldElement): number[] {
  const m = modelOf(mf);
  try {
    return (m?.root.body ?? []).map(a => m!.offsetOf(a));
  } catch {
    return [];
  }
}

/** The formula's only top-level item, when that is an array (a whole multi-line block). */
export function soleTopArray(mf: MathfieldElement): ArrayAtom | null {
  const items = (modelOf(mf)?.root.body ?? []).filter(a => a.type !== 'first');
  return items.length === 1 && items[0].type === 'array' ? (items[0] as unknown as ArrayAtom) : null;
}

/** The offsets just before and just after an array, so it can be selected and replaced as a whole. */
export function arrayRange(mf: MathfieldElement, a: ArrayAtom): [number, number] | null {
  const m = modelOf(mf);
  try {
    const left = (a as unknown as Atom).leftSibling;
    return m && left ? [m.offsetOf(left), m.offsetOf(a)] : null;
  } catch {
    return null;
  }
}

/** LaTeX of one cell's content. */
export function cellLatex(mf: MathfieldElement, a: ArrayAtom, row: number, col: number): string {
  const m = modelOf(mf);
  try {
    const cell = a.getCell(row, col);
    if (!m || !cell?.length) return '';
    return mf.getValue(m.offsetOf(cell[0]), m.offsetOf(cell[cell.length - 1]), 'latex');
  } catch {
    return '';
  }
}

/** Select a cell's whole content (a lone placeholder gets selected, so typing replaces it). */
export function selectCell(mf: MathfieldElement, a: ArrayAtom, row: number, col: number): boolean {
  const m = modelOf(mf);
  try {
    const cell = a.getCell(row, col);
    if (!m || !cell?.length) return false;
    const [start, end] = [m.offsetOf(cell[0]), m.offsetOf(cell[cell.length - 1])];
    if (start === end) mf.position = start;
    else mf.selection = { ranges: [[start, end]] };
    return true;
  } catch {
    return false;
  }
}

/** Row and column of the cell holding the caret, in this array. */
export function caretCell(mf: MathfieldElement, a: ArrayAtom): [number, number] | null {
  const m = modelOf(mf);
  const p = mf.position;
  try {
    for (let r = 0; r < a.rows.length; r++)
      for (let c = 0; c < a.rows[r].length; c++) {
        const cell = a.getCell(r, c);
        if (m && cell?.length && p >= m.offsetOf(cell[0]) && p <= m.offsetOf(cell[cell.length - 1])) return [r, c];
      }
  } catch {
    /* fall through */
  }
  return null;
}

/** Run edits without recording undo steps: undoing the previous recorded edit then undoes these too. */
export function withoutUndo(mf: MathfieldElement, edit: () => void): void {
  const field = (mf as unknown as { _mathfield?: Field })._mathfield;
  if (!field?.stopRecording) return edit();
  field.stopRecording();
  try {
    edit();
  } finally {
    field.startRecording();
  }
}

/** The atom just before this caret offset. */
export function atomAt(mf: MathfieldElement, offset: number): AtomRef | null {
  try {
    return modelOf(mf)?.at(offset) ?? null;
  } catch {
    return null;
  }
}

/** A cell's atoms, starting with its start marker (type "first"). */
export function cellAtoms(a: ArrayAtom, row: number, col: number): AtomRef[] {
  try {
    return (a.getCell(row, col) ?? []) as AtomRef[];
  } catch {
    return [];
  }
}

export function offsetOfAtom(mf: MathfieldElement, atom: unknown): number {
  try {
    return modelOf(mf)?.offsetOf(atom) ?? -1;
  } catch {
    return -1;
  }
}

/** Replace a cell's content with this LaTeX (empty: clear it). */
export function setCell(mf: MathfieldElement, a: ArrayAtom, row: number, col: number, latex: string): void {
  const cell = cellAtoms(a, row, col);
  if (!cell.length) return;
  const [start, end] = [offsetOfAtom(mf, cell[0]), offsetOfAtom(mf, cell[cell.length - 1])];
  if (start !== end) {
    mf.selection = { ranges: [[start, end]] };
    if (latex) mf.insert(latex, { format: 'latex', selectionMode: 'after' });
    else mf.executeCommand('deleteBackward');
  } else if (latex) {
    mf.position = start;
    mf.insert(latex, { format: 'latex', selectionMode: 'after' });
  }
}

/** Where one atom's LaTeX sits in the formula's source: [start, end) in mf.value. */
export interface SourceSpan {
  /** Atom id (the DOM carries it as data-atom-id); absent for atoms drawn by their neighbours (^2). */
  id?: string;
  type: string;
  start: number;
  end: number;
  /** Caret offset right after the atom. */
  offset: number;
  /** Index of the enclosing span, -1 at the top. */
  parent: number;
}

interface SerializingAtom extends Atom {
  id?: string;
  parent?: SerializingAtom;
  _serialize(options: unknown): string;
}

/**
 * Every atom's place in mf.value. MathLive has no such map, so each atom's own serializer is wrapped for one call
 * to put invisible markers around its output; the markers give the spans. Marked output can differ from the real
 * source only in the spaces MathLive puts between tokens, so positions are carried over by matching the two
 * strings while skipping spaces. Null if anything does not line up.
 */
export function sourceSpans(mf: MathfieldElement): SourceSpan[] | null {
  // Parts not edited since they were parsed keep their original text and print it whole, children unmarked; with
  // that text set aside every element prints itself. The result may differ from the source in more than spaces
  // and braces (\le typed, \leq printed): then fall back to the original texts, coarser but aligned.
  return spansOnce(mf, true) ?? spansOnce(mf, false);
}

function spansOnce(mf: MathfieldElement, fine: boolean): SourceSpan[] | null {
  const m = modelOf(mf);
  if (!m) return null;
  const real = mf.getValue('latex');
  const atoms: SerializingAtom[] = [];
  const seen = new Set<Atom>();
  const walk = (a: Atom) => {
    if (seen.has(a)) return;
    seen.add(a);
    if (a.type !== 'root' && a.type !== 'first') atoms.push(a as SerializingAtom);
    for (const c of a.children ?? []) walk(c);
  };
  let marked = '';
  const verbatim = new Map<SerializingAtom, PropertyDescriptor | undefined>();
  try {
    walk(m.root);
    if (fine)
      for (const a of atoms)
        if (typeof (a as unknown as { verbatimLatex?: unknown }).verbatimLatex === 'string') {
          verbatim.set(a, Object.getOwnPropertyDescriptor(a, 'verbatimLatex'));
          (a as unknown as { verbatimLatex?: string }).verbatimLatex = undefined;
        }
    atoms.forEach((a, i) => {
      const own = Object.getPrototypeOf(a)._serialize as (o: unknown) => string;
      Object.defineProperty(a, '_serialize', {
        configurable: true,
        value(o: unknown) {
          const s = own.call(this, o);
          return s ? `\u0001${i}\u0002${s}\u0003` : s;
        },
      });
    });
    // The root keeps the text it was set from (verbatim) and returns that whole, so serialize its content.
    const Ctor = (atoms[0] ?? m.root).constructor as unknown as { serialize(a: Atom[] | undefined, o: unknown): string };
    marked = Ctor.serialize(m.root.body, { defaultMode: 'math', expandMacro: false, skipStyles: false, skipPlaceholders: false });
  } catch {
    return null;
  } finally {
    for (const a of atoms) delete (a as unknown as Record<string, unknown>)._serialize;
    for (const [a, d] of verbatim) {
      if (d) Object.defineProperty(a, 'verbatimLatex', d);
      else delete (a as unknown as Record<string, unknown>).verbatimLatex;
    }
  }
  // Strip the markers, remembering where each atom's text starts and ends.
  let plain = '';
  const open: [number, number][] = [];
  const raw: { i: number; start: number; end: number }[] = [];
  for (let k = 0; k < marked.length; k++) {
    const ch = marked[k];
    if (ch === '\u0001') {
      const stop = marked.indexOf('\u0002', k);
      open.push([Number(marked.slice(k + 1, stop)), plain.length]);
      k = stop;
    } else if (ch === '\u0003') {
      const [i, start] = open.pop() ?? [-1, 0];
      if (i >= 0) raw.push({ i, start, end: plain.length });
    } else plain += ch;
  }
  // Carry positions over to the real source, which may differ in spaces and braces (x^2 typed, x^{2} serialized).
  const loose = (c: string | undefined) => c !== undefined && /[\s{}]/.test(c);
  const map = new Array<number>(plain.length + 1);
  let j = 0;
  for (let i = 0; i < plain.length; i++) {
    while (j < real.length && real[j] !== plain[i] && loose(real[j])) j++;
    if (real[j] === plain[i]) map[i] = j++;
    else if (loose(plain[i])) map[i] = j;
    else return null;
  }
  map[plain.length] = real.length;
  const index = new Map(atoms.map((a, i) => [a, i]));
  const spans: SourceSpan[] = raw.map(({ i, start, end }) => ({
    id: atoms[i].id,
    type: atoms[i].type,
    start: map[start],
    // the end of the last character, not the start of whatever follows it
    end: end > start ? map[end - 1] + 1 : map[start],
    offset: m.offsetOf(atoms[i]),
    parent: -1,
  }));
  // Parent links follow the atom tree; spans are listed per atom, in atom order.
  const spanOf = new Map(raw.map((r, k) => [r.i, k]));
  raw.forEach((r, k) => {
    let p = atoms[r.i].parent;
    while (p && !spanOf.has(index.get(p) ?? -1)) p = p.parent;
    spans[k].parent = p ? spanOf.get(index.get(p)!)! : -1;
  });
  return spans;
}
