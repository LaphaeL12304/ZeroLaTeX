import { expect, test, type Page } from '@playwright/test';
import { focusField, formula, openEditor, popup, setFormula } from './app.ts';

// Phone keyboards, replayed from their keylogs (?keylog) as the events they send to MathLive's hidden input box.
// A script's events take the same paths as the keyboard's: what matters is which events arrive, in what order.

interface Soft {
  /** A keydown and keyup on the hidden box. */
  key(key: string, code?: string): void;
  /** An input on the hidden box: beforeinput, then (unless the page cancels it) what the browser would do. */
  text(inputType: string, data?: string | null): void;
}

test.beforeEach(async ({ page }) => {
  await openEditor(page);
  await focusField(page);
  await page.evaluate(() => {
    const mf = document.querySelector('math-field')!;
    const box = () => mf.shadowRoot!.querySelector('[part=keyboard-sink]')!;
    const opts = { bubbles: true, composed: true, cancelable: true };
    const soft: Soft = {
      key(key, code = '') {
        box().dispatchEvent(new KeyboardEvent('keydown', { ...opts, key, code }));
        box().dispatchEvent(new KeyboardEvent('keyup', { ...opts, key, code }));
      },
      text(inputType, data = null) {
        if (!box().dispatchEvent(new InputEvent('beforeinput', { ...opts, inputType, data }))) return;
        const before = box().textContent ?? '';
        if (inputType === 'insertText') box().textContent = before + data;
        else if (inputType === 'deleteContentBackward') {
          if (!before) return; // nothing to delete: browsers send no input event
          box().textContent = before.slice(0, -1);
        }
        box().dispatchEvent(new InputEvent('input', { bubbles: true, composed: true, inputType, data }));
      },
    };
    (window as unknown as { soft: Soft }).soft = soft;
  });
});

/** Events in order: ['key', key] or ['text', inputType, data]. */
type Step = ['key', string] | ['text', string, string?];
const send = (page: Page, ...steps: Step[]) =>
  page.evaluate(steps => {
    const s = (window as unknown as { soft: Soft }).soft;
    for (const [kind, a, b] of steps) (kind === 'key' ? s.key(a) : s.text(a, b ?? null));
  }, steps);

/** Backspace as each keyboard sends it (from the keylogs). */
const BACKSPACES: Record<string, (page: Page) => Promise<unknown>> = {
  'Gboard (keydown "Process", then a delete request)': page =>
    send(page, ['key', 'Process'], ['text', 'deleteContentBackward']),
  'WeChat on Firefox (Backspace without a code, then a delete request)': page =>
    send(page, ['key', 'Backspace'], ['text', 'deleteContentBackward']),
  'WeChat on Chrome (keydown "Unidentified", then a delete request)': page =>
    send(page, ['key', 'Unidentified'], ['text', 'deleteContentBackward']),
};

/** Typing as WeChat's keyboard does on Chrome: every keydown "Unidentified", the text only in the input. */
const typeAsText = async (page: Page, text: string) => {
  for (const ch of text) await send(page, ['key', 'Unidentified'], ['text', 'insertText', ch]);
};

/** The formula after picking the square root and pressing Backspace three times, with `press`. */
async function sqrtThenBackspaces(page: Page, press: (page: Page) => Promise<unknown>): Promise<string[]> {
  await setFormula(page, '');
  await page.keyboard.type('genhao');
  await page.keyboard.press('Space');
  const after: string[] = [];
  for (let i = 0; i < 3; i++) {
    await press(page);
    after.push(await formula(page));
  }
  return after;
}

for (const [keyboard, press] of Object.entries(BACKSPACES)) {
  test.describe(keyboard, () => {
    test('Backspace deletes as a hardware Backspace does', async ({ page }) => {
      const hardware = await sqrtThenBackspaces(page, p => p.keyboard.press('Backspace'));
      expect(await sqrtThenBackspaces(page, press)).toEqual(hardware);
    });

    test('Backspace in the popup deletes the last letter', async ({ page }) => {
      await page.keyboard.type('genh');
      await press(page);
      await expect(popup(page).locator('.buf')).toHaveText('gen');
      expect(await formula(page)).toBe('');
    });
  });
}

test.describe('WeChat on Chrome (every key as text)', () => {
  test('letters stay in the popup', async ({ page }) => {
    await typeAsText(page, 'genhao');
    await expect(popup(page).locator('.buf')).toHaveText('genhao');
    expect(await formula(page)).toBe('');
  });

  test('Space picks the candidate', async ({ page }) => {
    await typeAsText(page, 'genhao ');
    await expect(popup(page)).toBeHidden();
    expect(await formula(page)).toContain('\\sqrt');
  });

  test('a digit picks that row, as its key does', async ({ page }) => {
    await page.keyboard.type('genhao');
    await page.keyboard.press('2');
    const hardware = await formula(page);
    await setFormula(page, '');
    await typeAsText(page, 'genhao2');
    expect(await formula(page)).toBe(hardware);
  });

  test('Enter puts the letters in as typed', async ({ page }) => {
    await page.keyboard.type('genhao');
    await send(page, ['key', 'Unidentified'], ['text', 'insertParagraph']);
    expect(await formula(page)).toBe('genhao');
  });
});
