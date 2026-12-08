// Word stages of the dictionary pipeline (run through pipeline/dict.ts). Every model answer is kept per item
// (pipeline/lib/store.ts), so a rerun only asks for what is new, and new entries get the same treatment as old ones.
//
//   dupes     entries that look the same, or share a display name: true synonyms merge, the rest get distinct names
//   profile   per entry: who uses it, and whether those people can name it
//   wordgen   per entry and language: words that population would type and the dictionary still lacks
//   classify  per word: name | ergonomic | category | other
//   variants  reordered Chinese words (构造集合 for 集合构造), each tagged with the word it came from
//   judge     ergonomic words, entry by entry, three runs: dropped only for a clear reason (redundant, a general
//             word, another entry's word, a look description of a well-known symbol)
//   finalize  dict/<lang>.json: names, plus ergonomic words the judge keeps and the names do not already serve;
//             split runs and "name + something" words are decided by a stronger model (pipeline/work/band.<lang>.json),
//             what it cannot decide goes to a human; hand decisions win over everything
//
// Coverage ("cover"): an ergonomic word is dropped when the matcher already brings its entry into the first three
// rows for it — typed as characters and as full pinyin, or as English — using the names alone.
import fs from 'node:fs';
import path from 'node:path';
import { convertLatexToMarkup } from 'mathlive';
import { LANGS, compile, pinyinReadings, readJson, type GroupSource, type Locale, type LocaleEntry, type SourceEntry } from '../dict/build.ts';
import { candidates } from '../src/core/candidates.ts';
import type { Entry, Lang } from '../src/core/types.ts';
import { askJSON, chunk, pMap } from './lib/deepseek.ts';
import { Store, fillStore, forgetChanged } from './lib/store.ts';
import { hasCJK } from './lib/validate.ts';
import { CLASSIFY, DUPES, JUDGE, JUDGE_OWN, PROFILE, QUERIES2, VARIANTS, WORDGEN } from './prompts.ts';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const DICT = path.join(ROOT, 'dict');
const WORK = path.join(ROOT, 'pipeline', 'work');
const MANUAL = path.join(ROOT, 'pipeline', 'manual');
export const W = {
  entries: path.join(DICT, 'entries.json'),
  groups: path.join(DICT, 'groups.json'),
  overrides: path.join(DICT, 'pinyin-overrides.json'),
  /** Every candidate word before judging, per language: { id: { name, kw } } (written by assemble). */
  pool: (l: Lang) => path.join(WORK, `pool.${l}.json`),
  /** Old id → the id it was merged into (written by assemble). */
  redirect: path.join(WORK, 'redirect.json'),
  dupes: path.join(WORK, 'dupes.json'),
  profile: path.join(WORK, 'profile.json'),
  wordgen: (l: Lang) => path.join(WORK, `wordgen.${l}.json`),
  classes: (l: Lang) => path.join(WORK, `classes.${l}.json`),
  variants: path.join(WORK, 'variants.zh-Hans.json'),
  /** Per word, one keep/drop per judging run: { "id\tword": { "0": "keep", ... } }. */
  judged: (l: Lang, tag = 'judge') => path.join(WORK, `${tag}.${l}.json`),
  /** Words near the line, to be decided by a stronger model: written by finalize. */
  bandTodo: (l: Lang) => path.join(WORK, `band-todo.${l}.json`),
  /** Its decisions: { "id\tword": { decision: keep | drop | unsure, reason } }. */
  band: (l: Lang) => path.join(WORK, `band.${l}.json`),
  /** Every word with how it was decided, for the report. */
  final: (l: Lang) => path.join(WORK, `final.${l}.json`),
  /** What is left for a human; the review page reads it. */
  queue: (l: Lang) => path.join(WORK, `shortlist.${l}.json`),
  manual: (l: Lang) => path.join(MANUAL, `words-manual.${l}.json`),
  locale: (l: Lang) => path.join(DICT, `${l}.json`),
  queries2: path.join(WORK, 'queries2.json'),
  queries2Store: path.join(WORK, 'queries2-store.json'),
};
/** Prompt versions: bump one to re-run that step for every item. */
const V = { judgeOwn: 'v1', judge: 'v2', dupes: 'v2', profile: 'v1', wordgen: 'v1', classify: 'v1', variants: 'v1', queries2: 'v1' };

type Class = 'name' | 'ergonomic' | 'category' | 'other';
const CLASSES = new Set<string>(['name', 'ergonomic', 'category', 'other']);
interface Profile {
  who: string;
  nameable: 'yes' | 'partly' | 'no';
}
interface DupeDecision {
  same: string[][];
  names: Record<string, { zh?: string; en?: string }>;
  /** When it was decided: later decisions win. */
  at?: number;
}
export interface FinalWord {
  word: string;
  cls: Class | 'fixed';
  /** Where the word came from when it is a reordering of another word. */
  parent?: string;
  covered?: boolean;
  /** Judge runs that said keep, out of all runs ("2/3"). */
  votes?: string;
  /** A name of the same entry the word contains. */
  contains?: string;
  /** For a hand decision: what the pipeline alone decides. */
  auto?: 'keep' | 'drop' | 'undecided';
  decision: 'keep' | 'drop';
  /** How the decision was made. */
  by: 'name' | 'fixed' | 'class' | 'covered' | 'judge' | 'band' | 'queue' | 'parent' | 'hand';
  reason?: string;
}

const write = (file: string, data: unknown) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(data, null, 1) + '\n');
};
const k2 = (id: string, word: string) => `${id}\t${word}`;
const args = Object.fromEntries(
  process.argv.slice(3).map(a => {
    const [k, v] = a.replace(/^--/, '').split('=');
    return [k, v ?? 'true'];
  }),
);
const langsArg = (): Lang[] => (args.lang ? (args.lang.split(',') as Lang[]) : LANGS);

