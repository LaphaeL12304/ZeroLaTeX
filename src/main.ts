import { MathfieldElement } from 'mathlive';
import 'mathlive/fonts.css';
import 'mathlive/static.css';
import './ui/style.css';
import './app.css';
import dict from '../dict/dist/dict.json' with { type: 'json' };
import { DEFAULT_LAYOUT, present, type LayoutOptions } from './core/layout.ts';
import { fillPreview, showCode } from './core/template.ts';
import type { Entry, Lang } from './core/types.ts';
import { Freq } from './ui/freq.ts';
import { esc, md } from './ui/html.ts';
import { nameOf, onLang, setLang, t, translate, uiLang, type UiLang } from './ui/i18n.ts';
import { setupLines } from './ui/lines.ts';
import { mathml } from './ui/mathml.ts';
import { MatrixTools } from './ui/matrix.ts';
import { setupContextMenu } from './ui/menu.ts';
import { centerArrays, fixBoundsCache, selectWholeAtoms } from './ui/mlinternal.ts';
import { load, save } from './ui/prefs.ts';
import { setupSourceLink } from './ui/sourcelink.ts';
import { keepTextModeThroughIme, setupTextModeKey } from './ui/textmode.ts';
import { setupToolbar } from './ui/toolbar.ts';
import { setupScrollBar } from './ui/hscroll.ts';
import { setupSlots } from './ui/slots.ts';
import { FuzzyInput } from './ui/panel.ts';
import { fixSoftKeys } from './ui/softkeys.ts';
import { setupBanners } from './ui/banners.ts';

MathfieldElement.fontsDirectory = null; // fonts come from mathlive/fonts.css
MathfieldElement.soundsDirectory = null;
// MathLive's own words (color names in the swatches, the insert-matrix submenu) follow the interface language.
const mathliveLocale = () => (MathfieldElement.locale = uiLang() === 'en' ? 'en' : 'zh-cn');
mathliveLocale();

const entries = dict as Entry[];
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

// Dictionary languages: which words lead to entries (Chinese by pinyin, English). Command names always do.
const DICT_KEY = 'zerolatex-dict';
const DICT_LANGS: Lang[] = ['zh-Hans', 'en'];
let dictLangs = new Set<Lang>(load(DICT_KEY)?.split(',').filter((l): l is Lang => DICT_LANGS.includes(l as Lang)) ?? DICT_LANGS);
const withLangs = (): Entry[] => entries.map(e => ({ ...e, keys: e.keys.filter(k => k.lang === 'cmd' || dictLangs.has(k.lang)) }));
let active = withLangs();

// Created here rather than in the HTML so the settings above apply before it first renders.
const mf = new MathfieldElement();
mf.id = 'mf';
$('mfSlot').replaceWith(mf);
// No virtual keyboard (its button is hidden in style.css). MathLive keeps the system keyboard away on touch
// screens so its own can show; let the system one come up instead, since everything here is typed letters.
mf.mathVirtualKeyboardPolicy = 'manual';
mf.shadowRoot?.querySelector('[part=keyboard-sink]')?.setAttribute('inputmode', 'text');
fixSoftKeys(mf); // phone keyboards' Backspace and other keys that MathLive cannot read
setupBanners(); // the phone note and the input method reminder at the top
// Add a matrix column with Ctrl+, (MathLive's own Alt+Tab is the window switcher on
// Windows). Keybindings can only be read once the field is in the page.
mf.keybindings = [
  ...mf.keybindings,
  { key: 'ctrl+[Comma]', ifMode: 'math', command: 'addColumnAfter' },
  { key: 'shift+ctrl+[Comma]', ifMode: 'math', command: 'addColumnBefore' },
];
centerArrays(mf); // \left[ \begin{array} … \right] (augmented matrices) without empty space above the rows
fixBoundsCache(mf); // drag-selecting in multi-line blocks jumped to the formula's start
selectWholeAtoms(mf); // a drag reaching into a root takes the whole root, as it does for a fraction
setupTextModeKey(mf); // " with a selection converts it, like the text mode switch
keepTextModeThroughIme(mf); // Chinese typed right after switching text mode on stays text
const formatting = setupContextMenu(mf, entries, id => input.openSet(id));
setupSlots(mf); // empty slots are placeholders, drawn only while editing
new MatrixTools(mf); // before the popup, so its keyboard handler sees keys first
const src = $<HTMLTextAreaElement>('src');
const freq = new Freq();
const freqInfo = $('freqInfo');
const showFreq = () => (freqInfo.textContent = freq.size ? t().freqCount(freq.size) : t().freqNone);
const input = new FuzzyInput(mf, active, freq, showFreq);
const toolbar = setupToolbar(mf, formatting, input);
mf.before(toolbar.bar);
setupScrollBar(mf); // phones show no scroll bar for the field
setupLines(mf); // after the popup, which first puts typed letters in on Shift/Ctrl+Enter
// ?keylog: list the keyboard events the formula gets (for reporting a misbehaving mobile keyboard)
if (new URLSearchParams(location.search).has('keylog')) void import('./ui/keylog.ts').then(m => m.showKeyLog(mf));

