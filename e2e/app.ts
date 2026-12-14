// Shared steps for the browser tests.
import { expect, type Page } from '@playwright/test';

/** Opens the editor with the clipboard caught: what the page copies lands in window.copied. */
export async function openEditor(page: Page, path = '/'): Promise<void> {
  await page.addInitScript(() => {
    Object.defineProperty(navigator.clipboard, 'writeText', {
      value: async (text: string) => void ((window as unknown as { copied: string }).copied = text),
    });
  });
  await page.goto(path);
  await expect(page.locator('math-field')).toBeVisible();
}

/** Clicks into the formula and waits for the focus, which arrives about 0.1 s after the click: keys sent sooner
 * are lost (a person never types that fast after a click; a script does). */
export async function focusField(page: Page): Promise<void> {
  await page.locator('math-field').click();
  await page.waitForFunction(() => document.activeElement?.tagName === 'MATH-FIELD');
}

/** The formula's LaTeX, as MathLive holds it (unfilled slots included). */
export const formula = (page: Page): Promise<string> =>
  page.locator('math-field').evaluate(el => (el as HTMLElement & { value: string }).value);

export const setFormula = (page: Page, latex: string): Promise<void> =>
  page.locator('math-field').evaluate((el, v) => void ((el as HTMLElement & { value: string }).value = v), latex);

/** What the last copy put on the clipboard. */
export const copied = (page: Page): Promise<string | undefined> =>
  page.evaluate(() => (window as unknown as { copied?: string }).copied);

/** The candidate popup while it is open. */
export const popup = (page: Page) => page.locator('.pop:not(.sub):not(.gridpop):visible');
