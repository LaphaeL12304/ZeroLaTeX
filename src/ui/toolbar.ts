// Toolbar above the field: text mode, font, text color, background color, and the candidate popup switch
// (also Ctrl+' — Shift alone is the input method's own Chinese/English switch). The same formatting stays in the
// right-click menu; the toolbar only makes it visible.
import type { MathfieldElement } from 'mathlive';
import { esc, md } from './html.ts';
import { nameOf, t, translate } from './i18n.ts';
import type { Formatting } from './menu.ts';
import { load, save } from './prefs.ts';
import { isTextMode, toggleTextMode } from './textmode.ts';

interface PopupSwitch {
  enabled: boolean;
}

export interface Toolbar {
  bar: HTMLElement;
  /** Turn the candidate popup on or off, as the switch does (shown and remembered). */
  setPopup(on: boolean): void;
}

const KEY = 'fuzzy-latex-popup-on';

export function setupToolbar(mf: MathfieldElement, fmt: Formatting, popup: PopupSwitch): Toolbar {
  const bar = document.createElement('div');
  bar.className = 'tb';
  bar.setAttribute('role', 'toolbar');
  const toggle = (act: string, label: string, title: string) =>
    `<label class="toggle tb-toggle" data-i18n-attr="title:${title}"><input type="checkbox" data-act="${act}"><span class="toggle-ui" aria-hidden="true"></span><span data-i18n="${label}"></span></label>`;
  bar.innerHTML = `
    ${toggle('mode', 'textMode', 'textModeTitle')}
    <span class="tb-sep"></span>
    <button type="button" data-act="font" aria-haspopup="true" data-i18n-attr="title:fontTitle"><span data-i18n="font"></span> <span class="tb-caret">▾</span></button>
    <button type="button" data-act="color" aria-haspopup="true" data-i18n-attr="title:color,aria-label:color"><span class="tb-a">A</span> <span class="tb-caret">▾</span></button>
    <button type="button" data-act="bg" aria-haspopup="true" data-i18n-attr="title:background,aria-label:background"><span class="tb-bg">A</span> <span class="tb-caret">▾</span></button>
    <span class="tb-gap"></span>
    ${toggle('popup', 'popup', 'popupTitle')}
    <div class="tb-pop" hidden></div>`;
  translate(bar);
  const $ = (act: string) => bar.querySelector<HTMLElement>(`[data-act="${act}"]`)!;
  const box = (act: string) => $(act) as HTMLInputElement;
  const pop = bar.querySelector<HTMLDivElement>('.tb-pop')!;
  // Buttons and switches must not take the focus (and the selection) away from the formula.
  bar.addEventListener('mousedown', e => e.preventDefault());

  // ── text mode ──
  // Like the font: with a selection it converts the selection (textmode.ts), without one it sets what is typed next.
  const showMode = () => (box('mode').checked = isTextMode(mf));
  box('mode').addEventListener('change', () => {
    toggleTextMode(mf);
    showMode();
  });
  mf.addEventListener('mode-change', showMode);
  mf.addEventListener('selection-change', showMode);

  // ── popup switch ──
  const setPopup = (on: boolean) => {
    popup.enabled = on;
    save(KEY, on ? '1' : '0');
    box('popup').checked = on;
  };
  popup.enabled = box('popup').checked = load(KEY) !== '0';
  box('popup').addEventListener('change', () => {
    setPopup(box('popup').checked);
    mf.focus();
  });
  // Before every other handler (window, capture phase), so an open popup does not take the key first.
  window.addEventListener(
    'keydown',
    e => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.code === 'Quote') {
        e.preventDefault();
        e.stopImmediatePropagation();
        setPopup(!popup.enabled);
      }
    },
    { capture: true },
  );

  // ── drop-downs: font, color, background ──
  let open: string | null = null;
  const close = () => {
    pop.hidden = true;
    open = null;
    for (const b of bar.querySelectorAll('[aria-expanded]')) b.removeAttribute('aria-expanded');
  };
  const show = (act: string, html: string, onPick: (i: number) => void) => {
    if (open === act) return close();
    close();
    open = act;
    pop.innerHTML = html;
    pop.hidden = false;
    const b = $(act);
    b.setAttribute('aria-expanded', 'true');
    pop.style.left = `${b.offsetLeft}px`;
    pop.style.top = `${b.offsetTop + b.offsetHeight + 4}px`;
    pop.onclick = e => {
      const i = (e.target as Element).closest<HTMLElement>('[data-i]')?.dataset.i;
      if (i === undefined) return;
      close();
      mf.focus();
      onPick(Number(i));
    };
  };
  $('font').addEventListener('click', () =>
    show(
      'font',
      `<div class="tb-list"><button type="button" data-i="-1"><span class="tb-fpv"></span>${esc(t().noFont)}</button><hr>${fmt.fonts
        .map((e, i) => `<button type="button" data-i="${i}"><span class="tb-fpv">${md(e.latex.replace('#0', 'A'))}</span>${esc(nameOf(e))}</button>`)
        .join('')}</div>`,
      i => (i < 0 ? fmt.clearFont() : fmt.applyFont(fmt.fonts[i])),
    ),
  );
  // MathLive's swatches: the label is the color chip; the name (ariaLabel) follows MathLive's locale.
  const text = (v: unknown): string => (typeof v === 'function' ? String(v({})) : typeof v === 'string' ? v : '');
  const swatches = (items: typeof fmt.colors, none: string) =>
    `<div class="tb-sw"><button type="button" data-i="-1" class="tb-none"><i></i>${esc(none)}</button>${items
      .map((it, i) => {
        const name = 'ariaLabel' in it ? text(it.ariaLabel) : '';
        const label = 'label' in it ? text(it.label) : '';
        return `<button type="button" data-i="${i}" title="${esc(name)}" aria-label="${esc(name)}">${label}</button>`;
      })
      .join('')}</div><div class="tb-note">${esc(t().formatNote)}</div>`;
  const pick = (items: typeof fmt.colors, none: () => void) => (i: number) => {
    if (i < 0) return none();
    const it = items[i] as { onMenuSelect?: (ev?: unknown) => void };
    it.onMenuSelect?.();
  };
  $('color').addEventListener('click', () => show('color', swatches(fmt.colors, t().noColor), pick(fmt.colors, fmt.clearColor)));
  $('bg').addEventListener('click', () => show('bg', swatches(fmt.backgrounds, t().noBackground), pick(fmt.backgrounds, fmt.clearBackground)));
  document.addEventListener('mousedown', e => open && !bar.contains(e.target as Node) && close());
  document.addEventListener('keydown', e => open && e.key === 'Escape' && close());

  showMode();
  return { bar, setPopup };
}
