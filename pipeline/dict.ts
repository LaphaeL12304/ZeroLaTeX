// Dictionary pipeline driven by deepseek-flash.
//
// Entries (which symbols and structures, their templates):
//   node pipeline/dict.ts seed       MathLive's supported commands/environments → pipeline/work/seed.json
//   node pipeline/dict.ts gen        names, keywords, templates for every command + structure templates
//   node pipeline/dict.ts review     second pass that fixes names/keywords/templates, then assemble
//   node pipeline/dict.ts std        which package each command needs (or MathLive-only)
//   node pipeline/dict.ts generic    general words (矩阵, arrow) → one default entry each, seen across the whole dictionary
//   node pipeline/dict.ts readings   how people read formulas aloud (SciFormula) → candidate words
//   node pipeline/dict.ts combos     fixed notations (ℒ, Tr, GL, δ_□) mined from the corpus and listed per area
//   node pipeline/dict.ts assemble   → dict/entries.json and the candidate-word pool pipeline/work/pool.<lang>.json
//
// Words (pipeline/words.ts; every model answer is kept per item, so reruns only ask for what is new):
//   dupes, profile, wordgen, classify, variants, judge, finalize → dict/zh-Hans.json, dict/en.json
//   (the judge step's split runs go to a stronger model: pipeline/work/band-todo.<lang>.json → band.<lang>.json)
//
// Then:
//   node pipeline/dict.ts pinyin     find wrong pinyin readings → dict/pinyin-overrides.json
//   node pipeline/dict.ts build      compile → dict/dist/dict.json
//   node pipeline/dict.ts queries2   simulated user queries, written without seeing our words
//   node pipeline/dict.ts eval       run the matcher on those queries → pipeline/work/eval.json (and the older set)
//   node pipeline/dict.ts report     HTML summary → pipeline/work/report.html
//   node pipeline/dict.ts words      every word step and what follows, in order; `all` also runs the entry steps
//
// Options: --only=frac,sqrt (commands or ids to process), --lang=en, --runs=3
// Every DeepSeek reply is also cached in pipeline/work/cache/deepseek, and every real call's tokens go to pipeline/work/cache/deepseek-usage.jsonl.
import fs from 'node:fs';
import path from 'node:path';
import { LANGS, compile, readJson, type GroupSource, type Locale, type LocaleEntry, type SourceEntry } from '../dict/build.ts';
import { candidates } from '../src/core/candidates.ts';
import type { Entry } from '../src/core/types.ts';
import { askJSON, chunk, pMap, usageLine } from './lib/deepseek.ts';
import { Store, fillStore } from './lib/store.ts';
import { cleanEn, cleanZh, hasCJK, templateProblems } from './lib/validate.ts';
import { GENERIC, GEN_COMMANDS, GEN_STRUCTURES, PINYIN, QUERIES, READINGS, REVIEW, STD, STRUCTURE_DOMAINS } from './prompts.ts';
import { W, applyDupes, classify, dupeGroups, dupes, finalize, judge, judgeOwn, profile, queries2, variants, wordgen } from './words.ts';
import { pinyin } from 'pinyin-pro';
import { writeReport } from './report.ts';
import { corpusPrior, shareToPrior, type CorpusFreq } from './corpus.ts';
import { C, combos, mine, type RawCombo } from './combos.ts';
import { convertLatexToMarkup } from 'mathlive';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const DICT = path.join(ROOT, 'dict'); // the dictionary the app ships
const WORK = path.join(ROOT, 'pipeline', 'work'); // model answers and intermediate files (not published)
const MANUAL = path.join(ROOT, 'pipeline', 'manual'); // hand decisions
const F = {
  seed: path.join(WORK, 'seed.json'),
  genCommands: path.join(WORK, 'gen-commands.json'),
  genStructures: path.join(WORK, 'gen-structures.json'),
  reviewLog: path.join(WORK, 'review-log.json'),
  assembleLog: path.join(WORK, 'assemble-log.json'),
  pinyinLlm: path.join(WORK, 'pinyin-llm.json'),
  queries: path.join(WORK, 'queries.json'),
  corpus: path.join(WORK, 'corpus-freq.json'),
  eval: path.join(WORK, 'eval.json'),
  entries: path.join(DICT, 'entries.json'),
  overrides: path.join(DICT, 'pinyin-overrides.json'),
  pinyinManual: path.join(MANUAL, 'pinyin-manual.json'),
  manual: path.join(MANUAL, 'manual.json'),
  generic: path.join(WORK, 'generic.json'),
  readings: path.join(WORK, 'readings.json'),
  std: path.join(WORK, 'std.json'),
  compiled: path.join(DICT, 'dist', 'dict.json'),
  locale: (l: string) => path.join(DICT, `${l}.json`),
};

const args = Object.fromEntries(
  process.argv.slice(3).map(a => {
    const [k, v] = a.replace(/^--/, '').split('=');
    return [k, v ?? 'true'];
  }),
);
const only = args.only ? new Set(args.only.split(',')) : null;

const write = (file: string, data: unknown) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(data, null, 1) + '\n');
};