const sourcesNow = () => readJson<SourceEntry[]>(W.entries, []);
/** All keys of one entry in a per-word store ("id\tword"). */
const wordKeysOf = <T>(store: Store<T>) => (id: string) => store.keys().filter(k => k.startsWith(`${id}\t`));
/** What a per-entry answer depends on: the template and the display names. */
const fingerprints = (sources: SourceEntry[]) => {
  const zh = poolOf('zh-Hans');
  const en = poolOf('en');
  return new Map(sources.map(s => [s.id, `${s.latex}|${zh[s.id]?.name ?? ''}|${en[s.id]?.name ?? ''}`]));
};
const poolOf = (l: Lang) => readJson<Locale>(W.pool(l), {});
const profiles = () => new Store<Profile>(W.profile, V.profile);

/** A word in the shape the dictionary uses: Chinese with characters, English lower-case plain words. */
function cleanWord(lang: Lang, w: unknown, cmd?: string): string | null {
  if (typeof w !== 'string') return null;
  const s = w.trim();
  if (!s) return null;
  if (lang === 'zh-Hans') return hasCJK(s) && /^[㐀-鿿A-Za-z0-9]+$/.test(s) && [...s].length <= 12 ? s : null;
  const e = s.toLowerCase().replace(/^\\/, '');
  return /^[a-z0-9][a-z0-9 .'\-]*$/.test(e) && e !== cmd?.toLowerCase() && e.split(' ').length <= 5 ? e : null;
}

/** Every candidate word of an entry in one language: display name first, then pool words, then generated ones. */
function wordsOf(lang: Lang, s: SourceEntry, pool: Locale, gen: Store<string[]>): string[] {
  const p = pool[s.id];
  if (!p) return [];
  const out = new Set<string>([p.name]);
  for (const w of [...p.kw, ...(gen.get(s.id) ?? [])]) {
    const c = cleanWord(lang, w, s.cmd);
    if (c) out.add(c);
  }
  return [...out];
}

/** Letters the template prints (T for ^T, R for ℝ, d for dx). */
const printed = (s: SourceEntry) => s.latex.replace(/\\[a-zA-Z]+|#[0-9@?]/g, '').toLowerCase();

/** Classes that need no model: the display name, printed single letters, general words this entry is default for. */
function fixedClass(lang: Lang, s: SourceEntry, pool: Locale, word: string): boolean {
  if (word === pool[s.id]?.name) return true;
  if (/^[a-z]$/i.test(word) && printed(s).includes(word.toLowerCase())) return true;
  return !!s.defaults?.some(d => d.toLowerCase() === word.toLowerCase()) && hasCJK(word) === (lang === 'zh-Hans');
}

// ───────────────────────── dupes ─────────────────────────
/** How a plain symbol looks next to other symbols (so spacing counts); null for templates with slots. */
const lookCache = new Map<string, string | null>();
function lookOf(s: SourceEntry): string | null {
  if (s.latex.includes('#')) return null;
  if (!lookCache.has(s.latex)) {
    try {
      lookCache.set(s.latex, convertLatexToMarkup(`a${s.latex} b`));
    } catch {
      lookCache.set(s.latex, null);
    }
  }
  return lookCache.get(s.latex)!;
}

/** Pairs of entries that look the same, or share a display name in some language. */
function issuePairs(sources: SourceEntry[], locales: Record<Lang, Locale>): [string, string][] {
  const pairs: [string, string][] = [];
  const add = (buckets: Map<string, string[]>) => {
    for (const ids of buckets.values()) for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) pairs.push([ids[i], ids[j]].sort() as [string, string]);
  };
  const look = new Map<string, string[]>();
  for (const s of sources) {
    const l = lookOf(s);
    if (l) look.set(l, [...(look.get(l) ?? []), s.id]);
  }
  add(look);
  for (const lang of LANGS) {
    const byName = new Map<string, string[]>();
    for (const s of sources) {
      const n = locales[lang][s.id]?.name?.toLowerCase();
      if (n) byName.set(n, [...(byName.get(n) ?? []), s.id]);
    }
    add(byName);
  }
  return pairs;
}

/**
 * Groups of entries with a pair no decision has looked at yet: a decision covers a pair when both ids were in the
 * group it decided. (A decision may keep a shared name on purpose: \cot, \cotg and \ctg print differently anyway.)
 */
export function dupeGroups(sources: SourceEntry[], locales: Record<Lang, Locale>): string[][] {
  const store = new Store<DupeDecision>(W.dupes, V.dupes);
  const judged = new Set<string>();
  for (const key of store.keys()) {
    const ids = key.split('|');
    for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) judged.add([ids[i], ids[j]].sort().join('|'));
  }
  const pairs = issuePairs(sources, locales);
  const parent = new Map<string, string>();
  const find = (x: string): string => {
    while (parent.get(x) !== x) x = parent.get(x)!;
    return x;
  };
  for (const [a, b] of pairs) for (const x of [a, b]) if (!parent.has(x)) parent.set(x, x);
  for (const [a, b] of pairs) parent.set(find(a), find(b));
  const groups = new Map<string, string[]>();
  for (const x of parent.keys()) groups.set(find(x), [...(groups.get(find(x)) ?? []), x]);
  const open = new Set(pairs.filter(([a, b]) => !judged.has(`${a}|${b}`)).flatMap(p => p));
  return [...groups.values()].filter(g => g.some(id => open.has(id))).map(g => g.sort());
}

