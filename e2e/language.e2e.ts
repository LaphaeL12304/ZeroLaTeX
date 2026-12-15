import { expect, test } from '@playwright/test';
import { openEditor } from './app.ts';

const REPO = 'https://github.com/LaphaeL12304/ZeroLaTeX';

// The interface follows the browser's language: Chinese for any zh-*, English for everything else.
for (const [locale, lang, tag] of [
  ['en-US', 'en', 'Type math by name, get LaTeX'],
  ['de-DE', 'en', 'Type math by name, get LaTeX'],
  ['zh-CN', 'zh-CN', '用拼音或英文打出 LaTeX 公式'],
  ['zh-TW', 'zh-CN', '用拼音或英文打出 LaTeX 公式'],
] as const) {
  test.describe(locale, () => {
    test.use({ locale });
    test(`a ${locale} browser gets the ${lang} interface`, async ({ page }) => {
      await openEditor(page);
      await expect(page.locator('html')).toHaveAttribute('lang', lang);
      await expect(page.locator('.brand-tag')).toHaveText(tag);
      // The footer is rewritten per language: the source link must survive it.
      await expect(page.locator(`.app-foot a[href="${REPO}"]`)).toBeVisible();
      await expect(page.locator('#repoLink')).toHaveAttribute('href', REPO);
    });
  });
}

test.describe('a chosen language', () => {
  test.use({ locale: 'en-US' });
  test('outlasts the browser language', async ({ page }) => {
    await openEditor(page);
    await page.locator('#settingsBtn').click();
    await page.locator('#langSeg [data-v="zh"]').click();
    await page.reload();
    await expect(page.locator('.brand-tag')).toHaveText('用拼音或英文打出 LaTeX 公式');
  });
});
