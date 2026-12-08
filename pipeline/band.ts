// The band review: words the DeepSeek judge could not settle are decided by a stronger model (Claude subagents),
// following pipeline/band-instructions.md. This script only moves files around it:
//
//   node pipeline/band.ts split --lang=zh-Hans [--size=250]
//       pipeline/work/band-todo.<lang>.json → pipeline/work/band-chunks/<lang>-<n>.json, one file per reviewer
//   node pipeline/band.ts merge --lang=zh-Hans [--from=dir]
//       every <lang>-<n>.out.json next to the chunks → pipeline/work/band.<lang>.json (later decisions win)
//
// A reviewer reads band-instructions.md and one chunk, and writes <chunk>.out.json:
//   { "<id>\t<word>": { "decision": "keep" | "drop" | "unsure", "reason": "..." } }
// Then `node pipeline/dict.ts finalize` applies the decisions; "unsure" goes to the review page for a human.
import fs from 'node:fs';
import path from 'node:path';
import { readJson } from '../dict/build.ts';
import { W, type BandDecision } from './words.ts';
import type { Lang } from '../src/core/types.ts';

const args = Object.fromEntries(process.argv.slice(3).map(a => a.replace(/^--/, '').split('=') as [string, string]));
const lang = (args.lang ?? 'zh-Hans') as Lang;
const dir = args.from ?? path.join(path.dirname(W.band(lang)), 'band-chunks');
const cmd = process.argv[2];
/** Numbers of the chunk files of this language, in order. */
function chunkNumbers(): number[] {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .map(f => f.match(new RegExp(`^${lang}-(\\d+)\\.json$`))?.[1])
    .filter((x): x is string => !!x)
    .map(Number)
    .sort((a, b) => a - b);
}

if (cmd === 'split') {
  const todo = readJson<{ key: string; id: string }[]>(W.bandTodo(lang), []);
  if (!todo.length) {
    console.log(`band split ${lang}: nothing to review`);
    process.exit(0);
  }
  const n = Math.ceil(todo.length / Number(args.size ?? 250));
  const size = Math.ceil(todo.length / n);
  fs.mkdirSync(dir, { recursive: true });
  // Earlier chunks and their decisions stay as a record; new chunks are numbered after them.
  const start = Math.max(0, ...chunkNumbers());
  for (let i = 0; i < n; i++) {
    const part = todo.slice(i * size, (i + 1) * size).map(({ id: _id, ...rest }) => rest);
    fs.writeFileSync(path.join(dir, `${lang}-${start + i + 1}.json`), JSON.stringify(part, null, 1));
  }
  console.log(`band split ${lang}: ${todo.length} words in ${n} files under ${path.relative(process.cwd(), dir)}`);
} else if (cmd === 'merge') {
  const out = readJson<Record<string, BandDecision>>(W.band(lang), {});
  let n = 0;
  let missing = 0;
  const files = chunkNumbers().map(i => `${lang}-${i}.json`);
  for (const f of files) {
    const items = readJson<{ key: string }[]>(path.join(dir, f), []);
    const got = readJson<Record<string, BandDecision>>(path.join(dir, f.replace(/\.json$/, '.out.json')), {});
    for (const it of items) {
      const d = got[it.key];
      if (!d || !['keep', 'drop', 'unsure'].includes(d.decision)) {
        missing++;
        continue;
      }
      out[it.key] = { decision: d.decision, reason: d.reason };
      n++;
    }
  }
  fs.writeFileSync(W.band(lang), JSON.stringify(out, null, 1) + '\n');
  const c: Record<string, number> = {};
  for (const d of Object.values(out)) c[d.decision] = (c[d.decision] ?? 0) + 1;
  console.log(`band merge ${lang}: ${n} decisions merged, ${missing} missing; all decisions: ${JSON.stringify(c)}`);
} else {
  console.error('usage: node pipeline/band.ts split|merge --lang=zh-Hans');
  process.exit(1);
}
