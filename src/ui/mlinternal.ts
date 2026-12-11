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
  /** 'math' or 'text'. */
  mode?: string;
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
    if (latex) mf.insert(latex, { format: 'latex', mode: 'math', selectionMode: 'after' });
    else mf.executeCommand('deleteBackward');
  } else if (latex) {
    mf.position = start;
    mf.insert(latex, { format: 'latex', mode: 'math', selectionMode: 'after' });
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

interface Box {
  classes?: string;
  height: number;
  depth: number;
  children?: Box[];
}
/** The math axis, in em (MathLive's AXIS_HEIGHT): matrices are centred on it. */
const AXIS = 0.25;

/**
 * A column rule (the | of an augmented matrix) is drawn as one box as tall as the whole table, all of it counted
 * above the baseline and moved down by CSS alone. Top-aligned arrays overwrite the table's height and depth, which
 * hides that; centred, the rule would push the brackets up. Give it the height and depth it is drawn with.
 */
function centerRules(box: unknown): unknown {
  const b = box as Box | undefined;
  const rules = b?.children?.filter(c => c.classes?.includes('ML__vertical-separator')) ?? [];
  if (!b?.children || !rules.length) return box;
  for (const r of rules) {
    const total = r.height + r.depth;
    r.height = total / 2 + AXIS;
    r.depth = total - r.height;
  }
  b.height = Math.max(...b.children.map(c => c.height ?? 0));
  b.depth = Math.max(...b.children.map(c => c.depth ?? 0));
  return box;
}

/**
 * MathLive draws an `array` top-aligned (its first row on the baseline), where LaTeX centres it on the math axis.
 * Wrapped in \left[ … \right] (an augmented matrix) the brackets then stretch above the rows into empty space.
 * Render arrays the way matrices are rendered, which is the centring LaTeX gives; the LaTeX itself is untouched.
 * MathLive does not export its array class, so it is taken from a throwaway array before the field is used.
 */
export function centerArrays(mf: MathfieldElement): void {
  const m = modelOf(mf);
  if (!m) return;
  const saved = mf.value;
  try {
    mf.value = '\\begin{array}{c}x\\end{array}';
    const atom = (modelOf(mf)?.root.body ?? []).find(a => a.type === 'array');
    const proto = atom && (Object.getPrototypeOf(atom) as { render?: (c: unknown) => unknown; __centered?: boolean });
    if (proto?.render && !proto.__centered) {
      const render = proto.render;
      proto.render = function (this: { environmentName: string; isMultiline?: boolean }, context: unknown) {
        if (this.environmentName !== 'array' || this.isMultiline) return render.call(this, context);
        this.environmentName = 'matrix';
        try {
          return centerRules(render.call(this, context));
        } finally {
          this.environmentName = 'array';
        }
      };
      proto.__centered = true;
    }
  } catch {
    /* a future MathLive: arrays keep their own placement */
  } finally {
    mf.value = saved;
  }
}

type Bounds = { left: number; right: number; top: number; bottom: number };

/** A bounds cache whose entries cannot be changed from outside: copies go in, copies come out. */
class PrivateBounds extends Map<string, Bounds> {
  override get(id: string): Bounds | undefined {
    const b = super.get(id);
    return b && { ...b };
  }
  override set(id: string, b: Bounds): this {
    return super.set(id, { ...b });
  }
}

/**
 * Work around a MathLive hit-testing bug (0.111): getRangeBoundingRect grows the bounds it got for a range's first
 * atom into the bounds of the whole range, and that object is the one kept in the field's atomBoundsCache. Once a
 * pointer search has measured the top level, the formula's start marker "covers" the whole formula, so a point in
 * a gap (right of a short line, between the lines of a block) lands on it and a drag selects from the very start.
 * MathLive assigns a fresh cache on every render; each one is wrapped as it is assigned.
 */
export function fixBoundsCache(mf: MathfieldElement): void {
  const field = (mf as unknown as { _mathfield?: { atomBoundsCache?: Map<string, Bounds> } })._mathfield;
  if (!field) return;
  const wrap = (m: Map<string, Bounds> | undefined) => (m && !(m instanceof PrivateBounds) ? new PrivateBounds(m) : m);
  let cache = wrap(field.atomBoundsCache);
  Object.defineProperty(field, 'atomBoundsCache', {
    configurable: true,
    get: () => cache,
    set: (m: Map<string, Bounds> | undefined) => (cache = wrap(m)),
  });
}

interface Placed {
  id?: string;
  type: string;
  parent?: Placed;
  parentBranch?: unknown;
  leftSibling?: Placed;
}

/**
 * While a pointer drag selects, MathLive widens a selection that reaches into a fraction, a script, an accent or a
 * box to the whole of it, but not one reaching into a root, \left…\right, \text or an enclosure: dragging from
 * "±" into √(4−20) selected "±" plus the radicand. Widen those too: lift both ends of the selection until they
 * sit in the same branch (or the same multi-line block), so an atom the drag reaches into is taken whole. A drag that starts on a root's sign
 * (MathLive puts that point inside the radicand) takes the whole root, as one starting just before it does.
 */
export function selectWholeAtoms(mf: MathfieldElement): void {
  let fixing = false;
  let dragging = false;
  let grabbed: string | null = null; // the root whose sign the drag started on
  mf.addEventListener(
    'pointerdown',
    e => {
      dragging = e.button === 0;
      // By position: layout spans of the root lie over its sign, so the event target is rarely the sign itself.
      const sign = [...(mf.shadowRoot?.querySelectorAll<HTMLElement>('.ML__sqrt-sign') ?? [])].find(el => {
        const r = el.getBoundingClientRect();
        return e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
      });
      grabbed = sign?.closest<HTMLElement>('[data-atom-id]')?.dataset.atomId ?? null;
    },
    { capture: true },
  );
  for (const end of ['pointerup', 'pointercancel']) addEventListener(end, () => (dragging = false), { capture: true });
  mf.addEventListener('selection-change', () => {
    if (fixing || !dragging) return;
    const m = modelOf(mf);
    const range = mf.selection.ranges[0];
    if (!m || !range || range[0] === range[1]) return;
    const at = (o: number) => m.at(o) as Placed | undefined;
    const depth = (a: Placed) => {
      let d = 0;
      for (let p = a.parent; p; p = p.parent) d++;
      return d;
    };
    let [s, e] = range[0] < range[1] ? range : [range[1], range[0]];
    for (let guard = 0; guard < 64; guard++) {
      const as = at(s);
      const ae = at(e);
      if (!as || !ae) return;
      // Same branch, or cells of the same block (MathLive selects across the cells of a line, or across lines).
      if (as.parent === ae.parent && (as.parent?.type === 'array' || String(as.parentBranch) === String(ae.parentBranch))) break;
      const [ds, de] = [depth(as), depth(ae)];
      if (ds >= de) {
        const p = as.parent;
        if (!p?.parent || !p.leftSibling) return;
        s = m.offsetOf(p.leftSibling); // just before the atom the start is inside
      }
      if (de >= ds) {
        const p = ae.parent;
        if (!p?.parent) return;
        e = m.offsetOf(p); // just after the atom the end is inside
      }
    }
    const inGrabbed = (a: Placed | undefined) => {
      for (let p = a?.parent; p; p = p.parent) if (p.id === grabbed) return p;
      return null;
    };
    const g = grabbed ? (inGrabbed(at(s)) ?? inGrabbed(at(e))) : null;
    if (g?.leftSibling) {
      if (inGrabbed(at(s))) s = m.offsetOf(g.leftSibling);
      if (inGrabbed(at(e))) e = m.offsetOf(g);
    }
    if (s === Math.min(...range) && e === Math.max(...range)) return;
    fixing = true;
    try {
      mf.selection = { ranges: [[s, e]], direction: mf.selection.direction };
    } finally {
      fixing = false;
    }
  });
}

/** An atom the selection covers, with what text mode needs to know about it. */
export interface SelectedAtom {
  /** 'math' or 'text'. */
  mode: string;
  type: string;
  /** What it was written as: "a", "+", "\\alpha"… */
  command: string;
  /** The character it shows (text atoms: the character itself). */
  value: string;
  /** Has a font, color or background of its own. */
  styled: boolean;
  /** Its LaTeX, structure and styles included. */
  latex: string;
}

/**
 * The atoms the selection covers at its own level, in order (an atom's insides come with it, in its LaTeX).
 * Null when nothing is selected or the selection's ends sit at different levels.
 */
export function selectedAtoms(mf: MathfieldElement): { range: [number, number]; atoms: SelectedAtom[] } | null {
  const m = modelOf(mf);
  const r = mf.selection.ranges[0];
  if (!m || !r || r[0] === r[1]) return null;
  const [s, e] = r[0] < r[1] ? r : [r[1], r[0]];
  type Full = Placed & { mode?: string; command?: string; value?: string; style?: object };
  const before = m.at(s) as Full | undefined;
  const last = m.at(e) as Full | undefined;
  if (!before || !last) return null;
  const level = (a: Full) => a.parent === before.parent && String(a.parentBranch) === String(before.parentBranch);
  if (!level(last)) return null;
  const atoms: SelectedAtom[] = [];
  for (let o = s + 1; o <= e; o++) {
    const a = m.at(o) as Full | undefined;
    if (!a || !level(a) || a.type === 'first') continue;
    const from = a.leftSibling ? m.offsetOf(a.leftSibling) : o - 1;
    atoms.push({
      mode: a.mode ?? 'math',
      type: a.type,
      command: a.command ?? '',
      value: a.value ?? '',
      styled: Object.keys(a.style ?? {}).length > 0,
      latex: mf.getValue(from, o, 'latex'),
    });
  }
  return { range: [s, e], atoms };
}

/**
 * The selection is one empty slot carrying a style (\bm{▢}, \mathbb{▢}: MathLive keeps a font as a style of the slot
 * itself). Its LaTeX is more than \placeholder{}, yet it is no content to carry along.
 */
export function styledSlotSelected(mf: MathfieldElement): boolean {
  const m = modelOf(mf);
  const r = mf.selection.ranges[0];
  if (!m || !r || Math.abs(r[1] - r[0]) !== 1) return false;
  const a = m.at(Math.max(r[0], r[1])) as { type?: string; style?: Record<string, unknown> } | undefined;
  return a?.type === 'placeholder' && !!a.style && Object.keys(a.style).length > 0;
}

/** An empty branch of the formula (a numerator, a matrix cell, a script with nothing in it). */
export interface EmptyBranch {
  /** Caret offset inside it (right after its start marker). */
  offset: number;
  /** The structure it belongs to: its type ("genfrac", "array"…) and, for an array, its environment. */
  parentType: string;
  environment?: string;
  /** [row, column] in an array; a name ("above", "body"…) elsewhere. */
  branch: unknown;
}

/**
 * The formula's empty branches, the formula itself left out, and branches inside atoms the caret cannot enter
 * (\operatorname{…} and the like).
 */
export function emptyBranches(mf: MathfieldElement): EmptyBranch[] {
  const m = modelOf(mf) as (Model & { lastOffset?: number }) | null;
  if (!m) return [];
  type Node = { type: string; parent?: Node; parentBranch?: unknown; rightSibling?: unknown; captureSelection?: boolean; environmentName?: string };
  const out: EmptyBranch[] = [];
  try {
    const last = (mf as unknown as { lastOffset: number }).lastOffset;
    for (let o = 0; o <= last; o++) {
      const a = m.at(o) as unknown as Node | undefined;
      if (a?.type !== 'first' || a.rightSibling || !a.parent?.parent) continue;
      let locked = false;
      for (let p: Node | undefined = a.parent; p; p = p.parent) if (p.captureSelection) locked = true;
      if (locked) continue;
      out.push({ offset: o, parentType: a.parent.type, environment: a.parent.environmentName, branch: a.parentBranch });
    }
  } catch {
    return [];
  }
  return out;
}
