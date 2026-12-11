// Linked highlighting between the formula and its LaTeX source (experimental).
// - Caret or selection in the formula: the matching part of the source is highlighted.
// - Caret or selection in the source: the matching elements of the formula are highlighted.
// The map from elements to source comes from sourceSpans (mlinternal.ts), in MathLive's own LaTeX; the box shows
// that LaTeX laid out (core/layout.ts), and the layout's position map carries the spans over. While the box holds
// text that is not the laid-out formula (being typed), or the map cannot be built, nothing is highlighted.
import type { MathfieldElement } from 'mathlive';
import type { Laid } from '../core/layout.ts';
import { esc } from './html.ts';
import { atomAt, offsetOfAtom, sourceSpans, type SourceSpan } from './mlinternal.ts';

const HI = 'fz-src-hi';
/** On an element whose content reaches past its own box: the highlight is drawn by an overlay (OVER) instead. */
const OUT = 'fz-src-hi-out';
const OVER = 'fz-src-hi-over';
// The page's theme tokens reach into the field's shadow root, so the highlight follows light / dark.
const STYLE = `.${HI}, .${OVER} {
  background: color-mix(in srgb, var(--accent) 26%, transparent);
  box-shadow: 0 0 0 1.5px var(--accent); border-radius: 3px;
}
.${HI}.${OUT} { background: none; box-shadow: none; }
.${OVER} { position: absolute; z-index: -1; pointer-events: none; }`;

export interface SourceLink {
  enabled: boolean;
}