for (const b of document.querySelectorAll<HTMLButtonElement>('[data-try]')) {
  b.addEventListener('mousedown', e => e.preventDefault()); // keep the selection in the field
  b.addEventListener('click', () => {
    if (!input.enabled) toolbar.setPopup(true);
    input.startWith(b.dataset.try!);
  });
}

// Source view, synced both ways. The box shows the LaTeX laid out for reading (core/layout.ts; settings in the
// LaTeX card). Only whitespace differs from MathLive's own LaTeX, so what is typed in the box feeds the formula.
const LAYOUT_KEY = 'zerolatex-layout';
function loadLayout(): LayoutOptions {
  const o = { ...DEFAULT_LAYOUT };
  try {
    const v = JSON.parse(load(LAYOUT_KEY) ?? '{}') as Record<string, unknown>;
    for (const k of ['readable', 'align', 'spaceRelations'] as const) if (typeof v[k] === 'boolean') o[k] = v[k];
    if (v.indent === 2 || v.indent === 4) o.indent = v.indent;
  } catch {
    /* unreadable: defaults */
  }
  return o;
}
let layoutOpts = loadLayout();
const shown = (latex: string) => present(latex, layoutOpts); // without unfilled slots, laid out
/** The box grows with its text (up to a limit in app.css). */
const fitSource = () => {
  src.style.height = 'auto';
  src.style.height = `${src.scrollHeight + src.offsetHeight - src.clientHeight}px`;
};
const showSource = () => {
  src.value = shown(mf.value).text;
  fitSource();
};
mf.addEventListener('input', () => document.activeElement !== src && showSource());
src.addEventListener('input', () => {
  mf.value = src.value;
  fitSource();
});
addEventListener('resize', fitSource);
// Highlighting between formula and source (experimental; can be switched off above the source box).
const link = setupSourceLink(mf, src, shown);
// Laid out, lines keep their indentation and lined-up & instead of wrapping; compact LaTeX wraps.
const showWrap = () => {
  src.wrap = layoutOpts.readable ? 'off' : 'soft';
  src.parentElement?.classList.toggle('nowrap', layoutOpts.readable);
};
showWrap();
// The formula is kept in the browser, so a reload or a closed tab does not lose it.
const FORMULA_KEY = 'zerolatex-formula';
const saved = load(FORMULA_KEY);
if (saved) mf.value = saved;
let saveTimer: ReturnType<typeof setTimeout> | undefined;
const saveNow = () => save(FORMULA_KEY, mf.value || null);
const saveSoon = () => {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveNow, 300);
};
mf.addEventListener('input', saveSoon);
src.addEventListener('input', saveSoon);
addEventListener('pagehide', saveNow);
// Phones may close a tab in the background without a pagehide: leaving it is the last sure moment.
document.addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && saveNow());
showSource(); // the source box follows the formula, also over what a reload may restore in it (form fields)
const linkBox = $<HTMLInputElement>('linkSource');
const LINK_KEY = 'zerolatex-source-link';
link.enabled = linkBox.checked = load(LINK_KEY) !== '0';
linkBox.addEventListener('change', () => {
  link.enabled = linkBox.checked;
  save(LINK_KEY, linkBox.checked ? '1' : '0');
});

