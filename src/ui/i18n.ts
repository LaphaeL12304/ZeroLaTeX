// Interface language: Chinese or English.
// - Text in the page carries data-i18n (its text), data-i18n-html (markup from the tables below) or
//   data-i18n-attr ("title:key,placeholder:key"); translate() fills those in.
// - Text built in code reads t() when it is drawn; onLang() hooks redraw what stays on screen.
// - The help dialog and the demo chips keep both languages in index.html (data-l="zh" / "en"), shown by the
//   root's lang attribute, which an inline script in index.html sets before the first paint.
import type { Entry } from '../core/types.ts';
import { save } from './prefs.ts';

export type UiLang = 'zh' | 'en';

const zh = {
  // header and settings
  brandTag: '用拼音或英文打出 LaTeX 公式',
  help: '使用说明',
  repo: 'GitHub 上的源代码',
  settings: '设置',
  close: '关闭',
  language: '界面语言',
  theme: '外观',
  themeLight: '浅色',
  themeDark: '深色',
  themeSystem: '跟随系统',
  dictLangs: '词库语言',
  dictZh: '中文（拼音）',
  dictEn: '英文',
  dictNote: 'LaTeX 命令名（如 sqrt、frac）不受影响，总能找到。',
  showScores: '候选框里显示匹配得分',
  freq: '<b>调频</b>：常选的候选会排得更靠前。',
  freqCount: (n: number) => `已记住 ${n} 组。`,
  freqNone: '还没有记录。',
  clear: '清空',
  // editor
  formula: '公式',
  placeholder: '\\text{试试打 genhao}',
  tryLabel: '试试：',
  keySpace: '<kbd>空格</kbd> 选候选',
  keyEnter: '<kbd>回车</kbd> 原样输入',
  keyNewLine: '<kbd>Shift</kbd>+<kbd>Enter</kbd> 换行',
  // source
  source: 'LaTeX 源码',
  linkTitle: '光标在公式或源码里移动时，另一边对应的部分会高亮',
  link: '联动高亮',
  copyLatex: '复制 LaTeX',
  copyMathml: '复制 MathML',
  copied: '已复制',
  copyFailed: '复制失败',
  copyLog: '复制记录',
  sourcePlaceholder: '公式的 LaTeX 会出现在这里，也可以直接在这里改',
  layout: '排版',
  layoutStyle: '风格',
  layoutReadable: '易读',
  layoutCompact: '紧凑',
  layoutAlign: '对齐各行的 &',
  layoutSpaces: '关系符两侧留空格',
  layoutIndent: '缩进',
  layoutNote: '只改空白，公式不变。复制 LaTeX 时也按这里的排版。',
  copyWrap: '复制时包上',
  copyWrapNone: '无',
  copyWrapTitle: (d: string) => `复制出的 LaTeX 会包上 ${d}（在“排版”里改）`,
  // dictionary browser
  dictBrowse: '浏览词库',
  dictCount: (n: number) => `${n} 条`,
  dictFilter: '按名称、关键词或命令筛选',
  colPreview: '效果',
  colName: '名称',
  colInsert: '插入',
  colKeys: '关键词',
  optionSet: (n: number) => `选项集：${n} 项`,
  listSep: '，',
  footer:
    '基于 <a href="https://mathlive.io" target="_blank" rel="noopener">MathLive</a> · 词库中的名称和关联词部分由 AI 生成，经人工抽查 · 当前公式、设置和调频记录只保存在你的浏览器里 · <a href="https://github.com/LaphaeL12304/ZeroLaTeX" target="_blank" rel="noopener">GitHub</a> · <a href="licenses.txt" target="_blank" rel="noopener">开源许可</a>',
  // toolbar
  textMode: '文本模式',
  textModeTitle: '在公式里写普通文字（如中文说明）。快捷键 "',
  font: '字体',
  fontTitle: '字体：作用于选中的内容',
  color: '文字颜色',
  background: '背景色',
  popup: '候选框',
  popupTitle: "候选框开关（Ctrl+'）。关掉后字母直接进入公式",
  noFont: '无字体',
  noColor: '无颜色',
  noBackground: '无背景色',
  formatNote: '作用于选中的内容；没有选中时，作用于接下来输入的内容。',
  colorNames: {
    red: '红', orange: '橙', yellow: '黄', lime: '黄绿', green: '绿', teal: '青绿', cyan: '青', blue: '蓝',
    indigo: '靛蓝', purple: '紫', magenta: '品红', black: '黑', 'dark-grey': '深灰', grey: '灰', 'light-grey': '浅灰', white: '白',
  } as Record<string, string>,
  // right-click menu
  cut: '剪切',
  paste: '粘贴',
  selectAll: '全选',
  newLine: '换行',
  toText: '切换到文本输入',
  toMath: '切换回公式输入',
  insertMatrix: '插入矩阵…',
  // candidate popup
  popHint: '空格/数字 选择 · 回车 原样 · ↑↓ · Esc',
  onSelection: '作用于框选：',
  prevPage: '▲ 上一页',
  nextPage: (page: number, pages: number) => `▼ 下一页 · ${page}/${pages}`,
  asTyped: '原样输入',
  enterKey: '⏎ 回车',
  nonStandard: '非标准 LaTeX',
  gridDigits: { grid: '行数、列数', row: '列数', col: '行数', square: '阶数' },
  gridHint: (digits: string) => `方向键调整 · 空格插入 · 数字：${digits} · Esc 返回`,
  // matrix menu
  matrixButton: '矩阵设置（Shift+F10）',
  linesButton: '多行公式设置',
  casesButton: '方程组设置（Shift+F10）',
  rowAbove: '在上方插入一行',
  rowBelow: '在下方插入一行',
  colLeft: '在左侧插入一列',
  colRight: '在右侧插入一列',
  deleteRow: '删除所在行',
  deleteColumn: '删除所在列',
  dots: { '\\cdots': '横向省略号', '\\vdots': '竖向省略号', '\\ddots': '斜向省略号', '\\ldots': '底部省略号' } as Record<string, string>,
  alignments: { relation: '按关系符对齐', left: '左对齐', center: '居中' },
  multiHead: (env: string, rows: number) => `多行公式 · ${env} · ${rows} 行`,
  casesHead: (env: string, rows: number) => `方程组 · ${env} · ${rows} 行`,
  matrixHead: (env: string, size: string) => `矩阵 · ${env} · ${size}`,
  dotsSection: '省略号',
  dotsInCell: '插入到光标所在格',
  dotsNoCell: '先把光标放进要填的格子',
  alignSection: '对齐方式',
  bracketSection: '括号',
  sizeSection: '尺寸',
  resizeTo: (size: string) => `改为 ${size}`,
  clickToResize: '点格子调整',
};

