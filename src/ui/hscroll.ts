// A horizontal scroll bar under the formula, drawn by the page. Phones show none for the field: their scroll bars
// appear only while scrolling, and MathLive turns swiping off inside the field (touch-action: none). The same bar
// serves desktops (the native one is hidden in style.css). It shows while the formula is wider than the field,
// and drags from wherever it is pressed.
import type { MathfieldElement } from 'mathlive';

export function setupScrollBar(mf: MathfieldElement): void {
  const content = mf.shadowRoot?.querySelector<HTMLElement>('[part=content]');
  if (!content) return;
  const bar = document.createElement('div');
  bar.className = 'hbar';
  bar.setAttribute('aria-hidden', 'true'); // the caret keys scroll the field too
  bar.innerHTML = '<div class="hbar-thumb"></div>';
  mf.after(bar);
  const thumb = bar.firstElementChild as HTMLElement;
  const room = () => content.scrollWidth - content.clientWidth;

  const update = () => {
    const over = room() > 1;
    bar.classList.toggle('on', over);
    if (!over) return;
    const w = bar.clientWidth;
    const tw = Math.max(28, (w * content.clientWidth) / content.scrollWidth);
    thumb.style.width = `${tw}px`;
    thumb.style.transform = `translateX(${((w - tw) * content.scrollLeft) / room()}px)`;
  };
  content.addEventListener('scroll', update, { passive: true });
  // The formula's width changes with every edit; MathLive scrolls to the caret, which fires scroll as well.
  mf.addEventListener('input', () => requestAnimationFrame(update));
  new ResizeObserver(update).observe(content);

  // Any press on the bar drags (mouse or finger; the field keeps the focus). On the thumb, it moves from where it
  // was taken; beside it, it first jumps to centre under the pointer, then follows.
  bar.addEventListener('pointerdown', e => {
    e.preventDefault();
    bar.setPointerCapture(e.pointerId);
    const r = bar.getBoundingClientRect();
    const t = thumb.getBoundingClientRect();
    const grab = e.clientX >= t.left && e.clientX <= t.right ? e.clientX - t.left : t.width / 2;
    const to = (x: number) => {
      content.scrollLeft = ((x - r.left - grab) / Math.max(1, r.width - t.width)) * room();
    };
    to(e.clientX);
    thumb.classList.add('drag');
    const move = (ev: PointerEvent) => to(ev.clientX);
    const end = () => {
      bar.removeEventListener('pointermove', move);
      thumb.classList.remove('drag');
    };
    bar.addEventListener('pointermove', move);
    bar.addEventListener('pointerup', end, { once: true });
    bar.addEventListener('pointercancel', end, { once: true });
  });
  update();
}
