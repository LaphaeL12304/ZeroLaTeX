// Count how many real-world formulas use each command / environment.
//
//   node pipeline/corpus.ts <file>...   → pipeline/work/corpus-freq.json
//
// Accepted inputs:
//   *.json  an object whose values are TeX strings (Wikipedia formula dumps: { md5: tex }) or an array of strings
//   *.lst / *.txt  one formula per line (im2latex_formulas.lst)
// The counts become the "prior" of command entries during `node pipeline/dict.ts assemble`.
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const OUT = path.join(ROOT, 'pipeline', 'work', 'corpus-freq.json');

function* formulas(file: string): Generator<string> {
  const text = fs.readFileSync(file, file.endsWith('.lst') ? 'latin1' : 'utf8');
  if (file.endsWith('.json')) {
    const data = JSON.parse(text) as unknown;
    const values = Array.isArray(data) ? data : Object.values(data as Record<string, unknown>);
    for (const v of values) if (typeof v === 'string') yield v;
  } else {
    for (const line of text.split('\n')) if (line.trim()) yield line;
  }
}

export interface CorpusFreq {
  /** Number of formulas read. */
  total: number;
  /** Command name → number of formulas that use it at least once. */
  commands: Record<string, number>;
  environments: Record<string, number>;
  sources: string[];
}

if (import.meta.main) {
  const files = process.argv.slice(2);
  if (!files.length) {
    console.error('usage: node pipeline/corpus.ts <file>...');
    process.exit(1);
  }
  const freq: CorpusFreq = { total: 0, commands: {}, environments: {}, sources: files.map(f => path.basename(f)) };
  for (const file of files) {
    let n = 0;
    for (const f of formulas(file)) {
      n++;
      for (const c of new Set([...f.matchAll(/\\([a-zA-Z]+)/g)].map(m => m[1]))) {
        if (c !== 'begin' && c !== 'end') freq.commands[c] = (freq.commands[c] ?? 0) + 1;
      }
      for (const e of new Set([...f.matchAll(/\\begin\{([a-zA-Z]+\*?)\}/g)].map(m => m[1]))) {
        freq.environments[e] = (freq.environments[e] ?? 0) + 1;
      }
    }
    freq.total += n;
    console.log(`${path.basename(file)}: ${n} formulas`);
  }
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, JSON.stringify(freq, null, 1));
  const top = Object.entries(freq.commands)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 30)
    .map(([c, n]) => `\\${c} ${((100 * n) / freq.total).toFixed(1)}%`);
  console.log(`${freq.total} formulas, ${Object.keys(freq.commands).length} commands → ${path.relative(ROOT, OUT)}`);
  console.log(top.join('  '));
}

/**
 * Prior 1–5 from corpus frequency: share of formulas using the command, on a log scale.
 * ≥5% → 5, ≥1% → 4, ≥0.1% → 3, ≥0.01% → 2, else 1.
 */
export function corpusPrior(freq: CorpusFreq, cmds: string[]): number {
  const n = cmds.reduce((s, c) => s + (freq.commands[c] ?? 0), 0);
  return shareToPrior(freq.total ? n / freq.total : 0);
}

/** Share of formulas → prior 1–5 (the scale above). */
export const shareToPrior = (share: number) => (share >= 0.05 ? 5 : share >= 0.01 ? 4 : share >= 0.001 ? 3 : share >= 0.0001 ? 2 : 1);