type Strings = typeof zh;

const en: Strings = {
  brandTag: 'Type math by name, get LaTeX',
  help: 'Help',
  repo: 'Source code on GitHub',
  settings: 'Settings',
  close: 'Close',
  language: 'Language',
  theme: 'Theme',
  themeLight: 'Light',
  themeDark: 'Dark',
  themeSystem: 'System',
  dictLangs: 'Dictionary',
  dictZh: 'Chinese (pinyin)',
  dictEn: 'English',
  dictNote: 'LaTeX command names (sqrt, frac…) always work.',
  showScores: 'Show match scores in the popup',
  freq: '<b>Learning</b>: candidates you pick often move up.',
  freqCount: (n: number) => `${n} remembered.`,
  freqNone: 'Nothing yet.',
  clear: 'Clear',
  formula: 'Formula',
  placeholder: '\\text{try typing sqrt}',
  tryLabel: 'Try:',
  keySpace: '<kbd>Space</kbd> pick',
  keyEnter: '<kbd>Enter</kbd> keep as typed',
  keyNewLine: '<kbd>Shift</kbd>+<kbd>Enter</kbd> new line',
  source: 'LaTeX source',
  linkTitle: 'Moving the caret in the formula or the source highlights the matching part on the other side',
  link: 'Linked highlight',
  copyLatex: 'Copy LaTeX',
  copyMathml: 'Copy MathML',
  copied: 'Copied',
  copyFailed: 'Copy failed',
  copyLog: 'Copy log',
  sourcePlaceholder: 'The LaTeX of the formula appears here; you can edit it here too',
  layout: 'Layout',
  layoutStyle: 'Style',
  layoutReadable: 'Readable',
  layoutCompact: 'Compact',
  layoutAlign: 'Line up the & of each row',
  layoutSpaces: 'Spaces around relations',
  layoutIndent: 'Indent',
  layoutNote: 'Only whitespace changes; the formula stays the same. Copy LaTeX uses this layout too.',
  copyWrap: 'Copy inside',
  copyWrapNone: 'None',
  copyWrapTitle: (d: string) => `Copied LaTeX comes inside ${d} (change it under Layout)`,
  dictBrowse: 'Browse the dictionary',
  dictCount: (n: number) => `${n} entries`,
  dictFilter: 'Filter by name, keyword or command',
  colPreview: 'Preview',
  colName: 'Name',
  colInsert: 'Inserts',
  colKeys: 'Keywords',
  optionSet: (n: number) => `Option set: ${n}`,
  listSep: ', ',
  footer:
    'Built on <a href="https://mathlive.io" target="_blank" rel="noopener">MathLive</a> · Names and keywords in the dictionary are partly AI-generated and spot-checked by hand · Your formula, settings and learning stay in your browser · <a href="https://github.com/LaphaeL12304/ZeroLaTeX" target="_blank" rel="noopener">GitHub</a> · <a href="licenses.txt" target="_blank" rel="noopener">Licenses</a>',
  textMode: 'Text mode',
  textModeTitle: 'Write plain words inside the formula. Shortcut: "',
  font: 'Font',
  fontTitle: 'Font: applies to the selection',
  color: 'Text color',
  background: 'Background',
  popup: 'Suggestions',
  popupTitle: "Candidate popup on/off (Ctrl+'). When off, letters go straight into the formula",
  noFont: 'No font',
  noColor: 'No color',
  noBackground: 'No background',
  formatNote: 'Applies to the selection; with nothing selected, to what you type next.',
  colorNames: {
    red: 'Red', orange: 'Orange', yellow: 'Yellow', lime: 'Lime', green: 'Green', teal: 'Teal', cyan: 'Cyan', blue: 'Blue',
    indigo: 'Indigo', purple: 'Purple', magenta: 'Magenta', black: 'Black', 'dark-grey': 'Dark grey', grey: 'Grey',
    'light-grey': 'Light grey', white: 'White',
  },
  cut: 'Cut',
  paste: 'Paste',
  selectAll: 'Select all',
  newLine: 'New line',
  toText: 'Switch to text',
  toMath: 'Back to math',
  insertMatrix: 'Insert matrix…',
  popHint: 'Space/digit pick · Enter as typed · ↑↓ · Esc',
  onSelection: 'Applies to the selection: ',
  prevPage: '▲ Previous',
  nextPage: (page: number, pages: number) => `▼ Next · ${page}/${pages}`,
  asTyped: 'As typed',
  enterKey: '⏎ Enter',
  nonStandard: 'not standard LaTeX',
  gridDigits: { grid: 'rows, columns', row: 'columns', col: 'rows', square: 'size' },
  gridHint: (digits: string) => `Arrows resize · Space inserts · Digits: ${digits} · Esc back`,
  matrixButton: 'Matrix settings (Shift+F10)',
  linesButton: 'Multi-line settings',
  casesButton: 'Cases settings (Shift+F10)',
  rowAbove: 'Insert row above',
  rowBelow: 'Insert row below',
  colLeft: 'Insert column left',
  colRight: 'Insert column right',
  deleteRow: 'Delete row',
  deleteColumn: 'Delete column',
  dots: { '\\cdots': 'Centered dots', '\\vdots': 'Vertical dots', '\\ddots': 'Diagonal dots', '\\ldots': 'Low dots' },
  alignments: { relation: 'At relations', left: 'Left', center: 'Centered' },
  multiHead: (env: string, rows: number) => `Lines · ${env} · ${rows} rows`,
  casesHead: (env: string, rows: number) => `Cases · ${env} · ${rows} rows`,
  matrixHead: (env: string, size: string) => `Matrix · ${env} · ${size}`,
  dotsSection: 'Dots',
  dotsInCell: "into the caret's cell",
  dotsNoCell: 'put the caret in a cell first',
  alignSection: 'Alignment',
  bracketSection: 'Brackets',
  sizeSection: 'Size',
  resizeTo: (size: string) => `to ${size}`,
  clickToResize: 'click to resize',
};