/** `view`: how the box shows a formula's LaTeX (its layout). */
export function setupSourceLink(mf: MathfieldElement, src: HTMLTextAreaElement, view: (latex: string) => Laid): SourceLink {
  // A mirror behind the (transparent) textarea draws the highlight: a textarea cannot color part of its text.
  const wrap = document.createElement('div');
  wrap.className = 'src-wrap';
  const mirror = document.createElement('div');
  mirror.className = 'src-mirror';
  mirror.setAttribute('aria-hidden', 'true');
  src.replaceWith(wrap);
  wrap.append(mirror, src);
  const follow = () => {
    mirror.scrollTop = src.scrollTop;
    mirror.scrollLeft = src.scrollLeft;
  };
  src.addEventListener('scroll', follow);

  let enabled = true;
  // Computed afresh each time (a few milliseconds): the formula may rebuild its elements, with new ids, while the
  // text stays the same, and right after typing in the source its model may not have caught up yet.
  const current = (): SourceSpan[] | null => {
    const v = view(mf.value);
    if (v.text !== src.value) return null;
    const at = (i: number) => v.at[i];
    // An unfilled slot is not in the text shown (present): its span is the empty spot where it would be.
    const end = (s: SourceSpan) => (s.type !== 'placeholder' && s.end > s.start ? at(s.end - 1) + 1 : at(s.start));
    return sourceSpans(mf)?.map(s => ({ ...s, start: at(s.start), end: end(s) })) ?? null;
  };

  // ── source side ──
  const paintSource = (range: [number, number] | null) => {
    const t = src.value;
    if (!range || range[0] >= range[1]) {
      mirror.textContent = `${t}\n`;
      return;
    }
    const [a, b] = range;
    mirror.innerHTML = `${esc(t.slice(0, a))}<mark>${esc(t.slice(a, b))}</mark>${esc(t.slice(b))}\n`;
    follow();
  };

  // ── formula side ──
  let styled = false;
  let lit: string[] = [];
  const mark = () => {
    const root = mf.shadowRoot;
    if (!root) return;
    for (const el of root.querySelectorAll(`.${HI}`)) if (!lit.includes((el as HTMLElement).dataset.atomId ?? '')) el.classList.remove(HI, OUT);
    for (const o of root.querySelectorAll(`.${OVER}`)) o.remove();
    const content = root.querySelector<HTMLElement>('[part=content]');
    for (const id of lit)
      for (const el of root.querySelectorAll<HTMLElement>(`[data-atom-id="${CSS.escape(id)}"]`)) {
        el.classList.add(HI);
        // A multi-line block's own element is one line tall (MathLive lays the rows out around it): cover what it
        // draws with an overlay in the scrolling content, so the highlight takes the block's real height.
        const box = el.getBoundingClientRect();
        const parts = [...el.querySelectorAll('*')].filter(c => !c.children.length).map(c => c.getBoundingClientRect()).filter(r => r.width && r.height);
        if (!content || !parts.length) continue;
        const [l, r, t, b] = [Math.min(...parts.map(p => p.left)), Math.max(...parts.map(p => p.right)), Math.min(...parts.map(p => p.top)), Math.max(...parts.map(p => p.bottom))];
        if (t >= box.top - 2 && b <= box.bottom + 2 && l >= box.left - 2 && r <= box.right + 2) continue;
        el.classList.add(OUT);
        const c = content.getBoundingClientRect();
        const o = document.createElement('div');
        o.className = OVER;
        Object.assign(o.style, {
          left: `${Math.min(l, box.left) - c.left - content.clientLeft + content.scrollLeft}px`,
          top: `${Math.min(t, box.top) - c.top - content.clientTop + content.scrollTop}px`,
          width: `${Math.max(r, box.right) - Math.min(l, box.left)}px`,
          height: `${Math.max(b, box.bottom) - Math.min(t, box.top)}px`,
        });
        content.append(o);
      }
  };
  const paintFormula = (ids: string[]) => {
    const root = mf.shadowRoot;
    if (!root) return;
    if (!styled) {
      const s = document.createElement('style');
      s.textContent = STYLE;
      root.append(s);
      // MathLive redraws by replacing elements (on blur, on every edit), which drops the marks: put them back.
      // Our own overlays coming and going are not redraws.
      const ours = (n: Node) => n instanceof Element && n.classList.contains(OVER);
      new MutationObserver(records => {
        if (lit.length && records.some(r => ![...r.addedNodes, ...r.removedNodes].every(ours))) mark();
      }).observe(root, { childList: true, subtree: true });
      styled = true;
    }
    lit = ids;
    mark();
  };

  /**
   * The element for a caret in the source: the smallest span around it. Between the children of a structure (on
   * an & or \\ of a matrix, a space), the nearest child rather than the whole structure; on the structure's
   * own command text (\begin{pmatrix}, \frac), the structure.
   */
  const caretPick = (sp: SourceSpan[], a: number): SourceSpan[] => {
    const around = sp.filter(s => s.start <= a && a <= s.end && s.end > s.start).sort((x, y) => x.end - x.start - (y.end - y.start));
    const inner = around[0];
    if (!inner) return [];
    const kids = sp.filter(s => s.parent === sp.indexOf(inner) && s.end > s.start);
    if (!kids.length) return [inner];
    const first = Math.min(...kids.map(s => s.start));
    const last = Math.max(...kids.map(s => s.end));
    if (a < first || a > last) return [inner];
    const dist = (s: SourceSpan) => (a < s.start ? s.start - a : a - s.end);
    return [kids.reduce((best, s) => (dist(s) < dist(best) || (dist(s) === dist(best) && s.start >= a) ? s : best))];
  };

  /** Ids to light up for a span: its own, or (for ^2 and the like, drawn by their neighbours) those inside it. */
  const idsOf = (sp: SourceSpan[], s: SourceSpan) => (s.id ? [s.id] : sp.filter(x => x.id && x.start >= s.start && x.end <= s.end).map(x => x.id!));

  // Formula → source
  const fromFormula = () => {
    if (!enabled || document.activeElement === src) return;
    const sp = current();
    if (!sp) return paintSource(null);
    const [a, b] = mf.selection.ranges[0] ?? [mf.position, mf.position];
    const [lo, hi] = [Math.min(a, b), Math.max(a, b)];
    if (lo < hi) {
      const inside = sp.filter(s => s.offset > lo && s.offset <= hi);
      return paintSource(inside.length ? [Math.min(...inside.map(s => s.start)), Math.max(...inside.map(s => s.end))] : null);
    }
    // The element just before the caret; at the start of a slot, the structure around it.
    let atom = atomAt(mf, hi) as ({ type: string; parent?: unknown } & object) | null;
    for (let i = 0; atom && i < 20; i++) {
      const off = atom.type === 'first' ? -1 : offsetOfAtom(mf, atom);
      const s = sp.find(x => x.offset === off);
      if (s) return paintSource([s.start, s.end]);
      atom = (atom.parent ?? null) as typeof atom;
    }
    paintSource(null);
  };

  // Source → formula
  const fromSource = () => {
    if (!enabled || document.activeElement !== src) return;
    const sp = current();
    if (!sp) {
      paintFormula([]);
      return paintSource(null);
    }
    const [a, b] = [src.selectionStart, src.selectionEnd];
    let picked: SourceSpan[];
    if (a < b) {
      const inside = sp.filter(s => s.start >= a && s.end <= b && s.end > s.start);
      // the outermost ones: a span whose parent is also inside is covered by it
      picked = inside.filter(s => !inside.includes(sp[s.parent]));
      if (!picked.length) picked = sp.filter(s => s.start <= a && s.end >= b).sort((x, y) => x.end - x.start - (y.end - y.start)).slice(0, 1);
    } else picked = caretPick(sp, a);
    paintFormula(picked.flatMap(s => idsOf(sp, s)));
    paintSource(picked.length ? [Math.min(...picked.map(s => s.start)), Math.max(...picked.map(s => s.end))] : null);
  };

  mf.addEventListener('selection-change', fromFormula);
  mf.addEventListener('focus', fromFormula);
  mf.addEventListener('input', () => setTimeout(fromFormula));
  mf.addEventListener('blur', () => document.activeElement !== src && paintSource(null));
  document.addEventListener('selectionchange', () => document.activeElement === src && fromSource());
  // Typing in the source re-renders the formula, which drops the marks: put them back afterwards.
  src.addEventListener('input', () => setTimeout(fromSource, 30));
  src.addEventListener('focus', fromSource);
  src.addEventListener('blur', () => {
    paintFormula([]);
    paintSource(null);
  });
  paintSource(null);

  return {
    get enabled() {
      return enabled;
    },
    set enabled(on: boolean) {
      enabled = on;
      if (!on) {
        paintFormula([]);
        paintSource(null);
      }
    },
  };
}