/** Merge true synonyms and rename entries that share a name, as decided by the dupes step. */
export function applyDupes(
  sources: SourceEntry[],
  locales: Record<Lang, Locale>,
  fold: (from: SourceEntry, into: SourceEntry) => void,
  log: string[],
) {
  const store = new Store<DupeDecision>(W.dupes, V.dupes);
  const byId = new Map(sources.map(s => [s.id, s]));
  const gone = new Set<string>();
  const standardFirst = (a: SourceEntry, b: SourceEntry) =>
    Number(a.pkg === 'mathlive') - Number(b.pkg === 'mathlive') || b.prior - a.prior || a.latex.length - b.latex.length;
  const keys = store.keys().sort((a, b) => (store.get(a)!.at ?? 0) - (store.get(b)!.at ?? 0));
  for (const key of keys) {
    const d = store.get(key)!;
    for (const set of d.same ?? []) {
      const members = set.map(id => byId.get(id)).filter((s): s is SourceEntry => !!s && !gone.has(s.id));
      if (members.length < 2) continue;
      const [keep, ...rest] = members.sort(standardFirst);
      // Only what also looks the same in the editor is merged, whatever the model said.
      for (const r of rest.filter(r => lookOf(r) !== null && lookOf(r) === lookOf(keep))) {
        fold(r, keep);
        gone.add(r.id);
        log.push(`${r.id} → ${keep.id} (same in LaTeX)`);
      }
    }
    for (const [id, n] of Object.entries(d.names ?? {})) {
      if (!byId.has(id) || gone.has(id)) continue;
      for (const lang of LANGS) {
        const want = lang === 'zh-Hans' ? n.zh : n.en;
        const l = locales[lang][id];
        if (!l || !want || want === l.name || !cleanWord(lang, want)) continue;
        l.kw = [l.name, ...l.kw.filter(w => w !== want)];
        l.name = want;
      }
    }
  }
  sources.splice(0, sources.length, ...sources.filter(s => !gone.has(s.id)));
}

export async function dupes() {
  const sources = sourcesNow();
  const locales = Object.fromEntries(LANGS.map(l => [l, poolOf(l)])) as Record<Lang, Locale>;
  const store = new Store<DupeDecision>(W.dupes, V.dupes);
  const groups = dupeGroups(sources, locales).filter(g => !store.has(g.join('|')));
  console.log(`dupes: ${groups.length} groups to decide`);
  const byId = new Map(sources.map(s => [s.id, s]));
  await fillStore(store, groups, g => g.join('|'), 20, async b => {
    const r = await askJSON<{ items?: { group?: string; same?: unknown; names?: unknown }[] }>(
      DUPES,
      JSON.stringify(
        b.map(g => ({
          group: g.join('|'),
          entries: g.map(id => ({
            id,
            template: byId.get(id)!.latex,
            pkg: byId.get(id)!.pkg ?? 'latex',
            names: { zh: locales['zh-Hans'][id]?.name, en: locales.en[id]?.name },
            looksLike: g.filter(o => o !== id && lookOf(byId.get(o)!) !== null && lookOf(byId.get(o)!) === lookOf(byId.get(id)!)),
          })),
        })),
      ),
      { label: 'dupes', effort: 'high' },
    );
    const got = new Map<string, DupeDecision>();
    for (const it of r.items ?? []) {
      const ids = new Set(String(it.group ?? '').split('|'));
      const same = (Array.isArray(it.same) ? it.same : [])
        .filter(Array.isArray)
        .map(s => (s as unknown[]).map(String).filter(id => ids.has(id)))
        .filter(s => s.length > 1);
      const names: DupeDecision['names'] = {};
      for (const [id, n] of Object.entries((it.names ?? {}) as Record<string, { zh?: unknown; en?: unknown }>))
        if (ids.has(id)) names[id] = { zh: typeof n?.zh === 'string' ? n.zh : undefined, en: typeof n?.en === 'string' ? n.en : undefined };
      got.set(String(it.group), { same, names, at: Date.now() });
    }
    return got;
  });
}

// ───────────────────────── profile ─────────────────────────
export async function profile() {
  const sources = sourcesNow();
  const zh = poolOf('zh-Hans');
  const en = poolOf('en');
  const store = profiles();
  const changed = forgetChanged(store, fingerprints(sources));
  if (changed.length) console.log(`profile: ${changed.length} entries changed since asked: ${changed.join(' ')}`);
  const r = await fillStore(store, sources, s => s.id, 40, async b => {
    const reply = await askJSON<{ items?: { id: string; who?: string; nameable?: string }[] }>(
      PROFILE,
      JSON.stringify(b.map(s => ({ id: s.id, template: s.latex, names: { zh: zh[s.id]?.name, en: en[s.id]?.name } }))),
      { label: `profile ${b[0].id}…` },
    );
    const got = new Map<string, Profile>();
    for (const it of reply.items ?? []) {
      const nameable = ['yes', 'partly', 'no'].includes(String(it.nameable)) ? (it.nameable as Profile['nameable']) : 'yes';
      if (it.who) got.set(it.id, { who: String(it.who), nameable });
    }
    return got;
  });
  const counts: Record<string, number> = {};
  for (const s of sources) {
    const n = store.get(s.id)?.nameable ?? 'missing';
    counts[n] = (counts[n] ?? 0) + 1;
  }
  console.log(`profile: asked ${r.asked}, answered ${r.answered}; nameable ${JSON.stringify(counts)}`);
}

