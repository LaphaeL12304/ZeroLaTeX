// What the LaTeX source box shows. Unfilled slots (MathLive's \placeholder{}) are left out, as copying leaves them
// out (withoutSlots). The readable layout changes only whitespace, never inside braces (\text{…} keeps its spaces),
// so the formula is the same. `at` maps every position of the input to the output, which keeps the formula ↔ source
// highlighting working on the text shown (present).
//
// - An environment with two or more rows (aligned, cases, matrices…) gets one row per line, indented, with \\ at
//   the end of the row; nested ones indent further, also inside braces (\frac{…}, \mathbf{…} around a matrix):
//   line breaks are just spaces in math.
// - Optionally the & of its rows line up (a column whose cells all fit on one line is padded to its widest).
// - Optionally relations (=, <, \le, \to, := …) get a space on each side, at the top level of a line only:
//   \sum_{i=1} stays as it is.
import { RELATIONS } from './align.ts';

export interface LayoutOptions {
  /** False: the input as it is (MathLive's one-line output). */
  readable: boolean;
  /** Pad cells so the & of all rows line up. */
  align: boolean;
  /** A space on each side of top-level relations. */
  spaceRelations: boolean;
  /** Spaces per indentation level. */
  indent: number;
}

/** Lining up the & is off by default: hand-written LaTeX rarely pads cells, and edits would keep re-padding them. */
export const DEFAULT_LAYOUT: LayoutOptions = { readable: true, align: false, spaceRelations: true, indent: 2 };

export interface Laid {
  text: string;
  /** at[i]: where character i of the input went (a removed space: where it would have been); at[n] = text length. */
  at: number[];
}

interface Token {
  start: number;
  end: number;
  s: string;
}

const TOKEN = /\\\\|\\[a-zA-Z]+|\\[^a-zA-Z]|\s+|[\s\S]/g;
/** Environments whose \begin takes a {…} argument (column spec, column count). */
const ARG_ENVS = /^(array|subarray|alignat\*?|alignedat|tabular)$/;

type Item = Token | Env;
interface Env {
  begin: Token[];
  rows: Item[][][];
  /** The \\ after each row but the last, and the & between cells. */
  rowSeps: Token[];
  cellSeps: Token[][];
  end: Token[];
}
const isEnv = (x: Item): x is Env => 'rows' in x;
const blank = (t: Token) => /^\s+$/.test(t.s);

function tokenize(src: string): Token[] {
  return [...src.matchAll(TOKEN)].map(m => ({ start: m.index, end: m.index + m[0].length, s: m[0] }));
}

/** A balanced {…} or […] group starting at tokens[i]; returns the index after it, or i when there is none. */
function group(tokens: Token[], i: number, open: string, close: string): number {
  if (tokens[i]?.s !== open) return i;
  let depth = 0;
  for (let j = i; j < tokens.length; j++) {
    if (tokens[j].s === open) depth++;
    else if (tokens[j].s === close && --depth === 0) return j + 1;
  }
  return i;
}

const envName = (tokens: Token[], i: number) => {
  const j = group(tokens, i + 1, '{', '}');
  return j > i + 1 ? tokens.slice(i + 2, j - 1).map(t => t.s).join('') : null;
};

