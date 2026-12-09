// Multi-line formulas: where a line's alignment point goes, and how a block of lines is written out.

/** Environments that hold lines of a formula rather than a grid (matrices, cases). */
export const MULTILINE = /^(aligned|alignedat|align\*?|alignat\*?|flalign\*?|gathered|gather\*?|split|multline\*?|lines|displaylines|eqnarray\*?)$/;

/** Blocks aligned at an & between a left part (right-aligned) and a right part (left-aligned). */
export const ALIGNED = /^(aligned|alignedat|align\*?|alignat\*?|flalign\*?|split|eqnarray\*?)$/;

/** Centered lines (gathered), aligned at each line's first relation, or flush left (both aligned). */
export type Alignment = 'center' | 'relation' | 'left';

export const RELATIONS = new Set([
  'le', 'leq', 'ge', 'geq', 'ne', 'neq', 'lt', 'gt', 'leqslant', 'geqslant', 'll', 'gg', 'approx', 'equiv', 'sim',
  'simeq', 'cong', 'propto', 'asymp', 'doteq', 'triangleq', 'coloneqq', 'eqqcolon', 'to', 'rightarrow',
  'longrightarrow', 'Rightarrow', 'Longrightarrow', 'leftarrow', 'Leftarrow', 'leftrightarrow', 'Leftrightarrow',
  'iff', 'implies', 'impliedby', 'mapsto', 'in', 'notin', 'ni', 'subset', 'subseteq', 'supset', 'supseteq', 'prec',
  'succ', 'preceq', 'succeq', 'models', 'vdash',
]);

/**
 * Index of the first relation (=, <, >, \le, \to, \in …) at the line's top level — not inside braces,
 * \left…\right or an environment — or -1. For ":=" the index of the colon.
 */
export function firstRelation(line: string): number {
  let depth = 0;
  for (let i = 0; i < line.length; ) {
    const ch = line[i];
    if (ch === '\\') {
      const m = /^\\([a-zA-Z]+|.)/.exec(line.slice(i))!;
      const name = m[1];
      if (name === 'left' || name === 'begin') depth++;
      else if (name === 'right' || name === 'end') depth--;
      else if (depth === 0 && RELATIONS.has(name)) return i;
      i += m[0].length;
      continue;
    }
    if (ch === '{') depth++;
    else if (ch === '}') depth--;
    else if (depth === 0 && (ch === '=' || ch === '<' || ch === '>')) return ch === '=' && line[i - 1] === ':' ? i - 1 : i;
    i++;
  }
  return -1;
}

/** The relation written at index `i` of a line (as found by firstRelation): "=", ":=", "\\le"… */
export function relationAt(line: string, i: number): string {
  if (line.startsWith(':=', i)) return ':=';
  if (line[i] === '\\') return /^\\[a-zA-Z]+/.exec(line.slice(i))![0];
  return line[i];
}

/** The relation a cell starts with ("=b" → "="), or null. */
export function leadingRelation(cell: string): string | null {
  const t = cell.trim();
  return t && firstRelation(t) === 0 ? relationAt(t, 0) : null;
}

/**
 * What a new row's cell holds, modelled on the same cell of the row it continues: empty stays empty, anything
 * else becomes an empty slot. No relation is carried over: most lines of a derivation start with a new left
 * side, and typing a relation aligns the line anyway (lines.ts).
 */
export function newCell(reference: string): string {
  return reference.trim() ? '#?' : '';
}

/** A line with its alignment point (&): before its first relation, or at the start when it has none. */
export function alignLine(line: string): string {
  const i = firstRelation(line);
  return i < 0 ? `&${line}` : `${line.slice(0, i)}&${line.slice(i)}`;
}

/** Write lines (without alignment points) out as one block. */
export function linesLatex(lines: string[], mode: Alignment): string {
  if (mode === 'center') return `\\begin{gathered}${lines.join('\\\\')}\\end{gathered}`;
  const rows = mode === 'left' ? lines.map(l => `&${l}`) : lines.map(alignLine);
  return `\\begin{aligned}${rows.join('\\\\')}\\end{aligned}`;
}
