// Minimal DeepSeek client for the dictionary pipeline: JSON replies, retries, on-disk cache, concurrency.
// The API key is read from DEEPSEEK_API_KEY and never printed or written anywhere.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const API = 'https://api.deepseek.com/chat/completions';
export const MODEL = 'deepseek-flash';
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const CACHE_DIR = path.join(ROOT, 'pipeline', 'work', 'cache', 'deepseek');

export const usage = { calls: 0, cached: 0, promptTokens: 0, cacheHitTokens: 0, completionTokens: 0, failures: 0 };
/** One line per real (uncached) call: what it was for and the tokens it used, so a run's cost can be added up. */
const USAGE_LOG = path.join(ROOT, 'pipeline', 'work', 'cache', 'deepseek-usage.jsonl');

export interface AskOptions {
  effort?: 'low' | 'high' | 'max';
  /** Label used in progress/error messages. */
  label?: string;
}

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

export async function askJSON<T>(system: string, user: string, opts: AskOptions = {}): Promise<T> {
  const key = process.env.DEEPSEEK_API_KEY;
  if (!key) throw new Error('DEEPSEEK_API_KEY is not set');
  const body = {
    model: MODEL,
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: user },
    ],
    response_format: { type: 'json_object' },
    ...(opts.effort ? { reasoning_effort: opts.effort } : {}),
  };
  const hash = crypto.createHash('sha256').update(JSON.stringify(body)).digest('hex');
  const cacheFile = path.join(CACHE_DIR, `${hash}.json`);
  if (fs.existsSync(cacheFile)) {
    usage.cached++;
    return JSON.parse(fs.readFileSync(cacheFile, 'utf8')) as T;
  }

  let lastError = '';
  for (let attempt = 1; attempt <= 5; attempt++) {
    try {
      const res = await fetch(API, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(600_000),
      });
      if (res.status === 429 || res.status >= 500) {
        lastError = `HTTP ${res.status}`;
        await sleep(2000 * attempt);
        continue;
      }
      const json = (await res.json()) as {
        choices?: { message?: { content?: string }; finish_reason?: string }[];
        usage?: { prompt_tokens: number; completion_tokens: number; prompt_cache_hit_tokens?: number };
        error?: { message?: string };
      };
      if (!res.ok) throw new Error(`DeepSeek HTTP ${res.status}: ${json.error?.message ?? ''}`.slice(0, 300));
      usage.calls++;
      usage.promptTokens += json.usage?.prompt_tokens ?? 0;
      usage.completionTokens += json.usage?.completion_tokens ?? 0;
      usage.cacheHitTokens += json.usage?.prompt_cache_hit_tokens ?? 0;
      fs.mkdirSync(path.dirname(USAGE_LOG), { recursive: true });
      fs.appendFileSync(
        USAGE_LOG,
        JSON.stringify({
          t: new Date().toISOString(),
          label: opts.label ?? '',
          prompt: json.usage?.prompt_tokens ?? 0,
          hit: json.usage?.prompt_cache_hit_tokens ?? 0,
          completion: json.usage?.completion_tokens ?? 0,
        }) + '\n',
      );
      const choice = json.choices?.[0];
      const content = choice?.message?.content ?? '';
      let parsed: T;
      try {
        parsed = JSON.parse(content) as T;
      } catch {
        lastError = `unparseable reply (finish_reason=${choice?.finish_reason})`;
        continue;
      }
      fs.mkdirSync(CACHE_DIR, { recursive: true });
      fs.writeFileSync(cacheFile, JSON.stringify(parsed));
      return parsed;
    } catch (e) {
      lastError = e instanceof Error ? e.message : String(e);
      if (lastError.startsWith('DeepSeek HTTP 4')) break;
      await sleep(2000 * attempt);
    }
  }
  usage.failures++;
  throw new Error(`${opts.label ?? 'request'} failed: ${lastError}`);
}

/** Run fn over items with at most n in flight; failures are returned as Error values instead of throwing. */
export async function pMap<T, R>(items: T[], fn: (item: T, i: number) => Promise<R>, n = 8): Promise<(R | Error)[]> {
  const out: (R | Error)[] = new Array(items.length);
  let next = 0;
  let done = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      try {
        out[i] = await fn(items[i], i);
      } catch (e) {
        out[i] = e instanceof Error ? e : new Error(String(e));
      }
      done++;
      process.stdout.write(`\r  ${done}/${items.length} batches`);
    }
  };
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, worker));
  if (items.length) process.stdout.write('\n');
  return out;
}

export const chunk = <T>(xs: T[], size: number): T[][] =>
  Array.from({ length: Math.ceil(xs.length / size) }, (_, i) => xs.slice(i * size, i * size + size));

export const usageLine = () =>
  `deepseek: ${usage.calls} calls (+${usage.cached} cached, ${usage.failures} failed), ` +
  `${usage.promptTokens} prompt (${usage.cacheHitTokens} cache hits) + ${usage.completionTokens} completion tokens`;
