// Fixed notations (固定搭配): a font, accent, operator name or index applied to a letter, with a name of its own and a
// standard written form — ℒ (\mathcal{L}) Laplace transform, Tr trace, GL general linear group, δ_□ Kronecker delta.
//
//   node pipeline/dict.ts combos
//     1. mine the formula corpus (pipeline/data/) for frequent candidates: font + letter, operator names, accent + letter,
//        letter + fixed index → pipeline/work/combo-mined.json
//     2. the model keeps the candidates that are fixed notations, and lists more per area (prompts COMBOS_MINED,
//        COMBOS_AREA; answers stored per candidate and per area)
//     3. merge by template, count each template in the corpus (→ prior) → pipeline/work/gen-combos.json
// Then `assemble` adds them as entries (src "combo", ids "c:…") and the word stages treat them like any other entry.
import fs from 'node:fs';
import path from 'node:path';
import { convertLatexToMarkup, validateLatex } from 'mathlive';
import { readJson } from '../dict/build.ts';
import { askJSON } from './lib/deepseek.ts';
import { Store, fillStore } from './lib/store.ts';
import { COMBOS_AREA, COMBOS_MINED, COMBO_AREAS } from './prompts.ts';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const WORK = path.join(ROOT, 'pipeline', 'work');
export const C = {
  mined: path.join(WORK, 'combo-mined.json'),
  minedStore: path.join(WORK, 'combo-mined-store.json'),
  areaStore: path.join(WORK, 'combo-area-store.json'),
  out: path.join(WORK, 'gen-combos.json'),
};
const V = { mined: 'v1', area: 'v1' };

export interface RawCombo {
  id?: string;
  latex: string;
  cat?: string;
  prior?: number;
  zh?: { name?: string; kw?: string[] };
  en?: { name?: string; kw?: string[] };
  /** Formulas in the corpus that use it. */
  corpus?: number;
  from?: string[];
}

/** Every formula of the corpus files in data/ (Wikipedia dump and im2latex). */
function* corpus(): Generator<string> {
  const dir = path.join(ROOT, 'pipeline', 'data');
  for (const sub of ['wiki', 'im2latex']) {
    const d = path.join(dir, sub);
    if (!fs.existsSync(d)) continue;
    for (const f of fs.readdirSync(d)) {
      const file = path.join(d, f);
      if (f.endsWith('.json')) {
        const j = JSON.parse(fs.readFileSync(file, 'utf8')) as unknown;
        for (const x of Array.isArray(j) ? j : Object.values(j as Record<string, unknown>)) if (typeof x === 'string') yield x;
      } else if (f.endsWith('.lst')) for (const l of fs.readFileSync(file, 'latin1').split('\n')) if (l) yield l;
    }
  }
}

