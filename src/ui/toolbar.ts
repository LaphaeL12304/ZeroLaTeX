// Toolbar above the field: text / math mode, font, text color, background color, and the candidate popup switch
// (also Ctrl+' — Shift alone is the input method's own Chinese/English switch). The same formatting stays in the
// right-click menu; the toolbar only makes it visible.
import type { MathfieldElement } from 'mathlive';
import { esc, md } from './html.ts';
import type { Formatting } from './menu.ts';

interface PopupSwitch {
  enabled: boolean;
}

const KEY = 'fuzzy-latex-popup-on';
const stored = (): boolean => {
  try {
    return localStorage.getItem(KEY) !== '0';
  } catch {
    return true;
  }
};
const store = (on: boolean) => {
  try {
    localStorage.setItem(KEY, on ? '1' : '0');
  } catch {
    /* storage unavailable */
  }
};

export function setupToolbar(mf: MathfieldElement, fmt: Formatting, popup: PopupSwitch): HTMLElement {
  const bar = document.createElement('div');
  bar.className = 'tb';
  bar.setAttribute('role', 'toolbar');
  bar.innerHTML = `
    <button type="button" data-act="mode" title="切换文本 / 公式输入（Shift+&quot;）"></button>
    <span class="tb-sep"></span>
    <button type="button" data-act="font" aria-haspopup="true" title="字体：作用于选中的内容">字体 <span class="tb-caret">▾</span></button>
    <button type="button" data-act="color" aria-haspopup="true" title="文字颜色"><span class="tb-a">A</span> <span class="tb-caret">▾</span></button>
    <button type="button" data-act="bg" aria-haspopup="true" title="背景色"><span class="tb-bg">A</span> <span class="tb-caret">▾</span></button>
    <span class="tb-gap"></span>
    <button type="button" data-act="popup" class="tb-switch" role="switch" title="候选框开关（Ctrl+'）。关掉后字母直接进入公式"></button>
    <div class="tb-pop" hidden></div>`;
  const $ = (act: string) => bar.querySelector<HTMLButtonElement>(`[data-act="${act}"]`)!;
  const pop = bar.querySelector<HTMLDivElement>('.tb-pop')!;
  // Buttons must not take the focus (and the selection) away from the formula.
  bar.addEventListener('mousedown', e => {
    if (!(e.target as Element).closest('input')) e.preventDefault();
  });

  // ── mode ──
  const showMode = () => {
    const text = mf.mode === 'text';
    $('mode').textContent = text ? '文本' : '公式';
    $('mode').classList.toggle('on', text);
    $('mode').title = text ? '现在是文本输入，点一下回到公式（Shift+"）' : '现在是公式输入，点一下切到文本（Shift+"）';
  };
  $('mode').addEventListener('click', () => {
    mf.focus();
    mf.executeCommand(['switchMode', mf.mode === 'text' ? 'math' : 'text']);
    showMode();
  });
  mf.addEventListener('mode-change', showMode);
  mf.addEventListener('selection-change', showMode);

  // ── popup switch ──
  const showSwitch = () => {
    $('popup').setAttribute('aria-checked', String(popup.enabled));
    $('popup').innerHTML = `候选框 <b>${popup.enabled ? '开' : '关'}</b>`;
  };
  const setPopup = (on: boolean) => {
    popup.enabled = on;
    store(on);
    showSwitch();
  };
  popup.enabled = stored();
  $('popup').addEventListener('click', () => {
    setPopup(!popup.enabled);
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
      `<div class="tb-list"><button type="button" data-i="-1"><span class="tb-fpv"></span>无字体</button><hr>${fmt.fonts
        .map((e, i) => `<button type="button" data-i="${i}"><span class="tb-fpv">${md(e.latex.replace('#0', 'A'))}</span>${esc(e.names['zh-Hans'] ?? e.id)}</button>`)
        .join('')}</div>`,
      i => (i < 0 ? fmt.clearFont() : fmt.applyFont(fmt.fonts[i])),
    ),
  );
  const swatches = (items: typeof fmt.colors, none: string) =>
    `<div class="tb-sw"><button type="button" data-i="-1" class="tb-none"><i></i>${none}</button>${items
      .map((it, i) => {
        const aria = 'ariaLabel' in it && typeof it.ariaLabel === 'string' ? it.ariaLabel : '';
        const label = 'label' in it && typeof it.label === 'string' ? it.label : '';
        return `<button type="button" data-i="${i}" title="${esc(aria)}">${label}</button>`;
      })
      .join('')}</div><div class="tb-note">作用于选中的内容；没有选中时，作用于接下来输入的内容。</div>`;
  const pick = (items: typeof fmt.colors, none: () => void) => (i: number) => {
    if (i < 0) return none();
    const it = items[i] as { onMenuSelect?: (ev?: unknown) => void };
    it.onMenuSelect?.();
  };
  $('color').addEventListener('click', () => show('color', swatches(fmt.colors, '无颜色'), pick(fmt.colors, fmt.clearColor)));
  $('bg').addEventListener('click', () => show('bg', swatches(fmt.backgrounds, '无背景色'), pick(fmt.backgrounds, fmt.clearBackground)));
  document.addEventListener('mousedown', e => open && !bar.contains(e.target as Node) && close());
  document.addEventListener('keydown', e => open && e.key === 'Escape' && close());

  showMode();
  showSwitch();
  return bar;
}