/** Parse from tokens[i]: items until the end, or (inside an environment) rows and cells until its \end. */
function parse(tokens: Token[], i: number, inEnv: boolean): { items: Item[]; env?: Omit<Env, 'begin' | 'end'>; next: number } {
  const rows: Item[][][] = [[[]]];
  const rowSeps: Token[] = [];
  const cellSeps: Token[][] = [[]];
  let depth = 0;
  for (; i < tokens.length; i++) {
    const t = tokens[i];
    const row = rows[rows.length - 1];
    const cell = row[row.length - 1];
    if (t.s === '{') depth++;
    else if (t.s === '}') depth--;
    else if (depth === 0 && t.s === '\\end' && inEnv) return { items: [], env: { rows, rowSeps, cellSeps }, next: i };
    else if (t.s === '\\begin') {
      const name = envName(tokens, i);
      if (name !== null) {
        let j = group(tokens, i + 1, '{', '}');
        j = group(tokens, j, '[', ']');
        if (ARG_ENVS.test(name)) j = group(tokens, j, '{', '}');
        const inner = parse(tokens, j, true);
        const endAt = inner.next;
        const endNext = tokens[endAt]?.s === '\\end' ? group(tokens, endAt + 1, '{', '}') : endAt;
        if (inner.env && endNext > endAt) {
          cell.push({ begin: tokens.slice(i, j), ...inner.env, end: tokens.slice(endAt, endNext) });
          i = endNext - 1;
          continue;
        }
      }
    } else if (depth === 0 && inEnv && t.s === '&') {
      row.push([]);
      cellSeps[cellSeps.length - 1].push(t);
      continue;
    } else if (depth === 0 && inEnv && t.s === '\\\\') {
      rows.push([[]]);
      rowSeps.push(t);
      cellSeps.push([]);
      continue;
    }
    cell.push(t);
  }
  return { items: rows[0][0], next: i };
}

const WIDE = /[ᄀ-ᅟ⺀-꓏가-힣豈-﫿︰-﹏＀-｠￠-￦]/u;
const width = (s: string) => [...s].reduce((n, c) => n + (WIDE.test(c) ? 2 : 1), 0);

class Out {
  text = '';
  at: number[];
  constructor(n: number) {
    this.at = new Array<number>(n + 1).fill(-1);
  }
  copy(t: Token): void {
    for (let k = t.start; k < t.end; k++) this.at[k] = this.text.length + (k - t.start);
    this.text += t.s;
  }
  skip(t: Token): void {
    for (let k = t.start; k < t.end; k++) this.at[k] = this.text.length;
  }
  put(s: string): void {
    this.text += s;
  }
  get lastChar(): string {
    return this.text[this.text.length - 1] ?? '\n';
  }
}

/** The token is a relation: =, <, >, :=, or one of the relation commands. */
function relationAt(items: Item[], k: number): number {
  const t = items[k];
  if (isEnv(t)) return 0;
  if (t.s === ':' && !isEnv(items[k + 1]) && (items[k + 1] as Token)?.s === '=') return 2;
  if (t.s === '=' || t.s === '<' || t.s === '>') return 1;
  return t.s.startsWith('\\') && RELATIONS.has(t.s.slice(1)) ? 1 : 0;
}

/** Emit a run of items (a cell, or the formula's top level) without its leading / trailing blanks. */
function emitItems(items: Item[], level: number, o: LayoutOptions, out: Out): void {
  let a = 0;
  let b = items.length;
  while (a < b && !isEnv(items[a]) && blank(items[a] as Token)) out.skip(items[a++] as Token);
  const tail: Token[] = [];
  while (b > a && !isEnv(items[b - 1]) && blank(items[b - 1] as Token)) tail.unshift(items[--b] as Token);
  let depth = 0;
  for (let k = a; k < b; k++) {
    const it = items[k];
    if (isEnv(it)) {
      emitEnv(it, level, o, out);
      continue;
    }
    if (it.s === '{') depth++;
    else if (it.s === '}') depth--;
    const rel = depth === 0 && o.spaceRelations ? relationAt(items, k) : 0;
    if (!rel) {
      out.copy(it);
      continue;
    }
    if (!/\s/.test(out.lastChar) && k > a) out.put(' ');
    for (let r = 0; r < rel; r++) out.copy(items[k + r] as Token);
    k += rel - 1;
    const next = items[k + 1];
    if (k + 1 < b && next && (isEnv(next) || !blank(next))) out.put(' ');
  }
  for (const t of tail) out.skip(t);
}

