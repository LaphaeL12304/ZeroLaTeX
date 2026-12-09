// The rows × columns picker shared by the candidate popup (inserting a matrix) and the matrix menu (resizing).
import { esc } from './html.ts';

export const GRID = 8;

export function matrixLatex(env: string, rows: number, cols: number): string {
  const row = Array(cols).fill('#?').join(' & ');
  return `\\begin{${env}} ${Array(rows).fill(row).join(' \\\\ ')} \\end{${env}}`;
}

/**
 * A template whose size can be picked before inserting:
 * - grid: rows × columns (a plain matrix of empty cells, an array, an augmented matrix's coefficient part);
 * - row / col: a row or column vector, only its length;
 * - square: an identity matrix, only its order.
 */
export interface Shape {
  kind: 'grid' | 'row' | 'col' | 'square';
  /** Short code shown on the candidate row. */
  label: string;
  /** The nearest size this shape allows (a row vector has one row, an identity matrix is square). */
  fit(r: number, c: number): [number, number];
  build(r: number, c: number): string;
  /** The size as shown above the grid. */
  size(r: number, c: number | null): string;
}

const cells = (body: string): string[][] => body.split('\\\\').map(r => r.split('&').map(c => c.trim()));
const onlySlots = (body: string) => !body.replace(/#\?|&|\\\\|\s/g, '');
const clamp = (n: number) => Math.max(1, Math.min(GRID, n));

export function shapeOf(latex: string): Shape | null {
  const t = latex.trim();
  const m = t.match(/^\\begin\{([a-zA-Z]*matrix)\}([\s\S]*)\\end\{\1\}$/);
  if (m) {
    const env = m[1];
    const rows = cells(m[2]);
    const cols = rows[0].length;
    if (onlySlots(m[2])) {
      if (rows.length >= 2 && cols >= 2)
        return { kind: 'grid', label: env, fit: (r, c) => [clamp(r), clamp(c)], build: (r, c) => matrixLatex(env, r, c), size: (r, c) => sizeLabel(r, c) };
      if (rows.length === 1 && cols >= 2)
        return { kind: 'row', label: `1×n`, fit: (_r, c) => [1, clamp(c)], build: (_r, c) => matrixLatex(env, 1, c), size: (_r, c) => sizeLabel(1, c) };
      if (rows.length >= 2 && cols === 1)
        return { kind: 'col', label: `n×1`, fit: r => [clamp(r), 1], build: r => matrixLatex(env, r, 1), size: r => sizeLabel(r, 1) };
    }
    // An identity matrix: 1 on the diagonal, 0 elsewhere.
    const n = rows.length;
    if (n >= 2 && rows.every((row, i) => row.length === n && row.every((x, j) => x === (i === j ? '1' : '0')))) {
      const build = (k: number) =>
        `\\begin{${env}} ${Array.from({ length: k }, (_, i) => Array.from({ length: k }, (_, j) => (i === j ? '1' : '0')).join(' & ')).join(' \\\\ ')} \\end{${env}}`;
      const sq = (r: number, c: number) => clamp(Math.max(r, c));
      return { kind: 'square', label: 'n×n', fit: (r, c) => [sq(r, c), sq(r, c)], build: r => build(r), size: r => sizeLabel(r, r) };
    }
    return null;
  }
  // An augmented matrix: coefficient columns, a bar, one more column.
  const aug = t.match(/^\\left\[\\begin\{array\}\{(c+)\|c\}([\s\S]*)\\end\{array\}\\right\]$/);
  if (aug && onlySlots(aug[2])) {
    const build = (r: number, c: number) => {
      const row = Array(c + 1).fill('#?').join(' & ');
      return `\\left[\\begin{array}{${'c'.repeat(c)}|c} ${Array(r).fill(row).join(' \\\\ ')} \\end{array}\\right]`;
    };
    return { kind: 'grid', label: 'array |', fit: (r, c) => [clamp(r), clamp(c)], build, size: (r, c) => `${sizeLabel(r, c)} | 1` };
  }
  // A plain array of centred columns.
  const arr = t.match(/^\\begin\{array\}\{(c+)\}([\s\S]*)\\end\{array\}$/);
  if (arr && onlySlots(arr[2])) {
    const build = (r: number, c: number) => {
      const row = Array(c).fill('#?').join(' & ');
      return `\\begin{array}{${'c'.repeat(c)}} ${Array(r).fill(row).join(' \\\\ ')} \\end{array}`;
    };
    return { kind: 'grid', label: 'array', fit: (r, c) => [clamp(r), clamp(c)], build, size: (r, c) => sizeLabel(r, c) };
  }
  return null;
}

/** Plain matrices only (the matrix menu resizes those): the environment name, or null. */
export function shapeEnv(latex: string): string | null {
  const s = shapeOf(latex);
  return s?.kind === 'grid' ? (latex.match(/^\\begin\{([a-zA-Z]*matrix)\}/)?.[1] ?? null) : null;
}

/**
 * Grid cells: those inside `pick` are highlighted, those inside `current` outlined (the matrix's present size).
 * Cells carry data-r / data-c (1-based).
 */
export function gridHtml(pick: [number, number], current?: [number, number], kind: Shape['kind'] = 'grid'): string {
  let cells = '';
  for (let r = 1; r <= GRID; r++)
    for (let c = 1; c <= GRID; c++) {
      const on = r <= pick[0] && c <= pick[1] ? ' on' : '';
      const cur = current && r <= current[0] && c <= current[1] ? ' cur' : '';
      // A vector only grows one way: the other cells are shown faint.
      const off = (kind === 'row' && r > 1) || (kind === 'col' && c > 1) ? ' off' : '';
      cells += `<i class="${on}${cur}${off}" data-r="${r}" data-c="${c}"></i>`;
    }
  return `<div class="sg" style="grid-template-columns: repeat(${GRID}, 1fr)">${cells}</div>`;
}

/**
 * The cell under the pointer: the one hit, or the nearest one when the pointer is between cells (the columns
 * stretch with the panel, so there are gaps a click can land in).
 */
export function cellAt(e: MouseEvent): [number, number] | null {
  const target = e.target as Element | null;
  const size = (el: HTMLElement): [number, number] => [Number(el.dataset.r), Number(el.dataset.c)];
  const hit = target?.closest?.<HTMLElement>('.sg i');
  if (hit) return size(hit);
  const grid = target?.closest?.('.sg');
  if (!grid) return null;
  let best: HTMLElement | null = null;
  let dist = Infinity;
  for (const el of grid.querySelectorAll<HTMLElement>('i')) {
    const r = el.getBoundingClientRect();
    const dx = Math.max(r.left - e.clientX, 0, e.clientX - r.right);
    const dy = Math.max(r.top - e.clientY, 0, e.clientY - r.bottom);
    if (dx * dx + dy * dy < dist) [best, dist] = [el, dx * dx + dy * dy];
  }
  return best ? size(best) : null;
}

export const sizeLabel = (r: number, c: number | null): string => esc(`${r} × ${c ?? '?'}`);

const KEY = 'fuzzy-latex-matrix-size';

/** The size picked last time, so the usual size is one Space away. */
export const lastSize = {
  get(): [number, number] {
    try {
      const v = JSON.parse(localStorage.getItem(KEY) ?? 'null') as unknown;
      if (Array.isArray(v) && v.every(n => Number.isInteger(n) && n >= 1 && n <= GRID)) return [v[0], v[1]];
    } catch {
      /* fall through */
    }
    return [2, 2];
  },
  set(r: number, c: number): void {
    try {
      localStorage.setItem(KEY, JSON.stringify([r, c]));
    } catch {
      /* storage unavailable */
    }
  },
};
