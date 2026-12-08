// Empty affixes: parts of a name that add nothing to it. 求和号 is 求和 + 号, 对数函数 is 对数 + 函数, 求行列式 is
// 求 + 行列式, "log function" is "log" + "function". When a query carries one, the matcher also tries the query
// without it, so typing the long form still finds the entry that only has the short name.
import type { Lang } from './types.ts';

const SUFFIXES: Record<Lang, string[]> = {
  'zh-Hans': ['符号', '记号', '标记', '标志', '运算符', '运算', '算子', '函数', '关系', '号'],
  en: ['symbol', 'sign', 'mark', 'notation', 'operator', 'function', 'relation', 'operation'],
};
const PREFIXES: Record<Lang, string[]> = {
  'zh-Hans': ['求', '取', '计算'],
  en: ['compute', 'take', 'the'],
};

/** The same affixes as they appear in a typed, lower-cased query: toneless pinyin, characters, English. */
const QUERY_SUFFIXES = [
  'yunsuanfu', 'yunsuan', 'biaoji', 'biaozhi', 'fuhao', 'jihao', 'suanzi', 'hanshu', 'guanxi', 'hao',
  ...SUFFIXES['zh-Hans'],
  ...SUFFIXES.en,
];
const QUERY_PREFIXES = ['jisuan', 'qiu', 'qu', ...PREFIXES['zh-Hans'], ...PREFIXES.en];

/** What is left of a query after one empty affix, when enough is left to be a name (4 letters, 2 characters). */
export function unpadded(q: string): string[] {
  const enough = (rest: string) => (/[㐀-鿿]/.test(rest) ? [...rest].length >= 2 : rest.length >= 4);
  const out = new Set<string>();
  for (const s of QUERY_SUFFIXES) if (q.endsWith(s) && enough(q.slice(0, -s.length))) out.add(q.slice(0, -s.length));
  for (const p of QUERY_PREFIXES) if (q.startsWith(p) && enough(q.slice(p.length))) out.add(q.slice(p.length));
  return [...out];
}