function emitEnv(env: Env, level: number, o: LayoutOptions, out: Out): void {
  for (const t of env.begin) out.copy(t);
  if (env.rows.length < 2) {
    // One row: stays on its line, as it is.
    env.rows[0].forEach((cell, c) => {
      if (c) out.copy(env.cellSeps[0][c - 1]);
      for (const it of cell) (isEnv(it) ? emitEnv(it, level, o, out) : out.copy(it));
    });
    for (const t of env.end) out.copy(t);
    return;
  }
  const pad = ' '.repeat(o.indent * (level + 1));
  // Measure the cells once (as they will be written) to line the & up.
  const measure = (cell: Item[]) => {
    const m = new Out(out.at.length);
    emitItems(cell, level + 1, o, m);
    return m.text;
  };
  const texts = env.rows.map(row => row.map(measure));
  // Only cells followed by an & are padded; a column is lined up when all of those fit on one line.
  const widths: (number | undefined)[] = [];
  if (o.align)
    for (let c = 0; c < Math.max(...texts.map(row => row.length)) - 1; c++) {
      const col = texts.filter(row => c < row.length - 1).map(row => row[c]);
      if (col.every(t => !t.includes('\n'))) widths[c] = Math.max(0, ...col.map(width));
    }
  env.rows.forEach((row, r) => {
    out.put(`\n${pad}`);
    let gap = ''; // before the next &: none after an empty cell at the start of a line ("  & = …")
    row.forEach((cell, c) => {
      if (c) {
        out.put(gap);
        out.copy(env.cellSeps[r][c - 1]);
        out.put(' ');
      }
      const before = out.text.length;
      emitItems(cell, level + 1, o, out);
      const w = c < row.length - 1 ? widths[c] : undefined;
      if (w !== undefined) out.put(' '.repeat(Math.max(0, w - width(out.text.slice(before)))));
      gap = /\S/.test(out.text.slice(before)) || c > 0 || w ? ' ' : '';
    });
    if (r < env.rowSeps.length) {
      out.put(out.lastChar === ' ' ? '' : ' ');
      out.copy(env.rowSeps[r]);
    }
  });
  out.text = out.text.replace(/ +$/, '');
  out.put(`\n${' '.repeat(o.indent * level)}`);
  for (const t of env.end) out.copy(t);
}

/** Lay LaTeX out for reading (see the top of the file); with `readable` off, the input unchanged. */
export function layout(src: string, o: LayoutOptions): Laid {
  if (!o.readable) return { text: src, at: Array.from({ length: src.length + 1 }, (_, i) => i) };
  const tokens = tokenize(src);
  const out = new Out(src.length);
  emitItems(parse(tokens, 0, false).items, 0, o, out);
  // Anything not placed (a stray blank): where the next placed character went.
  out.at[src.length] = out.text.length;
  for (let i = src.length - 1; i >= 0; i--) if (out.at[i] < 0 || out.at[i] > out.text.length) out.at[i] = out.at[i + 1];
  return { text: out.text, at: out.at };
}

/**
 * LaTeX without MathLive's \placeholder{} (the slots nobody has filled), as it will be copied: \frac{}{2}. A slot
 * dropped between a command name and a letter leaves a space, so the two do not run together (\alpha b).
 */
export function withoutSlots(src: string): Laid {
  const tokens = tokenize(src);
  const out = new Out(src.length);
  let prev = '';
  let gap = false; // a slot was dropped right after a command name
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t.s === '\\placeholder') {
      const j = group(tokens, group(tokens, i + 1, '[', ']'), '{', '}');
      for (let k = i; k < j; k++) out.skip(tokens[k]);
      gap ||= /^\\[a-zA-Z]+$/.test(prev);
      i = j - 1;
      continue;
    }
    if (gap && /^[a-zA-Z]/.test(t.s)) out.put(' ');
    gap = false;
    out.copy(t);
    prev = t.s;
  }
  out.at[src.length] = out.text.length;
  return { text: out.text, at: out.at };
}

/** What the LaTeX box shows for a formula's LaTeX: without unfilled slots, laid out; one position map for both. */
export function present(src: string, o: LayoutOptions): Laid {
  const a = withoutSlots(src);
  const b = layout(a.text, o);
  return { text: b.text, at: a.at.map(i => b.at[i]) };
}
