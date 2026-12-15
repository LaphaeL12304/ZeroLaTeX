import { expect, test } from '@playwright/test';
import { openEditor } from './app.ts';

const ime = '[data-banner="ime"]';
const mobile = '[data-banner="mobile"]';

test.describe('the input method reminder', () => {
  test('shows in Chinese, stays closed once closed', async ({ page }) => {
    await openEditor(page);
    await expect(page.locator(ime)).toBeVisible();
    await page.locator(`${ime} button`).click();
    await expect(page.locator(ime)).toBeHidden();
    await page.reload();
    await expect(page.locator('math-field')).toBeVisible();
    await expect(page.locator(ime)).toBeHidden();
  });

  test('goes away with the English interface', async ({ page }) => {
    await openEditor(page);
    await page.locator('#settingsBtn').click();
    await page.locator('#langSeg [data-v="en"]').click();
    await expect(page.locator(ime)).toBeHidden();
  });

  test.describe('in an English browser', () => {
    test.use({ locale: 'en-US' });
    test('is not shown', async ({ page }) => {
      await openEditor(page);
      await expect(page.locator(ime)).toBeHidden();
    });
  });
});

test.describe('the phone note', () => {
  test('is not shown on a desktop', async ({ page }) => {
    await openEditor(page);
    await expect(page.locator(mobile)).toBeHidden();
  });

  test.describe('on a phone', () => {
    // Playwright emulates phones (touch as the only pointer) in Chromium only.
    test.skip(({ browserName }) => browserName !== 'chromium', 'no phone emulation in this browser');
    test.use({ locale: 'en-US', isMobile: true, hasTouch: true, viewport: { width: 390, height: 844 } });

    test('shows, and stays closed once closed', async ({ page }) => {
      await openEditor(page);
      await expect(page.locator(mobile)).toBeVisible();
      await expect(page.locator(mobile)).toContainText('desktop browser');
      await page.locator(`${mobile} button`).tap();
      await expect(page.locator(mobile)).toBeHidden();
      await page.reload();
      await expect(page.locator('math-field')).toBeVisible();
      await expect(page.locator(mobile)).toBeHidden();
    });
  });
});
