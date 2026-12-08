// Our own right-click menu for the field. MathLive's default one carries insert items the candidate popup already
// covers, matrix items that now live in the matrix menu, and Chinese labels with errors. Formatting that is
// applied to a selection rather than typed by name lives here: fonts, colors and text mode.
import type { MathfieldElement } from 'mathlive';
import { selectionContent, templateFor } from '../core/template.ts';
import type { Entry } from '../core/types.ts';
import { esc, md } from './html.ts';
import { breakLine } from './lines.ts';

type MenuItem = MathfieldElement['menuItems'][number]; // not exported by the package root

/** What the toolbar reuses from the menu: the font list and how to apply one, and MathLive's color swatches. */
export interface Formatting {
  fonts: Entry[];
  applyFont(e: Entry): void;
  /** Back to the default math font / no color / no background, on the selection (or what is typed next). */
  clearFont(): void;
  clearColor(): void;
  clearBackground(): void;
  colors: MenuItem[];
  backgrounds: MenuItem[];
}

export function setupContextMenu(mf: MathfieldElement, entries: Entry[]): Formatting {
  const defaults = mf.menuItems;
  const reuse = (id: string, label: string): MenuItem[] => {
    const item = defaults.find(i => 'id' in i && i.id === id);
    return item ? [{ ...item, label } as MenuItem] : [];
  };

  // Placeholders (empty slots) are an editing aid; copied LaTeX leaves them empty, as real LaTeX expects.
  const copy = async (format: 'latex-without-placeholders' | 'math-ml') => {
    const text = mf.selectionIsCollapsed ? mf.getValue(format) : mf.getValue(mf.selection, format);
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      /* clipboard refused */
    }
  };

  // Fonts use the same templates as the candidates (the 字体 option set), so the LaTeX comes out the same:
  // the selection goes inside, or an empty slot when nothing is selected.
  const byId = new Map(entries.map(e => [e.id, e]));
  const fonts = (byId.get('g:fonts')?.children ?? []).map(id => byId.get(id)).filter((e): e is Entry => !!e);
  const applyFont = (e: Entry) => {
    const sel = mf.selectionIsCollapsed ? '' : selectionContent(mf.getValue(mf.selection, 'latex'));
    mf.insert(templateFor(e.latex, sel), { format: 'latex', selectionMode: 'placeholder' });
    mf.focus();
  };
  const clear = (style: Parameters<MathfieldElement['applyStyle']>[0]) => {
    mf.applyStyle(style, { operation: 'set' });
    mf.focus();
  };
  const clearFont = () => clear({ variant: 'normal', variantStyle: '' });
  const fontItems: MenuItem[] = [
    { id: 'font-none', label: `<span style="display:inline-block;min-width:2.2em"></span>无字体`, onMenuSelect: clearFont },
    { type: 'divider' },
  ];
  fontItems.push(...fonts.map(e => ({
    id: `font-${e.id}`,
    label: `<span style="display:inline-block;min-width:2.2em">${md(e.latex.replace('#0', 'A'))}</span>${esc(e.names['zh-Hans'] ?? e.id)}`,
    onMenuSelect: () => applyFont(e),
  })));

  const items: MenuItem[] = [
    {
      id: 'cut',
      label: '剪切',
      keyboardShortcut: 'meta+X',
      visible: () => !mf.selectionIsCollapsed,
      onMenuSelect: () => mf.executeCommand('cutToClipboard'),
    },
    { id: 'copy-latex', label: '复制 LaTeX', keyboardShortcut: 'meta+C', onMenuSelect: () => void copy('latex-without-placeholders') },
    { id: 'copy-mathml', label: '复制 MathML', onMenuSelect: () => void copy('math-ml') },
    { id: 'paste', label: '粘贴', keyboardShortcut: 'meta+V', onMenuSelect: () => mf.executeCommand('pasteFromClipboard') },
    { id: 'select-all', label: '全选', keyboardShortcut: 'meta+A', onMenuSelect: () => mf.executeCommand('selectAll') },
    { type: 'divider' },
    ...(fontItems.length ? [{ id: 'fonts', label: '字体', visible: () => mf.mode === 'math', submenu: fontItems } as MenuItem] : []),
    ...reuse('color', '文字颜色'),
    ...reuse('background-color', '背景色'),
    {
      id: 'new-line',
      label: '换行',
      keyboardShortcut: 'shift+[Return]',
      visible: () => mf.mode === 'math',
      onMenuSelect: () => {
        mf.focus();
        breakLine(mf);
      },
    },
    {
      id: 'to-text',
      label: '切换到文本输入',
      keyboardShortcut: 'shift+[Quote]',
      visible: () => mf.mode === 'math',
      onMenuSelect: () => mf.executeCommand(['switchMode', 'text']),
    },
    {
      id: 'to-math',
      label: '切换回公式输入',
      keyboardShortcut: 'shift+[Quote]',
      visible: () => mf.mode === 'text',
      onMenuSelect: () => mf.executeCommand(['switchMode', 'math']),
    },
    ...(defaults.some(i => 'id' in i && i.id === 'insert-matrix') ? [{ type: 'divider' } as const, ...reuse('insert-matrix', '插入矩阵')] : []),
  ];
  mf.menuItems = items;
  const swatches = (id: string) => {
    const item = defaults.find(i => 'id' in i && i.id === id) as { submenu?: unknown } | undefined;
    return Array.isArray(item?.submenu) ? (item.submenu as MenuItem[]) : [];
  };

  // MathLive puts the menu's backdrop inside the field, so a press on the backdrop over the formula also reaches
  // the field's own pointer handling, which moves the caret and captures the pointer: the click never lands on
  // the backdrop and the menu stays open. Keep such presses from the field; the backdrop then closes the menu.
  mf.addEventListener(
    'pointerdown',
    e => {
      const t = e.composedPath()[0];
      if (t instanceof HTMLElement && t.getAttribute('role') === 'presentation' && t.parentElement?.classList.contains('ML__container'))
        e.stopPropagation();
    },
    { capture: true },
  );

  // MathLive leaves the caret where it was on a right-click, so menu commands acted on some other spot.
  // Move it to the clicked point first, unless the click lands inside the current selection.
  mf.addEventListener(
    'pointerdown',
    e => {
      if (e.button !== 2) return;
      const at = mf.getOffsetFromPoint(e.clientX, e.clientY);
      if (at < 0) return;
      if (!mf.selectionIsCollapsed) {
        const [a, b] = mf.selection.ranges[0];
        if (at >= Math.min(a, b) && at <= Math.max(a, b)) return;
      }
      mf.position = at;
    },
    { capture: true },
  );

  return {
    fonts,
    applyFont,
    clearFont,
    clearColor: () => clear({ color: 'none' }),
    clearBackground: () => clear({ backgroundColor: 'none' }),
    colors: swatches('color'),
    backgrounds: swatches('background-color'),
  };
}
