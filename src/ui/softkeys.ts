// Keys from phone keyboards that MathLive cannot read. MathLive acts on a keydown by its physical key (event.code)
// and takes text from the input events of its hidden input box; deleting needs a Backspace keydown with a code.
// Phone keyboards do not always send one:
// - WeChat's keyboard on Firefox sends Backspace with no code, which MathLive does not recognize;
// - Gboard (at times) and WeChat's keyboard on Chrome send a keydown "Process" or "Unidentified" and then ask the
//   hidden box to delete, but the box holds no formula, so nothing is deleted.
// Both become the keydown a hardware keyboard sends, so the popup, multi-line editing and MathLive each treat them
// as they treat a real key. Listening on the window in the capture phase, this runs before any of them.
import type { MathfieldElement } from 'mathlive';

/** Keys MathLive binds by their code, which for these is the key's own name. */
const NAMED = new Set(['Backspace', 'Delete', 'Enter', 'Tab', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End']);
/** Delete requests to the hidden box, and the key each stands for. */
const DELETES: Record<string, string> = {
  deleteContentBackward: 'Backspace',
  deleteWordBackward: 'Backspace',
  deleteSoftLineBackward: 'Backspace',
  deleteContentForward: 'Delete',
  deleteWordForward: 'Delete',
};
/** A delete request this soon (ms) after a Backspace or Delete keydown, with no other keydown between, is that
 * same keystroke reported again. Held keys repeat faster than this, but each repeat brings its own keydown. */
const SAME_KEYSTROKE = 150;

export function fixSoftKeys(mf: MathfieldElement): void {
  const ours = new WeakSet<Event>();
  /** When the last keydown came, if it was Backspace or Delete and no delete request has answered it yet. */
  let deleteKeyAt = -Infinity;
  /** The hidden box inside the field the event came from, else null (the field itself, or elsewhere). */
  const box = (e: Event): EventTarget | null => {
    const path = e.composedPath();
    return path[0] !== mf && path.includes(mf) ? path[0] : null;
  };
  const send = (target: EventTarget, key: string, like?: KeyboardEvent) => {
    const { shiftKey = false, ctrlKey = false, altKey = false, metaKey = false } = like ?? {};
    const k = new KeyboardEvent('keydown', {
      key, code: key, shiftKey, ctrlKey, altKey, metaKey,
      bubbles: true, composed: true, cancelable: true,
    });
    ours.add(k);
    target.dispatchEvent(k);
  };

  addEventListener(
    'keydown',
    e => {
      const target = box(e);
      if (!target || ours.has(e)) return;
      deleteKeyAt = e.key === 'Backspace' || e.key === 'Delete' ? performance.now() : -Infinity;
      if (e.isComposing) return;
      // The text follows in an input event. MathLive would read this keydown as an unknown printable key, and
      // one of those removes a selected empty slot before anything is typed.
      if (e.key === 'Unidentified') return void e.stopPropagation();
      if (e.code || !NAMED.has(e.key)) return;
      e.preventDefault();
      e.stopPropagation();
      send(target, e.key, e);
    },
    { capture: true },
  );

  addEventListener(
    'beforeinput',
    e => {
      const key = DELETES[e.inputType];
      const target = key && !e.isComposing ? box(e) : null;
      if (!target) return;
      e.preventDefault();
      e.stopPropagation();
      if (performance.now() - deleteKeyAt < SAME_KEYSTROKE) {
        deleteKeyAt = -Infinity; // its keydown has done it
        return;
      }
      send(target, key);
    },
    { capture: true },
  );
}