// Dictionary browser, rendered when opened
const dictBox = $<HTMLDetailsElement>('dictBox');
const dictBody = $('dictBody');
const dictFilter = $<HTMLInputElement>('dictFilter');
function renderDict() {
  const f = dictFilter.value.trim().toLowerCase();
  const rows = active.filter(
    e => !f || [e.id, e.latex, ...Object.values(e.names), ...e.keys.map(k => k.label)].some(s => s?.toLowerCase().includes(f)),
  );
  dictBody.innerHTML = rows
    .slice(0, 300)
    .map(e => {
      const name = nameOf(e);
      const other = Object.values(e.names).find(n => n && n !== name) ?? '';
      return `<tr><td class="pv">${e.children ? '›' : md(fillPreview(e.latex, ''))}</td>
        <td>${esc(name)}<br><span class="count">${esc(other)}</span></td>
        <td><code>${esc(e.children ? t().optionSet(e.children.length) : showCode(e.latex))}</code></td>
        <td class="kw">${esc(e.keys.map(k => k.label).join(t().listSep))}</td></tr>`;
    })
    .join('');
}
dictBox.addEventListener('toggle', () => dictBox.open && renderDict());
dictFilter.addEventListener('input', renderDict);

// Copy buttons above the source: placeholders are an editing aid, copied LaTeX leaves them out.
const copyButton = (id: string, key: 'copyLatex' | 'copyMathml', text: () => string) => {
  const b = $<HTMLButtonElement>(id);
  let timer: ReturnType<typeof setTimeout> | undefined;
  b.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(text());
      b.textContent = t().copied;
      b.classList.add('done');
    } catch {
      b.textContent = t().copyFailed;
    }
    clearTimeout(timer);
    timer = setTimeout(() => {
      b.textContent = t()[key];
      b.classList.remove('done');
    }, 1400);
  });
};
// What the box shows, inside the delimiters picked in the layout panel ($ for inline math, $$ or \[ for display).
const WRAP_KEY = 'zerolatex-copy-wrap';
const WRAPS: Record<string, [string, string]> = { $: ['$', '$'], $$: ['$$', '$$'], '\\[': ['\\[', '\\]'] };
let wrapKind = load(WRAP_KEY) ?? 'none';
if (!(wrapKind in WRAPS)) wrapKind = 'none';
const wrapped = (latex: string) => {
  const d = WRAPS[wrapKind];
  if (!d || !latex) return latex;
  // Display math on several lines gets its delimiters on lines of their own; inline math stays tight.
  return wrapKind !== '$' && latex.includes('\n') ? `${d[0]}\n${latex}\n${d[1]}` : `${d[0]}${latex}${d[1]}`;
};
const showWrapKind = () => {
  const d = WRAPS[wrapKind];
  if (d) $('copyLatex').title = t().copyWrapTitle(`${d[0]}…${d[1]}`);
  else $('copyLatex').removeAttribute('title');
};
copyButton('copyLatex', 'copyLatex', () => wrapped(shown(mf.value).text));
copyButton('copyMathml', 'copyMathml', () => mathml(mf.value));

// Help dialog
const help = $<HTMLDialogElement>('help');
$('helpBtn').addEventListener('click', () => help.showModal());
help.querySelector('[data-close]')?.addEventListener('click', () => help.close());
help.addEventListener('click', e => e.target === help && help.close()); // a click on the backdrop
help.addEventListener('close', () => mf.focus());

