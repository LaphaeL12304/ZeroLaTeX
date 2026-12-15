// Diagnostics for mobile keyboards, loaded only when the page is opened with ?keylog: the key, text and
// composition events the formula gets, in order, so a keyboard that misbehaves can be reported as it is.
// Listening on the window (capture phase) sees every event before the popup or MathLive handles it.
import type { MathfieldElement } from 'mathlive';
import { onLang, t } from './i18n.ts';

const TYPES = ['keydown', 'keyup', 'beforeinput', 'input', 'compositionstart', 'compositionupdate', 'compositionend'];

export function showKeyLog(mf: MathfieldElement): void {
  const panel = document.createElement('div');
  panel.className = 'keylog';
  const copy = document.createElement('button');
  copy.type = 'button';
  copy.className = 'btn ghost keylog-copy';
  copy.textContent = t().copyLog;
  const box = document.createElement('pre');
  panel.append(copy, box);
  document.body.append(panel);
  onLang(() => (copy.textContent = t().copyLog));
  const lines: string[] = [];
  // The whole log, with the browser it came from, ready to paste into a report.
  copy.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText([navigator.userAgent, ...lines].join('\n'));
      copy.textContent = t().copied;
    } catch {
      copy.textContent = t().copyFailed;
    }
    setTimeout(() => (copy.textContent = t().copyLog), 1400);
  });
  const t0 = performance.now();
  const log = (e: Event) => {
    if (!e.composedPath().includes(mf)) return;
    const k = e as KeyboardEvent & InputEvent & CompositionEvent;
    const parts = [`${Math.round(performance.now() - t0)}ms`, e.type, e.composedPath()[0] === mf ? '(field)' : '(input)'];
    if (!e.isTrusted && e.composedPath()[0] !== mf) parts.push('(page)'); // a key the page sent for the keyboard (softkeys.ts)
    if (e instanceof KeyboardEvent) parts.push(`key=${JSON.stringify(k.key)} code=${k.code || '-'} composing=${k.isComposing}`);
    if (e instanceof InputEvent) parts.push(`${k.inputType} data=${JSON.stringify(k.data)} cancelable=${e.cancelable}`);
    if (e instanceof CompositionEvent) parts.push(`data=${JSON.stringify(k.data)}`);
    lines.push(parts.join(' '));
    box.textContent = lines.slice(-40).join('\n');
    box.scrollTop = box.scrollHeight;
  };
  for (const type of TYPES) addEventListener(type, log, { capture: true });
}