const LANG_KEY = 'zerolatex-lang'; // also read by the inline script in index.html

let lang: UiLang = typeof document !== 'undefined' && document.documentElement.lang.startsWith('zh') ? 'zh' : 'en';
const hooks: (() => void)[] = [];

/** The strings of the current language. */
export const t = (): Strings => (lang === 'en' ? en : zh);
export const uiLang = (): UiLang => lang;
/** Run on every language change (after the page text is translated). */
export const onLang = (fn: () => void): void => void hooks.push(fn);

export function setLang(l: UiLang): void {
  if (l === lang) return;
  lang = l;
  save(LANG_KEY, l);
  document.documentElement.lang = l === 'en' ? 'en' : 'zh-CN';
  translate();
  for (const fn of hooks) fn();
}

/** Fill in the marked text under `root` (and `root` itself). */
export function translate(root: ParentNode = document): void {
  const s = t() as Record<string, unknown>;
  const text = (key: string | undefined) => (key && typeof s[key] === 'string' ? (s[key] as string) : null);
  const marked = (attr: string) => [
    ...(root instanceof Element && root.hasAttribute(attr) ? [root as HTMLElement] : []),
    ...root.querySelectorAll<HTMLElement>(`[${attr}]`),
  ];
  for (const el of marked('data-i18n')) {
    const v = text(el.dataset.i18n);
    if (v !== null) el.textContent = v;
  }
  for (const el of marked('data-i18n-html')) {
    const v = text(el.dataset.i18nHtml);
    if (v !== null) el.innerHTML = v;
  }
  for (const el of marked('data-i18n-attr')) {
    for (const pair of el.dataset.i18nAttr!.split(',')) {
      const [attr, key] = pair.split(':');
      const v = text(key);
      if (v !== null) el.setAttribute(attr, v);
    }
  }
}

/** An entry's name in the interface language, else in the other one. */
export const nameOf = (e: Pick<Entry, 'id' | 'names'>): string =>
  (lang === 'en' ? (e.names.en ?? e.names['zh-Hans']) : (e.names['zh-Hans'] ?? e.names.en)) ?? e.id;