// ───────────────────────── wordgen ─────────────────────────
export async function wordgen() {
  const sources = sourcesNow();
  const prof = profiles();
  for (const lang of langsArg()) {
    const pool = poolOf(lang);
    const other = poolOf(lang === 'en' ? 'zh-Hans' : 'en');
    const store = new Store<string[]>(W.wordgen(lang), V.wordgen);
    const changed = forgetChanged(store, fingerprints(sources));
    if (changed.length) console.log(`wordgen ${lang}: ${changed.length} entries changed since asked: ${changed.join(' ')}`);
    const todo = sources.filter(s => pool[s.id]);
    const r = await fillStore(store, todo, s => s.id, 25, async b => {
      const reply = await askJSON<{ items?: { id: string; words?: unknown }[] }>(
        WORDGEN(lang),
        JSON.stringify(
          b.map(s => ({
            id: s.id,
            template: s.latex,
            names: lang === 'en' ? { en: pool[s.id].name, zh: other[s.id]?.name } : { zh: pool[s.id].name, en: other[s.id]?.name },
            who: prof.get(s.id)?.who ?? '',
            nameable: prof.get(s.id)?.nameable ?? 'yes',
            words: pool[s.id].kw,
          })),
        ),
        { label: `wordgen ${lang} ${b[0].id}…` },
      );
      const got = new Map<string, string[]>();
      for (const it of reply.items ?? []) {
        const s = b.find(x => x.id === it.id);
        if (!s) continue;
        const have = new Set([pool[s.id].name, ...pool[s.id].kw]);
        const words = (Array.isArray(it.words) ? it.words : []).map(w => cleanWord(lang, w, s.cmd)).filter((w): w is string => !!w && !have.has(w));
        got.set(s.id, [...new Set(words)]);
      }
      return got;
    });
    const added = todo.reduce((n, s) => n + (store.get(s.id)?.length ?? 0), 0);
    console.log(`wordgen ${lang}: asked ${r.asked}, answered ${r.answered}; ${added} new words in total`);
  }
}

// ───────────────────────── classify ─────────────────────────
export async function classify() {
  const sources = sourcesNow();
  const prof = profiles();
  for (const lang of langsArg()) {
    const pool = poolOf(lang);
    const other = poolOf(lang === 'en' ? 'zh-Hans' : 'en');
    const gen = new Store<string[]>(W.wordgen(lang), V.wordgen);
    const store = new Store<Class>(W.classes(lang), V.classify);
    forgetChanged(store, fingerprints(sources), wordKeysOf(store));
    const todo = sources
      .map(s => ({ s, words: wordsOf(lang, s, pool, gen).filter(w => !fixedClass(lang, s, pool, w) && !store.has(k2(s.id, w))) }))
      .filter(x => x.words.length);
    console.log(`classify ${lang}: ${todo.reduce((n, x) => n + x.words.length, 0)} words of ${todo.length} entries`);
    const replies = await pMap(chunk(todo, 20), async b => {
      const reply = await askJSON<{ items?: { id: string; classes?: Record<string, unknown> }[] }>(
        CLASSIFY(lang),
        JSON.stringify(
          b.map(({ s, words }) => ({
            id: s.id,
            template: s.latex,
            names: lang === 'en' ? { en: pool[s.id].name, zh: other[s.id]?.name } : { zh: pool[s.id].name, en: other[s.id]?.name },
            who: prof.get(s.id)?.who ?? '',
            words,
          })),
        ),
        { label: `classify ${lang} ${b[0].s.id}…`, effort: 'high' },
      );
      for (const it of reply.items ?? []) {
        const asked = new Set(b.find(x => x.s.id === it.id)?.words ?? []);
        for (const [w, c] of Object.entries(it.classes ?? {})) if (asked.has(w) && CLASSES.has(String(c))) store.set(k2(it.id, w), c as Class);
      }
    });
    for (const r of replies) if (r instanceof Error) console.error(`  ${r.message}`);
    store.save();
    const counts: Record<string, number> = {};
    for (const key of store.keys()) counts[store.get(key)!] = (counts[store.get(key)!] ?? 0) + 1;
    console.log(`  classes ${lang}: ${JSON.stringify(counts)}`);
  }
}

// ───────────────────────── coverage ─────────────────────────
interface WordState {
  s: SourceEntry;
  word: string;
  cls: Class | 'fixed';
  parent?: string;
}

/** Every word of every entry with its class (fixed ones included), plus reorderings of Chinese words. */
function wordStates(lang: Lang, sources: SourceEntry[]): WordState[] {
  const pool = poolOf(lang);
  const gen = new Store<string[]>(W.wordgen(lang), V.wordgen);
  const classes = new Store<Class>(W.classes(lang), V.classify);
  const variants = new Store<string[]>(W.variants, V.variants);
  const out: WordState[] = [];
  for (const s of sources) {
    const words = wordsOf(lang, s, pool, gen);
    const have = new Set(words);
    for (const w of words) {
      const cls = fixedClass(lang, s, pool, w) ? 'fixed' : classes.get(k2(s.id, w));
      if (cls) out.push({ s, word: w, cls });
    }
    if (lang !== 'zh-Hans') continue;
    for (const w of words) {
      const cls = fixedClass(lang, s, pool, w) ? 'fixed' : classes.get(k2(s.id, w));
      if (cls !== 'fixed' && cls !== 'name' && cls !== 'ergonomic') continue;
      for (const v of variants.get(w) ?? []) {
        if (have.has(v)) continue;
        have.add(v);
        out.push({ s, word: v, cls: 'ergonomic', parent: w });
      }
    }
  }
  return out;
}

/** The dictionary as the matcher sees it when entries carry only these words. */
function compileWith(sources: SourceEntry[], words: Record<Lang, Map<string, string[]>>): Entry[] {
  const locales: Partial<Record<Lang, Locale>> = {};
  for (const lang of LANGS) {
    const pool = poolOf(lang);
    const loc: Locale = {};
    for (const s of sources) {
      if (!pool[s.id]) continue;
      loc[s.id] = { name: pool[s.id].name, kw: (words[lang].get(s.id) ?? []).filter(w => w !== pool[s.id].name) };
    }
    locales[lang] = loc;
  }
  return compile(sources, locales, readJson(W.overrides, {}), readJson<GroupSource[]>(W.groups, [])).entries;
}

/** What a user types for a word: the characters and each full pinyin reading, or English run together. */
function forms(lang: Lang, word: string): string[] {
  if (lang === 'en') return [word.replace(/\s+/g, '').toLowerCase()];
  return [word, ...pinyinReadings(word, readJson(W.overrides, {})).map(u => u.join(''))];
}