/** One spelling for counting: no spaces, \rm and \operatorname read as \mathrm, braces around one token kept. */
const normalize = (s: string) =>
  s
    .replace(/\s+/g, '')
    .replace(/\\operatorname\*?\{/g, '\\mathrm{')
    .replace(/\{\\rm([A-Za-z]+)\}/g, '\\mathrm{$1}')
    .replace(/\\(mathbb|mathcal|mathfrak|mathscr|mathsf|mathbf|mathrm|boldsymbol)([A-Za-z])(?![A-Za-z])/g, '\\$1{$2}')
    .replace(/_([A-Za-z0-9])(?![A-Za-z0-9])/g, '_{$1}')
    .replace(/\^([A-Za-z0-9])(?![A-Za-z0-9])/g, '^{$1}');

const PATTERNS: [string, RegExp][] = [
  ['font', /\\(mathbb|mathcal|mathfrak|mathscr|mathsf|mathbf|boldsymbol)\{([A-Za-z0-9])\}/g],
  ['operator', /\\mathrm\{([A-Za-z]{2,10})\}/g],
  ['accent', /\\(hat|bar|tilde|vec|dot|ddot|check|widehat|widetilde)\{(\\?[A-Za-z]+)\}/g],
  ['index', /(\\[A-Za-z]+|[A-Za-z])_\{(ij|ijk|kl|\\mu\\nu|\\alpha\\beta|\\mu|\\nu|0|\\mathrm\{[A-Za-z]{1,3}\})\}/g],
];

export function mine(top = 400) {
  const counts = new Map<string, { n: number; kind: string }>();
  let total = 0;
  for (const raw of corpus()) {
    total++;
    const f = normalize(raw);
    const seen = new Set<string>();
    for (const [kind, re] of PATTERNS)
      for (const m of f.matchAll(re)) {
        if (seen.has(m[0])) continue;
        seen.add(m[0]);
        const c = counts.get(m[0]) ?? { n: 0, kind };
        c.n++;
        counts.set(m[0], c);
      }
  }
  // The most frequent of each kind, so plentiful kinds (bold letters) do not crowd out the others.
  const byKind = new Map<string, { latex: string; n: number; kind: string }[]>();
  for (const [latex, c] of counts) byKind.set(c.kind, [...(byKind.get(c.kind) ?? []), { latex, ...c }]);
  const out = [...byKind.values()].flatMap(list => list.sort((a, b) => b.n - a.n).slice(0, top / PATTERNS.length)).filter(c => c.n >= 20);
  fs.writeFileSync(C.mined, JSON.stringify({ total, candidates: out.sort((a, b) => b.n - a.n) }, null, 1));
  console.log(`combos: ${total} formulas, ${counts.size} distinct candidates, ${out.length} kept for judging`);
  return out;
}

const clean = (it: RawCombo): RawCombo | null => {
  const latex = String(it.latex ?? '').trim();
  if (!latex || !it.zh?.name || !it.en?.name) return null;
  return { latex, cat: String(it.cat ?? 'other'), prior: Number(it.prior) || 2, zh: it.zh, en: it.en };
};

/** Formulas using a template; slots match any short argument. */
function countTemplates(templates: string[]): Map<string, number> {
  const SLOT = '(?:\\{[^{}]{1,12}\\}|\\\\?[A-Za-z0-9]{1,3})';
  // Literal parts with braces made optional (x_{0} and x_0 both count), slots in between.
  const literal = (p: string) => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\\([{}])/g, '\\$1?');
  // A template that starts with a plain letter (g_{#?}) must not match inside a command (\log_{2}).
  const start = (t: string) => (/^[A-Za-z]/.test(t) ? '(?<![A-Za-z\\\\])' : '');
  const res = templates.map(t => new RegExp(start(t) + normalize(t).split(/#[0-9@?]/).map(literal).join(SLOT) + '(?![A-Za-z])'));
  const n = new Map(templates.map(t => [t, 0]));
  for (const raw of corpus()) {
    const f = normalize(raw);
    templates.forEach((t, i) => {
      if (res[i].test(f)) n.set(t, n.get(t)! + 1);
    });
  }
  return n;
}

const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40);

export async function combos() {
  const mined = fs.existsSync(C.mined) ? readJson<{ candidates: { latex: string; n: number }[] }>(C.mined, { candidates: [] }).candidates : mine();
  // 1. Mined candidates, 50 per request; each candidate stores the items it turned into (often none).
  const minedStore = new Store<RawCombo[]>(C.minedStore, V.mined);
  const r1 = await fillStore(minedStore, mined, c => c.latex, 50, async b => {
    const reply = await askJSON<{ items?: RawCombo[] }>(COMBOS_MINED, b.map(c => `${c.latex}\t${c.n}`).join('\n'), { label: `combos mined ${b[0].latex}`, effort: 'high' });
    const got = new Map<string, RawCombo[]>(b.map(c => [c.latex, []]));
    // Items are not tied to candidates in the reply; keep them all on the batch's first candidate.
    got.set(b[0].latex, (reply.items ?? []).map(clean).filter((x): x is RawCombo => !!x));
    return got;
  });
  // 2. Per area.
  const areaStore = new Store<RawCombo[]>(C.areaStore, V.area);
  const r2 = await fillStore(areaStore, Object.keys(COMBO_AREAS), a => a, 1, async ([a]) => {
    const reply = await askJSON<{ items?: RawCombo[] }>(COMBOS_AREA, `Area: ${COMBO_AREAS[a]}`, { label: `combos ${a}`, effort: 'high' });
    return new Map([[a, (reply.items ?? []).map(clean).filter((x): x is RawCombo => !!x)]]);
  });
  // 3. Merge by template: the first name wins, other names become keywords.
  const byLatex = new Map<string, RawCombo>();
  const add = (it: RawCombo, from: string) => {
    const key = normalize(it.latex);
    const have = byLatex.get(key);
    if (!have) {
      byLatex.set(key, { ...it, from: [from] });
      return;
    }
    have.from = [...new Set([...(have.from ?? []), from])];
    have.prior = Math.max(have.prior ?? 1, it.prior ?? 1);
    for (const l of ['zh', 'en'] as const) {
      const a = have[l]!;
      const b = it[l]!;
      a.kw = [...new Set([...(a.kw ?? []), ...(b.name && b.name !== a.name ? [b.name] : []), ...(b.kw ?? [])])].filter(w => w !== a.name);
    }
  };
  for (const c of mined) for (const it of minedStore.get(c.latex) ?? []) add(it, 'corpus');
  for (const a of Object.keys(COMBO_AREAS)) for (const it of areaStore.get(a) ?? []) add(it, a);
  // Rules the model does not always keep (see COMBO_RULES):
  const text = (latex: string) => {
    try {
      return convertLatexToMarkup(latex).replace(/<[^>]*>/g, '').replace(/[\s\u200b]/g, '');
    } catch {
      return '';
    }
  };
  const rejected: string[] = [];
  const reject = (c: RawCombo, why: string) => (rejected.push(`${c.latex} (${why})`), false);
  const list = [...byLatex.values()].filter(c => {
    // a plain Latin letter with an index slot (A_{#?}, t_{#?}) is a quantity written as a plain letter
    if (/^[A-Za-z][_^]\{?#/.test(c.latex)) return reject(c, 'plain letter with an index');
    // one existing command is not a combination
    if (/^\\[A-Za-z]+$/.test(c.latex)) return reject(c, 'a single command');
    // operator names go in alone; the argument is typed after
    if (/\(#|\(\s*#/.test(c.latex)) return reject(c, 'with an argument');
    // \operatorname{min} is what \min already prints
    const op = c.latex.match(/^\\operatorname\{([A-Za-z]+)\}$/)?.[1];
    if (op && !validateLatex(`\\${op}`).some(e => e.code === 'unknown-command') && text(`\\${op}`) === op) return reject(c, `same as \\${op}`);
    return true;
  });
  if (rejected.length) console.log(`combos: ${rejected.length} rejected by rule: ${rejected.join(', ')}`);
  const freq = countTemplates(list.map(c => c.latex));
  const ids = new Set<string>();
  for (const c of list) {
    c.corpus = freq.get(c.latex) ?? 0;
    let id = `c:${slug(c.en?.name ?? c.latex) || 'combo'}`;
    while (ids.has(id)) id += '-2';
    ids.add(id);
    c.id = id;
  }
  list.sort((a, b) => (b.corpus ?? 0) - (a.corpus ?? 0));
  fs.writeFileSync(C.out, JSON.stringify(list, null, 1) + '\n');
  console.log(
    `combos: ${r1.asked} mined candidates and ${r2.asked} areas asked; ${list.length} fixed notations ` +
      `(${list.filter(c => c.from?.includes('corpus')).length} from the corpus), ${list.filter(c => !c.corpus).length} never seen in the corpus`,
  );
}
