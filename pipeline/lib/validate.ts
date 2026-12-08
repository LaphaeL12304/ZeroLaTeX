// Machine checks for dictionary entries.
import { convertLatexToMarkup, validateLatex } from 'mathlive';
import { sampleFill } from '../../src/core/template.ts';

function bracesBalanced(s: string): boolean {
  let depth = 0;
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '\\') {
      i++; // skip escaped char such as \{ or \}
      continue;
    }
    if (s[i] === '{') depth++;
    else if (s[i] === '}' && --depth < 0) return false;
  }
  return depth === 0;
}

/** Problems with an insertion template; empty when it is fine. */
export function templateProblems(t: string, cmd?: string): string[] {
  const p: string[] = [];
  if (!t.trim()) return ['empty template'];
  if (!bracesBalanced(t)) p.push('unbalanced braces');
  if ((t.match(/#0/g) ?? []).length > 1) p.push('more than one #0');
  if (t.includes('#@') && !t.startsWith('#@') && !t.startsWith('\\left(#@')) p.push('#@ not at the start');
  if (/#[^0@?]/.test(t)) p.push('unknown slot marker');
  if (cmd && !new RegExp(`\\\\${cmd.replace(/\*/g, '\\*')}(?![a-zA-Z])`).test(t)) p.push(`template does not use \\${cmd}`);
  const filled = sampleFill(t);
  for (const e of validateLatex(filled)) p.push(`mathlive: ${e.code}${e.arg ? ` ${e.arg}` : ''}`);
  try {
    if (convertLatexToMarkup(filled).includes('ML__error')) p.push('renders with an error');
  } catch (e) {
    p.push(`render threw: ${e instanceof Error ? e.message : e}`);
  }
  return [...new Set(p)];
}

export const hasCJK = (s: string) => /[㐀-鿿]/.test(s);

/** Clean a Chinese keyword list: must contain Chinese, no duplicates, not equal to the name. */
export function cleanZh(name: string, kw: unknown): string[] {
  const list = Array.isArray(kw) ? kw.filter((x): x is string => typeof x === 'string') : [];
  return [...new Set(list.map(s => s.trim()).filter(s => s && hasCJK(s) && s !== name))].slice(0, 10);
}

/** Clean an English keyword list: plain lower-case words and short phrases. */
export function cleanEn(name: string, kw: unknown, cmd?: string): string[] {
  const list = Array.isArray(kw) ? kw.filter((x): x is string => typeof x === 'string') : [];
  return [
    ...new Set(
      list
        .map(s => s.trim().toLowerCase().replace(/^\\/, ''))
        .filter(s => s && /^[a-z0-9][a-z0-9 .'\-]*$/.test(s) && s !== name.toLowerCase() && s !== cmd?.toLowerCase()),
    ),
  ].slice(0, 10);
}
