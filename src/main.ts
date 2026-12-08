import { MathfieldElement } from 'mathlive';
import 'mathlive/fonts.css';
import 'mathlive/static.css';
import './ui/style.css';
import dict from '../dict/dist/dict.json' with { type: 'json' };
import { fillPreview, showCode } from './core/template.ts';
import type { Entry } from './core/types.ts';
import { Freq } from './ui/freq.ts';
import { esc, md } from './ui/html.ts';
import { setupLines } from './ui/lines.ts';
import { MatrixTools } from './ui/matrix.ts';
import { setupContextMenu } from './ui/menu.ts';
import { setupSourceLink } from './ui/sourcelink.ts';
import { setupToolbar } from './ui/toolbar.ts';
import { showEmptySlots } from './ui/slots.ts';
import { FuzzyInput } from './ui/panel.ts';

MathfieldElement.fontsDirectory = null; // fonts come from mathlive/fonts.css
MathfieldElement.soundsDirectory = null;

const entries = dict as Entry[];
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

// Created here rather than in the HTML so the settings above apply before it first renders.
const mf = new MathfieldElement();
mf.id = 'mf';
mf.setAttribute('placeholder', '\\text{试试打 genhao}');
$('mfSlot').replaceWith(mf);
// Add a matrix column with Ctrl+, (MathLive's own Alt+Tab is the window switcher on
// Windows). Keybindings can only be read once the field is in the page.
mf.keybindings = [
  ...mf.keybindings,
  { key: 'ctrl+[Comma]', ifMode: 'math', command: 'addColumnAfter' },
  { key: 'shift+ctrl+[Comma]', ifMode: 'math', command: 'addColumnBefore' },
];
const formatting = setupContextMenu(mf, entries);
showEmptySlots(mf);
new MatrixTools(mf); // before the popup, so its keyboard handler sees keys first
const src = $<HTMLTextAreaElement>('src');
const freq = new Freq();
const freqInfo = $('freqInfo');
const showFreq = () => (freqInfo.textContent = freq.size ? `已记住 ${freq.size} 组“输入 → 候选”` : '');
const input = new FuzzyInput(mf, entries, freq, showFreq);
mf.before(setupToolbar(mf, formatting, input));
setupLines(mf); // after the popup, which first puts typed letters in on Shift/Ctrl+Enter
showFreq();

for (const b of document.querySelectorAll<HTMLButtonElement>('[data-try]')) {
  b.addEventListener('mousedown', e => e.preventDefault()); // keep the selection in the field
  b.addEventListener('click', () => input.startWith(b.dataset.try!));
}

// Source view, synced both ways
mf.addEventListener('input', () => {
  if (document.activeElement !== src) src.value = mf.value;
});
src.addEventListener('input', () => (mf.value = src.value));
// Highlighting between formula and source (experimental; can be switched off below the source box).
const link = setupSourceLink(mf, src);
const linkBox = $<HTMLInputElement>('linkSource');
try {
  linkBox.checked = localStorage.getItem('fuzzy-latex-source-link') !== '0';
} catch {
  /* storage unavailable */
}
link.enabled = linkBox.checked;
linkBox.addEventListener('change', () => {
  link.enabled = linkBox.checked;
  try {
    localStorage.setItem('fuzzy-latex-source-link', linkBox.checked ? '1' : '0');
  } catch {
    /* storage unavailable */
  }
});

$<HTMLInputElement>('showScores').addEventListener('change', e => (input.showScores = (e.target as HTMLInputElement).checked));
$('resetFreq').addEventListener('click', () => {
  freq.clear();
  showFreq();
});

// Dictionary browser, rendered when opened
$('dictCount').textContent = `${entries.length} 条`;
const dictBody = $('dictBody');
const dictFilter = $<HTMLInputElement>('dictFilter');
function renderDict() {
  const f = dictFilter.value.trim().toLowerCase();
  const rows = entries.filter(
    e => !f || [e.id, e.latex, ...Object.values(e.names), ...e.keys.map(k => k.label)].some(s => s?.toLowerCase().includes(f)),
  );
  dictBody.innerHTML = rows
    .slice(0, 300)
    .map(
      e => `<tr><td class="pv">${e.children ? '›' : md(fillPreview(e.latex, ''))}</td>
        <td>${esc(e.names['zh-Hans'] ?? '')}<br><span class="count">${esc(e.names.en ?? '')}</span></td>
        <td><code>${esc(e.children ? `选项集：${e.children.length} 项` : showCode(e.latex))}</code></td>
        <td class="kw">${esc(e.keys.map(k => k.label).join('，'))}</td></tr>`,
    )
    .join('');
}
$<HTMLDetailsElement>('dictBox').addEventListener('toggle', e => (e.target as HTMLDetailsElement).open && renderDict());
dictFilter.addEventListener('input', renderDict);
