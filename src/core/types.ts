export type Lang = 'zh-Hans' | 'en';

/** One way to reach an entry: a Chinese word (matched by its pinyin), an English word/phrase, or a command name. */
export interface Key {
  label: string;
  lang: Lang | 'cmd';
  /** Pinyin syllables or English words; the user may type any prefix of each unit. */
  units: string[];
  /** The Chinese word itself, for matching typed Chinese characters. */
  zh?: string;
  /** Extra score when the whole word is typed: set on general words (矩阵, arrow) for their default entry. */
  boost?: number;
}

/** A compiled dictionary entry (output of dict/build.ts). */
export interface Entry {
  id: string;
  /** Insertion template: #0 = selection (or empty slot), #@ = selection or the item before the caret, #? = empty slot. */
  latex: string;
  cat: string;
  /** 1 (rare) … 5 (constant use). */
  prior: number;
  /** Set when a same-name command with the other case exists (\Gamma vs \gamma). */
  caseHint?: 'upper' | 'lower';
  /** Package the command needs (amssymb, mathtools…), or "mathlive" when standard LaTeX lacks it; absent for the kernel. */
  pkg?: string;
  names: Partial<Record<Lang, string>>;
  keys: Key[];
  /** Option set (cat "group", empty latex): ids of the entries its submenu offers, in order. */
  children?: string[];
}

export interface Ranked {
  entry: Entry;
  /** Label of the key that matched best. */
  hit: string;
  /** Match score before priors and learning bonuses. */
  base: number;
  score: number;
}
