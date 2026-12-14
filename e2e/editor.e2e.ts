import { expect, test } from '@playwright/test';
import { copied, focusField, formula, openEditor, popup, setFormula } from './app.ts';

test.beforeEach(async ({ page }) => openEditor(page));

test('pinyin finds a candidate and Space inserts it', async ({ page }) => {
  await focusField(page);
  await page.keyboard.type('genhao');
  await expect(popup(page).locator('li.cand.on')).toContainText('根号');
  await page.keyboard.press('Space');
  await expect(popup(page)).toBeHidden();
  expect(await formula(page)).toContain('\\sqrt');
});

test('copied MathML has no placeholder question marks', async ({ page }) => {
  await setFormula(page, String.raw`\frac{\placeholder{}}{2}+\sqrt{\placeholder{}}`);
  await page.locator('#copyMathml').click();
  const text = await copied(page);
  expect(text).toMatch(/^<math xmlns="http:\/\/www\.w3\.org\/1998\/Math\/MathML"/);
  expect(text).not.toContain('?');
});

test('copied LaTeX leaves slots out and takes the chosen delimiters', async ({ page }) => {
  await setFormula(page, String.raw`x^{\placeholder{}}+1`);
  await page.locator('#layoutBtn').click();
  await page.locator('#wrapSeg [data-v="$$"]').click();
  await page.locator('#copyLatex').click();
  expect(await copied(page)).toBe('$$x^{}+1$$');
});

test('the formula survives a reload', async ({ page }) => {
  await focusField(page);
  await page.keyboard.type('a+b');
  await page.keyboard.press('Enter');
  await expect.poll(() => formula(page)).toBe('a+b');
  await page.waitForTimeout(400); // the save waits for typing to pause
  await page.reload();
  await expect.poll(() => formula(page)).toBe('a+b');
  await expect(page.locator('#src')).toHaveValue('a+b');
});
