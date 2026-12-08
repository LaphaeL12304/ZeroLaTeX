// HTML summary of a pipeline run: pipeline/work/report.html
import fs from 'node:fs';
import path from 'node:path';
import { convertLatexToMarkup } from 'mathlive';
import { readJson, type Locale, type SourceEntry } from '../dict/build.ts';
import { fillPreview } from '../src/core/template.ts';
import type { FinalWord } from './words.ts';

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

export function writeReport(root: string) {
  const d = (f: string) => path.join(root, 'dict', f);
  const w = (f: string) => path.join(root, 'pipeline', 'work', f);
  const sources = readJson<SourceEntry[]>(d('entries.json'), []);
  const zh = readJson<Locale>(d('zh-Hans.json'), {});
  const en = readJson<Locale>(d('en.json'), {});
  const asm = readJson<{ dropped: { id: string; reason: string }[]; problems: { id: string; problem: string }[]; merged: string[] }>(
    w('assemble-log.json'),
    { dropped: [], problems: [], merged: [] },
  );
  const review = readJson<{ fixes: { id: string; reason?: string; [k: string]: unknown }[]; drops: { id: string; reason: string }[] }>(
    w('review-log.json'),
    { fixes: [], drops: [] },
  );
  const pinyinLlm = readJson<Record<string, string[]>>(w('pinyin-llm.json'), {});
  const ev = readJson<{
    byType: Record<string, { n: number; top1: number; top3: number; shown: number; mrr: number; rows: number; viaSet?: number }>;
    failures: { id: string; type: string; q: string; pos: number; got: string[] }[];
  }>(w('eval.json'), { byType: {}, failures: [] });
  const ev1 = readJson<typeof ev>(w('eval-v1.json'), { byType: {}, failures: [] });

  const byId = new Map(sources.map(s => [s.id, s]));
  const pv = (id: string) => {
    const s = byId.get(id);
    if (!s) return esc(id);
    let m = '';
    try {
      m = convertLatexToMarkup(fillPreview(s.latex, ''));
    } catch {
      m = esc(s.latex);
    }
    return `<span class="pv">${m}</span> <span class="nm">${esc(zh[id]?.name ?? en[id]?.name ?? id)}</span>`;
  };
  const pct = (x: number, n: number) => (n ? `${((100 * x) / n).toFixed(1)}%` : '–');

  // Associated words, per language, as the word stages decided them (pipeline/work/final.<lang>.json).
  const BY: Record<string, string> = {
    fixed: '显示名 / 印出的字母 / 通用词默认项',
    name: '名称（正式名、通用名）',
    class: '类别词或无关词',
    covered: '匹配器已能找到',
    judge: '逐词条检查（三次一致）',
    band: '由更强的模型判定',
    queue: '等人工判断',
    parent: '原词被删，换序词跟着删',
    hand: '人工决定',
  };
  /** One row of word statistics over a set of entries: used per commonness tier and per source. */
  const statRow = (label: string, ids: string[], final: Record<string, FinalWord[]>) => {
    if (!ids.length) return '';
    const all = ids.flatMap(id => final[id] ?? []);
    const kept = all.filter(f => f.decision === 'keep');
    const ergo = all.filter(f => f.cls === 'ergonomic');
    const ergoKept = ergo.filter(f => f.decision === 'keep');
    const near = ergo.filter(f => f.by === 'band' || f.by === 'queue');
    const covered = ergo.filter(f => f.covered).length;
    return (
      `<tr><td>${label}</td><td class="num">${ids.length}</td><td class="num">${(kept.length / ids.length).toFixed(1)}</td>` +
      `<td class="num">${(ergoKept.length / ids.length).toFixed(1)}</td><td class="num">${pct(covered, ergo.length)}</td>` +
      `<td class="num">${pct(ergoKept.length, ergo.length - covered)}</td><td class="num">${pct(near.length, ergo.length)}</td></tr>`
    );
  };
  const tierRows = (final: Record<string, FinalWord[]>) => {
    const rows: string[] = [];
    for (let p = 5; p >= 1; p--) rows.push(statRow(String(p), sources.filter(s => s.prior === p && final[s.id]).map(s => s.id), final));
    return rows.join('');
  };
  // Expansions should behave like the base: compare entries by where they came from, tier by tier where it matters.
  const sourceRows = (final: Record<string, FinalWord[]>) => {
    const groups: [string, (s: SourceEntry) => boolean][] = [
      ['命令', s => s.src === 'cmd'],
      ['结构模板', s => s.src === 'structure'],
      ['固定搭配', s => s.src === 'combo'],
    ];
    return groups.map(([label, f]) => statRow(label, sources.filter(s => f(s) && final[s.id]).map(s => s.id), final)).join('');
  };
  const wordsSection = (lang: 'zh-Hans' | 'en') => {
    const final = readJson<Record<string, FinalWord[]>>(w(`final.${lang}.json`), {});
    const label = lang === 'zh-Hans' ? '中文' : '英文';
    const counts = new Map<string, number>();
    const lists = new Map<string, Map<string, string[]>>(); // group → id → words
    const categories = new Map<string, string[]>();
    const handDiffers: string[] = [];
    const push = (group: string, id: string, text: string) => {
      const m = lists.get(group) ?? new Map<string, string[]>();
      m.set(id, [...(m.get(id) ?? []), text]);
      lists.set(group, m);
    };
    const sc = (f: FinalWord) =>
      f.votes || f.contains ? ` <span class="muted">${esc([f.votes ? `${f.votes} 票留` : '', f.contains ? `含「${f.contains}」` : '', f.reason ?? ''].filter(Boolean).join('，'))}</span>` : '';
    for (const [id, words] of Object.entries(final)) {
      for (const f of words) {
        const key = `${f.by}:${f.decision}`;
        counts.set(key, (counts.get(key) ?? 0) + 1);
        if (f.cls === 'category') categories.set(f.word, [...(categories.get(f.word) ?? []), id]);
        if (f.cls === 'ergonomic' && f.by !== 'hand') push(`${f.decision === 'keep' ? '保留' : '去掉'}的人体工学词 · ${BY[f.by] ?? f.by}`, id, `${esc(f.word)}${f.parent ? `<span class="muted">←${esc(f.parent)}</span>` : ''}${sc(f)}`);
        if (f.by === 'hand' && f.auto && f.auto !== f.decision)
          handDiffers.push(
            `${pv(id)} ${esc(f.word)} <span class="muted">人工${f.decision === 'keep' ? '保留' : '去掉'}，自动${f.auto === 'undecided' ? '未定（会交给更强的模型）' : f.auto === 'keep' ? '保留' : '去掉'}（${esc(f.cls)}${f.covered ? '，已能找到' : ''}${f.votes ? `，${f.votes} 票留` : ''}）</span>`,
          );
      }
    }
    const order = ['fixed', 'name', 'judge', 'band', 'queue', 'hand', 'covered', 'parent', 'class'];
    const countText = [...counts]
      .sort((a, b) => order.indexOf(a[0].split(':')[0]) - order.indexOf(b[0].split(':')[0]) || a[0].localeCompare(b[0]))
      .map(([k, n]) => {
        const [by, d] = k.split(':');
        return `${esc(BY[by] ?? by)}·${d === 'keep' ? '留' : '去'} <b>${n}</b>`;
      })
      .join(' · ');
    const ids = (list: Iterable<string>) => [...list].map(pv).join('<br>');
    return `
<h2>${label}关联词</h2>
<p>${countText}</p>
<div class="wrap"><table><thead><tr><th>常用度</th><th class="num">词条</th><th class="num">平均留词</th><th class="num">其中人体工学词</th><th class="num">人体工学词·已能找到</th><th class="num">其余中留下</th><th class="num">交给更强模型或人工</th></tr></thead><tbody>
${tierRows(final)}
</tbody></table></div>
<div class="wrap"><table><thead><tr><th>来源</th><th class="num">词条</th><th class="num">平均留词</th><th class="num">其中人体工学词</th><th class="num">人体工学词·已能找到</th><th class="num">其余中留下</th><th class="num">交给更强模型或人工</th></tr></thead><tbody>
${sourceRows(final)}
</tbody></table></div>
${[...lists]
  .sort((a, b) => a[0].localeCompare(b[0]))
  .map(
    ([group, m]) => `<details><summary>${esc(group)}（${[...m.values()].flat().length}）</summary>
<div class="wrap"><table><tbody>
${[...m].map(([id, words]) => `<tr><td>${pv(id)}</td><td>${words.join('、')}</td></tr>`).join('')}
</tbody></table></div></details>`,
  )
  .join('\n')}
<details><summary>类别词（${categories.size} 个，可作为选项集候选）</summary>
<div class="wrap"><table><thead><tr><th>类别词</th><th>原来挂在</th></tr></thead><tbody>
${[...categories].sort((a, b) => b[1].length - a[1].length).map(([word, list]) => `<tr><td>${esc(word)} <span class="muted">×${list.length}</span></td><td>${ids(list)}</td></tr>`).join('')}
</tbody></table></div></details>
${handDiffers.length ? `<details><summary>人工决定和自动判断不一致的（${handDiffers.length}）</summary><p>${handDiffers.join('<br>')}</p></details>` : ''}`;
  };

  const cats = new Map<string, number>();
  for (const s of sources) cats.set(s.cat, (cats.get(s.cat) ?? 0) + 1);

  const typeNames: Record<string, string> = {
    all: '全部',
    weighted: '全部（按常用度加权）',
    zh_full: '全拼',
    zh_abbr: '简拼',
    zh_chars: '汉字',
    en: '英文',
    en_alt: '英文（缩写/命令名）',
  };

  const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>词库报告</title>
<link rel="stylesheet" href="../../node_modules/mathlive/mathlive-static.css">
<link rel="stylesheet" href="../../node_modules/mathlive/mathlive-fonts.css">
<style>
:root { --bg:#f6f6f3; --card:#fff; --fg:#1d1d1f; --muted:#6c6c72; --line:#e2e2dd; --bad:#b3261e; --ok:#1b7f3b; }
@media (prefers-color-scheme: dark) { :root:not([data-theme="light"]) { --bg:#141416; --card:#1f1f23; --fg:#ececf0; --muted:#9b9ba4; --line:#34343b; --bad:#ff8a80; --ok:#7ddc9a; } }
body { margin:0; background:var(--bg); color:var(--fg); font:14px/1.6 system-ui, "PingFang SC", "Noto Sans CJK SC", sans-serif; }
main { max-width:1000px; margin:0 auto; padding:32px 16px 80px; }
h1 { font-size:22px; margin:0 0 4px; } h2 { font-size:16px; margin:32px 0 8px; }
.muted { color:var(--muted); }
.stats { display:flex; flex-wrap:wrap; gap:12px; margin:16px 0; }
.stat { background:var(--card); border:1px solid var(--line); border-radius:10px; padding:10px 14px; min-width:120px; }
.stat b { display:block; font-size:22px; font-variant-numeric:tabular-nums; }
.wrap { overflow-x:auto; }
table { border-collapse:collapse; width:100%; background:var(--card); border:1px solid var(--line); border-radius:10px; }
th, td { text-align:left; padding:6px 10px; border-bottom:1px solid var(--line); vertical-align:middle; }
th { color:var(--muted); font-weight:500; }
td.num { text-align:right; font-variant-numeric:tabular-nums; }
.pv { font-size:17px; } .nm { color:var(--muted); font-size:12px; }
code { font-size:12px; }
.bad { color:var(--bad); } .ok { color:var(--ok); }
details summary { cursor:pointer; color:var(--muted); margin:8px 0; }
</style></head><body><main>
<h1>词库报告</h1>
<p class="muted">由 pipeline/dict.ts 生成。测试查询由 deepseek-flash 模拟用户写出，写的时候看不到词库里的关键词。</p>

<div class="stats">
  <div class="stat"><b>${sources.length}</b>词条</div>
  <div class="stat"><b>${sources.filter(s => s.src === 'cmd').length}</b>单个命令</div>
  <div class="stat"><b>${sources.filter(s => s.src === 'structure').length}</b>结构模板</div>
  <div class="stat"><b>${asm.dropped.length}</b>丢弃</div>
  <div class="stat"><b>${review.fixes.length}</b>复审修改</div>
  <div class="stat"><b>${Object.keys(pinyinLlm).length}</b>拼音纠正</div>
</div>

<h2>排序评测</h2>
<p class="muted">新查询：模型扮演该词条的使用人群写出（知道这是什么符号）。旧查询：上一版的模拟查询，留作对照。</p>
<div class="wrap"><table><thead><tr><th>查询类型</th><th class="num">数量</th><th class="num">第一位</th><th class="num">前三</th><th class="num">候选框可见</th><th class="num">其中需展开选项集</th><th class="num">平均候选数</th></tr></thead><tbody>
${Object.entries(ev.byType)
  .map(
    ([t, s]) =>
      `<tr><td>${esc(typeNames[t] ?? t)}</td><td class="num">${t === 'weighted' ? '–' : s.n}</td><td class="num">${pct(s.top1, s.n)}</td><td class="num">${pct(s.top3, s.n)}</td><td class="num">${pct(s.shown ?? 0, s.n)}</td><td class="num">${pct(s.viaSet ?? 0, s.n)}</td><td class="num">${s.n ? ((s.rows ?? 0) / s.n).toFixed(1) : '–'}</td></tr>`,
  )
  .join('')}
${['all', 'weighted']
  .filter(t => ev1.byType[t])
  .map(t => {
    const x = ev1.byType[t];
    return `<tr class="muted"><td>旧查询·${esc(typeNames[t])}</td><td class="num">${t === 'weighted' ? '–' : x.n}</td><td class="num">${pct(x.top1, x.n)}</td><td class="num">${pct(x.top3, x.n)}</td><td class="num">${pct(x.shown ?? 0, x.n)}</td><td class="num">${pct(x.viaSet ?? 0, x.n)}</td><td class="num">${x.n ? ((x.rows ?? 0) / x.n).toFixed(1) : '–'}</td></tr>`;
  })
  .join('')}
</tbody></table></div>

<h2>没排进前三的查询 <span class="muted">（${ev.failures.length} 条，最多显示 400）</span></h2>
<div class="wrap"><table><thead><tr><th>查询</th><th>类型</th><th>目标</th><th class="num">名次</th><th>实际前三</th></tr></thead><tbody>
${ev.failures
  .slice(0, 400)
  .map(
    f =>
      `<tr><td><code>${esc(f.q)}</code></td><td class="muted">${esc(typeNames[f.type] ?? f.type)}</td><td>${pv(f.id)}</td><td class="num ${f.pos ? '' : 'bad'}">${f.pos || '无'}</td><td>${f.got.map(pv).join('<br>')}</td></tr>`,
  )
  .join('')}
</tbody></table></div>

<h2>分类</h2>
<p>${[...cats.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([c, n]) => `${esc(c)} <b>${n}</b>`)
    .join(' · ')}</p>

${(['zh-Hans', 'en'] as const).map(lang => wordsSection(lang)).join('\n')}

<details><summary>复审修改（${review.fixes.length}）与复审丢弃（${review.drops.length}）</summary>
<div class="wrap"><table><thead><tr><th>词条</th><th>修改</th><th>理由</th></tr></thead><tbody>
${review.fixes
  .map(
    f =>
      `<tr><td>${pv(f.id)}<br><code>${esc(f.id)}</code></td><td><code>${esc(JSON.stringify(Object.fromEntries(Object.entries(f).filter(([k]) => k !== 'id' && k !== 'reason'))))}</code></td><td>${esc(f.reason)}</td></tr>`,
  )
  .join('')}
${review.drops.map(d => `<tr><td><code>${esc(d.id)}</code></td><td class="bad">丢弃</td><td>${esc(d.reason)}</td></tr>`).join('')}
</tbody></table></div></details>

<details><summary>丢弃的条目（${asm.dropped.length}）</summary>
<div class="wrap"><table><tbody>${asm.dropped.map(d => `<tr><td><code>${esc(d.id)}</code></td><td>${esc(d.reason)}</td></tr>`).join('')}</tbody></table></div></details>

<details><summary>其他问题（${asm.problems.length}）与合并的重复项（${asm.merged.length}）</summary>
<div class="wrap"><table><tbody>${asm.problems.map(p => `<tr><td><code>${esc(p.id)}</code></td><td>${esc(p.problem)}</td></tr>`).join('')}
${asm.merged.map(m => `<tr><td colspan="2"><code>${esc(m)}</code></td></tr>`).join('')}</tbody></table></div></details>

<details><summary>拼音纠正（${Object.keys(pinyinLlm).length}）</summary>
<p>${Object.entries(pinyinLlm)
    .map(([w, r]) => `${esc(w)} → ${esc(r.join(' / '))}`)
    .join('；')}</p></details>
</main></body></html>`;

  fs.writeFileSync(path.join(root, 'pipeline', 'work', 'report.html'), html);
  console.log('report: pipeline/work/report.html');
}
