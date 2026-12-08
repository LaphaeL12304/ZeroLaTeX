// Review page for the dictionary pipeline (dev only): `npm run review`. It lists the words the pipeline left for a
// human (pipeline/work/shortlist.<lang>.json) and writes decisions into pipeline/manual/words-manual.<lang>.json
// through the small local API below; "rebuild" runs the finalize step and compiles the dictionary.
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { defineConfig, type Plugin } from 'vite';

// This file sits in pipeline/review/: the repository root is two levels up.
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const LANGS = new Set(['zh-Hans', 'en']);
const run = promisify(execFile);

type Manual = Record<string, { keep?: string[]; drop?: string[]; add?: string[] }>;
interface Change {
  id: string;
  word: string;
  /** keep: the word stays on the entry; drop: it goes; clear: no hand decision (back to the automatic verdict). */
  action: 'keep' | 'drop' | 'clear';
}

const readJson = <T>(file: string, fallback: T): T =>
  fs.existsSync(file) ? (JSON.parse(fs.readFileSync(file, 'utf8')) as T) : fallback;
const manualFile = (lang: string) => path.join(ROOT, 'pipeline', 'manual', `words-manual.${lang}.json`);

function applyChanges(manual: Manual, changes: Change[]): Manual {
  for (const { id, word, action } of changes) {
    const m = (manual[id] ??= {});
    m.keep = (m.keep ?? []).filter(w => w !== word);
    m.drop = (m.drop ?? []).filter(w => w !== word);
    if (action === 'keep') m.keep.push(word);
    if (action === 'drop') m.drop.push(word);
    for (const k of ['keep', 'drop', 'add'] as const) if (!m[k]?.length) delete m[k];
    if (!Object.keys(m).length) delete manual[id];
  }
  return Object.fromEntries(Object.entries(manual).sort(([a], [b]) => a.localeCompare(b)));
}

function reviewApi(): Plugin {
  return {
    name: 'dictionary-review-api',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/api/review', async (req, res) => {
        const send = (status: number, body: unknown) => {
          res.statusCode = status;
          res.setHeader('content-type', 'application/json; charset=utf-8');
          res.end(JSON.stringify(body));
        };
        try {
          const url = new URL(req.url ?? '/', 'http://localhost');
          if (req.method === 'POST' && url.pathname === '/rebuild') {
            const node = process.execPath;
            const a = await run(node, ['pipeline/dict.ts', 'finalize'], { cwd: ROOT });
            const b = await run(node, ['dict/build.ts'], { cwd: ROOT });
            return send(200, { log: `${a.stdout}${b.stdout}`.trim() });
          }
          const lang = url.searchParams.get('lang') ?? '';
          if (!LANGS.has(lang)) return send(400, { error: 'unknown language' });
          if (req.method === 'GET') {
            const work = (f: string) => path.join(ROOT, 'pipeline', 'work', f);
            const entries = readJson<{ id: string; latex: string; prior: number }[]>(path.join(ROOT, 'dict', 'entries.json'), []);
            const zh = readJson<Record<string, { name: string }>>(path.join(ROOT, 'dict', 'zh-Hans.json'), {});
            const en = readJson<Record<string, { name: string }>>(path.join(ROOT, 'dict', 'en.json'), {});
            return send(200, {
              shortlist: readJson(work(`shortlist.${lang}.json`), { shortcuts: [], shared: [] }),
              manual: readJson<Manual>(manualFile(lang), {}),
              entries: Object.fromEntries(
                entries.map(e => [e.id, { latex: e.latex, prior: e.prior, zh: zh[e.id]?.name, en: en[e.id]?.name }]),
              ),
            });
          }
          if (req.method === 'POST') {
            let body = '';
            for await (const chunk of req) body += chunk;
            const { changes } = JSON.parse(body) as { changes: Change[] };
            const manual = applyChanges(readJson<Manual>(manualFile(lang), {}), changes);
            fs.writeFileSync(manualFile(lang), `${JSON.stringify(manual, null, 2)}\n`);
            return send(200, { manual });
          }
          send(405, { error: 'method not allowed' });
        } catch (e) {
          send(500, { error: e instanceof Error ? e.message : String(e) });
        }
      });
    },
  };
}

export default defineConfig({
  root: path.dirname(new URL(import.meta.url).pathname),
  plugins: [reviewApi()],
  server: { fs: { allow: [ROOT] } },
});
