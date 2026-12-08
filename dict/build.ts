// Compile the language-split dictionary into the runtime format (dict/dist/dict.json).
//
//   dict/entries.json            language-neutral: id, latex template, category, prior, command name
//   dict/<lang>.json             per language: { [id]: { name, kw: [...] } }
//   dict/pinyin-overrides.json   { "重积分": ["chong ji fen"] } — readings that replace pinyin-pro's guess
//   dict/groups.json             option sets, written by hand: [{ id, zh, en, children: [entry ids] }]
//
// Usage: node dict/build.ts
import fs from 'node:fs';
import path from 'node:path';
import { pinyin } from 'pinyin-pro';
import type { Entry, Key, Lang } from '../src/core/types.ts';

export interface SourceEntry {
  id: string;
  latex: string;
  cat: string;
  prior: number;
  /** The command this entry stands for (without backslash); typing it matches the entry. */
  cmd?: string;
  /** Other command names that produce the same thing (\ne for \neq). */
  aliases?: string[];
  /** General words (矩阵, matrix) for which this entry is the default; they get a boost when typed in full. */
  defaults?: string[];
  /** Where the command comes from: latex, amsmath, amssymb, … or mathlive (not in standard LaTeX). */
  pkg?: string;
  src: 'cmd' | 'env' | 'structure' | 'combo' | 'manual';
}

export interface LocaleEntry {
  name: string;
  kw: string[];
}

export type Locale = Record<string, LocaleEntry>;

/** An option set (dict/groups.json): one popup row that opens a submenu of related entries. */
export interface GroupSource {
  id: string;
  zh?: LocaleEntry;
  en?: LocaleEntry;
  /** Entry ids in submenu order; the first is the default until usage says otherwise. */
  children: string[];
}

const DIR = path.dirname(new URL(import.meta.url).pathname);
export const LANGS: Lang[] = ['zh-Hans', 'en'];
/** Bonus for the default entry of a general word (矩阵 → the plain 2×2 matrix). */
export const DEFAULT_BOOST = 6;

export const readJson = <T>(file: string, fallback: T): T =>
  fs.existsSync(file) ? (JSON.parse(fs.readFileSync(file, 'utf8')) as T) : fallback;

/** Pinyin readings of a Chinese keyword as unit arrays; several when the word has accepted alternatives. */
export function pinyinReadings(word: string, overrides: Record<string, string[]>): string[][] {
  const raw = overrides[word] ?? [pinyin(word, { toneType: 'none', type: 'array', nonZh: 'consecutive', v: true }).join(' ')];
  return raw.map(r =>
    r
      .toLowerCase()
      .replace(/ü/g, 'v')
      .split(/[^a-z0-9]+/)
      .filter(Boolean),
  );
}

export const englishUnits = (phrase: string): string[] =>
  phrase
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);

export function compile(
  sources: SourceEntry[],
  locales: Partial<Record<Lang, Locale>>,
  overrides: Record<string, string[]>,
  groups: GroupSource[] = [],
): { entries: Entry[]; warnings: string[] } {
  const warnings: string[] = [];
  const cmdNames = new Set(sources.map(s => s.cmd).filter(Boolean) as string[]);
  const entries: Entry[] = [];

  const compileOne = (s: SourceEntry, localeOf: (lang: Lang) => LocaleEntry | undefined): Entry => {
    const keys: Key[] = [];
    const seen = new Set<string>();
    const add = (k: Key) => {
      const sig = `${k.lang}|${k.zh ?? ''}|${k.units.join(' ')}`;
      if (k.units.length && !seen.has(sig)) {
        seen.add(sig);
        keys.push(k);
      }
    };

    for (const c of [s.cmd, ...(s.aliases ?? [])]) {
      if (c) add({ label: `\\${c}`, lang: 'cmd', units: [c.toLowerCase()] });
    }

    const names: Entry['names'] = {};
    const defaults = new Set((s.defaults ?? []).map(w => w.toLowerCase()));
    for (const lang of LANGS) {
      const loc = localeOf(lang);
      if (!loc) continue;
      names[lang] = loc.name;
      for (const w of [loc.name, ...loc.kw]) {
        const boost = defaults.has(w.toLowerCase()) ? DEFAULT_BOOST : undefined;
        if (lang === 'zh-Hans') {
          for (const units of pinyinReadings(w, overrides)) add({ label: `${w} · ${units.join('')}`, lang, zh: w, units, ...(boost ? { boost } : {}) });
        } else {
          add({ label: w, lang, units: englishUnits(w), ...(boost ? { boost } : {}) });
        }
      }
    }
    if (!Object.keys(names).length) warnings.push(`${s.id}: no locale data`);

    let caseHint: Entry['caseHint'];
    if (s.cmd) {
      // \Gamma / \gamma, and \varPhi / \varphi where the capital comes after "var"
      const upper = /[A-Z]/.test(s.cmd);
      const others = upper
        ? [s.cmd.toLowerCase()]
        : [s.cmd[0].toUpperCase() + s.cmd.slice(1), s.cmd.replace(/^var([a-z])/, (_, c: string) => 'var' + c.toUpperCase())];
      if (others.some(o => o !== s.cmd && cmdNames.has(o))) caseHint = upper ? 'upper' : 'lower';
    }

    return {
      id: s.id,
      latex: s.latex,
      cat: s.cat,
      prior: s.prior,
      ...(caseHint ? { caseHint } : {}),
      ...(s.pkg && s.pkg !== 'latex' ? { pkg: s.pkg } : {}),
      names,
      keys,
    };
  };

  for (const s of sources) entries.push(compileOne(s, lang => locales[lang]?.[s.id]));

  const byId = new Map(entries.map(e => [e.id, e]));
  for (const g of groups) {
    const missing = g.children.filter(id => !byId.has(id));
    if (missing.length) warnings.push(`${g.id}: unknown children ${missing.join(', ')}`);
    const children = g.children.filter(id => byId.has(id));
    if (children.length < 2) {
      warnings.push(`${g.id}: fewer than two children, skipped`);
      continue;
    }
    const prior = Math.max(...children.map(id => byId.get(id)!.prior));
    const src: SourceEntry = { id: g.id, latex: '', cat: 'group', prior, src: 'manual' };
    entries.push({ ...compileOne(src, lang => (lang === 'zh-Hans' ? g.zh : g.en)), children });
  }
  return { entries, warnings };
}

if (import.meta.main) {
  const sources = readJson<SourceEntry[]>(path.join(DIR, 'entries.json'), []);
  const locales = Object.fromEntries(LANGS.map(l => [l, readJson<Locale>(path.join(DIR, `${l}.json`), {})]));
  const overrides = readJson<Record<string, string[]>>(path.join(DIR, 'pinyin-overrides.json'), {});
  const groups = readJson<GroupSource[]>(path.join(DIR, 'groups.json'), []);
  const { entries, warnings } = compile(sources, locales, overrides, groups);
  fs.mkdirSync(path.join(DIR, 'dist'), { recursive: true });
  fs.writeFileSync(path.join(DIR, 'dist', 'dict.json'), JSON.stringify(entries));
  for (const w of warnings) console.warn('warn:', w);
  console.log(`dict/dist/dict.json: ${entries.length} entries, ${entries.reduce((n, e) => n + e.keys.length, 0)} keys`);
}
