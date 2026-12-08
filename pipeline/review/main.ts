// Review page for associated words (dev only, see vite.config.ts): go through the shortlists the dictionary
// pipeline produced and record hand decisions, which win over the automatic verdicts.
import 'mathlive/fonts.css';
import 'mathlive/static.css';
import '../../src/ui/style.css';
import './review.css';
import { fillPreview } from '../../src/core/template.ts';
import { esc, md } from '../../src/ui/html.ts';

type Lang = 'zh-Hans' | 'en';
type Action = 'keep' | 'drop' | 'clear';
interface Shortcut {
  id: string;
  word: string;
  verdict: string;
  suggest: 'keep' | 'drop';
  reason: string;
}
interface Shared {
  word: string;
  ids: string[];
  owners: string[];
  reason: string;
}
interface Data {
  shortlist: { shortcuts: Shortcut[]; shared: Shared[] };
  manual: Record<string, { keep?: string[]; drop?: string[] }>;
  entries: Record<string, { latex: string; prior: number; zh?: string; en?: string }>;
}

const VERDICTS: Record<string, string> = { phrase: '口头说法', related: '相关概念', usage: '用法 / 领域' };
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const status = $('status');
let lang: Lang = (localStorage.getItem('review-lang') as Lang | null) ?? 'zh-Hans';
let data: Data | null = null;

/** The hand decision for a word on an entry, if any. */
function decision(id: string, word: string): Action {
  const m = data?.manual[id];
  return m?.keep?.includes(word) ? 'keep' : m?.drop?.includes(word) ? 'drop' : 'clear';
}

function entry(id: string): string {
  const e = data!.entries[id];
  if (!e) return `<code>${esc(id)}</code>`;
  const name = lang === 'zh-Hans' ? (e.zh ?? e.en) : (e.en ?? e.zh);
  return `<span class="pv">${md(fillPreview(e.latex, ''))}</span><span class="nm">${esc(name ?? id)}</span>`;
}

async function save(changes: { id: string; word: string; action: Action }[]): Promise<void> {
  status.textContent = '保存中…';
  try {
    const res = await fetch(`/api/review?lang=${lang}`, { method: 'POST', body: JSON.stringify({ changes }) });
    const body = (await res.json()) as { manual?: Data['manual']; error?: string };
    if (!res.ok || !body.manual) throw new Error(body.error ?? res.statusText);
    data!.manual = body.manual;
    status.textContent = '已保存（重建后生效）';
  } catch (e) {
    status.textContent = `保存失败：${e instanceof Error ? e.message : e}`;
  }
  render();
}

function shortcutRow(s: Shortcut): string {
  const d = decision(s.id, s.word);
  const btn = (a: Action, label: string) =>
    `<button class="choice${d === a ? ' on' : ''}" data-id="${esc(s.id)}" data-word="${esc(s.word)}" data-action="${d === a ? 'clear' : a}">${label}</button>`;
  return `<div class="row${d !== 'clear' ? ' done' : ''}">
    <div class="who">${entry(s.id)}</div>
    <div class="what"><b>${esc(s.word)}</b> <span class="tag">${esc(VERDICTS[s.verdict] ?? s.verdict)}</span><div class="muted">${esc(s.reason)}</div></div>
    <div class="acts">${btn('keep', '保留')}${btn('drop', '不要')}</div></div>`;
}

function sharedCard(s: Shared, index: number): string {
  const decided = s.ids.every(id => decision(id, s.word) !== 'clear');
  const checked = (id: string) => (decided ? decision(id, s.word) === 'keep' : s.owners.includes(id));
  return `<div class="card${decided ? ' done' : ''}" data-index="${index}">
    <div class="card-head"><b>${esc(s.word)}</b> <span class="muted">×${s.ids.length} · ${esc(s.reason)}</span></div>
    ${s.ids.map(id => `<label class="owner"><input type="checkbox" value="${esc(id)}"${checked(id) ? ' checked' : ''}> ${entry(id)}</label>`).join('')}
    <div class="acts"><button class="confirm">${decided ? '已确认，改动后再次确认' : '确认'}</button>${decided ? '<button class="undo">撤销</button>' : ''}</div></div>`;
}