/** Row of the entry (or of an option set holding it) for a query; 0 when it is not on the first page. */
function rowOf(dict: Entry[], q: string, id: string): number {
  const list = candidates(dict, q);
  return list.findIndex(c => !c.raw && (c.entry.id === id || c.entry.children?.includes(id))) + 1;
}

/** Ergonomic and related words whose entry the matcher already shows in the first three rows using names alone. */
function coverage(lang: Lang, sources: SourceEntry[], states: Record<Lang, WordState[]>): Set<string> {
  const names = Object.fromEntries(
    LANGS.map(l => {
      const m = new Map<string, string[]>();
      for (const st of states[l]) if ((st.cls === 'fixed' || st.cls === 'name') && !st.parent) m.set(st.s.id, [...(m.get(st.s.id) ?? []), st.word]);
      return [l, m];
    }),
  ) as Record<Lang, Map<string, string[]>>;
  const dict = compileWith(sources, names);
  const covered = new Set<string>();
  for (const st of states[lang]) {
    if (st.cls !== 'ergonomic' && st.cls !== 'other') continue;
    if (forms(lang, st.word).every(q => {
      const r = rowOf(dict, q, st.s.id);
      return r >= 1 && r <= 3;
    }))
      covered.add(k2(st.s.id, st.word));
  }
  return covered;
}

// ───────────────────────── variants ─────────────────────────
export async function variants() {
  const sources = sourcesNow();
  const pool = poolOf('zh-Hans');
  const gen = new Store<string[]>(W.wordgen('zh-Hans'), V.wordgen);
  const classes = new Store<Class>(W.classes('zh-Hans'), V.classify);
  const store = new Store<string[]>(W.variants, V.variants);
  const terms = new Set<string>();
  for (const s of sources)
    for (const w of wordsOf('zh-Hans', s, pool, gen)) {
      const cls = fixedClass('zh-Hans', s, pool, w) ? 'fixed' : classes.get(k2(s.id, w));
      if ((cls === 'fixed' || cls === 'name' || cls === 'ergonomic') && [...w].length >= 3) terms.add(w);
    }
  const sortChars = (w: string) => [...w].sort().join('');
  const r = await fillStore(store, [...terms].sort(), t => t, 150, async b => {
    const reply = await askJSON<{ items?: Record<string, unknown> }>(VARIANTS, b.join('\n'), { label: `variants ${b[0]}…` });
    const got = new Map<string, string[]>(b.map(t => [t, []]));
    for (const [t, vs] of Object.entries(reply.items ?? {})) {
      if (!got.has(t)) continue;
      const ok = (Array.isArray(vs) ? vs : []).map(String).filter(v => v !== t && sortChars(v) === sortChars(t));
      got.set(t, [...new Set(ok)]);
    }
    return got;
  });
  const n = [...terms].reduce((a, t) => a + (store.get(t)?.length ?? 0), 0);
  console.log(`variants: ${terms.size} terms (asked ${r.asked}); ${n} reorderings`);
}