// ── panels: the settings menu under the header, the layout menu in the LaTeX card ──
/** A panel its button opens and closes; a press elsewhere or Esc closes it. */
function popover(btn: HTMLElement, panel: HTMLElement) {
  const show = (open: boolean) => {
    panel.hidden = !open;
    btn.setAttribute('aria-expanded', String(open));
  };
  btn.addEventListener('click', () => show(panel.hidden === true));
  document.addEventListener('mousedown', e => {
    if (!panel.hidden && !panel.contains(e.target as Node) && !btn.contains(e.target as Node)) show(false);
  });
  document.addEventListener('keydown', e => e.key === 'Escape' && !panel.hidden && show(false));
}
popover($('settingsBtn'), $('settings'));
popover($('layoutBtn'), $('layoutPanel'));

/** A row of buttons of which one is pressed. */
function segmented(id: string, current: string, pick: (v: string) => void) {
  const seg = $(id);
  const show = (v: string) => {
    for (const b of seg.querySelectorAll<HTMLElement>('[data-v]')) b.setAttribute('aria-pressed', String(b.dataset.v === v));
  };
  seg.addEventListener('click', e => {
    const v = (e.target as Element).closest<HTMLElement>('[data-v]')?.dataset.v;
    if (!v) return;
    pick(v);
    show(v);
  });
  show(current);
}

segmented('langSeg', uiLang(), v => setLang(v as UiLang));

// Theme: data-theme on the root forces light or dark (style.css); without it the system's choice applies.
// index.html sets it from the same key before the first paint.
const root = document.documentElement;
segmented('themeSeg', root.dataset.theme ?? 'system', v => {
  if (v === 'light' || v === 'dark') root.dataset.theme = v;
  else delete root.dataset.theme;
  save('zerolatex-theme', v === 'system' ? null : v);
});

const dictBoxes = [...document.querySelectorAll<HTMLInputElement>('[data-dict]')];
for (const box of dictBoxes) {
  box.checked = dictLangs.has(box.dataset.dict as Lang);
  box.addEventListener('change', () => {
    dictLangs = new Set(dictBoxes.filter(b => b.checked).map(b => b.dataset.dict as Lang));
    save(DICT_KEY, [...dictLangs].join(','));
    input.entries = active = withLangs();
    if (dictBox.open) renderDict();
  });
}

// Layout of the LaTeX box
const alignBox = $<HTMLInputElement>('layoutAlign');
const spacesBox = $<HTMLInputElement>('layoutSpaces');
const showLayout = () => {
  alignBox.checked = layoutOpts.align;
  spacesBox.checked = layoutOpts.spaceRelations;
  for (const el of [alignBox, spacesBox, ...$('indentSeg').querySelectorAll('button')]) el.disabled = !layoutOpts.readable;
  showWrap();
};
const setLayout = (change: Partial<LayoutOptions>) => {
  layoutOpts = { ...layoutOpts, ...change };
  save(LAYOUT_KEY, JSON.stringify(layoutOpts));
  showLayout();
  showSource();
};
segmented('layoutSeg', layoutOpts.readable ? 'readable' : 'compact', v => setLayout({ readable: v === 'readable' }));
segmented('indentSeg', String(layoutOpts.indent), v => setLayout({ indent: Number(v) }));
alignBox.addEventListener('change', () => setLayout({ align: alignBox.checked }));
spacesBox.addEventListener('change', () => setLayout({ spaceRelations: spacesBox.checked }));
showLayout();
segmented('wrapSeg', wrapKind, v => {
  wrapKind = v;
  save(WRAP_KEY, v === 'none' ? null : v);
  showWrapKind();
});
showWrapKind();
onLang(showWrapKind);

const scoresBox = $<HTMLInputElement>('showScores');
input.showScores = scoresBox.checked;
scoresBox.addEventListener('change', () => (input.showScores = scoresBox.checked));
$('resetFreq').addEventListener('click', () => {
  freq.clear();
  showFreq();
});

// ── interface language: the marked page text, then what code draws ──
const showLang = () => {
  mathliveLocale();
  mf.setAttribute('placeholder', t().placeholder);
  showFreq();
  $('dictCount').textContent = t().dictCount(entries.length);
  if (dictBox.open) renderDict();
};
translate();
showLang();
onLang(showLang);
root.classList.add('i18n-ready');