function render(): void {
  for (const b of document.querySelectorAll<HTMLButtonElement>('[data-lang]')) b.classList.toggle('on', b.dataset.lang === lang);
  if (!data) return;
  const pendingOnly = $<HTMLInputElement>('pendingOnly').checked;
  const { shortcuts, shared } = data.shortlist;
  const keeps = shortcuts.filter(s => s.suggest === 'keep');
  const drops = shortcuts.filter(s => s.suggest === 'drop');
  const visible = keeps.filter(s => !pendingOnly || decision(s.id, s.word) === 'clear');
  $('shortcutCount').textContent = `（${keeps.filter(s => decision(s.id, s.word) !== 'clear').length}/${keeps.length} 已处理）`;
  $('shortcuts').innerHTML = visible.map(shortcutRow).join('') || '<p class="muted">没有了。</p>';
  $('dropCount').textContent = String(drops.length);
  $('drops').innerHTML = $<HTMLDetailsElement>('dropsBox').open ? drops.map(shortcutRow).join('') : '';

  const narrow = shared.map((s, i) => [s, i] as const).filter(([s]) => s.owners.length < s.ids.length);
  const agreed = shared.map((s, i) => [s, i] as const).filter(([s]) => s.owners.length === s.ids.length);
  const isDone = (s: Shared) => s.ids.every(id => decision(id, s.word) !== 'clear');
  $('sharedCount').textContent = `（${narrow.filter(([s]) => isDone(s)).length}/${narrow.length} 已处理）`;
  $('shared').innerHTML =
    narrow.filter(([s]) => !pendingOnly || !isDone(s)).map(([s, i]) => sharedCard(s, i)).join('') || '<p class="muted">没有了。</p>';
  $('agreedCount').textContent = String(agreed.length);
  $('agreed').innerHTML = $<HTMLDetailsElement>('agreedBox').open ? agreed.map(([s, i]) => sharedCard(s, i)).join('') : '';
}

/** Most used symbols first, so the review can stop when what is left no longer matters much. */
function byUse(d: Data): void {
  const prior = (id: string) => d.entries[id]?.prior ?? 0;
  d.shortlist.shortcuts.sort((a, b) => prior(b.id) - prior(a.id) || a.id.localeCompare(b.id));
  d.shortlist.shared.sort((a, b) => Math.max(...b.ids.map(prior)) - Math.max(...a.ids.map(prior)) || a.word.localeCompare(b.word));
}

async function load(): Promise<void> {
  status.textContent = '读取中…';
  try {
    const res = await fetch(`/api/review?lang=${lang}`);
    data = (await res.json()) as Data;
    byUse(data);
    status.textContent = data.shortlist.shortcuts.length || data.shortlist.shared.length ? '' : '这个语言还没有清单：先运行 node scripts/dict.ts shortlist';
  } catch (e) {
    status.textContent = `读取失败：${e instanceof Error ? e.message : e}`;
  }
  render();
}

document.addEventListener('click', e => {
  const t = e.target as HTMLElement;
  const tab = t.closest<HTMLButtonElement>('[data-lang]');
  if (tab) {
    lang = tab.dataset.lang as Lang;
    try {
      localStorage.setItem('review-lang', lang);
    } catch {
      /* fine without */
    }
    void load();
    return;
  }
  const choice = t.closest<HTMLButtonElement>('.choice');
  if (choice) return void save([{ id: choice.dataset.id!, word: choice.dataset.word!, action: choice.dataset.action as Action }]);
  const card = t.closest<HTMLElement>('.card');
  if (card && data && (t.closest('.confirm') || t.closest('.undo'))) {
    const s = data.shortlist.shared[Number(card.dataset.index)];
    const undo = !!t.closest('.undo');
    const boxes = [...card.querySelectorAll<HTMLInputElement>('input[type=checkbox]')];
    return void save(boxes.map(b => ({ id: b.value, word: s.word, action: undo ? 'clear' : b.checked ? 'keep' : 'drop' })));
  }
});
$('pendingOnly').addEventListener('change', render);
for (const id of ['dropsBox', 'agreedBox']) $(id).addEventListener('toggle', render);
// The rebuild rewrites the dictionary, and the dev server then reloads every open page (this one included), so
// the outcome is kept in sessionStorage and shown again after the reload.
const REBUILT = 'review-rebuilt';
const remember = (text: string) => {
  try {
    sessionStorage.setItem(REBUILT, text);
  } catch {
    /* fine without */
  }
};
$('rebuild').addEventListener('click', async () => {
  status.textContent = '重建中…';
  remember('词库已重建');
  try {
    const res = await fetch('/api/review/rebuild', { method: 'POST' });
    const body = (await res.json()) as { log?: string; error?: string };
    if (!res.ok) throw new Error(body.error ?? res.statusText);
    const lines = (body.log ?? '').split('\n').filter(l => /words |dict\/dist/.test(l));
    const text = `已重建 · ${lines.map(l => l.trim().replace(/^dict\/dist\/dict\.json: /, '词库 ')).join(' · ')}`;
    remember(text);
    status.textContent = text;
  } catch (e) {
    remember('');
    status.textContent = `重建失败：${e instanceof Error ? e.message : e}`;
  }
});
await load();
try {
  const rebuilt = sessionStorage.getItem(REBUILT);
  sessionStorage.removeItem(REBUILT);
  if (rebuilt) status.textContent = rebuilt;
} catch {
  /* fine without */
}