// ───────────────────────── items ─────────────────────────
/** Small deterministic random generator, so a round's batches are the same on every run. */
function shuffled<T>(xs: T[], seed: number): T[] {
  let a = seed >>> 0;
  const rnd = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const out = [...xs];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

interface Pair {
  key: string;
  word: string;
  template: string;
  name: string;
  who: string;
}

/** Ergonomic words (and variants) that the names do not already serve: the items the score step judges. */
type ScoreItems = { items: Pair[]; covered: Set<string>; states: WordState[]; all: Record<Lang, WordState[]> };
/** Within one run, the judge and the ownership judge ask for the same items: compute them once per language. */
const itemsCache = new Map<string, ScoreItems>();
export function scoreItems(lang: Lang, sources = sourcesNow()): ScoreItems {
  const key = `${lang}|${sources.length}|${fs.statSync(W.classes(lang)).mtimeMs}|${fs.existsSync(W.variants) ? fs.statSync(W.variants).mtimeMs : 0}`;
  if (!itemsCache.has(key)) itemsCache.set(key, computeScoreItems(lang, sources));
  return itemsCache.get(key)!;
}
function computeScoreItems(lang: Lang, sources: SourceEntry[]): ScoreItems {
  const states = Object.fromEntries(LANGS.map(l => [l, wordStates(l, sources)])) as Record<Lang, WordState[]>;
  const covered = coverage(lang, sources, states);
  const pool = poolOf(lang);
  const prof = profiles();
  const items = states[lang]
    .filter(st => st.cls === 'ergonomic' && !covered.has(k2(st.s.id, st.word)))
    .map(st => ({ key: k2(st.s.id, st.word), word: st.word, template: st.s.latex, name: pool[st.s.id]?.name ?? '', who: prof.get(st.s.id)?.who ?? '' }));
  return { items, covered, states: states[lang], all: states };
}

// ───────────────────────── judge ─────────────────────────
/** "keep", or "drop N" with the number of the reason in the prompt. */
export type Verdict = 'keep' | `drop${string}`;

/**
 * Decide ergonomic words entry by entry, `runs` times: each run splits the entries into new batches and shuffles the
 * words, so runs are independent looks. Words whose runs disagree go to a stronger model.
 */
export async function judge(opts: { lang: Lang; runs: number; size?: number; keys?: Set<string>; tag?: string }) {
  const { lang, runs } = opts;
  const sources = sourcesNow();
  const { items, all } = scoreItems(lang, sources);
  const want = opts.keys ? items.filter(p => opts.keys!.has(p.key)) : items;
  const prof = profiles();
  const pool = poolOf(lang);
  const other = poolOf(lang === 'en' ? 'zh-Hans' : 'en');
  const states = all[lang];
  const parentOf = new Map(states.filter(st => st.parent).map(st => [k2(st.s.id, st.word), st.parent!]));
  const names = new Map<string, string[]>();
  const owners = new Map<string, string[]>(); // word → ids where it is a name
  for (const st of states)
    if ((st.cls === 'name' || st.cls === 'fixed') && !st.parent) {
      names.set(st.s.id, [...(names.get(st.s.id) ?? []), st.word]);
      owners.set(st.word, [...(owners.get(st.word) ?? []), st.s.id]);
    }
  const byEntry = new Map<string, string[]>();
  for (const p of want) {
    const [id, word] = p.key.split('\t');
    byEntry.set(id, [...(byEntry.get(id) ?? []), word]);
  }
  const byId = new Map(sources.map(s => [s.id, s]));
  const store = new Store<Record<string, Verdict>>(W.judged(lang, opts.tag), V.judge);
  forgetChanged(store, fingerprints(sources), wordKeysOf(store));
  for (let r = 0; r < runs; r++) {
    const todo = [...byEntry].filter(([id, words]) => words.some(w => store.get(k2(id, w))?.[r] === undefined));
    if (!todo.length) continue;
    const batches = chunk(shuffled(todo, 7 * (r + 1) + todo.length), opts.size ?? 12);
    console.log(`judge ${lang} run ${r + 1}: ${todo.reduce((n, [, w]) => n + w.length, 0)} words of ${todo.length} entries in ${batches.length} batches`);
    const replies = await pMap(batches, async (b, bi) => {
      const reply = await askJSON<{ items?: { id: string; words?: Record<string, unknown> }[] }>(
        JUDGE(lang),
        `Run ${r + 1}\n` +
          JSON.stringify(
            b.map(([id, words]) => ({
              id,
              template: byId.get(id)!.latex,
              names: names.get(id) ?? [pool[id]?.name],
              otherNames: other[id] ? [other[id].name] : [],
              who: prof.get(id)?.who ?? '',
              nameable: prof.get(id)?.nameable ?? 'yes',
              words: shuffled(words, r * 131 + bi).map(w => {
                const also = (owners.get(w) ?? []).filter(o => o !== id).map(o => pool[o]?.name ?? o);
                const parent = parentOf.get(k2(id, w));
                return { w, ...(parent ? { reorderOf: parent } : {}), ...(also.length ? { alsoNameOf: also } : {}) };
              }),
            })),
          ),
        { label: `judge ${lang} r${r + 1} b${bi + 1}`, effort: 'high' },
      );
      for (const it of reply.items ?? []) {
        const asked = new Set(byEntry.get(it.id) ?? []);
        for (const [w, v] of Object.entries(it.words ?? {}))
          if (asked.has(w) && typeof v === 'string' && /^(keep|drop)/.test(v))
            store.set(k2(it.id, w), { ...(store.get(k2(it.id, w)) ?? {}), [r]: v.startsWith('keep') ? 'keep' : (v.replace(/\s+/g, ' ') as Verdict) });
      }
    });
    for (const x of replies) if (x instanceof Error) console.error(`  ${x.message}`);
    store.save();
  }
  let unanimous = 0;
  for (const p of want) {
    const v = Object.values(store.get(p.key) ?? {});
    if (v.length >= runs && v.every(x => (x === 'keep') === (v[0] === 'keep'))) unanimous++;
  }
  console.log(`judge ${lang}: ${want.length} words, ${unanimous} unanimous over ${runs} runs`);
  return store;
}

/** Words that may belong to another entry: "other" words the names do not already serve, and shared names. */
function ownItems(lang: Lang, sources: SourceEntry[]) {
  const { covered, states } = scoreItems(lang, sources);
  const owners = new Map<string, string[]>();
  for (const st of states) if ((st.cls === 'name' || st.cls === 'fixed') && !st.parent) owners.set(st.word, [...(owners.get(st.word) ?? []), st.s.id]);
  const items: { id: string; word: string; kind: 'related' | 'shared'; also: string[] }[] = [];
  for (const st of states) {
    if (st.parent) continue;
    const also = (owners.get(st.word) ?? []).filter(o => o !== st.s.id);
    if (st.cls === 'other' && !covered.has(k2(st.s.id, st.word))) items.push({ id: st.s.id, word: st.word, kind: 'related', also });
    else if (st.cls === 'name' && also.length) items.push({ id: st.s.id, word: st.word, kind: 'shared', also });
  }
  return { items, covered, states };
}

export async function judgeOwn(opts: { lang: Lang; runs: number; size?: number }) {
  const { lang, runs } = opts;
  const sources = sourcesNow();
  const byId = new Map(sources.map(s => [s.id, s]));
  const { items, states } = ownItems(lang, sources);
  const pool = poolOf(lang);
  const prof = profiles();
  const names = new Map<string, string[]>();
  for (const st of states) if ((st.cls === 'name' || st.cls === 'fixed') && !st.parent) names.set(st.s.id, [...(names.get(st.s.id) ?? []), st.word]);
  const byEntry = new Map<string, typeof items>();
  for (const it of items) byEntry.set(it.id, [...(byEntry.get(it.id) ?? []), it]);
  const store = new Store<Record<string, Verdict>>(W.judged(lang, 'judge-own'), V.judgeOwn);
  forgetChanged(store, fingerprints(sources), wordKeysOf(store));
  for (let r = 0; r < runs; r++) {
    const todo = [...byEntry].filter(([id, ws]) => ws.some(w => store.get(k2(id, w.word))?.[r] === undefined));
    if (!todo.length) continue;
    const batches = chunk(shuffled(todo, 11 * (r + 1) + todo.length), opts.size ?? 15);
    console.log(`judge-own ${lang} run ${r + 1}: ${todo.reduce((n, [, w]) => n + w.length, 0)} words of ${todo.length} entries in ${batches.length} batches`);
    const replies = await pMap(batches, async (b, bi) => {
      const reply = await askJSON<{ items?: { id: string; words?: Record<string, unknown> }[] }>(
        JUDGE_OWN(lang),
        `Run ${r + 1}\n` +
          JSON.stringify(
            b.map(([id, ws]) => ({
              id,
              template: byId.get(id)!.latex,
              names: names.get(id) ?? [pool[id]?.name],
              who: prof.get(id)?.who ?? '',
              words: shuffled(ws, r * 17 + bi).map(w => ({ w: w.word, kind: w.kind, ...(w.also.length ? { alsoNameOf: w.also.map(o => pool[o]?.name ?? o) } : {}) })),
            })),
          ),
        { label: `judge-own ${lang} r${r + 1} b${bi + 1}`, effort: 'high' },
      );
      for (const it of reply.items ?? []) {
        const asked = new Set((byEntry.get(it.id) ?? []).map(w => w.word));
        for (const [w, v] of Object.entries(it.words ?? {}))
          if (asked.has(w) && (v === 'keep' || v === 'drop')) store.set(k2(it.id, w), { ...(store.get(k2(it.id, w)) ?? {}), [r]: v });
      }
    });
    for (const x of replies) if (x instanceof Error) console.error(`  ${x.message}`);
    store.save();
  }
  let unanimous = 0;
  for (const it of items) {
    const v = Object.values(store.get(k2(it.id, it.word)) ?? {});
    if (v.length >= runs && v.every(x => x === v[0])) unanimous++;
  }
  console.log(`judge-own ${lang}: ${items.length} words (${items.filter(i => i.kind === 'related').length} related, ${items.filter(i => i.kind === 'shared').length} shared names), ${unanimous} unanimous`);
}

// ───────────────────────── finalize ─────────────────────────
export interface BandDecision {
  decision: 'keep' | 'drop' | 'unsure';
  reason?: string;
}

/** A name of the same entry that the word contains, with something added (希腊字母贝塔 ⊃ 贝塔). */
function containedName(lang: Lang, word: string, names: string[]): string | undefined {
  if (lang === 'zh-Hans') return names.find(n => n !== word && [...n].length >= 2 && word.includes(n));
  return names.find(n => n !== word && n.length >= 2 && ` ${word} `.includes(` ${n} `));
}

export function finalize(opts: { runs: number; langs?: Lang[] }) {
  const sources = sourcesNow();
  const redirect = readJson<Record<string, string>>(W.redirect, {});
  for (const lang of opts.langs ?? LANGS) {
    const pool = poolOf(lang);
    const { covered, states } = scoreItems(lang, sources);
    const votes = new Store<Record<string, Verdict>>(W.judged(lang), V.judge);
    const ownVotes = new Store<Record<string, Verdict>>(W.judged(lang, 'judge-own'), V.judgeOwn);
    const band = readJson<Record<string, BandDecision>>(W.band(lang), {});
    const manualRaw = readJson<Record<string, { keep?: string[]; drop?: string[]; add?: string[] }>>(W.manual(lang), {});
    const manual: typeof manualRaw = {};
    for (const [id, m] of Object.entries(manualRaw)) {
      const to = redirect[id] ?? id;
      const t = (manual[to] ??= {});
      for (const f of ['keep', 'drop', 'add'] as const) if (m[f]) t[f] = [...(t[f] ?? []), ...m[f]!];
    }
    const names = new Map<string, string[]>();
    const owners = new Map<string, string[]>();
    for (const st of states)
      if ((st.cls === 'name' || st.cls === 'fixed') && !st.parent) {
        names.set(st.s.id, [...(names.get(st.s.id) ?? []), st.word]);
        owners.set(st.word, [...(owners.get(st.word) ?? []), st.s.id]);
      }
    const final: Record<string, FinalWord[]> = {};
    const todo: {
      key: string;
      id: string;
      word: string;
      kind: 'ergonomic' | 'related' | 'shared';
      template: string;
      names: string[];
      who: string;
      parent?: string;
      contains?: string;
      alsoNameOf?: string[];
      votes: string;
    }[] = [];
    const queue: { id: string; word: string; verdict: string; suggest: 'keep' | 'drop'; reason: string }[] = [];
    const counts: Record<string, number> = {};
    const prof = profiles();
    // Reorderings come after the words they came from, so a variant can follow its parent's decision.
    const ordered = [...states.filter(st => !st.parent), ...states.filter(st => st.parent)];
    const decided = new Map<string, FinalWord>();
    for (const st of ordered) {
      const key = k2(st.s.id, st.word);
      const f: FinalWord = { word: st.word, cls: st.cls, ...(st.parent ? { parent: st.parent } : {}), decision: 'drop', by: 'class' };
      const m = manual[st.s.id];
      const hand = m?.keep?.includes(st.word) ? 'keep' : m?.drop?.includes(st.word) ? 'drop' : null;
      const parent = st.parent ? decided.get(k2(st.s.id, st.parent)) : undefined;
      const also = (owners.get(st.word) ?? []).filter(o => o !== st.s.id);
      // Split runs, or a name with something added: a stronger model decides; what it cannot goes to a human.
      const toBand = (kind: 'ergonomic' | 'related' | 'shared', keepIfUndecided: boolean, contains?: string) => {
        const b = band[key];
        if (b && b.decision !== 'unsure') {
          f.decision = b.decision;
          f.by = 'band';
          f.reason = b.reason;
          return;
        }
        f.decision = keepIfUndecided ? 'keep' : 'drop';
        f.by = 'queue';
        f.reason = b?.reason;
        if (hand) return; // a hand decision settles it: nobody needs to look
        if (!b)
          todo.push({
            key,
            id: st.s.id,
            word: st.word,
            kind,
            template: st.s.latex,
            names: names.get(st.s.id) ?? [pool[st.s.id]?.name ?? ''],
            who: prof.get(st.s.id)?.who ?? '',
            ...(st.parent ? { parent: st.parent } : {}),
            ...(contains ? { contains } : {}),
            ...(also.length ? { alsoNameOf: also.map(o => pool[o]?.name ?? o) } : {}),
            votes: f.votes ?? '0/0',
          });
        else queue.push({ id: st.s.id, word: st.word, verdict: kind === 'shared' ? '共用名称' : kind === 'related' ? '相关概念' : st.parent ? `由「${st.parent}」换序` : '人体工学词', suggest: f.decision, reason: b.reason ?? '' });
      };
      const tally = (v: Verdict[]) => ({ n: v.length, keeps: v.filter(x => x === 'keep').length });
      if (st.cls === 'fixed') {
        f.decision = 'keep';
        f.by = 'fixed';
      } else if (st.cls === 'name') {
        f.decision = 'keep';
        f.by = 'name';
        if (also.length) {
          const { n, keeps } = tally(Object.values(ownVotes.get(key) ?? {}));
          if (n) f.votes = `${keeps}/${n}`;
          if (n >= opts.runs && keeps === 0) {
            f.decision = 'drop';
            f.by = 'judge';
            f.reason = 'shared name: means another entry';
          } else if (n && keeps < n) toBand('shared', true);
        }
      } else if (st.cls === 'other') {
        const { n, keeps } = tally(Object.values(ownVotes.get(key) ?? {}));
        if (n) f.votes = `${keeps}/${n}`;
        if (covered.has(key)) {
          f.covered = true;
          f.by = 'covered';
        } else if (n >= opts.runs && keeps === n) {
          f.decision = 'keep';
          f.by = 'judge';
        } else if (n && keeps > 0) toBand('related', keeps * 2 > n);
      } else if (st.cls === 'ergonomic') {
        const v = Object.values(votes.get(key) ?? {});
        const keeps = v.filter(x => x === 'keep').length;
        const contains = containedName(lang, st.word, names.get(st.s.id) ?? []);
        if (v.length) f.votes = `${keeps}/${v.length}`;
        if (contains) f.contains = contains;
        if (covered.has(key)) {
          f.covered = true;
          f.by = 'covered';
        } else if (parent && parent.decision === 'drop') {
          f.by = 'parent';
        } else if (v.length >= opts.runs && keeps === 0) {
          f.by = 'judge';
          f.reason = v.join(', ');
        } else if (v.length >= opts.runs && keeps === v.length && !contains) {
          f.decision = 'keep';
          f.by = 'judge';
        } else toBand('ergonomic', keeps * 2 >= v.length && v.length > 0, contains);
      }
      // Hand decisions win; `auto` keeps what the pipeline alone would have done (undecided: it would ask a model).
      if (hand) Object.assign(f, { auto: f.by === 'queue' ? 'undecided' : f.decision, decision: hand, by: 'hand' });
      counts[`${f.by}:${f.decision}`] = (counts[`${f.by}:${f.decision}`] ?? 0) + 1;
      decided.set(key, f);
      (final[st.s.id] ??= []).push(f);
    }
    // Hand keeps and adds of words the pipeline never saw.
    for (const [id, m] of Object.entries(manual)) {
      if (!pool[id]) continue;
      const have = new Set((final[id] ?? []).map(f => f.word));
      for (const w of [...(m.keep ?? []), ...(m.add ?? [])])
        if (!have.has(w)) {
          (final[id] ??= []).push({ word: w, cls: 'ergonomic', decision: 'keep', by: 'hand' });
          counts['hand:keep'] = (counts['hand:keep'] ?? 0) + 1;
        }
    }
    const loc: Locale = {};
    for (const s of sources) {
      const p = pool[s.id];
      if (!p) continue;
      const kept = (final[s.id] ?? []).filter(f => f.decision === 'keep' && f.word !== p.name).map(f => f.word);
      loc[s.id] = { name: p.name, kw: [...new Set(kept)] } satisfies LocaleEntry;
    }
    write(W.locale(lang), loc);
    write(W.final(lang), final);
    write(W.bandTodo(lang), todo);
    write(W.queue(lang), { shortcuts: queue, shared: [] });
    const kept = Object.values(loc).reduce((n, l) => n + l.kw.length, 0);
    console.log(`finalize ${lang}: ${kept} words kept besides display names; ${todo.length} wait for the band review, ${queue.length} for a human`);
    console.log(`  ${Object.entries(counts).sort().map(([k, v]) => `${k} ${v}`).join(', ')}`);
  }
}

// ───────────────────────── queries (v2) ─────────────────────────
export async function queries2() {
  const sources = sourcesNow();
  const prof = profiles();
  const store = new Store<Record<string, string>>(W.queries2Store, V.queries2);
  const r = await fillStore(store, sources, s => s.id, 25, async b => {
    const reply = await askJSON<{ items?: { id: string; queries?: Record<string, unknown> }[] }>(
      QUERIES2,
      JSON.stringify(b.map(s => ({ id: s.id, latex: s.latex, who: prof.get(s.id)?.who ?? '' }))),
      { label: `queries2 ${b[0].id}…` },
    );
    const got = new Map<string, Record<string, string>>();
    for (const it of reply.items ?? []) if (b.some(s => s.id === it.id)) got.set(it.id, Object.fromEntries(Object.entries(it.queries ?? {}).map(([t, q]) => [t, String(q ?? '')])));
    return got;
  });
  const out: { id: string; type: string; q: string }[] = [];
  for (const s of sources)
    for (const [type, raw] of Object.entries(store.get(s.id) ?? {})) {
      let q = raw.replace(/^\\/, '').replace(/\s+/g, '');
      if (type.startsWith('zh_') && type !== 'zh_chars') q = q.toLowerCase().replace(/[^a-z]/g, '');
      if (q) out.push({ id: s.id, type, q });
    }
  write(W.queries2, out);
  console.log(`queries2: asked ${r.asked}; ${out.length} queries`);
}