interface RawLocale {
  name?: string;
  kw?: string[];
}
interface RawItem {
  cmd?: string;
  id?: string;
  keep?: boolean;
  alias_of?: string | null;
  cat?: string;
  latex?: string;
  prior?: number;
  zh?: RawLocale;
  en?: RawLocale;
  domain?: string;
}
interface Fix {
  id: string;
  zh?: RawLocale;
  en?: RawLocale;
  prior?: number;
  latex?: string;
  reason?: string;
}
interface ReviewLog {
  fixes: Fix[];
  drops: { id: string; reason: string }[];
  /** pipeline/manual/manual.json only: display names by hand, applied last. */
  names?: Record<string, { zh?: string; en?: string }>;
}

// ───────────────────────── seed ─────────────────────────
const SEED_EXTRA = ['bmod', 'amalg'];
async function seed() {
  const { validateLatex } = await import('mathlive');
  const src = fs.readFileSync(path.join(ROOT, 'node_modules/mathlive/mathlive.mjs'), 'utf8');
  const names = new Set<string>();
  for (const m of src.matchAll(/["'`]\\?\\?([a-zA-Z]+\*?)["'`]/g)) names.add(m[1]);
  const commands: string[] = [];
  const environments: string[] = [];
  for (const n of names) {
    if (!n.endsWith('*') && !validateLatex(`\\${n}`).some(e => e.code === 'unknown-command')) commands.push(n);
    const ee = validateLatex(`\\begin{${n}}a\\end{${n}}`);
    if (!ee.some(e => e.code === 'unknown-environment' || e.code === 'unknown-command')) environments.push(n);
  }
  // Commands MathLive supports that the scan above misses (found by checking a formula corpus against validateLatex).
  for (const n of SEED_EXTRA) if (!commands.includes(n) && !validateLatex(`\\${n}`).some(e => e.code === 'unknown-command')) commands.push(n);
  write(F.seed, { commands: commands.sort(), environments: environments.sort() });
  console.log(`seed: ${commands.length} commands, ${environments.length} environments`);
}

// ───────────────────────── gen ─────────────────────────
async function gen() {
  const { commands } = readJson<{ commands: string[] }>(F.seed, { commands: [] });
  const todo = only ? commands.filter(c => only.has(c)) : commands;
  console.log(`gen: ${todo.length} commands`);
  const batches = chunk(todo, 30);
  const replies = await pMap(batches, b =>
    askJSON<{ items: RawItem[] }>(GEN_COMMANDS, 'Commands:\n' + b.map(c => `\\${c}`).join('\n'), { label: `gen ${b[0]}…` }),
  );
  const byCmd = new Map(readJson<RawItem[]>(F.genCommands, []).map(i => [i.cmd!, i]));
  const missing: string[] = [];
  replies.forEach((r, i) => {
    if (r instanceof Error) {
      console.error(`  ${r.message}`);
      return;
    }
    const got = new Map((r.items ?? []).map(it => [String(it.cmd ?? '').replace(/^\\/, ''), it]));
    for (const c of batches[i]) {
      const it = got.get(c);
      if (it) byCmd.set(c, { ...it, cmd: c });
      else missing.push(c);
    }
  });
  write(F.genCommands, [...byCmd.values()].sort((a, b) => a.cmd!.localeCompare(b.cmd!)));
  if (missing.length) console.warn(`  no reply for ${missing.length} commands: ${missing.slice(0, 20).join(' ')}`);

  if (only) return;
  console.log(`gen: structures in ${Object.keys(STRUCTURE_DOMAINS).length} areas`);
  const domains = Object.entries(STRUCTURE_DOMAINS);
  const sreplies = await pMap(domains, ([name, text]) =>
    askJSON<{ items: RawItem[] }>(GEN_STRUCTURES, `Area: ${text}`, { label: `structures ${name}` }),
  );
  const structures: RawItem[] = [];
  const ids = new Set<string>();
  sreplies.forEach((r, i) => {
    if (r instanceof Error) return console.error(`  ${r.message}`);
    for (const it of r.items ?? []) {
      let id = `s:${String(it.id ?? '').toLowerCase().replace(/[^a-z0-9-]+/g, '-')}`;
      while (ids.has(id)) id += '-2';
      ids.add(id);
      structures.push({ ...it, id, domain: domains[i][0] });
    }
  });
  write(F.genStructures, structures);
  console.log(`  ${structures.length} structures`);
}

// ───────────────────────── assemble ─────────────────────────
function toLocale(lang: 'zh-Hans' | 'en', raw: RawLocale | undefined, cmd?: string): LocaleEntry | null {
  const name = String(raw?.name ?? '').trim();
  if (!name) return null;
  if (lang === 'zh-Hans') return hasCJK(name) ? { name, kw: cleanZh(name, raw?.kw) } : null;
  return /^[\x20-\x7e]+$/.test(name) ? { name, kw: cleanEn(name, raw?.kw, cmd) } : null;
}

function assemble(review: ReviewLog = readJson<ReviewLog>(F.reviewLog, { fixes: [], drops: [] })) {
  const genC = readJson<RawItem[]>(F.genCommands, []);
  const genS = readJson<RawItem[]>(F.genStructures, []);
  const corpus = readJson<CorpusFreq | null>(F.corpus, null);
  const log: {
    dropped: { id: string; reason: string }[];
    problems: { id: string; problem: string }[];
    merged: string[];
    readings: string[];
  } = { dropped: [], problems: [], merged: [], readings: [] };

  const byCmd = new Map(genC.map(i => [i.cmd!, i]));
  const comboCount = new Map<string, number>();
  const aliases = new Map<string, string[]>();
  const raws: { src: SourceEntry; zh?: RawLocale; en?: RawLocale }[] = [];

  for (const it of genC) {
    const cmd = it.cmd!;
    const canon = it.alias_of ? String(it.alias_of).replace(/^\\/, '') : '';
    if (canon && canon !== cmd && byCmd.has(canon) && byCmd.get(canon)!.keep !== false && !byCmd.get(canon)!.alias_of) {
      aliases.set(canon, [...(aliases.get(canon) ?? []), cmd]);
      continue;
    }
    if (it.keep === false && !canon) {
      log.dropped.push({ id: cmd, reason: 'gen: rarely used' });
      continue;
    }
    raws.push({
      src: { id: cmd, cmd, latex: String(it.latex ?? `\\${cmd}`), cat: String(it.cat ?? 'other'), prior: Number(it.prior) || 2, src: 'cmd' },
      zh: it.zh,
      en: it.en,
    });
  }
  for (const it of genS) {
    raws.push({
      src: { id: it.id!, latex: String(it.latex ?? ''), cat: String(it.cat ?? 'structure'), prior: Number(it.prior) || 2, src: 'structure' },
      zh: it.zh,
      en: it.en,
    });
  }
  // Fixed notations (pipeline/combos.ts). They come last, so one that equals an existing template folds into it.
  for (const it of readJson<RawCombo[]>(C.out, [])) {
    raws.push({
      src: { id: it.id!, latex: it.latex, cat: it.cat ?? 'other', prior: it.prior ?? 2, src: 'combo' },
      zh: it.zh as RawLocale,
      en: it.en as RawLocale,
    });
    comboCount.set(it.id!, it.corpus ?? 0);
  }

  // Review layer, then hand-written fixes from pipeline/manual/manual.json on top
  const manual = readJson<ReviewLog>(F.manual, { fixes: [], drops: [] });
  const fixes = new Map(review.fixes.map(f => [f.id, f]));
  for (const m of manual.fixes) fixes.set(m.id, { ...fixes.get(m.id), ...m });
  const drops = new Map([...review.drops, ...manual.drops].map(d => [d.id, d.reason]));

  const sources: SourceEntry[] = [];
  const zh: Locale = {};
  const en: Locale = {};
  const byLatex = new Map<string, string>();
  for (const r of raws) {
    const id = r.src.id;
    if (drops.has(id)) {
      log.dropped.push({ id, reason: `review: ${drops.get(id)}` });
      continue;
    }
    const fix = fixes.get(id);
    let latex = r.src.latex;
    if (fix?.latex) {
      const p = templateProblems(fix.latex, r.src.cmd);
      if (p.length) log.problems.push({ id, problem: `review template rejected (${p.join('; ')}): ${fix.latex}` });
      else latex = fix.latex;
    }
    const problems = templateProblems(latex, r.src.cmd);
    if (problems.length) {
      log.dropped.push({ id, reason: `template ${latex}: ${problems.join('; ')}` });
      continue;
    }
    const src: SourceEntry = { ...r.src, latex };
    if (aliases.has(id)) src.aliases = aliases.get(id);
    // Prior: the model's estimate, blended with real usage counts when a corpus has been counted.
    let prior = fix?.prior ?? r.src.prior;
    if (corpus && src.cmd) prior = 0.4 * prior + 0.6 * corpusPrior(corpus, [src.cmd, ...(src.aliases ?? [])]);
    else if (corpus && comboCount.has(id)) prior = 0.4 * prior + 0.6 * shareToPrior(comboCount.get(id)! / corpus.total);
    src.prior = Math.max(1, Math.min(5, Math.round(prior)));
    let lzh = toLocale('zh-Hans', fix?.zh ?? r.zh);
    let len = toLocale('en', fix?.en ?? r.en, src.cmd);
    // Words the model gave for alias commands (\to: 趋于, tends to) also describe the canonical one.
    for (const a of src.aliases ?? []) {
      const ar = byCmd.get(a)!;
      const mergeIn = (l: LocaleEntry | null, al: LocaleEntry | null): LocaleEntry | null =>
        !al ? l : !l ? al : { name: l.name, kw: [...new Set([...l.kw, ...(al.name !== l.name ? [al.name] : []), ...al.kw])] };
      lzh = mergeIn(lzh, toLocale('zh-Hans', ar.zh));
      len = mergeIn(len, toLocale('en', ar.en, a));
    }
    if (!lzh) log.problems.push({ id, problem: 'no usable Chinese name' });
    if (!len) log.problems.push({ id, problem: 'no usable English name' });

    // Same template as an existing entry (slots counted alike): fold the keywords into it instead of adding a duplicate.
    const sameKey = latex.replace(/#0/g, '#?').replace(/\s+/g, '');
    const dup = byLatex.get(sameKey);
    if (dup) {
      for (const [loc, l] of [
        [zh, lzh],
        [en, len],
      ] as const) {
        if (!l) continue;
        const t = loc[dup];
        if (t) t.kw = [...new Set([...t.kw, ...(t.name === l.name ? [] : [l.name]), ...l.kw])];
        else loc[dup] = l;
      }
      log.merged.push(`${id} → ${dup}`);
      continue;
    }
    byLatex.set(sameKey, id);
    sources.push(src);
    if (lzh) zh[id] = lzh;
    if (len) en[id] = len;
  }

  // Where each command comes from (LaTeX kernel, a package, or MathLive/texvc only).
  const std = readJson<Record<string, string>>(F.std, {});
  for (const s of sources) {
    if (s.cmd && std[s.cmd]) s.pkg = std[s.cmd];
    if (s.pkg === 'mathlive') s.prior = Math.min(s.prior, 2); // breaks in a normal LaTeX document: let standard forms lead
  }
  // Folding one entry into another: its commands become aliases, its names and words join the other's pool.
  const redirect = new Map<string, string>();
  const fold = (from: SourceEntry, into: SourceEntry) => {
    const names = [from.cmd, ...(from.aliases ?? [])].filter((c): c is string => !!c && c !== into.cmd);
    if (names.length) into.aliases = [...new Set([...(into.aliases ?? []), ...names])];
    if (from.defaults?.length) into.defaults = [...new Set([...(into.defaults ?? []), ...from.defaults])];
    into.prior = Math.max(into.prior, from.prior);
    for (const loc of [zh, en]) {
      const a = loc[from.id];
      if (!a) continue;
      const t = loc[into.id];
      if (t) t.kw = [...new Set([...t.kw, ...(a.name !== t.name ? [a.name] : []), ...a.kw])];
      else loc[into.id] = a;
      delete loc[from.id];
    }
    redirect.set(from.id, into.id);
  };

  // A MathLive-only spelling that renders exactly like a standard one (\R and \mathbb{R}) is folded into the standard
  // entry as an alias: typing R still finds it, but what gets inserted works in a normal LaTeX document.
  const isStandard = (s: SourceEntry) => s.pkg !== 'mathlive';
  const groups = new Map<string, SourceEntry[]>();
  for (const s of sources) {
    // Only plain symbols: with argument slots, a sample like x hides differences (\ce vs \mathrm).
    if (s.latex.includes('#')) continue;
    try {
      const markup = convertLatexToMarkup(s.latex);
      if (!markup.replace(/<[^>]*>/g, '').replace(/[\s​]/g, '')) continue; // renders as nothing
      groups.set(markup, [...(groups.get(markup) ?? []), s]);
    } catch {
      /* already rejected by templateProblems */
    }
  }
  for (const g of groups.values()) {
    const keep = g.filter(isStandard).sort((a, b) => b.prior - a.prior || a.latex.length - b.latex.length)[0];
    if (!keep) continue;
    for (const r of g.filter(s => !isStandard(s))) {
      fold(r, keep);
      log.merged.push(`${r.id} → ${keep.id} (same rendering)`);
    }
  }
  sources.splice(0, sources.length, ...sources.filter(s => !redirect.has(s.id)));

  // A structure that is only slots around one existing symbol (#0 \cap #?, \neg #0) adds nothing to the symbol:
  // its names join the symbol's word pool and the structure goes.
  const plain = new Map(sources.filter(s => !s.latex.includes('#')).map(s => [s.latex.replace(/\s+/g, ''), s]));
  for (const s of sources) {
    if (!s.latex.includes('#') || redirect.has(s.id)) continue;
    const target = plain.get(s.latex.replace(/#[0-9@?]/g, '').replace(/\s+/g, ''));
    if (!target || redirect.has(target.id)) continue;
    // A fixed notation never takes over an established entry (\mathrm{d} "exterior derivative" vs 微分 \mathrm{d}#0):
    // its names join the established one instead.
    if (target.src === 'combo' && s.src !== 'combo') {
      fold(target, s);
      log.merged.push(`${target.id} → ${s.id} (fixed notation equal to it but for slots)`);
      continue;
    }
    fold(s, target);
    log.merged.push(`${s.id} → ${target.id} (only slots around it)`);
  }
  sources.splice(0, sources.length, ...sources.filter(s => !redirect.has(s.id)));

  // Entries that look the same or share a name (decided by the dupes step): true synonyms merge, others are renamed.
  const dupeLog: string[] = [];
  applyDupes(sources, { 'zh-Hans': zh, en }, fold, dupeLog);
  log.merged.push(...dupeLog);
  // Display names set by hand (pipeline/manual/manual.json "names") win over the renames above; the old name stays a word.
  for (const [id, n] of Object.entries(manual.names ?? {}))
    for (const [loc, want] of [
      [zh, n.zh],
      [en, n.en],
    ] as const) {
      const l = loc[id];
      if (!l || !want || l.name === want) continue;
      l.kw = [l.name, ...l.kw.filter(w => w !== want)];
      l.name = want;
    }

  // How people actually read formulas aloud (SciFormula): readings heard at least twice become candidate words.
  const finalId = (id: string) => {
    let x = id;
    for (let i = 0; i < 5 && redirect.has(x); i++) x = redirect.get(x)!;
    return x;
  };
  const heard = readJson<Record<string, { zh: Record<string, number>; en: Record<string, number> }>>(F.readings, {});
  for (const [rid, c] of Object.entries(heard)) {
    const id = finalId(rid);
    for (const [loc, words] of [
      [zh, c.zh],
      [en, c.en],
    ] as const) {
      const l = loc[id];
      if (!l) continue;
      const add = Object.entries(words)
        .filter(([w, n]) => n >= minCount(words) && w !== l.name && !l.kw.includes(w) && !NUMERAL.test(w))
        .sort((a, b) => b[1] - a[1])
        .map(([w]) => w)
        .slice(0, 4);
      l.kw.push(...add);
      log.readings.push(...add.map(w => `${id}: ${w}`));
    }
  }

  // General words (矩阵, arrow): their default entry gets the word with a boost; other entries keep it as a candidate.
  const generic = readJson<{ word: string; id: string }[]>(F.generic, []);
  const byId = new Map(sources.map(s => [s.id, s]));
  for (const { word, id: gid } of generic) {
    const id = finalId(gid);
    const loc = hasCJK(word) ? zh : en;
    const target = loc[id];
    const src = byId.get(id);
    if (!target || !src) continue;
    const same = (s: string) => s.toLowerCase() === word.toLowerCase();
    if (!same(target.name) && !target.kw.some(same)) target.kw.unshift(word);
    src.defaults = [...(src.defaults ?? []), word];
  }

  // Associated words are judged by the word stages (pipeline/words.ts); here every candidate goes into the pool.
  const left = dupeGroups(sources, { 'zh-Hans': zh, en });
  if (left.length) log.problems.push(...left.map(g => ({ id: g.join(' '), problem: 'same look or same name, not decided yet (run the dupes step)' })));
  write(W.pool('zh-Hans'), zh);
  write(W.pool('en'), en);
  write(W.redirect, Object.fromEntries([...redirect.keys()].map(k => [k, finalId(k)])));
  write(F.entries, sources);
  write(F.assembleLog, log);
  console.log(
    `assemble: ${sources.length} entries (${sources.filter(s => s.src === 'cmd').length} commands, ` +
      `${sources.filter(s => s.src === 'structure').length} structures), ${[...aliases.values()].flat().length} aliases, ` +
      `${log.dropped.length} dropped, ${log.merged.length} merged, ${log.problems.length} problems, ` +
      `${log.readings.length} keywords from spoken readings, ${left.length} look-alike or same-name groups undecided`,
  );
}

// ───────────────────────── readings ─────────────────────────
const MIN_READINGS = 2;
/** Readings that are just numbers (二, 三位数, two, one-half): what was said about the operand, not the symbol. */
const NUMERAL =
  /^[〇零一二三四五六七八九十百千万两半]+$|位数|\b(one|two|three|four|five|six|seven|eight|nine|ten|half|third|quarter|digits?|mono|di|tri|tetra|penta|hexa)\b/;
/** A reading must be heard at least twice, and not be rare next to the usual one (分之 2473× vs 比上 3×). */
const minCount = (words: Record<string, number>) => Math.max(MIN_READINGS, Math.min(10, 0.05 * Math.max(...Object.values(words))));
async function readings() {
  const file = path.join(ROOT, 'pipeline', 'data', 'sciformula', 'SciFormula.jsonl');
  if (!fs.existsSync(file)) throw new Error('pipeline/data/sciformula/SciFormula.jsonl is missing (see pipeline/README.md)');
  const rows = new Map<string, { latex: string; zh?: string; en?: string }>();
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    const r = JSON.parse(line) as { id: string; latex_formula?: string; zh_transcript?: string; en_transcript?: string };
    const cur = rows.get(r.id) ?? { latex: String(r.latex_formula ?? '') };
    if (r.zh_transcript) cur.zh = r.zh_transcript;
    if (r.en_transcript) cur.en = r.en_transcript;
    rows.set(r.id, cur);
  }
  const list = [...rows.values()].filter(r => r.latex && (r.zh || r.en));
  const flat = (s?: string) => String(s ?? '').replace(/\s+/g, ' ').trim();
  console.log(`readings: ${list.length} formulas`);
  const replies = await pMap(chunk(list, 40), b =>
    askJSON<{ items?: { latex?: string; zh?: string; en?: string }[] }>(
      READINGS,
      b.map(r => `${flat(r.latex)}\t${flat(r.zh)}\t${flat(r.en)}`).join('\n'),
      { label: 'readings' },
    ),
  );

  // Map what the model names (\sqrt, ^2, |x| …) to entry ids.
  const sources = readJson<SourceEntry[]>(F.entries, []);
  const byCmd = new Map<string, string>();
  for (const s of sources) for (const c of [s.cmd, ...(s.aliases ?? [])]) if (c) byCmd.set(c, s.id);
  const byTemplate = (t: string) => sources.find(s => s.latex.replace(/\s+/g, '') === t)?.id;
  const special: Record<string, string | undefined> = {
    '^2': byTemplate('#@^{2}'),
    '^3': byTemplate('#@^{3}'),
    '^n': byTemplate('#@^{#?}'),
    _: byTemplate('#@_{#?}'),
    "'": byTemplate("#@'"),
    '|x|': byTemplate('\\left|#0\\right|'),
  };
  const counts: Record<string, { zh: Record<string, number>; en: Record<string, number> }> = {};
  let unmapped = 0;
  for (const r of replies) {
    if (r instanceof Error) {
      console.error(`  ${r.message}`);
      continue;
    }
    for (const it of r.items ?? []) {
      const l = String(it.latex ?? '').trim();
      const id = special[l] ?? byCmd.get(l.replace(/^\\+/, '').replace(/[{[^_].*$/, ''));
      if (!id) {
        unmapped++;
        continue;
      }
      const c = (counts[id] ??= { zh: {}, en: {} });
      const zw = String(it.zh ?? '').trim().replace(/^的/, '');
      if (zw && hasCJK(zw) && [...zw].length <= 6) c.zh[zw] = (c.zh[zw] ?? 0) + 1;
      const ew = String(it.en ?? '').trim().toLowerCase().replace(/\s+of$/, '');
      if (ew && /^[a-z][a-z '\-]*$/.test(ew) && ew.split(' ').length <= 4) c.en[ew] = (c.en[ew] ?? 0) + 1;
    }
  }
  write(F.readings, counts);
  console.log(`  readings for ${Object.keys(counts).length} entries; ${unmapped} constructs not in the dictionary`);
  assemble();
}

// ───────────────────────── review ─────────────────────────
async function review() {
  assemble({ fixes: [], drops: [] }); // review the unreviewed state, so the result does not depend on earlier reviews
  const sources = readJson<SourceEntry[]>(F.entries, []);
  const zh = readJson<Locale>(W.pool('zh-Hans'), {});
  const en = readJson<Locale>(W.pool('en'), {});
  const todo = only ? sources.filter(s => only.has(s.id)) : sources;
  const batches = chunk(todo, 40);
  console.log(`review: ${todo.length} entries`);
  const replies = await pMap(batches, b =>
    askJSON<{ fixes?: Fix[]; drop?: { id: string; reason: string }[] }>(
      REVIEW,
      JSON.stringify(b.map(s => ({ id: s.id, latex: s.latex, cat: s.cat, prior: s.prior, zh: zh[s.id], en: en[s.id] }))),
      { label: `review ${b[0].id}…` },
    ),
  );
  const known = new Set(todo.map(s => s.id));
  const log: ReviewLog = only ? readJson<ReviewLog>(F.reviewLog, { fixes: [], drops: [] }) : { fixes: [], drops: [] };
  for (const r of replies) {
    if (r instanceof Error) {
      console.error(`  ${r.message}`);
      continue;
    }
    for (const f of r.fixes ?? []) if (known.has(f.id)) log.fixes = [...log.fixes.filter(x => x.id !== f.id), f];
    for (const d of r.drop ?? []) if (known.has(d.id)) log.drops = [...log.drops.filter(x => x.id !== d.id), d];
  }
  write(F.reviewLog, log);
  console.log(`  ${log.fixes.length} fixes, ${log.drops.length} drops`);
  assemble(log);
}

// ───────────────────────── generic ─────────────────────────
// ───────────────────────── std ─────────────────────────
async function sourcesOfCommands() {
  const cmds = readJson<RawItem[]>(F.genCommands, []).map(i => i.cmd!);
  // Per command, so adding commands later asks only about the new ones. The first run starts from pipeline/work/std.json.
  const store = new Store<string>(path.join(WORK, 'std-store.json'), 'v1');
  if (!store.keys().length) for (const [c, v] of Object.entries(readJson<Record<string, string>>(F.std, {}))) store.set(c, v);
  const r = await fillStore(store, cmds, c => c, 60, async b => {
    const reply = await askJSON<{ items?: { cmd: string; source: string }[] }>(STD, b.map(c => `\\${c}`).join('\n'), { label: `std ${b[0]}…` });
    const got = new Map<string, string>();
    for (const it of reply.items ?? []) {
      const c = String(it.cmd ?? '').replace(/^\\/, '');
      const src = String(it.source ?? '').toLowerCase().replace(/^other-package:/, '');
      if (b.includes(c) && /^[a-z]+$/.test(src)) got.set(c, src);
    }
    return got;
  });
  const out: Record<string, string> = {};
  for (const c of cmds) if (store.get(c)) out[c] = store.get(c)!;
  write(F.std, out);
  const counts: Record<string, number> = {};
  for (const v of Object.values(out)) counts[v] = (counts[v] ?? 0) + 1;
  console.log(`std: ${cmds.length} commands (asked ${r.asked}), ${Object.keys(out).length} classified:`, JSON.stringify(counts));
  assemble();
}

async function genericWords() {
  assemble();
  const sources = readJson<SourceEntry[]>(F.entries, []);
  const zh = readJson<Locale>(W.pool('zh-Hans'), {});
  const en = readJson<Locale>(W.pool('en'), {});
  const lines = sources.map(s => `${s.id}\t${s.latex}\t${zh[s.id]?.name ?? ''}\t${en[s.id]?.name ?? ''}`).join('\n');
  console.log(`generic: ${sources.length} entries in one request`);
  const r = await askJSON<{ defaults?: { word: string; id: string }[] }>(GENERIC, lines, { label: 'generic' });
  const ids = new Set(sources.map(s => s.id));
  const seen = new Set<string>();
  const out = (r.defaults ?? []).filter(d => {
    const w = String(d.word ?? '').trim();
    const ok = w && ids.has(d.id) && !seen.has(w.toLowerCase()) && (hasCJK(w) || /^[a-z][a-z0-9 \-]*$/i.test(w));
    if (ok) seen.add(w.toLowerCase());
    return ok;
  });
  write(F.generic, out);
  console.log(`  ${out.length} general words`);
  assemble();
}

// ───────────────────────── pinyin ─────────────────────────
async function pinyinCheck() {
  const words = [...new Set(LANGS.includes('zh-Hans') ? Object.values(readJson<Locale>(F.locale('zh-Hans'), {})).flatMap(l => [l.name, ...l.kw]) : [])].sort();
  const auto = (w: string) => pinyin(w, { toneType: 'none', type: 'array', nonZh: 'consecutive', v: true }).join(' ');
  // Per word: the corrected readings, or [] when the library's reading is right.
  const store = new Store<string[]>(path.join(WORK, 'pinyin-store.json'), 'v1');
  const r = await fillStore(store, words, w => w, 150, async b => {
    const reply = await askJSON<{ wrong?: { word: string; readings: string[] }[] }>(PINYIN, b.map(w => `${w}\t${auto(w)}`).join('\n'), {
      label: `pinyin ${b[0]}…`,
    });
    const got = new Map<string, string[]>(b.map(w => [w, []]));
    for (const w of reply.wrong ?? []) {
      const readings = (w.readings ?? []).map(x => x.toLowerCase().replace(/ü/g, 'v').trim()).filter(x => /^[a-z0-9 ]+$/.test(x));
      // Ignore "corrections" that only repeat the library's reading.
      if (got.has(w.word) && readings.length && !(readings.length === 1 && readings[0] === auto(w.word))) got.set(w.word, readings);
    }
    return got;
  });
  // A correction of an all-Chinese word must keep one syllable per character.
  const fits = (w: string, r: string) => !/^[㐀-鿿]+$/.test(w) || r.split(' ').length === [...w].length;
  const llm: Record<string, string[]> = {};
  for (const w of store.keys()) {
    const ok = store.get(w)!.filter(r => fits(w, r));
    if (ok.length) llm[w] = ok;
  }
  write(F.pinyinLlm, llm);
  const manual = readJson<Record<string, string[]>>(F.pinyinManual, {});
  write(F.overrides, { ...llm, ...manual });
  console.log(`pinyin: ${words.length} words (asked ${r.asked}); ${Object.keys(llm).length} corrections from the model, ${Object.keys(manual).length} by hand`);
}

// ───────────────────────── build ─────────────────────────
function build() {
  const sources = readJson<SourceEntry[]>(F.entries, []);
  const locales = Object.fromEntries(LANGS.map(l => [l, readJson<Locale>(F.locale(l), {})]));
  const groups = readJson<GroupSource[]>(path.join(DICT, 'groups.json'), []);
  const { entries, warnings } = compile(sources, locales, readJson(F.overrides, {}), groups);
  for (const w of warnings) console.warn('  warn:', w);
  write(F.compiled, entries);
  console.log(`build: ${entries.length} entries, ${entries.reduce((n, e) => n + e.keys.length, 0)} keys, ${warnings.length} warnings`);
}

// ───────────────────────── queries ─────────────────────────
interface Query {
  id: string;
  type: string;
  q: string;
}
async function queries() {
  const sources = readJson<SourceEntry[]>(F.entries, []);
  const todo = only ? sources.filter(s => only.has(s.id)) : sources;
  const batches = chunk(todo, 25);
  console.log(`queries: ${todo.length} entries`);
  const replies = await pMap(batches, b =>
    askJSON<{ items?: { id: string; queries?: Record<string, string> }[] }>(
      QUERIES,
      JSON.stringify(b.map(s => ({ id: s.id, latex: s.latex }))),
      { label: `queries ${b[0].id}…` },
    ),
  );
  const known = new Set(todo.map(s => s.id));
  const out: Query[] = [];
  for (const r of replies) {
    if (r instanceof Error) {
      console.error(`  ${r.message}`);
      continue;
    }
    for (const it of r.items ?? []) {
      if (!known.has(it.id)) continue;
      for (const [type, raw] of Object.entries(it.queries ?? {})) {
        // Space picks a candidate in the tool, so nobody can type one: run the words together.
        let q = String(raw ?? '').replace(/^\\/, '').replace(/\s+/g, '');
        if (type.startsWith('zh_') && type !== 'zh_chars') q = q.toLowerCase().replace(/[^a-z]/g, '');
        if (q) out.push({ id: it.id, type, q });
      }
    }
  }
  write(F.queries, out);
  console.log(`  ${out.length} queries`);
}

// ───────────────────────── eval ─────────────────────────
export interface EvalResult {
  /** Positions count rows of the popup as shown, the raw-input row included; `shown` = the answer is on screen. */
  /** `viaSet`: found only inside an option set's row (one more key to open it). */
  byType: Record<string, { n: number; top1: number; top3: number; shown: number; mrr: number; rows: number; viaSet: number }>;
  failures: { id: string; type: string; q: string; pos: number; got: string[] }[];
}
function evaluate() {
  // v2: queries written as a user from each entry's population (see the profile step); v1: the earlier set.
  evaluateOn(W.queries2, F.eval, 'v2');
  evaluateOn(F.queries, path.join(WORK, 'eval-v1.json'), 'v1');
}
function evaluateOn(queryFile: string, outFile: string, label: string) {
  if (!fs.existsSync(queryFile)) return;
  const dict = readJson<Entry[]>(F.compiled, []);
  const qs = readJson<Query[]>(queryFile, [])
    .filter(q => dict.some(e => e.id === q.id))
    .map(q => ({ ...q, q: q.q.replace(/\s+/g, '') })); // queries made before the no-space rule
  const byType: EvalResult['byType'] = {};
  const failures: EvalResult['failures'] = [];
  const prior = new Map(dict.map(e => [e.id, e.prior]));
  const t0 = Date.now();
  for (const q of qs) {
    const list = candidates(dict, q.q);
    let pos = list.findIndex(c => !c.raw && c.entry.id === q.id) + 1;
    const viaSet = !pos && list.some(c => !c.raw && c.entry.children?.includes(q.id));
    if (viaSet) pos = list.findIndex(c => !c.raw && c.entry.children?.includes(q.id)) + 1;
    const rows = list.filter(c => !c.raw).length;
    // "weighted": every query counts 2^(prior-1), so a common symbol weighs 16× a very rare one — closer to real use.
    for (const [key, w] of [
      [q.type, 1],
      ['all', 1],
      ['weighted', 2 ** ((prior.get(q.id) ?? 1) - 1)],
    ] as const) {
      const s = (byType[key] ??= { n: 0, top1: 0, top3: 0, shown: 0, mrr: 0, rows: 0, viaSet: 0 });
      s.n += w;
      s.rows += w * rows;
      if (viaSet) s.viaSet += w;
      if (pos === 1) s.top1 += w;
      if (pos && pos <= 3) s.top3 += w;
      if (pos) s.shown += w;
      if (pos) s.mrr += w / pos;
    }
    const got = list.slice(0, 3).map(c => (c.raw ? '(raw)' : c.entry.id));
    if (!pos || pos > 3) failures.push({ id: q.id, type: q.type, q: q.q, pos, got });
  }
  write(outFile, { byType, failures } satisfies EvalResult);
  console.log(`eval ${label}: ${qs.length} queries in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
  console.log('  type       n     top1   top3  shown  via set  avg rows');
  for (const [t, s] of Object.entries(byType)) {
    const pct = (x: number) => `${((100 * x) / s.n).toFixed(1)}%`.padStart(6);
    console.log(`  ${t.padEnd(9)} ${String(s.n).padStart(5)}  ${pct(s.top1)} ${pct(s.top3)} ${pct(s.shown)}   ${pct(s.viaSet)}  ${(s.rows / s.n).toFixed(2)}`);
  }
}

// ───────────────────────── main ─────────────────────────
const runs = Number(args.runs ?? 3);
const steps: Record<string, () => unknown> = {
  seed,
  gen,
  review,
  generic: genericWords,
  readings,
  std: sourcesOfCommands,
  assemble: () => assemble(),
  dupes: async () => {
    assemble();
    await dupes();
    assemble();
  },
  profile,
  wordgen,
  classify,
  variants,
  judge: async () => {
    for (const lang of (args.lang ? args.lang.split(',') : LANGS) as typeof LANGS) {
      await judge({ lang, runs });
      await judgeOwn({ lang, runs });
    }
  },
  finalize: () => finalize({ runs, langs: args.lang ? (args.lang.split(',') as typeof LANGS) : undefined }),
  pinyin: pinyinCheck,
  build,
  queries,
  queries2,
  eval: evaluate,
  report: () => writeReport(ROOT),
  'combos-mine': () => mine(),
  combos: async () => {
    await combos();
    assemble();
  },
};
const step = process.argv[2] ?? '';
const ENTRIES = ['seed', 'gen', 'review', 'std', 'generic', 'readings', 'combos'];
const WORDS = ['dupes', 'profile', 'wordgen', 'classify', 'variants', 'judge', 'finalize', 'pinyin', 'build', 'queries2', 'eval', 'report'];
const order = step === 'all' ? [...ENTRIES, ...WORDS] : step === 'words' ? WORDS : [step];
if (!order.every(s => s in steps)) {
  console.error(`usage: node pipeline/dict.ts <${[...Object.keys(steps), 'words', 'all'].join('|')}> [--only=a,b] [--lang=en] [--runs=3]`);
  process.exit(1);
}
for (const s of order) await steps[s]();
console.log(usageLine());
